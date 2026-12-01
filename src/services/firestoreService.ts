import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  MAX_LENGTHS,
  type AccountInvite,
  type AppNotification,
  type AuthSessionState,
  type BuyerDirectoryEntry,
  type Order,
  type OrderItem,
  type Product,
  type RegistrationRequest,
  type UserProfile,
  type UserRole,
  type Usaha,
} from '../types';
import { buildDynamicQris, createSampleStaticQris } from '../utils/qris';
import { formatRupiah } from '../utils/format';

function clampStr(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function generateOrderCode(): string {
  const now = new Date();
  const y = now.getFullYear().toString().slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `USH-${y}${m}${d}-${rand}`;
}

function getTimeMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'string') return new Date(val).getTime() || 0;
  if (
    typeof val === 'object' &&
    val !== null &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return 0;
}

async function upsertUserDirectoryEntry(entry: {
  uid: string;
  name: string;
  role: UserRole;
  status: 'active' | 'pending';
}): Promise<void> {
  if (!entry.uid) return;
  try {
    await setDoc(doc(db, 'user_directory', entry.uid), {
      uid: entry.uid,
      name: clampStr(entry.name || 'Pengguna', MAX_LENGTHS.name),
      role: entry.role,
      status: entry.status,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking directory sync
  }
}

export async function syncAllUsersToDirectory(users: UserProfile[]): Promise<void> {
  if (users.length === 0) return;
  const chunkSize = 150;
  for (let i = 0; i < users.length; i += chunkSize) {
    const chunk = users.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const u of chunk) {
      if (!u.uid) continue;
      batch.set(doc(db, 'user_directory', u.uid), {
        uid: u.uid,
        name: clampStr(u.name || 'Pengguna', MAX_LENGTHS.name),
        role: u.role,
        status: (u.status ?? 'active') as 'active' | 'pending',
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch {
      // Non-blocking backfill
    }
  }
}

export function subscribeUserDirectory(
  onData: (entries: BuyerDirectoryEntry[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'user_directory'),
    where('status', '==', 'active')
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as BuyerDirectoryEntry)
        .sort((a, b) =>
          (a.name || '').toLowerCase().localeCompare((b.name || '').toLowerCase(), 'id')
        );
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'user_directory')
  );
}

export async function syncAuthenticatedUser(firebaseUser: User): Promise<AuthSessionState> {
  const emailLower = (firebaseUser.email || '').trim().toLowerCase();
  const fallbackName =
    firebaseUser.displayName || emailLower.split('@')[0] || 'Pengguna';
  const userRef = doc(db, 'users', firebaseUser.uid);

  let existingProfile: UserProfile | null = null;
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      existingProfile = snap.data() as UserProfile;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${firebaseUser.uid}`);
  }

  const isBootstrappedAdmin = emailLower === BOOTSTRAPPED_SUPER_ADMIN_EMAIL;

  // Bootstrapped Super Admin always has immediate active access
  if (isBootstrappedAdmin) {
    if (!existingProfile) {
      const adminPayload = {
        uid: firebaseUser.uid,
        email: clampStr(emailLower, MAX_LENGTHS.email),
        name: clampStr(fallbackName, MAX_LENGTHS.name),
        phone: '',
        role: 'super_admin' as const,
        status: 'active' as const,
        inviteId: '',
        registeredByUid: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(userRef, adminPayload);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `users/${firebaseUser.uid}`);
      }
      await upsertUserDirectoryEntry({
        uid: firebaseUser.uid,
        name: adminPayload.name,
        role: 'super_admin',
        status: 'active',
      });
      return {
        status: 'approved',
        profile: {
          ...adminPayload,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      };
    }
    await upsertUserDirectoryEntry({
      uid: existingProfile.uid,
      name: existingProfile.name || fallbackName,
      role: existingProfile.role,
      status: (existingProfile.status ?? 'active') as 'active' | 'pending',
    });
    return { status: 'approved', profile: existingProfile };
  }

  // If account was deactivated by Super Admin
  if (existingProfile && existingProfile.status === 'pending') {
    await upsertUserDirectoryEntry({
      uid: existingProfile.uid,
      name: existingProfile.name || fallbackName,
      role: existingProfile.role,
      status: 'pending',
    });
    return {
      status: 'suspended',
      uid: firebaseUser.uid,
      email: emailLower,
      name: existingProfile.name || fallbackName,
    };
  }

  // Existing active user
  if (existingProfile && (existingProfile.status ?? 'active') === 'active') {
    // Also claim any unclaimed usaha invite for this user if needed
    if (existingProfile.role === 'pemilik_usaha' && emailLower) {
      try {
        const inviteQ = query(
          collection(db, 'account_invites'),
          where('email', '==', emailLower)
        );
        const inviteSnap = await getDocs(inviteQ);
        for (const d of inviteSnap.docs) {
          const inv = { id: d.id, ...d.data() } as AccountInvite;
          if (inv.status === 'active' && inv.usahaId) {
            const usahaRef = doc(db, 'usahas', inv.usahaId);
            const usahaSnap = await getDoc(usahaRef);
            if (usahaSnap.exists() && usahaSnap.data().ownerUid === '') {
              await updateDoc(usahaRef, {
                ownerUid: firebaseUser.uid,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }
      } catch {
        // Non-blocking
      }
    }
    await upsertUserDirectoryEntry({
      uid: existingProfile.uid,
      name: existingProfile.name || fallbackName,
      role: existingProfile.role,
      status: 'active',
    });
    return { status: 'approved', profile: existingProfile };
  }

  // Look up active account invite matching this verified Google email
  let activeInvite: AccountInvite | null = null;
  if (emailLower) {
    try {
      const inviteQ = query(
        collection(db, 'account_invites'),
        where('email', '==', emailLower)
      );
      const inviteSnap = await getDocs(inviteQ);
      if (!inviteSnap.empty) {
        const invites = inviteSnap.docs.map(
          (d) => ({ id: d.id, ...d.data() } as AccountInvite)
        );
        invites.sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
        activeInvite = invites.find((i) => i.status === 'active') || null;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'account_invites');
    }
  }

  // Claim invite & unclaimed usaha if an active invite exists
  if (activeInvite) {
    if (!existingProfile) {
      const newProfilePayload = {
        uid: firebaseUser.uid,
        email: clampStr(emailLower, MAX_LENGTHS.email),
        name: clampStr(activeInvite.name || fallbackName, MAX_LENGTHS.name),
        phone: clampStr(activeInvite.phone || '', MAX_LENGTHS.phone),
        role: activeInvite.role,
        status: 'active' as const,
        inviteId: activeInvite.id,
        registeredByUid: activeInvite.invitedByUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(userRef, newProfilePayload);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `users/${firebaseUser.uid}`);
      }

      existingProfile = {
        ...newProfilePayload,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }

    try {
      await updateDoc(doc(db, 'account_invites', activeInvite.id), {
        status: 'active',
        claimedByUid: firebaseUser.uid,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking
    }

    if (activeInvite.role === 'pemilik_usaha' && activeInvite.usahaId) {
      try {
        const usahaRef = doc(db, 'usahas', activeInvite.usahaId);
        const usahaSnap = await getDoc(usahaRef);
        if (usahaSnap.exists() && usahaSnap.data().ownerUid === '') {
          await updateDoc(usahaRef, {
            ownerUid: firebaseUser.uid,
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Non-blocking
      }
    }

    await upsertUserDirectoryEntry({
      uid: existingProfile.uid,
      name: existingProfile.name || fallbackName,
      role: existingProfile.role,
      status: 'active',
    });

    return { status: 'approved', profile: existingProfile };
  }

  // Existing active user (e.g. role previously approved/assigned directly by Super Admin)
  if (existingProfile && (existingProfile.status ?? 'active') === 'active') {
    await upsertUserDirectoryEntry({
      uid: existingProfile.uid,
      name: existingProfile.name || fallbackName,
      role: existingProfile.role,
      status: 'active',
    });
    return { status: 'approved', profile: existingProfile };
  }

  // Otherwise, check registration_requests for this email — NEVER auto-enroll as Member!
  if (emailLower) {
    try {
      const reqQ = query(
        collection(db, 'registration_requests'),
        where('email', '==', emailLower)
      );
      const reqSnap = await getDocs(reqQ);
      if (!reqSnap.empty) {
        const reqs = reqSnap.docs.map(
          (d) => ({ id: d.id, ...d.data() } as RegistrationRequest)
        );
        reqs.sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));

        const pendingReq = reqs.find((r) => r.status === 'pending');
        if (pendingReq) {
          return {
            status: 'pending_approval',
            uid: firebaseUser.uid,
            email: emailLower,
            name: pendingReq.name || fallbackName,
            pendingRequest: pendingReq,
          };
        }

        const latestReq = reqs[0];
        if (latestReq && latestReq.status === 'rejected') {
          return {
            status: 'rejected',
            uid: firebaseUser.uid,
            email: emailLower,
            name: latestReq.name || fallbackName,
            rejectedRequest: latestReq,
          };
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'registration_requests');
    }
  }

  return {
    status: 'unregistered',
    uid: firebaseUser.uid,
    email: emailLower,
    name: fallbackName,
  };
}

export function subscribeMyRegistrationStatus(
  emailLower: string,
  onStatusChanged: () => void
): Unsubscribe {
  const inviteQ = query(
    collection(db, 'account_invites'),
    where('email', '==', emailLower)
  );
  const reqQ = query(
    collection(db, 'registration_requests'),
    where('email', '==', emailLower)
  );

  let firstInviteSnap = true;
  let firstReqSnap = true;

  const unsubInvite = onSnapshot(inviteQ, () => {
    if (firstInviteSnap) {
      firstInviteSnap = false;
      return;
    }
    onStatusChanged();
  });

  const unsubReq = onSnapshot(reqQ, () => {
    if (firstReqSnap) {
      firstReqSnap = false;
      return;
    }
    onStatusChanged();
  });

  return () => {
    unsubInvite();
    unsubReq();
  };
}

export function subscribeUsahas(onData: (usahas: Usaha[]) => void): Unsubscribe {
  const q = query(collection(db, 'usahas'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Usaha)));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'usahas')
  );
}

export function subscribeProducts(onData: (products: Product[]) => void): Unsubscribe {
  const q = query(collection(db, 'products'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Product)));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'products')
  );
}

export function subscribeBuyerOrders(
  buyerUid: string,
  onData: (orders: Order[]) => void
): Unsubscribe {
  const q = query(collection(db, 'orders'), where('buyerUid', '==', buyerUid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Order));
      list.sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'orders')
  );
}

export function subscribeOwnerOrders(
  ownerUid: string,
  onData: (orders: Order[]) => void
): Unsubscribe {
  const q = query(collection(db, 'orders'), where('usahaOwnerUid', '==', ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Order));
      list.sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'orders')
  );
}

export function subscribeAllOrders(onData: (orders: Order[]) => void): Unsubscribe {
  const q = query(collection(db, 'orders'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Order)));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'orders')
  );
}

export function subscribeNotifications(
  recipientUid: string,
  onData: (items: AppNotification[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'notifications'),
    where('recipientUid', '==', recipientUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map(
        (d) => ({ id: d.id, ...d.data() } as AppNotification)
      );
      list.sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'notifications')
  );
}

export function subscribeAllUsers(onData: (users: UserProfile[]) => void): Unsubscribe {
  const q = query(collection(db, 'users'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as UserProfile));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'users')
  );
}

export function subscribeRegistrationRequests(
  onData: (requests: RegistrationRequest[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'registration_requests'),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => ({ id: d.id, ...d.data() } as RegistrationRequest))
      );
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'registration_requests')
  );
}

export function subscribeInvites(
  actor: UserProfile,
  onData: (invites: AccountInvite[]) => void
): Unsubscribe {
  const q =
    actor.role === 'super_admin'
      ? query(collection(db, 'account_invites'))
      : query(
          collection(db, 'account_invites'),
          where('invitedByUid', '==', actor.uid)
        );

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map(
        (d) => ({ id: d.id, ...d.data() } as AccountInvite)
      );
      list.sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'account_invites')
  );
}

export async function submitRegistrationRequest(input: {
  email: string;
  name: string;
  phone: string;
  role: 'member' | 'pemilik_usaha';
  usahaName?: string;
  usahaAddress?: string;
  usahaDescription?: string;
}): Promise<string> {
  const emailLower = clampStr(input.email.toLowerCase(), MAX_LENGTHS.email);
  const reqRef = doc(collection(db, 'registration_requests'));
  const applicantUid = auth.currentUser?.uid || '';

  try {
    await setDoc(reqRef, {
      email: emailLower,
      name: clampStr(input.name, MAX_LENGTHS.name),
      phone: clampStr(input.phone, MAX_LENGTHS.phone),
      role: input.role,
      usahaName:
        input.role === 'pemilik_usaha'
          ? clampStr(input.usahaName || '', MAX_LENGTHS.usahaName)
          : '',
      usahaAddress:
        input.role === 'pemilik_usaha'
          ? clampStr(input.usahaAddress || '', MAX_LENGTHS.address)
          : '',
      usahaDescription:
        input.role === 'pemilik_usaha'
          ? clampStr(input.usahaDescription || '', MAX_LENGTHS.description)
          : '',
      applicantUid,
      status: 'pending',
      reviewedByUid: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reqRef.id;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `registration_requests/${reqRef.id}`
    );
  }
}

export async function reviewRegistrationRequest(
  req: RegistrationRequest,
  admin: UserProfile,
  approved: boolean
): Promise<void> {
  const nextStatus = approved ? 'approved' : 'rejected';

  try {
    await updateDoc(doc(db, 'registration_requests', req.id), {
      status: nextStatus,
      reviewedByUid: admin.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `registration_requests/${req.id}`
    );
  }

  if (approved) {
    const inviteRef = doc(collection(db, 'account_invites'));
    const usahaRef =
      req.role === 'pemilik_usaha' ? doc(collection(db, 'usahas')) : null;
    const resolvedUsahaName =
      req.role === 'pemilik_usaha'
        ? clampStr(req.usahaName || `Usaha ${req.name}`, MAX_LENGTHS.usahaName)
        : '';

    if (usahaRef) {
      try {
        await setDoc(usahaRef, {
          name: resolvedUsahaName,
          description: clampStr(
            req.usahaDescription || '',
            MAX_LENGTHS.description
          ),
          address: clampStr(req.usahaAddress || '', MAX_LENGTHS.address),
          ownerUid: req.applicantUid || '',
          ownerName: clampStr(req.name, MAX_LENGTHS.name),
          inviteId: inviteRef.id,
          qrisImage: '',
          qrisPayload: '',
          qrisMerchantName: '',
          qrisNmid: '',
          isOpen: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.CREATE,
          `usahas/${usahaRef.id}`
        );
      }
    }

    try {
      await setDoc(inviteRef, {
        email: clampStr(req.email.toLowerCase(), MAX_LENGTHS.email),
        name: clampStr(req.name, MAX_LENGTHS.name),
        phone: clampStr(req.phone, MAX_LENGTHS.phone),
        role: req.role,
        usahaId: usahaRef ? usahaRef.id : '',
        usahaName: resolvedUsahaName,
        invitedByUid: admin.uid,
        invitedByName: clampStr(admin.name, MAX_LENGTHS.name),
        status: 'active',
        claimedByUid: req.applicantUid || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `account_invites/${inviteRef.id}`
      );
    }

    // If user profile already exists in /users, update role & status cleanly
    if (req.applicantUid) {
      try {
        const userSnap = await getDoc(doc(db, 'users', req.applicantUid));
        if (userSnap.exists()) {
          await updateDoc(doc(db, 'users', req.applicantUid), {
            role: req.role,
            status: 'active',
            inviteId: inviteRef.id,
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Non-blocking; client creates users/{uid} on login/listener
      }
    }
  }
}

export async function createDirectInviteByAdmin(
  admin: UserProfile,
  input: {
    email: string;
    name: string;
    phone: string;
    role: 'pemilik_usaha' | 'member';
    usahaName?: string;
    usahaAddress?: string;
    usahaDescription?: string;
  }
): Promise<void> {
  const emailLower = clampStr(input.email.toLowerCase(), MAX_LENGTHS.email);
  const inviteRef = doc(collection(db, 'account_invites'));
  const usahaRef =
    input.role === 'pemilik_usaha' ? doc(collection(db, 'usahas')) : null;
  const resolvedUsahaName =
    input.role === 'pemilik_usaha'
      ? clampStr(input.usahaName || `Usaha ${input.name}`, MAX_LENGTHS.usahaName)
      : '';

  if (usahaRef) {
    try {
      await setDoc(usahaRef, {
        name: resolvedUsahaName,
        description: clampStr(input.usahaDescription || '', MAX_LENGTHS.description),
        address: clampStr(input.usahaAddress || '', MAX_LENGTHS.address),
        ownerUid: '',
        ownerName: clampStr(input.name, MAX_LENGTHS.name),
        inviteId: inviteRef.id,
        qrisImage: '',
        qrisPayload: '',
        qrisMerchantName: '',
        qrisNmid: '',
        isOpen: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `usahas/${usahaRef.id}`);
    }
  }

  try {
    await setDoc(inviteRef, {
      email: emailLower,
      name: clampStr(input.name, MAX_LENGTHS.name),
      phone: clampStr(input.phone, MAX_LENGTHS.phone),
      role: input.role,
      usahaId: usahaRef ? usahaRef.id : '',
      usahaName: resolvedUsahaName,
      invitedByUid: admin.uid,
      invitedByName: clampStr(admin.name, MAX_LENGTHS.name),
      status: 'active',
      claimedByUid: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `account_invites/${inviteRef.id}`
    );
  }
}

export async function deleteInvite(inviteId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'account_invites', inviteId));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `account_invites/${inviteId}`
    );
  }
}

export async function deleteRegistrationRequest(requestId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'registration_requests', requestId));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `registration_requests/${requestId}`
    );
  }
}

export async function updateUserRoleByAdmin(
  uid: string,
  newRole: UserRole
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      role: newRole,
      status: 'active',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateUserByAdmin(
  uid: string,
  updates: {
    name?: string;
    phone?: string;
    role?: UserRole;
    status?: 'active' | 'pending';
  }
): Promise<void> {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.name !== undefined) payload.name = clampStr(updates.name, MAX_LENGTHS.name);
  if (updates.phone !== undefined) payload.phone = clampStr(updates.phone, MAX_LENGTHS.phone);
  if (updates.role !== undefined) payload.role = updates.role;
  if (updates.status !== undefined) payload.status = updates.status;

  try {
    await updateDoc(doc(db, 'users', uid), payload);
    const updatedSnap = await getDoc(doc(db, 'users', uid));
    if (updatedSnap.exists()) {
      const updatedUser = updatedSnap.data() as UserProfile;
      await upsertUserDirectoryEntry({
        uid: updatedUser.uid,
        name: updatedUser.name,
        role: updatedUser.role,
        status: (updatedUser.status ?? 'active') as 'active' | 'pending',
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function deleteUserByAdmin(uid: string, email?: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }

  try {
    await deleteDoc(doc(db, 'user_directory', uid));
  } catch {
    // Non-blocking cleanup
  }

  if (email) {
    try {
      const inviteQ = query(
        collection(db, 'account_invites'),
        where('email', '==', email.trim().toLowerCase())
      );
      const snap = await getDocs(inviteQ);
      for (const d of snap.docs) {
        await deleteDoc(doc(db, 'account_invites', d.id));
      }
    } catch {
      // Non-blocking cleanup
    }
  }
}

export async function deleteUsahaByAdmin(usahaId: string): Promise<void> {
  try {
    const prodQ = query(collection(db, 'products'), where('usahaId', '==', usahaId));
    const prodSnap = await getDocs(prodQ);
    for (const p of prodSnap.docs) {
      await deleteDoc(doc(db, 'products', p.id));
    }
    await deleteDoc(doc(db, 'usahas', usahaId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `usahas/${usahaId}`);
  }
}

export async function updateUsahaDetails(
  usahaId: string,
  updates: Partial<
    Pick<
      Usaha,
      | 'name'
      | 'description'
      | 'address'
      | 'isOpen'
      | 'qrisImage'
      | 'qrisPayload'
      | 'qrisMerchantName'
      | 'qrisNmid'
    >
  >
): Promise<void> {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.name !== undefined)
    payload.name = clampStr(updates.name, MAX_LENGTHS.usahaName);
  if (updates.description !== undefined)
    payload.description = clampStr(updates.description, MAX_LENGTHS.description);
  if (updates.address !== undefined)
    payload.address = clampStr(updates.address, MAX_LENGTHS.address);
  if (updates.isOpen !== undefined) payload.isOpen = updates.isOpen;
  if (updates.qrisImage !== undefined)
    payload.qrisImage = updates.qrisImage.slice(0, MAX_LENGTHS.imageData);
  if (updates.qrisPayload !== undefined)
    payload.qrisPayload = clampStr(updates.qrisPayload, MAX_LENGTHS.qrisPayload);
  if (updates.qrisMerchantName !== undefined)
    payload.qrisMerchantName = clampStr(
      updates.qrisMerchantName,
      MAX_LENGTHS.usahaName
    );
  if (updates.qrisNmid !== undefined)
    payload.qrisNmid = clampStr(updates.qrisNmid, 64);

  try {
    await updateDoc(doc(db, 'usahas', usahaId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `usahas/${usahaId}`);
  }
}

export async function createProduct(
  usaha: Usaha,
  input: {
    name: string;
    description: string;
    category: string;
    price: number;
    stock?: number;
    imageUrl: string;
    isAvailable: boolean;
  }
): Promise<string> {
  const productRef = doc(collection(db, 'products'));
  try {
    await setDoc(productRef, {
      usahaId: usaha.id,
      usahaName: clampStr(usaha.name, MAX_LENGTHS.usahaName),
      ownerUid: usaha.ownerUid,
      name: clampStr(input.name, MAX_LENGTHS.usahaName),
      description: clampStr(input.description, MAX_LENGTHS.description),
      category: clampStr(input.category || 'Makanan', MAX_LENGTHS.category),
      price: Math.max(100, Math.round(input.price)),
      stock: Math.max(0, Math.round(input.stock ?? 99999)),
      imageUrl: input.imageUrl.slice(0, MAX_LENGTHS.imageData),
      isAvailable: Boolean(input.isAvailable),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return productRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `products/${productRef.id}`);
  }
}

export async function updateProduct(
  productId: string,
  input: Partial<{
    usahaName: string;
    name: string;
    description: string;
    category: string;
    price: number;
    stock: number;
    imageUrl: string;
    isAvailable: boolean;
  }>
): Promise<void> {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (input.usahaName !== undefined)
    payload.usahaName = clampStr(input.usahaName, MAX_LENGTHS.usahaName);
  if (input.name !== undefined)
    payload.name = clampStr(input.name, MAX_LENGTHS.usahaName);
  if (input.description !== undefined)
    payload.description = clampStr(input.description, MAX_LENGTHS.description);
  if (input.category !== undefined)
    payload.category = clampStr(input.category, MAX_LENGTHS.category);
  if (input.price !== undefined)
    payload.price = Math.max(100, Math.round(input.price));
  if (input.stock !== undefined)
    payload.stock = Math.max(0, Math.round(input.stock));
  if (input.imageUrl !== undefined)
    payload.imageUrl = input.imageUrl.slice(0, MAX_LENGTHS.imageData);
  if (input.isAvailable !== undefined)
    payload.isAvailable = Boolean(input.isAvailable);

  try {
    await updateDoc(doc(db, 'products', productId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `products/${productId}`);
  }
}

export async function deleteProduct(productId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'products', productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${productId}`);
  }
}

export function getOrderRemainingAmount(order: Order): number {
  if (order.status === 'sudah_bayar') return 0;
  return Math.max(0, Math.round(order.totalAmount - (order.paidAmount || 0)));
}

export function getOrderPaidItemIndices(order: Order): number[] {
  if (order.status === 'sudah_bayar') {
    return order.items.map((_, idx) => idx);
  }
  const raw = Array.isArray(order.paidItemIndices) ? order.paidItemIndices : [];
  return Array.from(
    new Set(raw.filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < order.items.length))
  ).sort((a, b) => a - b);
}

export function getOrderUnpaidItems(
  order: Order
): Array<{ item: OrderItem; index: number }> {
  if (order.status === 'sudah_bayar') return [];
  const paidSet = new Set(getOrderPaidItemIndices(order));
  return order.items
    .map((item, index) => ({ item, index }))
    .filter(({ index }) => !paidSet.has(index));
}

export function getOrderUnpaidQtyTotal(order: Order): number {
  return getOrderUnpaidItems(order).reduce((sum, entry) => sum + entry.item.qty, 0);
}

export interface AggregatedOrderItem {
  key: string;
  name: string;
  price: number;
  qty: number;
  subtotal: number;
}

export function aggregateOrderItems(items: OrderItem[]): AggregatedOrderItem[] {
  const map = new Map<string, AggregatedOrderItem>();
  for (const item of items) {
    const key = `${item.name.trim().toLowerCase()}::${item.price}`;
    const existing = map.get(key);
    if (existing) {
      existing.qty += item.qty;
      existing.subtotal += item.subtotal;
    } else {
      map.set(key, {
        key,
        name: item.name,
        price: item.price,
        qty: item.qty,
        subtotal: item.subtotal,
      });
    }
  }
  return Array.from(map.values());
}

export async function createOrderAndNotify(
  buyer: UserProfile,
  usaha: Usaha,
  items: OrderItem[],
  notes: string,
  options?: { payLater?: boolean }
): Promise<Order> {
  if (buyer.role !== 'super_admin' && buyer.uid === usaha.ownerUid) {
    throw new Error('Pemilik usaha tidak dapat berbelanja di usahanya sendiri.');
  }
  const isPayLater = Boolean(options?.payLater);
  const safeItems = items.slice(0, 30).map((item) => ({
    productId: item.productId,
    name: clampStr(item.name, MAX_LENGTHS.usahaName),
    price: Math.max(1, Math.round(item.price)),
    qty: Math.max(1, Math.round(item.qty)),
    subtotal: Math.max(1, Math.round(item.price * item.qty)),
    imageUrl: item.imageUrl.slice(0, MAX_LENGTHS.imageData),
  }));

  const totalAmount = safeItems.reduce((acc, item) => acc + item.subtotal, 0);
  const dynamicQrisPayload = usaha.qrisPayload
    ? buildDynamicQris(usaha.qrisPayload, totalAmount)
    : '';

  const orderRef = doc(collection(db, 'orders'));
  const orderCode = generateOrderCode();

  const orderDoc = {
    orderCode,
    usahaId: usaha.id,
    usahaName: clampStr(usaha.name, MAX_LENGTHS.usahaName),
    usahaOwnerUid: usaha.ownerUid,
    buyerUid: buyer.uid,
    buyerName: clampStr(buyer.name, MAX_LENGTHS.name),
    buyerRole: buyer.role,
    items: safeItems,
    totalAmount,
    notes: clampStr(notes, MAX_LENGTHS.notes),
    paymentMethod: 'qris' as const,
    dynamicQrisPayload: clampStr(dynamicQrisPayload, MAX_LENGTHS.qrisPayload),
    status: 'menunggu_pembayaran' as const,
    buyerPaidAt: '',
    confirmedAt: '',
    confirmedByUid: '',
    rejectionReason: '',
    paidAmount: 0,
    paidItemIndices: [] as number[],
    pendingPaymentAmount: 0,
    pendingItemIndices: [] as number[],
    payLater: isPayLater,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(orderRef, orderDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `orders/${orderRef.id}`);
  }

  // Send real-time notification to Usaha Owner
  if (usaha.ownerUid) {
    const notifRef = doc(collection(db, 'notifications'));
    try {
      await setDoc(notifRef, {
        recipientUid: usaha.ownerUid,
        usahaId: usaha.id,
        orderId: orderRef.id,
        orderCode,
        type: 'new_order',
        title: isPayLater
          ? `Pesanan Baru (Bayar Nanti) · ${orderCode}`
          : `Pesanan Baru · ${orderCode}`,
        message: clampStr(
          isPayLater
            ? `${buyer.name} memesan ${safeItems.length} item (${formatRupiah(totalAmount)}) di ${usaha.name} — Belum Dibayar (Bayar Nanti).`
            : `${buyer.name} memesan ${safeItems.length} item (${formatRupiah(totalAmount)}) di ${usaha.name}.`,
          MAX_LENGTHS.notes
        ),
        amount: totalAmount,
        senderUid: buyer.uid,
        senderName: clampStr(buyer.name, MAX_LENGTHS.name),
        isRead: false,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `notifications/${notifRef.id}`
      );
    }
  }

  // If buyer chose "Pesan & Bayar Nanti", record unpaid reminder in buyer's Notifications
  if (isPayLater) {
    const buyerNotifRef = doc(collection(db, 'notifications'));
    try {
      await setDoc(buyerNotifRef, {
        recipientUid: buyer.uid,
        usahaId: usaha.id,
        orderId: orderRef.id,
        orderCode,
        type: 'order_unpaid',
        title: `Pesanan Belum Dibayar · ${orderCode}`,
        message: clampStr(
          `Pesanan di ${usaha.name} sebesar ${formatRupiah(totalAmount)} belum dibayar. Pilih Bayar Semua atau Bayar Sebagian.`,
          MAX_LENGTHS.notes
        ),
        amount: totalAmount,
        senderUid: buyer.uid,
        senderName: clampStr(buyer.name, MAX_LENGTHS.name),
        isRead: false,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `notifications/${buyerNotifRef.id}`
      );
    }
  }

  return {
    id: orderRef.id,
    ...orderDoc,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function createOrderByOwnerForBuyer(
  owner: UserProfile,
  usaha: Usaha,
  buyer: { uid: string; name: string; role: UserRole },
  items: OrderItem[],
  notes: string,
  options?: { markAsPaid?: boolean }
): Promise<Order> {
  if (owner.role !== 'super_admin' && usaha.ownerUid !== owner.uid) {
    throw new Error('Anda hanya dapat mencatat belanjaan untuk usaha Anda sendiri.');
  }
  if (!buyer.uid || buyer.uid === usaha.ownerUid || buyer.uid === owner.uid) {
    throw new Error(
      'Pemilik usaha tidak dapat menambahkan barang belanjaan untuk usahanya sendiri.'
    );
  }

  const safeItems = items
    .filter((it) => it.qty > 0 && it.price > 0)
    .slice(0, 30)
    .map((item) => ({
      productId: item.productId,
      name: clampStr(item.name, MAX_LENGTHS.usahaName),
      price: Math.max(1, Math.round(item.price)),
      qty: Math.max(1, Math.round(item.qty)),
      subtotal: Math.max(1, Math.round(item.price * item.qty)),
      imageUrl: item.imageUrl.slice(0, MAX_LENGTHS.imageData),
    }));

  if (safeItems.length === 0) {
    throw new Error('Pilih minimal 1 produk dan jumlah yang valid.');
  }

  const markAsPaid = Boolean(options?.markAsPaid);
  const nowIso = new Date().toISOString();
  const totalAmount = safeItems.reduce((acc, item) => acc + item.subtotal, 0);
  const dynamicQrisPayload = usaha.qrisPayload
    ? buildDynamicQris(usaha.qrisPayload, totalAmount)
    : '';

  const orderRef = doc(collection(db, 'orders'));
  const orderCode = generateOrderCode();

  const orderDoc = {
    orderCode,
    usahaId: usaha.id,
    usahaName: clampStr(usaha.name, MAX_LENGTHS.usahaName),
    usahaOwnerUid: usaha.ownerUid,
    buyerUid: buyer.uid,
    buyerName: clampStr(buyer.name, MAX_LENGTHS.name),
    buyerRole: buyer.role,
    items: safeItems,
    totalAmount,
    notes: clampStr(notes, MAX_LENGTHS.notes),
    paymentMethod: 'qris' as const,
    dynamicQrisPayload: clampStr(dynamicQrisPayload, MAX_LENGTHS.qrisPayload),
    status: markAsPaid ? ('sudah_bayar' as const) : ('menunggu_pembayaran' as const),
    buyerPaidAt: '',
    confirmedAt: markAsPaid ? nowIso : '',
    confirmedByUid: markAsPaid ? owner.uid : '',
    rejectionReason: '',
    paidAmount: markAsPaid ? totalAmount : 0,
    paidItemIndices: markAsPaid ? safeItems.map((_, idx) => idx) : ([] as number[]),
    pendingPaymentAmount: 0,
    pendingItemIndices: [] as number[],
    payLater: !markAsPaid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(orderRef, orderDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `orders/${orderRef.id}`);
  }

  if (!markAsPaid && buyer.uid) {
    const itemSummary = safeItems.map((i) => `${i.name} (${i.qty}x)`).join(', ');
    const buyerNotifRef = doc(collection(db, 'notifications'));
    try {
      await setDoc(buyerNotifRef, {
        recipientUid: buyer.uid,
        usahaId: usaha.id,
        orderId: orderRef.id,
        orderCode,
        type: 'order_unpaid',
        title: `Belanjaan Baru · ${orderCode}`,
        message: clampStr(
          `${usaha.name} menambahkan belanjaan ${itemSummary} total ${formatRupiah(totalAmount)} (Belum Dibayar).`,
          MAX_LENGTHS.notes
        ),
        amount: totalAmount,
        senderUid: owner.uid,
        senderName: clampStr(owner.name, MAX_LENGTHS.name),
        isRead: false,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `notifications/${buyerNotifRef.id}`
      );
    }
  }

  return {
    id: orderRef.id,
    ...orderDoc,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function addItemsToOrderByOwner(
  order: Order,
  owner: UserProfile,
  usaha: Usaha,
  addedItems: OrderItem[],
  noteAppend = ''
): Promise<{ nextTotalAmount: number; addedSubtotal: number }> {
  if (
    owner.role !== 'super_admin' &&
    (usaha.ownerUid !== owner.uid || order.usahaOwnerUid !== owner.uid)
  ) {
    throw new Error('Anda hanya dapat menambahkan pesanan pada usaha Anda sendiri.');
  }
  if (!order.buyerUid || order.buyerUid === owner.uid || order.buyerUid === usaha.ownerUid) {
    throw new Error(
      'Pemilik usaha tidak dapat menambahkan barang belanjaan untuk usahanya sendiri.'
    );
  }
  if (order.status !== 'menunggu_pembayaran' && order.status !== 'ditolak') {
    throw new Error(
      'Item hanya dapat ditambahkan pada pesanan yang berstatus Belum Bayar.'
    );
  }

  const cleanAdded = addedItems
    .filter((it) => it.qty > 0 && it.price > 0)
    .map((item) => ({
      productId: item.productId,
      name: clampStr(item.name, MAX_LENGTHS.usahaName),
      price: Math.max(1, Math.round(item.price)),
      qty: Math.max(1, Math.round(item.qty)),
      subtotal: Math.max(1, Math.round(item.price * item.qty)),
      imageUrl: (item.imageUrl || '').slice(0, MAX_LENGTHS.imageData),
    }));

  if (cleanAdded.length === 0) {
    throw new Error('Pilih minimal 1 produk dan jumlah yang valid.');
  }

  const paidSet = new Set(getOrderPaidItemIndices(order));
  const nextItems: OrderItem[] = order.items.map((it) => ({ ...it }));

  for (const addItem of cleanAdded) {
    const matchIdx = nextItems.findIndex(
      (existing, idx) =>
        !paidSet.has(idx) &&
        existing.productId === addItem.productId &&
        existing.price === addItem.price
    );
    if (matchIdx >= 0) {
      const target = nextItems[matchIdx];
      const nextQty = target.qty + addItem.qty;
      nextItems[matchIdx] = {
        ...target,
        qty: nextQty,
        subtotal: Math.max(1, Math.round(target.price * nextQty)),
      };
    } else if (nextItems.length < 30) {
      nextItems.push(addItem);
    } else {
      throw new Error('Maksimal 30 jenis item dalam satu kode pesanan.');
    }
  }

  const nextTotalAmount = nextItems.reduce((sum, item) => sum + item.subtotal, 0);
  const addedSubtotal = Math.max(0, nextTotalAmount - order.totalAmount);
  if (addedSubtotal <= 0) {
    throw new Error('Total pesanan harus bertambah.');
  }

  const remainingAfter = Math.max(1, nextTotalAmount - (order.paidAmount || 0));
  const dynamicQrisPayload = usaha.qrisPayload
    ? clampStr(
        buildDynamicQris(usaha.qrisPayload, remainingAfter),
        MAX_LENGTHS.qrisPayload
      )
    : order.dynamicQrisPayload;

  const cleanAppend = noteAppend.trim();
  const nextNotes = cleanAppend
    ? clampStr(
        order.notes ? `${order.notes}; ${cleanAppend}` : cleanAppend,
        MAX_LENGTHS.notes
      )
    : order.notes;

  try {
    await updateDoc(doc(db, 'orders', order.id), {
      items: nextItems,
      totalAmount: nextTotalAmount,
      dynamicQrisPayload,
      notes: nextNotes,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
  }

  if (order.buyerUid) {
    const addedSummary = cleanAdded.map((i) => `${i.name} (${i.qty}x)`).join(', ');
    const buyerNotifRef = doc(collection(db, 'notifications'));
    try {
      await setDoc(buyerNotifRef, {
        recipientUid: order.buyerUid,
        usahaId: usaha.id,
        orderId: order.id,
        orderCode: order.orderCode,
        type: 'order_unpaid',
        title: `Pesanan Ditambahkan · ${order.orderCode}`,
        message: clampStr(
          `${usaha.name} menambahkan ${addedSummary} (+${formatRupiah(addedSubtotal)}) ke pesanan ${order.orderCode}. Sisa tagihan: ${formatRupiah(remainingAfter)}.`,
          MAX_LENGTHS.notes
        ),
        amount: remainingAfter,
        senderUid: owner.uid,
        senderName: clampStr(owner.name, MAX_LENGTHS.name),
        isRead: false,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `notifications/${buyerNotifRef.id}`
      );
    }
  }

  return { nextTotalAmount, addedSubtotal };
}

export async function submitOrderPayment(
  order: Order,
  buyer: UserProfile,
  customAmount?: number,
  selectedItemIndices?: number[]
): Promise<void> {
  const paidAtIso = new Date().toISOString();
  const remaining = getOrderRemainingAmount(order) || order.totalAmount;
  const paidSet = new Set(getOrderPaidItemIndices(order));
  const cleanIndices = Array.isArray(selectedItemIndices)
    ? Array.from(
        new Set(
          selectedItemIndices.filter(
            (idx) =>
              Number.isInteger(idx) &&
              idx >= 0 &&
              idx < order.items.length &&
              !paidSet.has(idx)
          )
        )
      ).sort((a, b) => a - b)
    : [];

  const payAmount =
    customAmount && customAmount > 0
      ? Math.min(remaining, Math.max(1, Math.round(customAmount)))
      : remaining;
  const isPartial = payAmount < remaining;

  try {
    await updateDoc(doc(db, 'orders', order.id), {
      status: 'menunggu_konfirmasi',
      buyerPaidAt: paidAtIso,
      pendingPaymentAmount: payAmount,
      pendingItemIndices: cleanIndices,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
  }

  if (order.usahaOwnerUid) {
    const notifRef = doc(collection(db, 'notifications'));
    const selectedLabel =
      cleanIndices.length > 0
        ? cleanIndices
            .map((idx) => {
              const it = order.items[idx];
              return it ? `${it.name} (${it.qty}x)` : '';
            })
            .filter(Boolean)
            .join(', ')
        : '';
    try {
      await setDoc(notifRef, {
        recipientUid: order.usahaOwnerUid,
        usahaId: order.usahaId,
        orderId: order.id,
        orderCode: order.orderCode,
        type: 'payment_submitted',
        title: isPartial
          ? `Pembayaran Sebagian · ${order.orderCode}`
          : `Pembayaran Masuk · ${order.orderCode}`,
        message: clampStr(
          selectedLabel
            ? `${buyer.name} melakukan pembayaran sebesar ${formatRupiah(payAmount)} untuk ${selectedLabel}.`
            : isPartial
              ? `${buyer.name} melakukan pembayaran sebesar ${formatRupiah(payAmount)} (sebagian dari ${formatRupiah(remaining)}).`
              : `${buyer.name} melakukan pembayaran sebesar ${formatRupiah(payAmount)}.`,
          MAX_LENGTHS.notes
        ),
        amount: payAmount,
        senderUid: buyer.uid,
        senderName: clampStr(buyer.name, MAX_LENGTHS.name),
        isRead: false,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `notifications/${notifRef.id}`
      );
    }
  }
}

export async function submitBatchOrderPayments(
  orders: Order[],
  buyer: UserProfile,
  selectedItemsByOrder?: Record<string, number[]>
): Promise<void> {
  const eligible = orders.filter(
    (o) =>
      o.buyerUid === buyer.uid &&
      (o.status === 'menunggu_pembayaran' || o.status === 'ditolak')
  );
  if (eligible.length === 0) return;

  const paidAtIso = new Date().toISOString();
  const orderPayDetails = new Map<
    string,
    { payAmount: number; cleanIndices: number[]; selectedItems: OrderItem[] }
  >();

  for (const order of eligible) {
    const remaining = getOrderRemainingAmount(order) || order.totalAmount;
    const paidSet = new Set(getOrderPaidItemIndices(order));
    const rawIndices = selectedItemsByOrder?.[order.id];
    const cleanIndices = Array.isArray(rawIndices)
      ? Array.from(
          new Set(
            rawIndices.filter(
              (idx) =>
                Number.isInteger(idx) &&
                idx >= 0 &&
                idx < order.items.length &&
                !paidSet.has(idx)
            )
          )
        ).sort((a, b) => a - b)
      : [];

    if (cleanIndices.length > 0) {
      const selectedItems = cleanIndices
        .map((idx) => order.items[idx])
        .filter((it): it is OrderItem => Boolean(it));
      const itemSubtotal = selectedItems.reduce((sum, it) => sum + it.subtotal, 0);
      const payAmount = Math.min(remaining, Math.max(1, Math.round(itemSubtotal)));
      orderPayDetails.set(order.id, { payAmount, cleanIndices, selectedItems });
    } else {
      const unpaidItems = getOrderUnpaidItems(order).map((u) => u.item);
      orderPayDetails.set(order.id, {
        payAmount: remaining,
        cleanIndices: [],
        selectedItems: unpaidItems,
      });
    }
  }

  const byUsaha = eligible.reduce<Record<string, Order[]>>((acc, o) => {
    if (!acc[o.usahaId]) acc[o.usahaId] = [];
    acc[o.usahaId].push(o);
    return acc;
  }, {});

  const chunkSize = 150;
  for (let i = 0; i < eligible.length; i += chunkSize) {
    const chunk = eligible.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const order of chunk) {
      const detail = orderPayDetails.get(order.id);
      const payAmount =
        detail?.payAmount ?? (getOrderRemainingAmount(order) || order.totalAmount);
      const cleanIndices = detail?.cleanIndices ?? [];
      batch.update(doc(db, 'orders', order.id), {
        status: 'menunggu_konfirmasi',
        buyerPaidAt: paidAtIso,
        pendingPaymentAmount: payAmount,
        pendingItemIndices: cleanIndices,
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'orders');
    }
  }

  for (const usahaOrders of Object.values(byUsaha)) {
    const first = usahaOrders[0];
    if (!first?.usahaOwnerUid) continue;
    const sumAmount = usahaOrders.reduce(
      (sum, o) => sum + (orderPayDetails.get(o.id)?.payAmount || 0),
      0
    );
    const allSelectedItems = usahaOrders.flatMap(
      (o) => orderPayDetails.get(o.id)?.selectedItems || []
    );
    const hasItemSelection = usahaOrders.some(
      (o) => (orderPayDetails.get(o.id)?.cleanIndices.length || 0) > 0
    );
    const aggSummary = aggregateOrderItems(allSelectedItems)
      .map((a) => `${a.name} (${a.qty}x)`)
      .join(', ');
    const codes = usahaOrders.map((o) => o.orderCode).join(', ');
    const notifRef = doc(collection(db, 'notifications'));
    try {
      await setDoc(notifRef, {
        recipientUid: first.usahaOwnerUid,
        usahaId: first.usahaId,
        orderId: first.id,
        orderCode: first.orderCode,
        type: 'payment_submitted',
        title:
          usahaOrders.length > 1
            ? `Pembayaran Masuk (${usahaOrders.length} Pesanan)`
            : `Pembayaran Masuk · ${first.orderCode}`,
        message: clampStr(
          hasItemSelection && aggSummary
            ? `${buyer.name} melakukan pembayaran sebesar ${formatRupiah(sumAmount)} (${aggSummary} · ${codes}).`
            : usahaOrders.length > 1
              ? `${buyer.name} melakukan pembayaran sebesar ${formatRupiah(sumAmount)} (${codes}).`
              : `${buyer.name} melakukan pembayaran sebesar ${formatRupiah(sumAmount)}.`,
          MAX_LENGTHS.notes
        ),
        amount: sumAmount,
        senderUid: buyer.uid,
        senderName: clampStr(buyer.name, MAX_LENGTHS.name),
        isRead: false,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `notifications/${notifRef.id}`
      );
    }
  }
}

function computeConfirmationResult(
  order: Order,
  approved: boolean,
  selectedItemIndices?: number[]
) {
  const prevPaid = order.paidAmount || 0;
  const remaining = Math.max(0, order.totalAmount - prevPaid);
  const prevPaidIndices = getOrderPaidItemIndices(order);
  const paidSet = new Set(prevPaidIndices);

  const cleanSelected =
    approved && Array.isArray(selectedItemIndices)
      ? Array.from(
          new Set(
            selectedItemIndices.filter(
              (idx) =>
                Number.isInteger(idx) &&
                idx >= 0 &&
                idx < order.items.length &&
                !paidSet.has(idx)
            )
          )
        ).sort((a, b) => a - b)
      : [];

  if (approved && cleanSelected.length > 0) {
    const itemsSubtotal = cleanSelected.reduce(
      (sum, idx) => sum + (order.items[idx]?.subtotal || 0),
      0
    );
    const submitted = Math.min(remaining || order.totalAmount, itemsSubtotal);
    const nextPaidItemIndices = Array.from(
      new Set([...prevPaidIndices, ...cleanSelected])
    ).sort((a, b) => a - b);
    const allItemsPaid = nextPaidItemIndices.length >= order.items.length;
    const nextPaidAmount = allItemsPaid
      ? order.totalAmount
      : Math.min(order.totalAmount, prevPaid + submitted);
    const isFullyPaid = allItemsPaid || nextPaidAmount >= order.totalAmount;

    return {
      submitted,
      nextPaidAmount,
      isFullyPaid,
      nextStatus: isFullyPaid ? ('sudah_bayar' as const) : ('menunggu_pembayaran' as const),
      nextPaidItemIndices: isFullyPaid
        ? order.items.map((_, idx) => idx)
        : nextPaidItemIndices,
    };
  }

  const submitted =
    order.pendingPaymentAmount && order.pendingPaymentAmount > 0
      ? Math.min(remaining || order.totalAmount, order.pendingPaymentAmount)
      : remaining || order.totalAmount;

  const nextPaidAmount = approved
    ? Math.min(order.totalAmount, prevPaid + submitted)
    : prevPaid;
  const isFullyPaid = approved && nextPaidAmount >= order.totalAmount;
  const nextStatus = !approved
    ? ('ditolak' as const)
    : isFullyPaid
      ? ('sudah_bayar' as const)
      : ('menunggu_pembayaran' as const);

  const pendingIndices = Array.isArray(order.pendingItemIndices)
    ? order.pendingItemIndices
    : [];
  const nextPaidItemIndices = !approved
    ? prevPaidIndices
    : isFullyPaid
      ? order.items.map((_, idx) => idx)
      : Array.from(new Set([...prevPaidIndices, ...pendingIndices]))
          .filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < order.items.length)
          .sort((a, b) => a - b);

  return {
    submitted,
    nextPaidAmount,
    isFullyPaid,
    nextStatus,
    nextPaidItemIndices,
  };
}

export async function confirmOrderPayment(
  order: Order,
  actor: UserProfile,
  approved: boolean,
  rejectionReason = '',
  selectedItemIndices?: number[]
): Promise<void> {
  const nowIso = new Date().toISOString();
  const {
    submitted,
    nextPaidAmount,
    isFullyPaid,
    nextStatus,
    nextPaidItemIndices,
  } = computeConfirmationResult(order, approved, selectedItemIndices);

  try {
    await updateDoc(doc(db, 'orders', order.id), {
      status: nextStatus,
      paidAmount: nextPaidAmount,
      paidItemIndices: nextPaidItemIndices,
      pendingPaymentAmount: 0,
      pendingItemIndices: [],
      confirmedAt: nowIso,
      confirmedByUid: actor.uid,
      rejectionReason: approved
        ? ''
        : clampStr(
            rejectionReason || 'Dana belum masuk ke mutasi usaha.',
            MAX_LENGTHS.rejectionReason
          ),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
  }

  if (order.buyerUid && approved && !isFullyPaid) {
    const notifRef = doc(collection(db, 'notifications'));
    const nextRemaining = Math.max(0, order.totalAmount - nextPaidAmount);
    try {
      await setDoc(notifRef, {
        recipientUid: order.buyerUid,
        usahaId: order.usahaId,
        orderId: order.id,
        orderCode: order.orderCode,
        type: 'order_unpaid',
        title: `Sisa Hutang · ${order.orderCode}`,
        message: clampStr(
          `Pembayaran sebagian ${formatRupiah(submitted)} diterima. Sisa hutang ke ${order.usahaName}: ${formatRupiah(nextRemaining)}.`,
          MAX_LENGTHS.notes
        ),
        amount: nextRemaining,
        senderUid: actor.uid,
        senderName: clampStr(actor.name, MAX_LENGTHS.name),
        isRead: false,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `notifications/${notifRef.id}`
      );
    }
  }
}

export async function confirmBatchOrderPayments(
  selections: Array<{ order: Order; itemIndices?: number[] }>,
  actor: UserProfile
): Promise<{ count: number; totalConfirmed: number }> {
  const eligible = selections.filter(
    (s) =>
      s.order.status === 'menunggu_konfirmasi' &&
      (actor.role === 'super_admin' || s.order.usahaOwnerUid === actor.uid)
  );
  if (eligible.length === 0) return { count: 0, totalConfirmed: 0 };

  const nowIso = new Date().toISOString();
  let totalConfirmed = 0;

  const chunkSize = 150;
  for (let i = 0; i < eligible.length; i += chunkSize) {
    const chunk = eligible.slice(i, i + chunkSize);
    const batch = writeBatch(db);

    for (const { order, itemIndices } of chunk) {
      const {
        submitted,
        nextPaidAmount,
        isFullyPaid,
        nextStatus,
        nextPaidItemIndices,
      } = computeConfirmationResult(order, true, itemIndices);
      totalConfirmed += submitted;

      batch.update(doc(db, 'orders', order.id), {
        status: nextStatus,
        paidAmount: nextPaidAmount,
        paidItemIndices: nextPaidItemIndices,
        pendingPaymentAmount: 0,
        pendingItemIndices: [],
        confirmedAt: nowIso,
        confirmedByUid: actor.uid,
        rejectionReason: '',
        updatedAt: serverTimestamp(),
      });

      if (order.buyerUid && !isFullyPaid) {
        const nextRemaining = Math.max(0, order.totalAmount - nextPaidAmount);
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(notifRef, {
          recipientUid: order.buyerUid,
          usahaId: order.usahaId,
          orderId: order.id,
          orderCode: order.orderCode,
          type: 'order_unpaid',
          title: `Sisa Hutang · ${order.orderCode}`,
          message: clampStr(
            `Pembayaran sebagian ${formatRupiah(submitted)} diterima. Sisa hutang ke ${order.usahaName}: ${formatRupiah(nextRemaining)}.`,
            MAX_LENGTHS.notes
          ),
          amount: nextRemaining,
          senderUid: actor.uid,
          senderName: clampStr(actor.name, MAX_LENGTHS.name),
          isRead: false,
          createdAt: serverTimestamp(),
        });
      }
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'orders');
    }
  }

  return { count: eligible.length, totalConfirmed };
}

export async function updateOrderHistoryStatusByOwner(
  order: Order,
  actor: UserProfile,
  nextStatus: 'sudah_bayar' | 'ditolak' | 'menunggu_pembayaran',
  note = ''
): Promise<void> {
  const nowIso = new Date().toISOString();
  const cleanReason =
    nextStatus === 'sudah_bayar'
      ? ''
      : nextStatus === 'ditolak'
        ? clampStr(
            note.trim() || 'Status diubah pemilik usaha menjadi belum bayar.',
            MAX_LENGTHS.rejectionReason
          )
        : clampStr(note.trim(), MAX_LENGTHS.rejectionReason);

  try {
    await updateDoc(doc(db, 'orders', order.id), {
      status: nextStatus,
      paidAmount: nextStatus === 'sudah_bayar' ? order.totalAmount : 0,
      paidItemIndices:
        nextStatus === 'sudah_bayar' ? order.items.map((_, idx) => idx) : [],
      pendingPaymentAmount: 0,
      pendingItemIndices: [],
      confirmedAt: nowIso,
      confirmedByUid: actor.uid,
      rejectionReason: cleanReason,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
  }
}

export async function deleteOrderHistoryByOwner(orderId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'orders', orderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `orders/${orderId}`);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      isRead: true,
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `notifications/${notificationId}`
    );
  }
}

export async function seedSampleUsaha(admin: UserProfile): Promise<string> {
  const usahaRef = doc(collection(db, 'usahas'));
  const sampleQris = createSampleStaticQris('USAHA BU SARI');

  try {
    await setDoc(usahaRef, {
      name: 'Usaha Bu Sari Nusantara',
      description:
        'Masakan rumahan hangat, kopi susu gula aren, dan kebutuhan harian warga.',
      address: 'Jl. Kebon Kacang Raya No. 14, Tanah Abang',
      ownerUid: admin.uid,
      ownerName: clampStr(admin.name, MAX_LENGTHS.name),
      inviteId: '',
      qrisImage: '',
      qrisPayload: sampleQris,
      qrisMerchantName: 'USAHA BU SARI',
      qrisNmid: 'ID1026540724691',
      isOpen: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `usahas/${usahaRef.id}`);
  }

  const sampleProducts = [
    {
      name: 'Nasi Goreng Kampung Spesial',
      description:
        'Nasi goreng bumbu terasi kampung dengan telur mata sapi, kerupuk renyah, dan sambal terasi.',
      category: 'Makanan Berat',
      price: 22000,
      stock: 25,
      imageUrl: '/src/assets/images/prod_nasi_goreng_1796009285191.jpg',
    },
    {
      name: 'Es Kopi Susu Gula Aren',
      description:
        'Espresso robusta Nusantara dengan susu segar dan sirup gula aren organik.',
      category: 'Minuman',
      price: 15000,
      stock: 40,
      imageUrl: '/src/assets/images/prod_es_kopi_susu_1796009284790.jpg',
    },
    {
      name: 'Bakmi Ayam Jamur Komplit',
      description:
        'Mie kenyal racikan sendiri dengan topping ayam kecap jamur dan sawi hijau segar.',
      category: 'Makanan Berat',
      price: 24000,
      stock: 18,
      imageUrl: '/src/assets/images/prod_bakmi_ayam_1796009285677.jpg',
    },
    {
      name: 'Paket Sembako Hemat Harian',
      description:
        'Beras Cianjur 1kg, minyak goreng kelapa sawit 500ml, teh melati, dan kopi bubuk.',
      category: 'Sembako',
      price: 58000,
      stock: 15,
      imageUrl: '/src/assets/images/prod_paket_sembako_1796009285885.jpg',
    },
  ];

  for (const item of sampleProducts) {
    const prodRef = doc(collection(db, 'products'));
    try {
      await setDoc(prodRef, {
        usahaId: usahaRef.id,
        usahaName: 'Usaha Bu Sari Nusantara',
        ownerUid: admin.uid,
        name: item.name,
        description: item.description,
        category: item.category,
        price: item.price,
        stock: item.stock,
        imageUrl: item.imageUrl,
        isAvailable: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `products/${prodRef.id}`);
    }
  }

  return usahaRef.id;
}
