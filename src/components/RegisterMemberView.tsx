import { useState } from 'react';
import { CheckCircle2, UserPlus } from 'lucide-react';
import { submitRegistrationRequest } from '../services/firestoreService';

export function RegisterMemberView() {
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleRegisterMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = memberEmail.trim().toLowerCase();
    if (!memberName.trim() || !cleanEmail || !memberPhone.trim()) {
      setFeedback({ type: 'err', text: 'Nama, email Google, dan No. HP member wajib diisi.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      await submitRegistrationRequest({
        name: memberName,
        email: cleanEmail,
        phone: memberPhone,
        role: 'member',
      });
      setMemberName('');
      setMemberEmail('');
      setMemberPhone('');
      setFeedback({
        type: 'ok',
        text: `Pendaftaran member (${cleanEmail}) telah dikirim ke Super Admin untuk disetujui.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mendaftarkan member.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-xl">
      <div className="pb-4 border-b border-[#E5E2DC]">
        <h2 className="text-2xl font-bold text-[#14171A]">Daftar Member</h2>
        <p className="text-sm text-[#4B5563]">
          Daftarkan pelanggan usaha Anda sebagai Member. Permohonan akan langsung diteruskan ke Super Admin untuk disetujui.
        </p>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm flex items-start gap-2.5 ${
            feedback.type === 'ok'
              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          {feedback.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
          <span>{feedback.text}</span>
        </div>
      )}

      <form
        onSubmit={handleRegisterMember}
        className="bg-white border border-[#E5E2DC] rounded-xl p-6 space-y-4"
      >
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[#374151]">
            Nama Lengkap Member
          </label>
          <input
            type="text"
            required
            maxLength={100}
            value={memberName}
            onChange={(e) => setMemberName(e.target.value)}
            placeholder="Nama pelanggan"
            className="w-full px-3.5 py-2.5 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[#374151]">
            Email Google Member
          </label>
          <input
            type="email"
            required
            maxLength={160}
            value={memberEmail}
            onChange={(e) => setMemberEmail(e.target.value)}
            placeholder="nama@gmail.com"
            className="w-full px-3.5 py-2.5 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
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
            value={memberPhone}
            onChange={(e) => setMemberPhone(e.target.value)}
            placeholder="0812..."
            className="w-full px-3.5 py-2.5 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-60 transition-colors cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          <span>{submitting ? 'Mengirim Pendaftaran...' : 'Daftarkan Member'}</span>
        </button>
      </form>
    </div>
  );
}
