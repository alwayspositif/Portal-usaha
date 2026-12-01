import { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState<'ios' | 'android' | null>(null);

  if (isInstalled) {
    return null;
  }

  return (
    <>
      {isInstallable ? (
        <button
          type="button"
          onClick={install}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F766E] bg-[#0F766E]/10 border border-[#99F6E4] rounded-lg hover:bg-[#0F766E]/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Pasang Aplikasi</span>
        </button>
      ) : isIOS ? (
        <button
          type="button"
          onClick={() => setShowGuide('ios')}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#4B5563] bg-[#F3F1EC] rounded-lg hover:text-[#14171A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span>Pasang di HP</span>
        </button>
      ) : isAndroid ? (
        <button
          type="button"
          onClick={() => setShowGuide('android')}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#4B5563] bg-[#F3F1EC] rounded-lg hover:text-[#14171A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span>Pasang di HP</span>
        </button>
      ) : null}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-[#E5E2DC] p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-[#0F766E]" />
                <h3 className="text-base font-bold text-[#14171A]">
                  {showGuide === 'ios'
                    ? 'Pasang UsahaNiaga di iPhone'
                    : 'Pasang UsahaNiaga di HP Android'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(null)}
                aria-label="Tutup panduan pasang aplikasi"
                className="text-[#9CA3AF] hover:text-[#14171A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {showGuide === 'ios' ? (
              <ol className="text-xs text-[#4B5563] space-y-2 list-decimal pl-4 leading-relaxed">
                <li>
                  Buka aplikasi ini di browser <strong>Safari</strong>.
                </li>
                <li>
                  Ketuk ikon <strong>Bagikan (Share)</strong> di bagian bawah
                  layar.
                </li>
                <li>
                  Pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.
                </li>
              </ol>
            ) : (
              <ol className="text-xs text-[#4B5563] space-y-2 list-decimal pl-4 leading-relaxed">
                <li>
                  Buka alamat web aplikasi ini di <strong>Google Chrome</strong>{' '}
                  Android (jangan lewat tab dalam aplikasi lain).
                </li>
                <li>
                  Ketuk menu titik tiga (<strong>⋮</strong>) di pojok kanan atas
                  Chrome.
                </li>
                <li>
                  Pilih <strong>Tambahkan ke layar utama</strong> atau{' '}
                  <strong>Instal aplikasi</strong> agar muncul seperti aplikasi di
                  HP.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(null)}
              className="w-full py-2.5 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] cursor-pointer"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-[#D97706] px-3.5 py-2 text-xs font-semibold text-white shadow-lg">
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Mode Offline — Data tersimpan ditampilkan.</span>
    </div>
  );
}
