import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Store,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  XCircle,
} from 'lucide-react';
import type {
  AccountInvite,
  RegistrationRequest,
  UserProfile,
  UserRole,
  Usaha,
} from '../types';
import { formatDateTime } from '../utils/format';
import {
  createDirectInviteByAdmin,
  deleteInvite,
  deleteRegistrationRequest,
  deleteUsahaByAdmin,
  deleteUserByAdmin,
  reviewRegistrationRequest,
  updateUserByAdmin,
  updateUsahaDetails,
} from '../services/firestoreService';
import { getRoleLabel } from './StatusText';

interface AdminDashboardViewProps {
  currentUser: UserProfile;
  registrationRequests: RegistrationRequest[];
  users: UserProfile[];
  invites: AccountInvite[];
  usahas: Usaha[];
}

export function AdminDashboardView({
  currentUser,
  registrationRequests,
  users,
  invites,
  usahas,
}: AdminDashboardViewProps) {
  const [subTab, setSubTab] = useState<'requests' | 'pemilik_usaha' | 'member'>(
    'requests'
  );
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Direct registration form (Pemilik Usaha or Member)
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formUsahaName, setFormUsahaName] = useState('');
  const [formUsahaAddress, setFormUsahaAddress] = useState('');
  const [formUsahaDesc, setFormUsahaDesc] = useState('');
  const [creatingInvite, setCreatingInvite] = useState(false);

  // Inline user editing
  const [editingUserUid, setEditingUserUid] = useState<string | null>(null);
  const [editUserName, setEditUserName] = useState('');
  const [editUserPhone, setEditUserPhone] = useState('');
  const [editUserRole, setEditUserRole] = useState<UserRole>('member');
  const [editUserStatus, setEditUserStatus] = useState<'active' | 'pending'>('active');

  // Inline usaha editing (only nama/alamat/buka, no QRIS)
  const [editingUsahaId, setEditingUsahaId] = useState<string | null>(null);
  const [editUsahaName, setEditUsahaName] = useState('');
  const [editUsahaAddress, setEditUsahaAddress] = useState('');

  const pendingRequests = useMemo(
    () => registrationRequests.filter((r) => r.status === 'pending'),
    [registrationRequests]
  );
  const historyRequests = useMemo(
    () => registrationRequests.filter((r) => r.status !== 'pending'),
    [registrationRequests]
  );

  const ownerUsers = useMemo(
    () => users.filter((u) => u.role === 'pemilik_usaha'),
    [users]
  );
  const memberUsers = useMemo(
    () => users.filter((u) => u.role === 'member'),
    [users]
  );
  const ownerInvites = useMemo(
    () => invites.filter((i) => i.role === 'pemilik_usaha' && !i.claimedByUid),
    [invites]
  );
  const memberInvites = useMemo(
    () => invites.filter((i) => i.role === 'member' && !i.claimedByUid),
    [invites]
  );

  const handleReview = async (req: RegistrationRequest, approved: boolean) => {
    setBusyId(req.id);
    setFeedback(null);
    try {
      await reviewRegistrationRequest(req, currentUser, approved);
      setFeedback({
        type: 'ok',
        text: approved
          ? `Pendaftaran ${req.name} (${req.email}) sebagai ${getRoleLabel(req.role)} disetujui.`
          : `Pendaftaran ${req.name} (${req.email}) ditolak.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal memproses permohonan pendaftaran.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateAccount = async (
    role: 'pemilik_usaha' | 'member',
    e: React.FormEvent
  ) => {
    e.preventDefault();
    const cleanEmail = formEmail.trim().toLowerCase();
    if (!formName.trim() || !cleanEmail) {
      setFeedback({ type: 'err', text: 'Nama lengkap dan email Google wajib diisi.' });
      return;
    }
    if (role === 'pemilik_usaha' && !formUsahaName.trim()) {
      setFeedback({ type: 'err', text: 'Nama usaha wajib diisi untuk Pemilik Usaha.' });
      return;
    }

    setCreatingInvite(true);
    setFeedback(null);
    try {
      await createDirectInviteByAdmin(currentUser, {
        email: cleanEmail,
        name: formName,
        phone: formPhone,
        role,
        usahaName: role === 'pemilik_usaha' ? formUsahaName : '',
        usahaAddress: role === 'pemilik_usaha' ? formUsahaAddress : '',
        usahaDescription: role === 'pemilik_usaha' ? formUsahaDesc : '',
      });
      setFormName('');
      setFormEmail('');
      setFormPhone('');
      setFormUsahaName('');
      setFormUsahaAddress('');
      setFormUsahaDesc('');
      setFeedback({
        type: 'ok',
        text: `Akun ${getRoleLabel(role)} (${cleanEmail}) berhasil didaftarkan dan siap masuk dengan Google.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error ? err.message : 'Gagal mendaftarkan akun baru.',
      });
    } finally {
      setCreatingInvite(false);
    }
  };

  const startEditUser = (u: UserProfile) => {
    setEditingUserUid(u.uid);
    setEditUserName(u.name);
    setEditUserPhone(u.phone || '');
    setEditUserRole(u.role);
    setEditUserStatus(u.status === 'pending' ? 'pending' : 'active');
    setFeedback(null);
  };

  const handleSaveUserEdit = async (uid: string) => {
    if (!editUserName.trim()) {
      setFeedback({ type: 'err', text: 'Nama pengguna tidak boleh kosong.' });
      return;
    }
    setBusyId(uid);
    setFeedback(null);
    try {
      await updateUserByAdmin(uid, {
        name: editUserName,
        phone: editUserPhone,
        role: editUserRole,
        status: editUserStatus,
      });
      setEditingUserUid(null);
      setFeedback({ type: 'ok', text: 'Data akun pengguna berhasil diperbarui.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memperbarui akun.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleUserStatus = async (u: UserProfile) => {
    const nextStatus = u.status === 'pending' ? 'active' : 'pending';
    setBusyId(u.uid);
    setFeedback(null);
    try {
      await updateUserByAdmin(u.uid, { status: nextStatus });
      setFeedback({
        type: 'ok',
        text:
          nextStatus === 'active'
            ? `Akun ${u.name} diaktifkan kembali.`
            : `Akun ${u.name} dinonaktifkan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengubah status akun.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUser = async (u: UserProfile) => {
    setBusyId(u.uid);
    setFeedback(null);
    try {
      await deleteUserByAdmin(u.uid, u.email);
      setConfirmDeleteId(null);
      setFeedback({
        type: 'ok',
        text: `Akun ${u.name} (${u.email}) telah dihapus.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus akun.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveUsahaEdit = async (usahaId: string) => {
    if (!editUsahaName.trim()) {
      setFeedback({ type: 'err', text: 'Nama usaha wajib diisi.' });
      return;
    }
    setBusyId(usahaId);
    setFeedback(null);
    try {
      await updateUsahaDetails(usahaId, {
        name: editUsahaName,
        address: editUsahaAddress,
      });
      setEditingUsahaId(null);
      setFeedback({ type: 'ok', text: 'Data usaha berhasil diperbarui.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memperbarui usaha.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUsaha = async (usaha: Usaha) => {
    setBusyId(usaha.id);
    setFeedback(null);
    try {
      await deleteUsahaByAdmin(usaha.id);
      setConfirmDeleteId(null);
      setFeedback({
        type: 'ok',
        text: `Usaha "${usaha.name}" beserta itemnya telah dihapus.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus usaha.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const renderUserRows = (list: UserProfile[], emptyText: string) => {
    if (list.length === 0) {
      return (
        <div className="p-8 text-center text-xs text-[#6B7280]">{emptyText}</div>
      );
    }

    return (
      <div className="divide-y divide-[#E5E2DC]">
        {list.map((u) => {
          const isEditing = editingUserUid === u.uid;
          const isConfirmingDelete = confirmDeleteId === `user-${u.uid}`;
          const linkedUsaha = usahas.find((w) => w.ownerUid === u.uid);

          return (
            <div key={u.uid} className="p-4 sm:p-5 space-y-3">
              {isEditing ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    type="text"
                    value={editUserName}
                    onChange={(e) => setEditUserName(e.target.value)}
                    placeholder="Nama Lengkap"
                    maxLength={100}
                    className="px-3 py-2 text-xs border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                  />
                  <input
                    type="text"
                    value={editUserPhone}
                    onChange={(e) => setEditUserPhone(e.target.value)}
                    placeholder="No. HP"
                    maxLength={30}
                    className="px-3 py-2 text-xs border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                  />
                  <select
                    value={editUserRole}
                    onChange={(e) => setEditUserRole(e.target.value as UserRole)}
                    className="px-3 py-2 text-xs bg-white border border-[#E5E2DC] rounded-lg"
                  >
                    <option value="pemilik_usaha">Pemilik Usaha</option>
                    <option value="member">Member</option>
                    <option value="super_admin">Super Admin</option>
                  </select>
                  <select
                    value={editUserStatus}
                    onChange={(e) =>
                      setEditUserStatus(e.target.value as 'active' | 'pending')
                    }
                    className="px-3 py-2 text-xs bg-white border border-[#E5E2DC] rounded-lg"
                  >
                    <option value="active">Aktif</option>
                    <option value="pending">Nonaktif</option>
                  </select>
                  <div className="sm:col-span-2 lg:col-span-4 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === u.uid}
                      onClick={() => handleSaveUserEdit(u.uid)}
                      className="px-4 py-1.5 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] cursor-pointer"
                    >
                      Simpan Perubahan
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingUserUid(null)}
                      className="px-3 py-1.5 text-xs font-medium text-[#4B5563] bg-[#F3F1EC] rounded-lg hover:bg-[#E5E2DC] cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#14171A]">
                        {u.name}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                          u.status === 'pending'
                            ? 'bg-[#FEF2F2] text-[#DC2626]'
                            : 'bg-[#F0FDF4] text-[#15803D]'
                        }`}
                      >
                        {u.status === 'pending' ? 'Nonaktif' : 'Aktif'}
                      </span>
                    </div>
                    <p className="text-xs text-[#4B5563] truncate">
                      {u.email} {u.phone ? `· ${u.phone}` : ''}
                    </p>
                    {linkedUsaha && (
                      <p className="text-xs font-medium text-[#0F766E]">
                        Usaha: {linkedUsaha.name}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEditUser(u)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#14171A] bg-[#F8F7F4] border border-[#E5E2DC] rounded-lg hover:bg-[#EDEAE4] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === u.uid}
                      onClick={() => handleToggleUserStatus(u)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#4B5563] bg-[#F8F7F4] border border-[#E5E2DC] rounded-lg hover:bg-[#EDEAE4] cursor-pointer"
                    >
                      {u.status === 'pending' ? (
                        <>
                          <UserCheck className="w-3.5 h-3.5 text-[#15803D]" />
                          <span>Aktifkan</span>
                        </>
                      ) : (
                        <>
                          <UserX className="w-3.5 h-3.5 text-[#B45309]" />
                          <span>Nonaktifkan</span>
                        </>
                      )}
                    </button>
                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === u.uid}
                          onClick={() => handleDeleteUser(u)}
                          className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#DC2626] rounded-lg hover:bg-[#B91C1C] cursor-pointer"
                        >
                          Yakin Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1.5 text-xs text-[#6B7280] cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(`user-${u.uid}`)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-lg hover:bg-[#FEE2E2] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <p className="text-xs text-[#6B7280]">Pusat Kendali Super Admin</p>
        <h2 className="text-2xl font-bold text-[#14171A]">
          Kelola Pemilik Usaha & Member
        </h2>
      </div>

      {/* Sticky Bar Menu */}
      <div className="sticky top-16 z-30 bg-[#F8F7F4]/95 backdrop-blur-xs py-2.5 -mx-4 px-4 sm:-mx-6 sm:px-6 border-b border-[#E5E2DC]">
        <div className="flex items-center gap-1 p-1 bg-[#EDEAE4] rounded-lg w-full sm:w-fit overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubTab('requests')}
            className={`flex-1 sm:flex-initial px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'requests'
                ? 'bg-white text-[#14171A] shadow-xs'
                : 'text-[#4B5563] hover:text-[#14171A]'
            }`}
          >
            Notifikasi
            {pendingRequests.length > 0 ? ` (${pendingRequests.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('pemilik_usaha');
              setFeedback(null);
            }}
            className={`flex-1 sm:flex-initial px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'pemilik_usaha'
                ? 'bg-white text-[#14171A] shadow-xs'
                : 'text-[#4B5563] hover:text-[#14171A]'
            }`}
          >
            Pemilik Usaha ({ownerUsers.length + ownerInvites.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('member');
              setFeedback(null);
            }}
            className={`flex-1 sm:flex-initial px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'member'
                ? 'bg-white text-[#14171A] shadow-xs'
                : 'text-[#4B5563] hover:text-[#14171A]'
            }`}
          >
            Member ({memberUsers.length + memberInvites.length})
          </button>
        </div>
      </div>

      {/* KPI Strip — Strictly Accounts & Registrations */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E5E2DC] rounded-xl p-4">
          <p className="text-xs text-[#6B7280]">Menunggu Persetujuan</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#B45309] mt-1">
            {pendingRequests.length}
          </p>
        </div>
        <div className="bg-white border border-[#E5E2DC] rounded-xl p-4">
          <p className="text-xs text-[#6B7280]">Pemilik Usaha</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#14171A] mt-1">
            {ownerUsers.length}
          </p>
        </div>
        <div className="bg-white border border-[#E5E2DC] rounded-xl p-4">
          <p className="text-xs text-[#6B7280]">Member</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#14171A] mt-1">
            {memberUsers.length}
          </p>
        </div>
        <div className="bg-white border border-[#E5E2DC] rounded-xl p-4">
          <p className="text-xs text-[#6B7280]">Siap Masuk Google</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#0F766E] mt-1">
            {ownerInvites.length + memberInvites.length}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-sm ${
            feedback.type === 'ok'
              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* TAB 1: REGISTRATION REQUESTS */}
      {subTab === 'requests' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E5E2DC]">
              <h3 className="text-sm font-bold text-[#14171A]">
                Notifikasi Pendaftaran ({pendingRequests.length})
              </h3>
            </div>
            {pendingRequests.length === 0 ? (
              <div className="p-12 text-center text-sm text-[#6B7280]">
                Tidak ada notifikasi pendaftaran yang menunggu persetujuan.
              </div>
            ) : (
              <div className="divide-y divide-[#E5E2DC]">
                {pendingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280]">
                        <span className="font-bold text-[#14171A]">
                          {req.name}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[#0F766E]">
                          {getRoleLabel(req.role)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateTime(req.createdAt)}</span>
                      </div>
                      <p className="text-sm font-medium text-[#14171A]">
                        {req.email}
                      </p>
                      {req.phone && (
                        <p className="text-xs text-[#4B5563]">
                          No. HP: {req.phone}
                        </p>
                      )}
                      {req.role === 'pemilik_usaha' && req.usahaName && (
                        <div className="text-xs text-[#4B5563] pt-1 space-y-0.5">
                          <p className="font-semibold text-[#14171A]">
                            Usaha: {req.usahaName}
                          </p>
                          {req.usahaAddress && <p>Alamat: {req.usahaAddress}</p>}
                          {req.usahaDescription && (
                            <p>Deskripsi: {req.usahaDescription}</p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleReview(req, true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803D] rounded-lg hover:bg-[#166534] disabled:opacity-60 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Setujui (OK)</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleReview(req, false)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-lg hover:bg-[#FEE2E2] disabled:opacity-60 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>Tolak</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {historyRequests.length > 0 && (
            <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E5E2DC]">
                <h3 className="text-sm font-bold text-[#14171A]">
                  Riwayat Pendaftaran ({historyRequests.length})
                </h3>
              </div>
              <div className="divide-y divide-[#E5E2DC]">
                {historyRequests.map((req) => (
                  <div
                    key={req.id}
                    className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#14171A]">
                        {req.name}
                      </span>{' '}
                      <span className="text-[#6B7280]">({req.email})</span> ·{' '}
                      <span className="text-[#0F766E]">
                        {getRoleLabel(req.role)}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`font-semibold ${
                          req.status === 'approved'
                            ? 'text-[#15803D]'
                            : 'text-[#DC2626]'
                        }`}
                      >
                        {req.status === 'approved' ? 'Disetujui' : 'Ditolak'}
                      </span>
                      <button
                        type="button"
                        onClick={() => deleteRegistrationRequest(req.id)}
                        aria-label={`Hapus riwayat ${req.email}`}
                        className="p-1 text-[#9CA3AF] hover:text-[#DC2626] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MANAGE PEMILIK USAHA */}
      {subTab === 'pemilik_usaha' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => handleCreateAccount('pemilik_usaha', e)}
            className="lg:col-span-5 bg-white border border-[#E5E2DC] rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Store className="w-4 h-4 text-[#0F766E]" />
              <h3 className="text-base font-bold text-[#14171A]">
                Daftarkan Pemilik Usaha Baru
              </h3>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">
                Nama Lengkap Pemilik
              </label>
              <input
                type="text"
                required
                maxLength={100}
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Nama pemilik usaha"
                className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">
                Email Google
              </label>
              <input
                type="email"
                required
                maxLength={160}
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
                placeholder="pemilik@gmail.com"
                className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">
                No. WhatsApp / HP
              </label>
              <input
                type="text"
                maxLength={30}
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
                placeholder="0812..."
                className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="space-y-1.5 pt-2 border-t border-[#E5E2DC]">
              <label className="block text-xs font-semibold text-[#374151]">
                Nama Usaha
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={formUsahaName}
                onChange={(e) => setFormUsahaName(e.target.value)}
                placeholder="Contoh: Toko Berkah Jaya"
                className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">
                Alamat Usaha
              </label>
              <input
                type="text"
                maxLength={240}
                value={formUsahaAddress}
                onChange={(e) => setFormUsahaAddress(e.target.value)}
                placeholder="Jl. Raya..."
                className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <button
              type="submit"
              disabled={creatingInvite}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-60 cursor-pointer"
            >
              {creatingInvite
                ? 'Mendaftarkan...'
                : 'Simpan & Aktifkan Pemilik Usaha'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E5E2DC] flex items-center gap-2">
                <Store className="w-4 h-4 text-[#0F766E]" />
                <h3 className="text-sm font-bold text-[#14171A]">
                  Daftar Akun Pemilik Usaha ({ownerUsers.length})
                </h3>
              </div>
              {renderUserRows(
                ownerUsers,
                'Belum ada akun Pemilik Usaha yang masuk.'
              )}
            </div>

            {ownerInvites.length > 0 && (
              <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E5E2DC]">
                  <h3 className="text-sm font-bold text-[#14171A]">
                    Pemilik Usaha Terdaftar (Belum Masuk Google) (
                    {ownerInvites.length})
                  </h3>
                </div>
                <div className="divide-y divide-[#E5E2DC]">
                  {ownerInvites.map((inv) => (
                    <div
                      key={inv.id}
                      className="px-5 py-3.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#14171A] truncate">
                          {inv.name} ·{' '}
                          <span className="text-[#0F766E]">
                            {inv.usahaName || 'Usaha'}
                          </span>
                        </p>
                        <p className="text-[#4B5563] truncate">
                          {inv.email} {inv.phone ? `· ${inv.phone}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteInvite(inv.id)}
                        aria-label={`Hapus undangan ${inv.email}`}
                        className="p-1.5 text-[#9CA3AF] hover:text-[#DC2626] rounded cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {usahas.length > 0 && (
              <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E5E2DC]">
                  <h3 className="text-sm font-bold text-[#14171A]">
                    Daftar Profil Usaha ({usahas.length})
                  </h3>
                </div>
                <div className="divide-y divide-[#E5E2DC]">
                  {usahas.map((w) => {
                    const isEditing = editingUsahaId === w.id;
                    const isConfirmingDelete =
                      confirmDeleteId === `usaha-${w.id}`;
                    return (
                      <div key={w.id} className="p-4 sm:p-5 space-y-3">
                        {isEditing ? (
                          <div className="space-y-3">
                            <input
                              type="text"
                              value={editUsahaName}
                              onChange={(e) => setEditUsahaName(e.target.value)}
                              maxLength={120}
                              placeholder="Nama Usaha"
                              className="w-full px-3 py-2 text-xs border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                            />
                            <input
                              type="text"
                              value={editUsahaAddress}
                              onChange={(e) =>
                                setEditUsahaAddress(e.target.value)
                              }
                              maxLength={240}
                              placeholder="Alamat Usaha"
                              className="w-full px-3 py-2 text-xs border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={busyId === w.id}
                                onClick={() => handleSaveUsahaEdit(w.id)}
                                className="px-4 py-1.5 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] cursor-pointer"
                              >
                                Simpan
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingUsahaId(null)}
                                className="px-3 py-1.5 text-xs text-[#4B5563] bg-[#F3F1EC] rounded-lg cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-sm font-bold text-[#14171A] truncate">
                                {w.name}
                              </p>
                              <p className="text-xs text-[#4B5563] truncate">
                                Pemilik: {w.ownerName}
                                {w.address ? ` · ${w.address}` : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingUsahaId(w.id);
                                  setEditUsahaName(w.name);
                                  setEditUsahaAddress(w.address || '');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#14171A] bg-[#F8F7F4] border border-[#E5E2DC] rounded-lg hover:bg-[#EDEAE4] cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </button>
                              {isConfirmingDelete ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={busyId === w.id}
                                    onClick={() => handleDeleteUsaha(w)}
                                    className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#DC2626] rounded-lg hover:bg-[#B91C1C] cursor-pointer"
                                  >
                                    Yakin Hapus
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-1.5 text-xs text-[#6B7280] cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmDeleteId(`usaha-${w.id}`)
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-lg hover:bg-[#FEE2E2] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Hapus</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MANAGE MEMBER */}
      {subTab === 'member' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => handleCreateAccount('member', e)}
            className="lg:col-span-5 bg-white border border-[#E5E2DC] rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#0F766E]" />
              <h3 className="text-base font-bold text-[#14171A]">
                Daftarkan Member Baru
              </h3>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">
                Nama Lengkap
              </label>
              <input
                type="text"
                required
                maxLength={100}
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Nama member"
                className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">
                Email Google
              </label>
              <input
                type="email"
                required
                maxLength={160}
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
                placeholder="member@gmail.com"
                className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">
                No. WhatsApp / HP
              </label>
              <input
                type="text"
                maxLength={30}
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
                placeholder="0812..."
                className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <button
              type="submit"
              disabled={creatingInvite}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-60 cursor-pointer"
            >
              {creatingInvite ? 'Mendaftarkan...' : 'Simpan & Aktifkan Member'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E5E2DC] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#0F766E]" />
                <h3 className="text-sm font-bold text-[#14171A]">
                  Daftar Akun Member ({memberUsers.length})
                </h3>
              </div>
              {renderUserRows(
                memberUsers,
                'Belum ada akun Member yang masuk.'
              )}
            </div>

            {memberInvites.length > 0 && (
              <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E5E2DC]">
                  <h3 className="text-sm font-bold text-[#14171A]">
                    Member Terdaftar (Belum Masuk Google) ({memberInvites.length}
                    )
                  </h3>
                </div>
                <div className="divide-y divide-[#E5E2DC]">
                  {memberInvites.map((inv) => (
                    <div
                      key={inv.id}
                      className="px-5 py-3.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#14171A] truncate">
                          {inv.name}
                        </p>
                        <p className="text-[#4B5563] truncate">
                          {inv.email} {inv.phone ? `· ${inv.phone}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteInvite(inv.id)}
                        aria-label={`Hapus undangan ${inv.email}`}
                        className="p-1.5 text-[#9CA3AF] hover:text-[#DC2626] rounded cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
