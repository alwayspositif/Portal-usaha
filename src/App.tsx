import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { AlertTriangle, Bell, BellRing, Clock, LogOut, QrCode, ShoppingBag, Store, UserPlus, UserX, Volume2, X } from 'lucide-react';
import { auth, googleProvider } from './firebase';
import type {
  AccountInvite,
  AuthSessionState,
  BuyerDirectoryEntry,
  CartItem,
  Order,
  Product,
  RegistrationRequest,
  UserProfile,
  Usaha,
} from './types';
import {
  getOrderRemainingAmount,
  getOrderUnpaidQtyTotal,
  markNotificationRead,
  subscribeAllUsers,
  subscribeBuyerOrders,
  subscribeInvites,
  subscribeMyRegistrationStatus,
  subscribeNotifications,
  subscribeOwnerOrders,
  subscribeProducts,
  subscribeRegistrationRequests,
  subscribeUsahas,
  subscribeUserDirectory,
  syncAllUsersToDirectory,
  syncAuthenticatedUser,
} from './services/firestoreService';
import {
  formatRupiah,
  initNotificationAudioUnlock,
  playNotificationChime,
  playPaymentVoiceAlert,
  showSystemNotification,
  unlockNotificationAudioNow,
} from './utils/format';
import { getRoleLabel } from './components/StatusText';
import { CatalogView } from './components/CatalogView';
import { CartDrawer } from './components/CartDrawer';
import { OrderHistoryView } from './components/OrderHistoryView';
import { QrisPaymentModal } from './components/QrisPaymentModal';
import { UsahaDashboardView } from './components/UsahaDashboardView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { RegisterMemberView } from './components/RegisterMemberView';
import { RegistrationModal } from './components/RegistrationModal';
import {
  OfflineIndicator,
  PWAInstallButton,
} from './components/PWAInstallButton';

type ActiveTab = 'katalog' | 'history' | 'usaha' | 'daftar_member' | 'admin';

function mapFirebaseAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/unauthorized-domain')) {
    const host =
      typeof window !== 'undefined' ? window.location.hostname : 'domain ini';
    return `Domain "${host}" belum terdaftar di Firebase Authentication. Tambahkan "${host}" di Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (
    raw.includes('auth/popup-closed-by-user') ||
    raw.includes('auth/cancelled-popup-request')
  ) {
    return 'Jendela masuk Google ditutup sebelum selesai. Silakan coba masuk lagi, atau klik tombol pendaftaran jika Anda belum terdaftar.';
  }
  if (raw.includes('auth/popup-blocked')) {
    return 'Pop-up Google diblokir oleh browser. Mohon izinkan pop-up untuk situs ini lalu coba lagi.';
  }
  return raw || 'Gagal masuk dengan akun Google.';
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [sessionState, setSessionState] = useState<AuthSessionState | null>(null);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('katalog');

  // Firestore real-time state
  const [usahas, setUsahas] = useState<Usaha[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [buyerOrders, setBuyerOrders] = useState<Order[]>([]);
  const [ownerOrders, setOwnerOrders] = useState<Order[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [userDirectory, setUserDirectory] = useState<BuyerDirectoryEntry[]>([]);
  const [invites, setInvites] = useState<AccountInvite[]>([]);
  const [registrationRequests, setRegistrationRequests] = useState<
    RegistrationRequest[]
  >([]);

  // Cart & Modals
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [registrationModalOpen, setRegistrationModalOpen] = useState(false);
  const [registrationMode, setRegistrationMode] = useState<'member' | 'usaha'>(
    'member'
  );
  const [activePaymentOrderIds, setActivePaymentOrderIds] = useState<string[]>(
    []
  );
  const [activePaymentItemIndicesMap, setActivePaymentItemIndicesMap] =
    useState<Record<string, number[]> | undefined>(undefined);
  const [liveToast, setLiveToast] = useState<{
    id: string;
    title: string;
    message: string;
    amount?: number;
    targetTab: ActiveTab;
    notifId?: string;
  } | null>(null);
  const [paymentPopup, setPaymentPopup] = useState<{
    id: string;
    buyerName: string;
    amount: number;
    orderCode: string;
    message: string;
    notifId?: string;
  } | null>(null);
  const [notifPermission, setNotifPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );

  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const initialNotifLoadedRef = useRef(false);
  const seenRegReqIdsRef = useRef<Set<string>>(new Set());
  const initialRegLoadedRef = useRef(false);

  useEffect(() => {
    return initNotificationAudioUnlock();
  }, []);

  const currentUser: UserProfile | null =
    sessionState?.status === 'approved' ? sessionState.profile : null;
  const isSuperAdmin = currentUser?.role === 'super_admin';

  const applySessionState = useCallback((nextSession: AuthSessionState | null) => {
    setSessionState(nextSession);
    if (nextSession?.status === 'approved') {
      if (nextSession.profile.role === 'super_admin') {
        setActiveTab('admin');
      } else {
        setActiveTab((prev) => {
          if (prev === 'admin') return 'katalog';
          if (
            nextSession.profile.role !== 'pemilik_usaha' &&
            (prev === 'usaha' || prev === 'daftar_member')
          ) {
            return 'katalog';
          }
          return prev;
        });
      }
    }
  }, []);

  const refreshAuthSession = useCallback(async () => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser) {
      applySessionState(null);
      return;
    }
    try {
      const nextSession = await syncAuthenticatedUser(firebaseUser);
      applySessionState(nextSession);
      setAuthError('');
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Gagal memuat profil pengguna.'
      );
    }
  }, [applySessionState]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        applySessionState(null);
        setAuthReady(true);
        seenNotifIdsRef.current.clear();
        initialNotifLoadedRef.current = false;
        seenRegReqIdsRef.current.clear();
        initialRegLoadedRef.current = false;
        return;
      }

      try {
        const nextSession = await syncAuthenticatedUser(firebaseUser);
        applySessionState(nextSession);
        setAuthError('');
      } catch (err) {
        setAuthError(
          err instanceof Error ? err.message : 'Gagal memuat profil pengguna.'
        );
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, [applySessionState]);

  // Live listener when logged-in user is waiting for Super Admin approval or unregistered
  useEffect(() => {
    if (
      !authReady ||
      !sessionState ||
      sessionState.status === 'approved' ||
      !sessionState.email
    ) {
      return;
    }

    return subscribeMyRegistrationStatus(sessionState.email, () => {
      refreshAuthSession();
    });
  }, [authReady, sessionState, refreshAuthSession]);

  // Firestore real-time subscriptions (only when approved!)
  useEffect(() => {
    if (!authReady || !currentUser) return;

    const unsubs: Array<() => void> = [];

    if (currentUser.role === 'super_admin') {
      unsubs.push(
        subscribeAllUsers((users) => {
          setAllUsers(users);
          syncAllUsersToDirectory(users);
        })
      );
      unsubs.push(subscribeInvites(currentUser, setInvites));
      unsubs.push(
        subscribeRegistrationRequests((reqs) => {
          setRegistrationRequests(reqs);
          if (!initialRegLoadedRef.current) {
            for (const r of reqs) seenRegReqIdsRef.current.add(r.id);
            initialRegLoadedRef.current = true;
          } else {
            const newestPending = reqs.find(
              (r) => r.status === 'pending' && !seenRegReqIdsRef.current.has(r.id)
            );
            for (const r of reqs) seenRegReqIdsRef.current.add(r.id);
            if (newestPending) {
              setLiveToast({
                id: `reg-${newestPending.id}`,
                title:
                  newestPending.role === 'member'
                    ? 'Pendaftaran Member Baru'
                    : 'Pendaftaran Pemilik Usaha Baru',
                message: `${newestPending.name} (${newestPending.email}) mengajukan pendaftaran sebagai ${getRoleLabel(newestPending.role)}.`,
                targetTab: 'admin',
              });
              playNotificationChime();
            }
          }
        })
      );
    }

    // All approved roles (Super Admin, Pemilik Usaha, Member) can browse & shop
    unsubs.push(subscribeUsahas(setUsahas));
    unsubs.push(subscribeProducts(setProducts));
    unsubs.push(subscribeBuyerOrders(currentUser.uid, setBuyerOrders));
    unsubs.push(
      subscribeNotifications(currentUser.uid, (items) => {
        const relevantItems = items.filter(
          (n) =>
            n.type !== 'payment_confirmed' &&
            n.type !== 'payment_rejected'
        );
        if (!initialNotifLoadedRef.current) {
          for (const n of relevantItems) seenNotifIdsRef.current.add(n.id);
          initialNotifLoadedRef.current = true;
        } else {
          const newestUnread = relevantItems.find(
            (n) => !n.isRead && !seenNotifIdsRef.current.has(n.id)
          );
          for (const n of relevantItems) seenNotifIdsRef.current.add(n.id);
          if (newestUnread) {
            if (newestUnread.type === 'payment_submitted') {
              const buyerName = newestUnread.senderName || 'Pembeli';
              const paidAmount = newestUnread.amount || 0;
              setPaymentPopup({
                id: newestUnread.id,
                buyerName,
                amount: paidAmount,
                orderCode: newestUnread.orderCode || '',
                message: newestUnread.message,
                notifId: newestUnread.id,
              });
              playPaymentVoiceAlert(buyerName, paidAmount);
              showSystemNotification(
                'Pembayaran Masuk!',
                `${buyerName} melakukan pembayaran sebesar ${formatRupiah(paidAmount)}`
              );
            } else {
              const targetTab: ActiveTab =
                newestUnread.type === 'new_order' ? 'usaha' : 'history';
              setLiveToast({
                id: newestUnread.id,
                title: newestUnread.title,
                message: newestUnread.message,
                amount: newestUnread.amount,
                targetTab,
                notifId: newestUnread.id,
              });
              playNotificationChime();
              showSystemNotification(newestUnread.title, newestUnread.message);
            }
          }
        }
      })
    );

    if (currentUser.role === 'pemilik_usaha') {
      unsubs.push(subscribeOwnerOrders(currentUser.uid, setOwnerOrders));
      unsubs.push(subscribeUserDirectory(setUserDirectory));
    }

    return () => {
      for (const u of unsubs) u();
    };
  }, [authReady, currentUser]);

  const handleLogin = async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
    setCart([]);
    setUserDirectory([]);
    setPaymentPopup(null);
    setLiveToast(null);
    setSessionState(null);
    setAuthError('');
    setActiveTab('katalog');
  };

  const handleEnableNotificationsAndSound = async () => {
    unlockNotificationAudioNow();
    playNotificationChime();
    if (typeof window !== 'undefined' && 'Notification' in window) {
      try {
        const res = await Notification.requestPermission();
        setNotifPermission(res);
      } catch {
        // Ignore browser permission errors
      }
    }
  };

  const openRegistrationModal = (mode: 'member' | 'usaha') => {
    setAuthError('');
    setRegistrationMode(mode);
    setRegistrationModalOpen(true);
  };

  const handleAddToCart = (product: Product) => {
    const usahaObj = usahas.find((w) => w.id === product.usahaId);
    if (
      currentUser &&
      currentUser.role === 'pemilik_usaha' &&
      (product.ownerUid === currentUser.uid ||
        usahaObj?.ownerUid === currentUser.uid)
    ) {
      return;
    }
    setCart((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        return prev.map((i) =>
          i.product.id === product.id ? { ...i, qty: i.qty + 1 } : i
        );
      }
      return [...prev, { product, qty: 1 }];
    });
  };

  const handleUpdateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.product.id !== productId) return item;
          const nextQty = item.qty + delta;
          if (nextQty <= 0) return null;
          return { ...item, qty: nextQty };
        })
        .filter((x): x is CartItem => x !== null)
    );
  };

  const handleRemoveCartItem = (productId: string) => {
    setCart((prev) => prev.filter((i) => i.product.id !== productId));
  };

  const handleClearUsahaCart = (usahaId: string) => {
    setCart((prev) => prev.filter((i) => i.product.usahaId !== usahaId));
  };

  const totalCartCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.qty, 0),
    [cart]
  );

  const myUnpaidOrders = useMemo(
    () =>
      buyerOrders.filter(
        (o) => o.status === 'menunggu_pembayaran' || o.status === 'ditolak'
      ),
    [buyerOrders]
  );

  const myDebtSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        usahaId: string;
        usahaName: string;
        ownerName: string;
        totalDebt: number;
        unpaidQty: number;
      }
    >();
    let total = 0;
    let totalQty = 0;
    for (const o of myUnpaidOrders) {
      const rem = getOrderRemainingAmount(o) || o.totalAmount;
      const qty = getOrderUnpaidQtyTotal(o);
      total += rem;
      totalQty += qty;
      const usaha = usahas.find((u) => u.id === o.usahaId);
      const ownerName = usaha?.ownerName || 'Pemilik Usaha';
      const cur = map.get(o.usahaId);
      if (cur) {
        cur.totalDebt += rem;
        cur.unpaidQty += qty;
      } else {
        map.set(o.usahaId, {
          usahaId: o.usahaId,
          usahaName: o.usahaName,
          ownerName,
          totalDebt: rem,
          unpaidQty: qty,
        });
      }
    }
    return { total, totalQty, groups: Array.from(map.values()) };
  }, [myUnpaidOrders, usahas]);

  const pendingRegistrationCount = useMemo(
    () => registrationRequests.filter((r) => r.status === 'pending').length,
    [registrationRequests]
  );

  const activePaymentOrders = useMemo(() => {
    if (activePaymentOrderIds.length === 0) return [];
    const all = [...buyerOrders, ...ownerOrders];
    const map = new Map<string, Order>();
    for (const o of all) {
      if (!map.has(o.id)) map.set(o.id, o);
    }
    return activePaymentOrderIds
      .map((id) => map.get(id))
      .filter((o): o is Order => Boolean(o));
  }, [activePaymentOrderIds, buyerOrders, ownerOrders]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F7F4] text-[#14171A]">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-xs border-b border-[#E5E2DC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <button
            type="button"
            onClick={() => setActiveTab(isSuperAdmin ? 'admin' : 'katalog')}
            className="text-lg font-bold tracking-tight text-[#14171A] whitespace-nowrap shrink-0 cursor-pointer"
          >
            UsahaNiaga
          </button>

          {currentUser ? (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#4B5563]">
              <button
                type="button"
                onClick={() => setActiveTab('katalog')}
                className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                  activeTab === 'katalog'
                    ? 'text-[#0F766E] border-b-2 border-[#0F766E] font-semibold'
                    : 'hover:text-[#14171A]'
                }`}
              >
                Katalog
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                  activeTab === 'history'
                    ? 'text-[#0F766E] border-b-2 border-[#0F766E] font-semibold'
                    : 'hover:text-[#14171A]'
                }`}
              >
                History Belanja
              </button>
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => setActiveTab('admin')}
                  className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                    activeTab === 'admin'
                      ? 'text-[#0F766E] border-b-2 border-[#0F766E] font-semibold'
                      : 'hover:text-[#14171A]'
                  }`}
                >
                  Pusat Admin
                  {pendingRegistrationCount > 0
                    ? ` (${pendingRegistrationCount})`
                    : ''}
                </button>
              )}
              {currentUser.role === 'pemilik_usaha' && (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveTab('usaha')}
                    className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                      activeTab === 'usaha'
                        ? 'text-[#0F766E] border-b-2 border-[#0F766E] font-semibold'
                        : 'hover:text-[#14171A]'
                    }`}
                  >
                    Kelola Usaha
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('daftar_member')}
                    className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                      activeTab === 'daftar_member'
                        ? 'text-[#0F766E] border-b-2 border-[#0F766E] font-semibold'
                        : 'hover:text-[#14171A]'
                    }`}
                  >
                    Daftar Member
                  </button>
                </>
              )}
            </nav>
          ) : (
            <div className="hidden md:block" />
          )}

          <div className="shrink-0 flex items-center gap-2 sm:gap-3">
            <PWAInstallButton />
            {currentUser ? (
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>
                  Keranjang{totalCartCount > 0 ? ` (${totalCartCount})` : ''}
                </span>
              </button>
            ) : sessionState ? (
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#4B5563] bg-[#F3F1EC] rounded-lg hover:text-[#DC2626] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Keluar</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openRegistrationModal('member')}
                  className="px-3 py-2 text-xs font-semibold text-[#0F766E] bg-[#0F766E]/10 rounded-lg hover:bg-[#0F766E]/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Daftar
                </button>
                <button
                  type="button"
                  onClick={handleLogin}
                  disabled={signingIn || !authReady}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {signingIn ? 'Menghubungkan...' : 'Masuk Google'}
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Workspace Sub-Bar */}
      {currentUser && (
        <div className="sticky top-16 z-30 border-b border-[#E5E2DC] bg-[#EDEAE4]/95 backdrop-blur-xs">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#4B5563] min-w-0">
              <span className="font-semibold text-[#14171A] truncate">
                {currentUser.name}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#0F766E]">
                {getRoleLabel(currentUser.role)}
              </span>
              <span className="hidden sm:inline" aria-hidden="true">
                ·
              </span>
              <span className="hidden sm:inline truncate">
                {currentUser.email}
              </span>
            </div>

            <div className="flex items-center gap-3">
              {/* Mobile Tab Switcher */}
              <div className="flex md:hidden items-center gap-1 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setActiveTab('katalog')}
                  className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap ${
                    activeTab === 'katalog'
                      ? 'bg-white font-semibold text-[#0F766E]'
                      : 'text-[#4B5563]'
                  }`}
                >
                  Katalog
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('history')}
                  className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap ${
                    activeTab === 'history'
                      ? 'bg-white font-semibold text-[#0F766E]'
                      : 'text-[#4B5563]'
                  }`}
                >
                  History
                </button>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('admin')}
                    className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap ${
                      activeTab === 'admin'
                        ? 'bg-white font-semibold text-[#0F766E]'
                        : 'text-[#4B5563]'
                    }`}
                  >
                    Admin{pendingRegistrationCount > 0 ? ` (${pendingRegistrationCount})` : ''}
                  </button>
                )}
                {currentUser.role === 'pemilik_usaha' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setActiveTab('usaha')}
                      className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap ${
                        activeTab === 'usaha'
                          ? 'bg-white font-semibold text-[#0F766E]'
                          : 'text-[#4B5563]'
                      }`}
                    >
                      Usaha
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('daftar_member')}
                      className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap ${
                        activeTab === 'daftar_member'
                          ? 'bg-white font-semibold text-[#0F766E]'
                          : 'text-[#4B5563]'
                      }`}
                    >
                      Daftar Member
                    </button>
                  </>
                )}
              </div>

              {currentUser.role === 'pemilik_usaha' && (
                <button
                  type="button"
                  onClick={handleEnableNotificationsAndSound}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer shrink-0 ${
                    notifPermission === 'granted'
                      ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                      : 'bg-white border-[#E5E2DC] text-[#0F766E] hover:bg-[#F0FDFA]'
                  }`}
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {notifPermission === 'granted'
                      ? 'Suara & Notif Aktif'
                      : 'Aktifkan Suara & Notif'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4B5563] hover:text-[#DC2626] transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Keluar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
        {authError && (
          <div className="mb-6 p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-xl flex items-start justify-between gap-3 text-sm text-[#991B1B]">
            <span>{authError}</span>
            <button
              type="button"
              onClick={() => setAuthError('')}
              aria-label="Tutup pesan error"
              className="text-[#991B1B] hover:opacity-75 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {!authReady ? (
          <div className="py-24 text-center text-sm text-[#6B7280]">
            Memuat sesi aplikasi usaha...
          </div>
        ) : !sessionState ? (
          <div className="py-4">
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-6 bg-white border border-[#E5E2DC] rounded-2xl p-8 sm:p-10 flex flex-col justify-between gap-8">
                <div className="space-y-4">
                  <p className="text-xs font-semibold text-[#0F766E] tracking-wide">
                    UsahaNiaga
                  </p>
                  <h1 className="text-3xl sm:text-4xl font-bold text-[#14171A] leading-tight [text-wrap:balance]">
                    Masuk atau Daftar Akun Usaha
                  </h1>
                  <p className="text-base text-[#4B5563] leading-relaxed">
                    Masuk dengan akun Google jika akun Anda sudah terdaftar dan disetujui. Jika belum terdaftar, pilih formulir pendaftaran di bawah.
                  </p>
                </div>

                <div className="space-y-3 pt-2">
                  <button
                    type="button"
                    onClick={handleLogin}
                    disabled={signingIn}
                    className="w-full px-6 py-3 text-sm font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {signingIn
                      ? 'Menghubungkan ke Google...'
                      : 'Masuk dengan Akun Google'}
                  </button>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => openRegistrationModal('member')}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0F766E] bg-[#0F766E]/10 rounded-lg hover:bg-[#0F766E]/15 transition-colors cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Daftar Menjadi Member</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openRegistrationModal('usaha')}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#14171A] bg-[#F3F1EC] rounded-lg hover:bg-[#E5E2DC] transition-colors cursor-pointer"
                    >
                      <Store className="w-4 h-4" />
                      <span>Daftar Pemilik Usaha</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6 rounded-2xl overflow-hidden border border-[#E5E2DC] min-h-[320px]">
                <img
                  src="/src/assets/images/hero_warung_modern_1796009284838.jpg"
                  alt="Etalase usaha dan kebutuhan harian"
                  className="w-full h-full object-cover"
                />
              </div>
            </section>
          </div>
        ) : sessionState.status === 'pending_approval' ? (
          <div className="max-w-lg mx-auto py-12">
            <div className="bg-white border border-[#E5E2DC] rounded-2xl p-8 text-center space-y-5">
              <div className="w-12 h-12 mx-auto rounded-full bg-[#FEF3C7] flex items-center justify-center">
                <Clock className="w-6 h-6 text-[#B45309]" />
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-bold text-[#14171A]">
                  Menunggu Persetujuan Super Admin
                </h2>
                <p className="text-sm text-[#4B5563] leading-relaxed">
                  Permohonan pendaftaran akun{' '}
                  <span className="font-semibold text-[#14171A]">
                    {sessionState.email}
                  </span>{' '}
                  sebagai{' '}
                  <span className="font-semibold text-[#0F766E]">
                    {getRoleLabel(sessionState.pendingRequest.role)}
                  </span>{' '}
                  sedang menunggu persetujuan Super Admin.
                </p>
                {sessionState.pendingRequest.usahaName && (
                  <p className="text-xs text-[#6B7280]">
                    Usaha: {sessionState.pendingRequest.usahaName}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-[#4B5563] bg-[#F3F1EC] rounded-lg hover:text-[#14171A] cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Keluar / Ganti Akun Google</span>
              </button>
            </div>
          </div>
        ) : sessionState.status === 'suspended' ? (
          <div className="max-w-lg mx-auto py-12">
            <div className="bg-white border border-[#E5E2DC] rounded-2xl p-8 text-center space-y-5">
              <div className="w-12 h-12 mx-auto rounded-full bg-[#FEF2F2] flex items-center justify-center">
                <UserX className="w-6 h-6 text-[#DC2626]" />
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-bold text-[#14171A]">
                  Akun Dinonaktifkan
                </h2>
                <p className="text-sm text-[#4B5563] leading-relaxed">
                  Akun{' '}
                  <span className="font-semibold text-[#14171A]">
                    {sessionState.email}
                  </span>{' '}
                  saat ini dinonaktifkan oleh Super Admin. Hubungi Super Admin untuk mengaktifkan kembali.
                </p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-[#4B5563] bg-[#F3F1EC] rounded-lg hover:text-[#14171A] cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Keluar / Ganti Akun Google</span>
              </button>
            </div>
          </div>
        ) : sessionState.status === 'unregistered' ||
          sessionState.status === 'rejected' ? (
          <div className="max-w-lg mx-auto py-12">
            <div className="bg-white border border-[#E5E2DC] rounded-2xl p-8 space-y-6">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#0F766E]">
                  {sessionState.email}
                </p>
                <h2 className="text-xl font-bold text-[#14171A]">
                  {sessionState.status === 'rejected'
                    ? 'Pendaftaran Sebelumnya Ditolak'
                    : 'Akun Belum Terdaftar'}
                </h2>
                <p className="text-sm text-[#4B5563] leading-relaxed">
                  {sessionState.status === 'rejected'
                    ? 'Permohonan pendaftaran Anda belum disetujui. Anda dapat mengajukan pendaftaran ulang di bawah ini.'
                    : 'Akun Google Anda belum terdaftar sebagai Member atau Pemilik Usaha. Silakan isi data pendaftaran dan tunggu persetujuan Super Admin.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => openRegistrationModal('member')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Daftar Menjadi Member</span>
                </button>
                <button
                  type="button"
                  onClick={() => openRegistrationModal('usaha')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#14171A] bg-[#F3F1EC] rounded-lg hover:bg-[#E5E2DC] cursor-pointer"
                >
                  <Store className="w-4 h-4" />
                  <span>Daftar Pemilik Usaha</span>
                </button>
              </div>

              <div className="pt-2 border-t border-[#E5E2DC] text-center">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-xs font-medium text-[#6B7280] hover:text-[#DC2626] cursor-pointer"
                >
                  Keluar & Gunakan Akun Google Lain
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Real-time Debt Alerts for Super Admin, Pemilik Usaha & Member */}
            {currentUser && myDebtSummary.total > 0 && activeTab !== 'admin' && (
              <div
                role="alert"
                className="bg-[#FFFBEB] border border-[#F59E0B] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <AlertTriangle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
                  <div className="space-y-1 min-w-0">
                    <p className="text-sm font-bold text-[#14171A]">
                      Alert Hutang Anda: {formatRupiah(myDebtSummary.total)} ({myDebtSummary.totalQty} barang belum dibayar)
                    </p>
                    <p className="text-xs text-[#92400E]">
                      {myDebtSummary.groups
                        .map(
                          (g) =>
                            `${g.usahaName} (Pemilik: ${g.ownerName}) ${formatRupiah(g.totalDebt)} · ${g.unpaidQty} barang`
                        )
                        .join(' · ')}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActivePaymentItemIndicesMap(undefined);
                      setActivePaymentOrderIds(myUnpaidOrders.map((o) => o.id));
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Bayar Semua</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('history')}
                    className="px-3 py-2 text-xs font-semibold text-[#92400E] bg-white border border-[#F59E0B] rounded-lg hover:bg-[#FEF3C7] cursor-pointer whitespace-nowrap"
                  >
                    Pilih Produk / Detail
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'admin' && isSuperAdmin && currentUser && (
              <AdminDashboardView
                currentUser={currentUser}
                registrationRequests={registrationRequests}
                users={allUsers}
                invites={invites}
                usahas={usahas}
              />
            )}

            {activeTab === 'katalog' && currentUser && (
              <CatalogView
                usahas={usahas}
                products={products}
                cart={cart}
                currentUser={currentUser}
                onAddToCart={handleAddToCart}
                onUpdateQty={handleUpdateQty}
                onOpenCart={() => setCartOpen(true)}
              />
            )}

            {activeTab === 'history' && currentUser && (
              <OrderHistoryView
                orders={buyerOrders}
                usahas={usahas}
                onOpenPayment={(order) => {
                  setActivePaymentOrderIds([order.id]);
                  setActivePaymentItemIndicesMap(undefined);
                }}
                onOpenBatchPayment={(selected) => {
                  setActivePaymentOrderIds(selected.map((o) => o.id));
                  setActivePaymentItemIndicesMap(undefined);
                }}
                onPaySelectedItems={(selectedOrders, itemMap) => {
                  if (selectedOrders.length > 0) {
                    setActivePaymentOrderIds(selectedOrders.map((o) => o.id));
                    setActivePaymentItemIndicesMap(itemMap);
                  }
                }}
              />
            )}

            {activeTab === 'usaha' &&
              currentUser &&
              currentUser.role === 'pemilik_usaha' && (
                <UsahaDashboardView
                  currentUser={currentUser}
                  usahas={usahas}
                  products={products}
                  orders={ownerOrders}
                  userDirectory={userDirectory}
                />
              )}

            {activeTab === 'daftar_member' &&
              currentUser &&
              currentUser.role === 'pemilik_usaha' && <RegisterMemberView />}
          </div>
        )}
      </main>

      <footer className="border-t border-[#E5E2DC] bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#6B7280]">
          <span>UsahaNiaga · Manajemen Akun & Usaha</span>
          <span>Belanja Usaha Harian</span>
        </div>
      </footer>

      {/* Cart Slide-over Drawer (Super Admin, Pemilik Usaha & Member) */}
      {currentUser && (
        <CartDrawer
          isOpen={cartOpen}
          onClose={() => setCartOpen(false)}
          cart={cart}
          usahas={usahas}
          currentUser={currentUser}
          onUpdateQty={handleUpdateQty}
          onRemoveItem={handleRemoveCartItem}
          onClearUsahaCart={handleClearUsahaCart}
          onOrderCreated={(order) => {
            setActivePaymentOrderIds([order.id]);
          }}
          onOrderPayLaterCreated={(order) => {
            setLiveToast({
              id: `pay-later-${order.id}`,
              title: `Pesanan Belum Dibayar · ${order.orderCode}`,
              message: `Pesanan di ${order.usahaName} dicatat di History Belanja. Anda dapat memilih bayar semua atau per produk kapan saja.`,
              amount: order.totalAmount,
              targetTab: 'history',
            });
          }}
          onRequireLogin={handleLogin}
        />
      )}

      {/* Registration Modal */}
      {registrationModalOpen && (
        <RegistrationModal
          initialMode={registrationMode}
          prefillEmail={
            sessionState && sessionState.status !== 'approved'
              ? sessionState.email
              : ''
          }
          prefillName={
            sessionState && sessionState.status !== 'approved'
              ? sessionState.name
              : ''
          }
          lockEmail={Boolean(
            sessionState && sessionState.status !== 'approved'
          )}
          onClose={() => setRegistrationModalOpen(false)}
          onSubmitted={() => {
            if (auth.currentUser) {
              refreshAuthSession();
            }
          }}
        />
      )}

      {/* Dynamic QRIS Payment Modal (Super Admin, Pemilik Usaha & Member) */}
      {activePaymentOrders.length > 0 && currentUser && (
        <QrisPaymentModal
          orders={activePaymentOrders}
          usahas={usahas}
          currentUser={currentUser}
          selectedItemsByOrder={activePaymentItemIndicesMap}
          onClose={() => {
            setActivePaymentOrderIds([]);
            setActivePaymentItemIndicesMap(undefined);
          }}
          onPaymentSubmitted={() => {
            setActivePaymentItemIndicesMap(undefined);
            setActiveTab('history');
          }}
        />
      )}

      {/* Prominent Payment Popup Notification with Sound */}
      {paymentPopup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border-2 border-[#0F766E] rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] flex items-center justify-center shrink-0">
                  <Volume2 className="w-6 h-6 text-[#15803D]" />
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#0F766E]">
                    Pembayaran Masuk
                  </p>
                  <h3 className="text-base font-bold text-[#14171A]">
                    {paymentPopup.orderCode || 'Konfirmasi Pembayaran'}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPaymentPopup(null)}
                aria-label="Tutup popup pembayaran"
                className="text-[#9CA3AF] hover:text-[#14171A] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl p-4 space-y-1.5">
              <p className="text-base font-bold text-[#14171A] leading-snug">
                {paymentPopup.buyerName} melakukan pembayaran sebesar{' '}
                <span className="text-[#15803D] font-mono tabular-nums">
                  {formatRupiah(paymentPopup.amount)}
                </span>
              </p>
              <p className="text-xs text-[#4B5563] leading-relaxed">
                {paymentPopup.message}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (paymentPopup.notifId) {
                    markNotificationRead(paymentPopup.notifId);
                  }
                  setActiveTab('usaha');
                  setPaymentPopup(null);
                }}
                className="flex-1 py-2.5 px-4 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] cursor-pointer"
              >
                Buka &amp; Konfirmasi Pesanan
              </button>
              <button
                type="button"
                onClick={() => {
                  if (paymentPopup.notifId) {
                    markNotificationRead(paymentPopup.notifId);
                  }
                  setPaymentPopup(null);
                }}
                className="py-2.5 px-4 text-xs font-semibold text-[#4B5563] bg-[#F3F1EC] rounded-lg hover:bg-[#E5E2DC] cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Real-time Toast Notification */}
      {liveToast && (
        <div
          className="fixed bottom-5 right-5 z-50 max-w-sm w-full bg-white border border-[#0F766E]/35 shadow-lg rounded-xl p-4 flex items-start gap-3"
          role="status"
        >
          <Bell className="w-5 h-5 text-[#0F766E] shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0 space-y-1">
            <p className="text-xs font-bold text-[#14171A]">{liveToast.title}</p>
            <p className="text-xs text-[#4B5563] leading-relaxed">
              {liveToast.message}
            </p>
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  if (liveToast.notifId) {
                    markNotificationRead(liveToast.notifId);
                  }
                  setActiveTab(liveToast.targetTab);
                  setLiveToast(null);
                }}
                className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
              >
                Buka Sekarang
                {liveToast.amount && liveToast.amount > 0
                  ? ` (${formatRupiah(liveToast.amount)})`
                  : ''}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLiveToast(null)}
            aria-label="Tutup notifikasi"
            className="text-[#9CA3AF] hover:text-[#14171A] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
