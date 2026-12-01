import { useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { submitRegistrationRequest } from '../services/firestoreService';

interface RegistrationModalProps {
  initialMode?: 'member' | 'usaha';
  prefillEmail?: string;
  prefillName?: string;
  lockEmail?: boolean;
  onClose: () => void;
  onSubmitted: (submittedEmail: string, role: 'member' | 'pemilik_usaha') => void;
}

export function RegistrationModal({
  initialMode = 'member',
  prefillEmail = '',
  prefillName = '',
  lockEmail = false,
  onClose,
  onSubmitted,
}: RegistrationModalProps) {
  const [tab, setTab] = useState<'member' | 'usaha'>(initialMode);
  const [name, setName] = useState(prefillName);
  const [email, setEmail] = useState(prefillEmail);
  const [phone, setPhone] = useState('');
  const [usahaName, setUsahaName] = useState('');
  const [usahaAddress, setUsahaAddress] = useState('');
  const [usahaDesc, setUsahaDesc] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedInfo, setSubmittedInfo] = useState<{
    email: string;
    role: 'member' | 'pemilik_usaha';
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!name.trim()) {
      setError('Nama lengkap wajib diisi.');
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Masukkan alamat email Google yang valid.');
      return;
    }
    if (!phone.trim()) {
      setError('No. WhatsApp / HP wajib diisi.');
      return;
    }
    if (tab === 'usaha' && !usahaName.trim()) {
      setError('Nama usaha wajib diisi.');
      return;
    }

    setSubmitting(true);
    setError('');
    const role: 'member' | 'pemilik_usaha' =
      tab === 'member' ? 'member' : 'pemilik_usaha';

    try {
      await submitRegistrationRequest({
        email: cleanEmail,
        name,
        phone,
        role,
        usahaName,
        usahaAddress,
        usahaDescription: usahaDesc,
      });
      setSubmittedInfo({ email: cleanEmail, role });
      onSubmitted(cleanEmail, role);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal mengirimkan permintaan pendaftaran.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-[#E5E2DC] rounded-xl max-w-md w-full overflow-hidden my-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5E2DC]">
          <h3 className="text-lg font-bold text-[#14171A]">
            {submittedInfo
              ? 'Pendaftaran Terkirim'
              : tab === 'member'
                ? 'Daftar Menjadi Member'
                : 'Daftar Menjadi Pemilik Usaha'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="p-2 text-[#6B7280] hover:text-[#14171A] rounded-lg hover:bg-[#F3F1EC] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {submittedInfo ? (
          <div className="p-6 space-y-5 text-center">
            <div className="w-12 h-12 mx-auto rounded-full bg-[#F0FDF4] flex items-center justify-center">
              <CheckCircle2 className="w-7 h-7 text-[#15803D]" />
            </div>
            <div className="space-y-2">
              <p className="text-base font-bold text-[#14171A]">
                Permohonan Pendaftaran Berhasil Dikirim
              </p>
              <p className="text-sm text-[#4B5563] leading-relaxed">
                Data pendaftaran{' '}
                <span className="font-semibold text-[#14171A]">
                  {submittedInfo.email}
                </span>{' '}
                sebagai{' '}
                <span className="font-semibold text-[#0F766E]">
                  {submittedInfo.role === 'member' ? 'Member' : 'Pemilik Usaha'}
                </span>{' '}
                telah dikirim ke Super Admin.
              </p>
              <p className="text-xs text-[#6B7280] leading-relaxed">
                Setelah Super Admin menyetujui pendaftaran Anda, silakan tekan{' '}
                <span className="font-semibold">Masuk dengan Akun Google</span>{' '}
                menggunakan email tersebut.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] cursor-pointer"
            >
              Mengerti & Tutup
            </button>
          </div>
        ) : (
          <div className="p-6 space-y-5">
            <div className="flex items-center gap-1 p-1 bg-[#EDEAE4] rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setTab('member');
                  setError('');
                }}
                className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  tab === 'member'
                    ? 'bg-white text-[#14171A] shadow-xs'
                    : 'text-[#4B5563] hover:text-[#14171A]'
                }`}
              >
                Daftar Menjadi Member
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('usaha');
                  setError('');
                }}
                className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  tab === 'usaha'
                    ? 'bg-white text-[#14171A] shadow-xs'
                    : 'text-[#4B5563] hover:text-[#14171A]'
                }`}
              >
                Daftar Pemilik Usaha
              </button>
            </div>

            {error && (
              <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B]">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#374151]">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nama lengkap Anda"
                  className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#374151]">
                  Email Google (untuk masuk setelah disetujui)
                </label>
                <input
                  type="email"
                  required
                  disabled={lockEmail}
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@gmail.com"
                  className={`w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E] ${
                    lockEmail ? 'bg-[#F8F7F4] text-[#6B7280]' : 'bg-white'
                  }`}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#374151]">
                  No. WhatsApp / HP
                </label>
                <input
                  type="text"
                  required
                  maxLength={30}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0812..."
                  className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              {tab === 'usaha' && (
                <>
                  <div className="space-y-1.5 pt-2 border-t border-[#E5E2DC]">
                    <label className="block text-xs font-semibold text-[#374151]">
                      Nama Usaha
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={usahaName}
                      onChange={(e) => setUsahaName(e.target.value)}
                      placeholder="Contoh: Toko Sembako Berkah"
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
                      value={usahaAddress}
                      onChange={(e) => setUsahaAddress(e.target.value)}
                      placeholder="Jl. Raya No. 10..."
                      className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[#374151]">
                      Deskripsi Usaha
                    </label>
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={usahaDesc}
                      onChange={(e) => setUsahaDesc(e.target.value)}
                      placeholder="Menjual aneka sembako, makanan, atau minuman"
                      className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-60 cursor-pointer"
              >
                {submitting
                  ? 'Mengirim Pendaftaran...'
                  : tab === 'member'
                    ? 'Kirim Pendaftaran Member'
                    : 'Kirim Pendaftaran Pemilik Usaha'}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
