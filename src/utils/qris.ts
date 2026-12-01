import jsQR from 'jsqr';
import QRCode from 'qrcode';

export interface ParsedQrisInfo {
  isValid: boolean;
  merchantName: string;
  merchantCity: string;
  nmid: string;
  isDynamic: boolean;
  amount: number | null;
  isSimulated: boolean;
}

interface TlvTag {
  tag: string;
  value: string;
}

/**
 * Computes CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) required by EMVCo QRIS Tag 63.
 */
export function computeCrc16Ccitt(payloadWithoutCrc: string): string {
  const bytes = new TextEncoder().encode(payloadWithoutCrc);
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function parseTlv(raw: string): TlvTag[] {
  const tags: TlvTag[] = [];
  let idx = 0;
  const clean = raw.trim();
  while (idx + 4 <= clean.length) {
    const tag = clean.slice(idx, idx + 2);
    const lenStr = clean.slice(idx + 2, idx + 4);
    const len = Number.parseInt(lenStr, 10);
    if (Number.isNaN(len) || len < 0 || idx + 4 + len > clean.length) {
      break;
    }
    const value = clean.slice(idx + 4, idx + 4 + len);
    tags.push({ tag, value });
    idx += 4 + len;
  }
  return tags;
}

function encodeTlv(tags: TlvTag[]): string {
  const encoder = new TextEncoder();
  return tags
    .map(({ tag, value }) => {
      const byteLen = encoder.encode(value).length;
      const len = String(byteLen).padStart(2, '0');
      return `${tag}${len}${value}`;
    })
    .join('');
}

export function isSimulatedQrisPayload(rawPayload: string): boolean {
  const clean = rawPayload.trim();
  if (!clean.startsWith('000201')) return false;
  const tags = parseTlv(clean);
  const hasAcquirerTag = tags.some((t) => {
    const num = Number(t.tag);
    return !Number.isNaN(num) && num >= 26 && num <= 45;
  });
  return !hasAcquirerTag;
}

export function parseQrisMetadata(rawPayload: string): ParsedQrisInfo {
  const trimmed = rawPayload.trim();
  if (!trimmed.startsWith('000201')) {
    return {
      isValid: false,
      merchantName: '',
      merchantCity: '',
      nmid: '',
      isDynamic: false,
      amount: null,
      isSimulated: false,
    };
  }

  const tags = parseTlv(trimmed);
  if (tags.length === 0) {
    return {
      isValid: false,
      merchantName: '',
      merchantCity: '',
      nmid: '',
      isDynamic: false,
      amount: null,
      isSimulated: false,
    };
  }

  let merchantName = '';
  let merchantCity = '';
  let nmid = '';
  let isDynamic = false;
  let amount: number | null = null;
  let hasAcquirerTag = false;

  for (const item of tags) {
    if (item.tag === '01') {
      isDynamic = item.value === '12';
    } else if (item.tag === '59') {
      merchantName = item.value;
    } else if (item.tag === '60') {
      merchantCity = item.value;
    } else if (item.tag === '54') {
      const parsed = Number.parseFloat(item.value);
      if (!Number.isNaN(parsed)) amount = parsed;
    } else if (
      item.tag === '51' ||
      (Number(item.tag) >= 26 && Number(item.tag) <= 45)
    ) {
      if (Number(item.tag) >= 26 && Number(item.tag) <= 45) {
        hasAcquirerTag = true;
      }
      const subTags = parseTlv(item.value);
      for (const sub of subTags) {
        if (
          (sub.tag === '02' || sub.tag === '03') &&
          sub.value.startsWith('ID')
        ) {
          nmid = sub.value;
        }
      }
    }
  }

  return {
    isValid: true,
    merchantName,
    merchantCity,
    nmid,
    isDynamic,
    amount,
    isSimulated: !hasAcquirerTag,
  };
}

/**
 * Converts a static (or dynamic) EMVCo QRIS payload into a Dynamic QRIS payload
 * locked to the exact Rupiah totalAmount by setting Tag 01=12, Tag 54=amount, and recalculating Tag 63 CRC16.
 */
export function buildDynamicQris(
  staticPayload: string,
  totalAmount: number
): string {
  const clean = staticPayload.trim();
  if (!clean) return '';
  if (!clean.startsWith('000201')) return clean;

  const amountInt = Math.max(1, Math.round(totalAmount));
  const amountStr = String(amountInt);

  const tags = parseTlv(clean).filter((t) => t.tag !== '63');
  if (tags.length === 0) return clean;

  // Update Tag 01 to Dynamic ('12')
  const tag01Idx = tags.findIndex((t) => t.tag === '01');
  if (tag01Idx >= 0) {
    tags[tag01Idx] = { tag: '01', value: '12' };
  } else {
    tags.splice(1, 0, { tag: '01', value: '12' });
  }

  // Insert or update Tag 54 (Transaction Amount) right after Tag 53 (or before Tag 55/58)
  const existing54Idx = tags.findIndex((t) => t.tag === '54');
  if (existing54Idx >= 0) {
    tags[existing54Idx] = { tag: '54', value: amountStr };
  } else {
    const tag53Idx = tags.findIndex((t) => t.tag === '53');
    const tag55Idx = tags.findIndex((t) => t.tag === '55');
    const tag58Idx = tags.findIndex((t) => t.tag === '58');
    if (tag53Idx >= 0) {
      tags.splice(tag53Idx + 1, 0, { tag: '54', value: amountStr });
    } else if (tag55Idx >= 0) {
      tags.splice(tag55Idx, 0, { tag: '54', value: amountStr });
    } else if (tag58Idx >= 0) {
      tags.splice(tag58Idx, 0, { tag: '54', value: amountStr });
    } else {
      tags.push({ tag: '54', value: amountStr });
    }
  }

  const bodyWithCrcTag = `${encodeTlv(tags)}6304`;
  const crc = computeCrc16Ccitt(bodyWithCrcTag);
  return `${bodyWithCrcTag}${crc}`;
}

/**
 * Generates a demo EMVCo payload (for display preview only; lacks real bank acquirer PAN).
 */
export function createSampleStaticQris(
  merchantName: string,
  city = 'JAKARTA'
): string {
  const safeMerchant =
    merchantName
      .toUpperCase()
      .replace(/[^A-Z0-9 .,-]/g, '')
      .slice(0, 25) || 'USAHA NIAGA';
  const safeCity =
    city
      .toUpperCase()
      .replace(/[^A-Z0-9 ]/g, '')
      .slice(0, 15) || 'JAKARTA';

  const sub51 = encodeTlv([
    { tag: '00', value: 'ID.CO.QRIS.WWW' },
    { tag: '02', value: 'ID1026540724691' },
    { tag: '03', value: 'UMI' },
  ]);

  const tags: TlvTag[] = [
    { tag: '00', value: '01' },
    { tag: '01', value: '11' },
    { tag: '51', value: sub51 },
    { tag: '52', value: '5499' },
    { tag: '53', value: '360' },
    { tag: '58', value: 'ID' },
    { tag: '59', value: safeMerchant },
    { tag: '60', value: safeCity },
    { tag: '61', value: '10240' },
  ];

  const payload = `${encodeTlv(tags)}6304`;
  return `${payload}${computeCrc16Ccitt(payload)}`;
}

function tryJsQrWithThreshold(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  threshold: number
): string | null {
  const bin = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    const v = lum < threshold ? 0 : 255;
    bin[i] = v;
    bin[i + 1] = v;
    bin[i + 2] = v;
    bin[i + 3] = 255;
  }
  const decoded = jsQR(bin, w, h, { inversionAttempts: 'attemptBoth' });
  return decoded?.data ? decoded.data.trim() : null;
}

async function decodeImageElementQris(img: HTMLImageElement): Promise<string | null> {
  // 1. Try native BarcodeDetector first if available (Chrome/Android)
  if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
    try {
      const DetectorCtor = (
        window as unknown as {
          BarcodeDetector: new (opts: { formats: string[] }) => {
            detect: (src: HTMLImageElement) => Promise<Array<{ rawValue?: string }>>;
          };
        }
      ).BarcodeDetector;
      const detector = new DetectorCtor({ formats: ['qr_code'] });
      const results = await detector.detect(img);
      const qrisMatch = results.find((r) => r.rawValue?.trim().startsWith('000201'));
      if (qrisMatch?.rawValue) return qrisMatch.rawValue.trim();
      if (results[0]?.rawValue) return results[0].rawValue.trim();
    } catch {
      // Fallback to jsQR pipeline
    }
  }

  const regions: Array<{ sx: number; sy: number; sw: number; sh: number }> = [
    { sx: 0, sy: 0, sw: img.naturalWidth, sh: img.naturalHeight },
    {
      sx: Math.round(img.naturalWidth * 0.08),
      sy: Math.round(img.naturalHeight * 0.18),
      sw: Math.round(img.naturalWidth * 0.84),
      sh: Math.round(img.naturalHeight * 0.64),
    },
  ];

  const scales = [1, 0.75, 0.5, 1.35];
  const thresholds = [128, 96, 160, 190];

  for (const region of regions) {
    if (region.sw < 40 || region.sh < 40) continue;
    for (const scale of scales) {
      const w = Math.max(120, Math.round(region.sw * scale));
      const h = Math.max(120, Math.round(region.sh * scale));
      if (w > 2400 || h > 2400) continue;

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(
        img,
        region.sx,
        region.sy,
        region.sw,
        region.sh,
        0,
        0,
        w,
        h
      );

      const imageData = ctx.getImageData(0, 0, w, h);

      // Raw RGB attempt
      const direct = jsQR(imageData.data, w, h, {
        inversionAttempts: 'attemptBoth',
      });
      if (direct?.data) return direct.data.trim();

      // High-contrast binarized attempts (critical for QRIS posters)
      for (const th of thresholds) {
        const hit = tryJsQrWithThreshold(imageData.data, w, h, th);
        if (hit) return hit;
      }
    }
  }

  return null;
}

/**
 * Decodes a QRIS QR code from a File, Blob, or Image data URL using native BarcodeDetector + multi-threshold jsQR.
 */
export async function decodeQrisFromFile(
  fileOrUrl: File | Blob | string
): Promise<string | null> {
  const isString = typeof fileOrUrl === 'string';
  const objectUrl = isString ? fileOrUrl : URL.createObjectURL(fileOrUrl);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal memuat gambar QRIS.'));
      el.src = objectUrl;
    });
    return await decodeImageElementQris(img);
  } finally {
    if (!isString) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export async function renderQrToDataUrl(payload: string): Promise<string> {
  return QRCode.toDataURL(payload, {
    width: 440,
    margin: 4,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#14171A',
      light: '#FFFFFF',
    },
  });
}
