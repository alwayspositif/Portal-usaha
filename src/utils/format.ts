export async function compressImageFile(
  file: File,
  maxDimension = 840,
  quality = 0.78
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      el.src = objectUrl;
    });

    const ratio = Math.min(1, maxDimension / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * ratio));
    const height = Math.max(1, Math.round(img.naturalHeight * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas tidak tersedia.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length > 420000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.55);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function formatRupiah(value: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(value));
}

export function getTimestampMs(value: unknown): number {
  if (!value) return 0;
  try {
    if (typeof value === 'string') {
      const ms = new Date(value).getTime();
      return Number.isNaN(ms) ? 0 : ms;
    }
    if (typeof value === 'object' && value !== null) {
      if ('toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
        const ms = (value as { toDate: () => Date }).toDate().getTime();
        return Number.isNaN(ms) ? 0 : ms;
      }
      if ('seconds' in value && typeof (value as { seconds: number }).seconds === 'number') {
        return (value as { seconds: number }).seconds * 1000;
      }
    }
    return 0;
  } catch {
    return 0;
  }
}

export function formatDateTime(value: unknown): string {
  if (!value) return '-';
  try {
    let date: Date;
    if (typeof value === 'string') {
      date = new Date(value);
    } else if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
      date = (value as { toDate: () => Date }).toDate();
    } else {
      return '-';
    }
    if (Number.isNaN(date.getTime())) return '-';
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return '-';
  }
}

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockAttached = false;

function getAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function initNotificationAudioUnlock(): () => void {
  if (typeof window === 'undefined' || audioUnlockAttached) {
    return () => {};
  }
  audioUnlockAttached = true;

  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });

  return () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('touchstart', unlock);
    window.removeEventListener('keydown', unlock);
    audioUnlockAttached = false;
  };
}

export function unlockNotificationAudioNow(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

export function playNotificationChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const notes = [
      { freq: 659.25, start: 0, dur: 0.14 },
      { freq: 880, start: 0.13, dur: 0.16 },
      { freq: 1046.5, start: 0.27, dur: 0.28 },
    ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      gain.gain.setValueAtTime(0.001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(0.16, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + n.start + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate?.([180, 90, 220]);
    }
  } catch {
    // Ignore autoplay restriction errors
  }
}

export function playPaymentVoiceAlert(
  buyerName: string,
  amount: number
): void {
  playNotificationChime();
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const cleanName = (buyerName || 'Pembeli').trim();
    const cleanAmount = Math.max(0, Math.round(amount));
    const text =
      cleanAmount > 0
        ? `${cleanName} melakukan pembayaran sebesar ${cleanAmount} rupiah`
        : `${cleanName} melakukan pembayaran`;

    const speak = () => {
      try {
        synth.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'id-ID';
        utter.rate = 1.0;
        utter.pitch = 1.0;
        const voices = synth.getVoices();
        const idVoice = voices.find((v) =>
          v.lang.toLowerCase().startsWith('id')
        );
        if (idVoice) utter.voice = idVoice;
        synth.speak(utter);
      } catch {
        // Ignore speech synthesis errors
      }
    };

    window.setTimeout(speak, 420);
  } catch {
    // Ignore speech synthesis unsupported errors
  }
}

export async function showSystemNotification(
  title: string,
  body: string
): Promise<void> {
  try {
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      Notification.permission !== 'granted'
    ) {
      return;
    }

    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: `usahaniaga-${Date.now()}`,
        });
        return;
      }
    }

    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
    });
  } catch {
    // Ignore browser notification errors in restricted iframes
  }
}
