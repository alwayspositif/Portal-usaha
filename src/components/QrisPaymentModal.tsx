import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, QrCode, X, CheckCircle2, AlertCircle } from 'lucide-react';
import type { Order, UserProfile, Usaha } from '../types';
import {
  buildDynamicQris,
  decodeQrisFromFile,
  isSimulatedQrisPayload,
  parseQrisMetadata,
  renderQrToDataUrl,
} from '../utils/qris';
import { formatRupiah, formatDateTime } from '../utils/format';
import {
  aggregateOrderItems,
  getOrderPaidItemIndices,
  getOrderRemainingAmount,
  getOrderUnpaidItems,
  submitBatchOrderPayments,
  submitOrderPayment,
} from '../services/firestoreService';
import { OrderStatusText } from './StatusText';

interface QrisPaymentModalProps {
  orders: Order[];
  usahas: Usaha[];
  currentUser: UserProfile;
  selectedItemsByOrder?: Record<string, number[]>;
  onClose: () => void;
  onPaymentSubmitted: () => void;
}

export function QrisPaymentModal({
  orders,
  usahas,
  currentUser,
  selectedItemsByOrder,
  onClose,
  onPaymentSubmitted,
}: QrisPaymentModalProps) {
  const [selectedUsahaId, setSelectedUsahaId] = useState<string>('');
  const [submittedUsahaIds, setSubmittedUsahaIds] = useState<string[]>([]);
  const [payMode, setPayMode] = useState<'full' | 'partial'>('full');
  const [partialAmountStr, setPartialAmountStr] = useState('');

  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [recoveredStaticPayload, setRecoveredStaticPayload] = useState<string>('');
  const [showOriginalImage, setShowOriginalImage] = useState(false);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const usahaGroups = useMemo(() => {
    const map = new Map<string, { usahaId: string; usahaName: string; orders: Order[] }>();
    for (const o of orders) {
      if (submittedUsahaIds.includes(o.usahaId)) continue;
      const existing = map.get(o.usahaId);
      if (existing) {
        existing.orders.push(o);
      } else {
        map.set(o.usahaId, {
          usahaId: o.usahaId,
          usahaName: o.usahaName,
          orders: [o],
        });
      }
    }
    return Array.from(map.values());
  }, [orders, submittedUsahaIds]);

  const activeGroup = useMemo(() => {
    if (usahaGroups.length === 0) return null;
    return (
      usahaGroups.find((g) => g.usahaId === selectedUsahaId) || usahaGroups[0]
    );
  }, [usahaGroups, selectedUsahaId]);

  const activeOrders = activeGroup?.orders || [];
  const isBatch = activeOrders.length > 1;
  const primaryOrder = activeOrders[0] || orders[0];
  const activeUsaha = useMemo(
    () => usahas.find((w) => w.id === primaryOrder?.usahaId),
    [usahas, primaryOrder?.usahaId]
  );

  const selectedBreakdown = useMemo(() => {
    if (!selectedItemsByOrder) {
      return {
        isPerItem: false,
        totalAmount: 0,
        totalQty: 0,
        aggregatedItems: [] as ReturnType<typeof aggregateOrderItems>,
        perOrder: [] as Array<{
          order: Order;
          indices: number[];
          items: Order['items'];
          subtotal: number;
        }>,
      };
    }

    const perOrder: Array<{
      order: Order;
      indices: number[];
      items: Order['items'];
      subtotal: number;
    }> = [];
    const allItems: Order['items'] = [];

    for (const ord of activeOrders) {
      const rawIndices = selectedItemsByOrder[ord.id];
      if (!rawIndices || rawIndices.length === 0) continue;
      const paidSet = new Set(getOrderPaidItemIndices(ord));
      const cleanIndices = Array.from(
        new Set(
          rawIndices.filter(
            (idx) =>
              Number.isInteger(idx) &&
              idx >= 0 &&
              idx < ord.items.length &&
              !paidSet.has(idx)
          )
        )
      ).sort((a, b) => a - b);

      if (cleanIndices.length === 0) continue;
      const items = cleanIndices.map((idx) => ord.items[idx]).filter(Boolean);
      const orderRemaining = getOrderRemainingAmount(ord) || ord.totalAmount;
      const rawSubtotal = items.reduce((s, it) => s + it.subtotal, 0);
      const subtotal = Math.min(orderRemaining, rawSubtotal);
      perOrder.push({ order: ord, indices: cleanIndices, items, subtotal });
      allItems.push(...items);
    }

    const totalAmount = perOrder.reduce((s, entry) => s + entry.subtotal, 0);
    const totalQty = allItems.reduce((s, it) => s + it.qty, 0);
    const aggregatedItems = aggregateOrderItems(allItems);

    return {
      isPerItem: perOrder.length > 0 && totalAmount > 0,
      totalAmount,
      totalQty,
      aggregatedItems,
      perOrder,
    };
  }, [activeOrders, selectedItemsByOrder]);

  const isPerItem = selectedBreakdown.isPerItem;

  const fullRemainingAcrossOrders = useMemo(
    () =>
      activeOrders.reduce(
        (sum, o) => sum + (getOrderRemainingAmount(o) || o.totalAmount),
        0
      ),
    [activeOrders]
  );

  const totalRemaining = isPerItem
    ? selectedBreakdown.totalAmount
    : fullRemainingAcrossOrders;

  const singleOrder = activeOrders.length === 1 ? activeOrders[0] : null;
  const canPay =
    activeOrders.length > 0 &&
    activeOrders.every(
      (o) =>
        o.buyerUid === currentUser.uid &&
        (o.status === 'menunggu_pembayaran' || o.status === 'ditolak')
    );

  const allowPartialAmount = Boolean(
    !isPerItem && singleOrder && canPay && totalRemaining >= 200
  );

  useEffect(() => {
    setPayMode('full');
    setPartialAmountStr(
      totalRemaining >= 200 ? String(Math.round(totalRemaining / 2)) : ''
    );
    setError('');
  }, [primaryOrder?.id, totalRemaining]);

  const parsedPartial = Number.parseInt(partialAmountStr.replace(/[^0-9]/g, ''), 10);
  const effectivePayAmount =
    allowPartialAmount && payMode === 'partial'
      ? Number.isNaN(parsedPartial)
        ? 0
        : Math.min(totalRemaining, Math.max(0, parsedPartial))
      : totalRemaining;

  const isPartialValid =
    !allowPartialAmount ||
    payMode === 'full' ||
    (effectivePayAmount >= 100 && effectivePayAmount <= totalRemaining);

  const storePayload = activeUsaha?.qrisPayload || '';
  const storeHasRealQris = Boolean(
    storePayload && !isSimulatedQrisPayload(storePayload)
  );

  useEffect(() => {
    let active = true;
    setRecoveredStaticPayload('');
    if (!storeHasRealQris && activeUsaha?.qrisImage) {
      decodeQrisFromFile(activeUsaha.qrisImage)
        .then((decoded) => {
          if (active && decoded && decoded.startsWith('000201')) {
            setRecoveredStaticPayload(decoded);
          }
        })
        .catch(() => {
          // Ignore recovery failure
        });
    }
    return () => {
      active = false;
    };
  }, [storeHasRealQris, activeUsaha?.qrisImage]);

  const qrAmount = effectivePayAmount > 0 ? effectivePayAmount : totalRemaining;
  const effectivePayload = storeHasRealQris
    ? buildDynamicQris(storePayload, qrAmount)
    : recoveredStaticPayload
      ? buildDynamicQris(recoveredStaticPayload, qrAmount)
      : !isBatch && qrAmount === primaryOrder?.totalAmount && primaryOrder?.dynamicQrisPayload
        ? primaryOrder.dynamicQrisPayload
        : primaryOrder?.dynamicQrisPayload
          ? buildDynamicQris(primaryOrder.dynamicQrisPayload, qrAmount)
          : storePayload
            ? buildDynamicQris(storePayload, qrAmount)
            : '';

  const qrisMeta = effectivePayload ? parseQrisMetadata(effectivePayload) : null;
  const isSimulated = Boolean(qrisMeta?.isSimulated);

  useEffect(() => {
    let active = true;
    if (effectivePayload && qrAmount > 0) {
      renderQrToDataUrl(effectivePayload)
        .then((url) => {
          if (active) setQrDataUrl(url);
        })
        .catch(() => {
          if (active) setQrDataUrl('');
        });
    } else {
      setQrDataUrl('');
    }
    return () => {
      active = false;
    };
  }, [effectivePayload, qrAmount]);

  if (!primaryOrder) return null;

  const handleCopyAmount = async () => {
    try {
      await navigator.clipboard.writeText(String(Math.round(qrAmount)));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard restrictions
    }
  };

  const handleMarkPaid = async () => {
    if (!isPartialValid) {
      setError(`Masukkan nominal pembayaran antara Rp 100 hingga ${formatRupiah(totalRemaining)}.`);
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      if (isBatch) {
        await submitBatchOrderPayments(
          activeOrders,
          currentUser,
          isPerItem ? selectedItemsByOrder : undefined
        );
      } else if (singleOrder) {
        await submitOrderPayment(
          singleOrder,
          currentUser,
          isPerItem
            ? selectedBreakdown.totalAmount
            : payMode === 'partial'
              ? effectivePayAmount
              : undefined,
          isPerItem ? selectedItemsByOrder?.[singleOrder.id] : undefined
        );
      }

      const remainingUsahaCount = usahaGroups.length - 1;
      if (remainingUsahaCount > 0 && activeGroup) {
        setSubmittedUsahaIds((prev) => [...prev, activeGroup.usahaId]);
        onPaymentSubmitted();
      } else {
        onPaymentSubmitted();
        onClose();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal mengirim konfirmasi pembayaran.'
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
      aria-labelledby="qris-modal-title"
    >
      <div className="bg-white border border-[#E5E2DC] rounded-xl max-w-lg w-full overflow-hidden my-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5E2DC]">
          <div>
            <p className="text-xs font-mono text-[#6B7280] tabular-nums">
              {isPerItem
                ? `${selectedBreakdown.perOrder.length} Pesanan · ${selectedBreakdown.totalQty} Barang Terpilih`
                : isBatch
                  ? `${activeOrders.length} Pesanan · ${primaryOrder.usahaName}`
                  : `${primaryOrder.orderCode} · ${primaryOrder.usahaName}`}
            </p>
            <h3 id="qris-modal-title" className="text-lg font-bold text-[#14171A]">
              Pembayaran QRIS Otomatis
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela pembayaran"
            className="p-2 text-[#6B7280] hover:text-[#14171A] rounded-lg hover:bg-[#F3F1EC] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {usahaGroups.length > 1 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[#4B5563]">
                Anda memilih tagihan dari {usahaGroups.length} usaha berbeda. Bayar satu per satu sesuai QRIS masing-masing usaha:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {usahaGroups.map((g) => (
                  <button
                    key={g.usahaId}
                    type="button"
                    onClick={() => setSelectedUsahaId(g.usahaId)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                      activeGroup?.usahaId === g.usahaId
                        ? 'bg-[#0F766E] text-white border-[#0F766E]'
                        : 'bg-[#F8F7F4] text-[#4B5563] border-[#E5E2DC] hover:text-[#14171A]'
                    }`}
                  >
                    {g.usahaName} ({g.orders.length})
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pb-4 border-b border-[#E5E2DC]">
            <div>
              <p className="text-xs text-[#6B7280]">
                {isPerItem
                  ? 'Total Pembayaran Produk Dipilih'
                  : payMode === 'partial' && allowPartialAmount
                    ? 'Nominal Bayar Sebagian'
                    : (primaryOrder.paidAmount || 0) > 0 && !isBatch
                      ? 'Sisa Tagihan yang Harus Dibayar'
                      : 'Total Tagihan QRIS'}
              </p>
              <p className="text-2xl font-bold font-mono tabular-nums text-[#14171A] mt-0.5">
                {formatRupiah(qrAmount)}
              </p>
              {singleOrder && (singleOrder.paidAmount || 0) > 0 && !isPerItem && (
                <p className="text-[11px] text-[#0F766E] mt-0.5">
                  Sudah dibayar sebelumnya: {formatRupiah(singleOrder.paidAmount || 0)} dari {formatRupiah(singleOrder.totalAmount)}
                </p>
              )}
            </div>
            <div className="text-right space-y-1.5 flex flex-col items-end">
              {!isBatch && (
                <OrderStatusText
                  status={primaryOrder.status}
                  paidAmount={primaryOrder.paidAmount}
                  totalAmount={primaryOrder.totalAmount}
                />
              )}
              <button
                type="button"
                onClick={handleCopyAmount}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E] hover:text-[#115E59] cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Nominal disalin' : 'Salin nominal'}</span>
              </button>
            </div>
          </div>

          {allowPartialAmount && (
            <div className="p-3.5 bg-[#F8F7F4] border border-[#E5E2DC] rounded-xl space-y-3">
              <p className="text-xs font-semibold text-[#14171A]">Pilihan Nominal Pembayaran</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPayMode('full')}
                  className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    payMode === 'full'
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-white text-[#4B5563] border-[#E5E2DC] hover:text-[#14171A]'
                  }`}
                >
                  Bayar Semua ({formatRupiah(totalRemaining)})
                </button>
                <button
                  type="button"
                  onClick={() => setPayMode('partial')}
                  className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    payMode === 'partial'
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-white text-[#4B5563] border-[#E5E2DC] hover:text-[#14171A]'
                  }`}
                >
                  Bayar Sebagian
                </button>
              </div>

              {payMode === 'partial' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-[#6B7280]">
                        Rp
                      </span>
                      <input
                        type="number"
                        min={100}
                        max={totalRemaining}
                        step={500}
                        value={partialAmountStr}
                        onChange={(e) => setPartialAmountStr(e.target.value)}
                        placeholder="Masukkan nominal"
                        className="w-full pl-9 pr-3 py-2 text-sm font-mono tabular-nums bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPartialAmountStr(String(Math.max(100, Math.round(totalRemaining * 0.5))))
                      }
                      className="px-2.5 py-2 text-xs font-medium bg-white border border-[#E5E2DC] rounded-lg hover:bg-[#EDEAE4] cursor-pointer"
                    >
                      50%
                    </button>
                  </div>
                  <p className="text-[11px] text-[#6B7280]">
                    Sisa tagihan setelah pembayaran ini:{' '}
                    <span className="font-mono font-semibold text-[#14171A]">
                      {formatRupiah(Math.max(0, totalRemaining - effectivePayAmount))}
                    </span>
                  </p>
                </div>
              )}
            </div>
          )}

          {isSimulated && (
            <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg text-xs text-[#92400E] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">QRIS masih mode simulasi demo</p>
                <p>
                  Aplikasi m-banking/e-wallet menolak QRIS simulasi. Pemilik usaha perlu mengunggah gambar QRIS asli usaha di menu Kelola Usaha.
                </p>
              </div>
            </div>
          )}

          {/* Dynamic QRIS Card */}
          <div className="bg-[#F8F7F4] border border-[#E5E2DC] rounded-xl p-5 flex flex-col items-center text-center">
            {showOriginalImage && activeUsaha?.qrisImage ? (
              <>
                <p className="text-xs font-semibold text-[#14171A] mb-2">
                  Gambar QRIS Asli · {primaryOrder.usahaName}
                </p>
                <div className="bg-white p-2 rounded-lg border border-[#E5E2DC]">
                  <img
                    src={activeUsaha.qrisImage}
                    alt={`QRIS Asli ${primaryOrder.usahaName}`}
                    className="w-60 h-auto object-contain"
                  />
                </div>
                <p className="text-xs text-[#B45309] mt-2">
                  Masukkan nominal persis:{' '}
                  <span className="font-mono font-semibold">
                    {formatRupiah(qrAmount)}
                  </span>
                </p>
                {qrDataUrl && (
                  <button
                    type="button"
                    onClick={() => setShowOriginalImage(false)}
                    className="mt-2 text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    Kembali ke QRIS Dinamis Otomatis
                  </button>
                )}
              </>
            ) : qrDataUrl ? (
              <>
                <div className="text-xs text-[#4B5563] mb-3 space-y-0.5">
                  <p className="font-semibold text-[#14171A]">
                    {qrisMeta?.merchantName ||
                      activeUsaha?.qrisMerchantName ||
                      primaryOrder.usahaName}
                  </p>
                  {(qrisMeta?.nmid || activeUsaha?.qrisNmid) && (
                    <p className="font-mono text-[11px] text-[#6B7280]">
                      NMID: {qrisMeta?.nmid || activeUsaha?.qrisNmid}
                    </p>
                  )}
                </div>
                <div className="bg-white p-3 rounded-lg border border-[#E5E2DC]">
                  <img
                    src={qrDataUrl}
                    alt={`QRIS Pembayaran ${primaryOrder.usahaName}`}
                    className="w-60 h-60 object-contain"
                  />
                </div>
                <p className="text-xs text-[#0F766E] font-medium mt-3">
                  Nominal {formatRupiah(qrAmount)} sudah otomatis tertanam di kode QRIS ini.
                </p>
                <p className="text-[11px] text-[#6B7280] mt-1">
                  Scan menggunakan aplikasi mobile banking atau e-wallet berlogo QRIS.
                </p>
                {activeUsaha?.qrisImage && (
                  <button
                    type="button"
                    onClick={() => setShowOriginalImage(true)}
                    className="mt-2 text-[11px] font-medium text-[#4B5563] hover:text-[#14171A] underline cursor-pointer"
                  >
                    Tampilkan gambar QRIS asli (manual nominal)
                  </button>
                )}
              </>
            ) : activeUsaha?.qrisImage ? (
              <>
                <p className="text-xs font-semibold text-[#14171A] mb-2">
                  {primaryOrder.usahaName}
                </p>
                <div className="bg-white p-2 rounded-lg border border-[#E5E2DC]">
                  <img
                    src={activeUsaha.qrisImage}
                    alt={`QRIS ${primaryOrder.usahaName}`}
                    className="w-60 h-auto object-contain"
                  />
                </div>
                <p className="text-xs text-[#B45309] mt-2">
                  Masukkan nominal persis:{' '}
                  <span className="font-mono font-semibold">
                    {formatRupiah(qrAmount)}
                  </span>
                </p>
              </>
            ) : (
              <div className="py-8 space-y-2 text-[#6B7280]">
                <QrCode className="w-10 h-10 mx-auto opacity-50" />
                <p className="text-sm font-medium text-[#14171A]">
                  Pemilik usaha belum mengunggah QRIS
                </p>
                <p className="text-xs max-w-xs mx-auto">
                  Silakan hubungi {primaryOrder.usahaName} untuk mengunggah gambar QRIS di menu Kelola Usaha.
                </p>
              </div>
            )}
          </div>

          {/* Itemized list */}
          {isPerItem ? (
            <div className="space-y-3">
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-[#0F766E]">
                  Rekap Barang Terpilih (Dihitung Ulang · {selectedBreakdown.totalQty} pcs)
                </h4>
                <div className="divide-y divide-[#E5E2DC] border border-[#0F766E]/30 rounded-lg bg-[#F0FDFA]/40">
                  {selectedBreakdown.aggregatedItems.map((agg) => (
                    <div
                      key={agg.key}
                      className="flex items-center justify-between px-3.5 py-2.5 text-sm"
                    >
                      <div className="min-w-0 pr-3">
                        <p className="font-semibold text-[#14171A] truncate">
                          {agg.name} ({agg.qty}x)
                        </p>
                        <p className="text-xs text-[#6B7280] font-mono tabular-nums">
                          {agg.qty} x {formatRupiah(agg.price)}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums font-bold text-[#0F766E] shrink-0">
                        {formatRupiah(agg.subtotal)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <h5 className="text-[11px] font-semibold text-[#6B7280]">
                  Rincian per Pesanan ({selectedBreakdown.perOrder.length})
                </h5>
                <div className="divide-y divide-[#E5E2DC] border border-[#E5E2DC] rounded-lg bg-white">
                  {selectedBreakdown.perOrder.map((entry) => (
                    <div
                      key={`sel-ord-${entry.order.id}`}
                      className="px-3.5 py-2 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-[#14171A]">
                          {entry.order.orderCode}
                        </p>
                        <p className="text-[#4B5563]">
                          {entry.items.map((i) => `${i.name} (${i.qty}x)`).join(', ')}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums font-semibold text-[#14171A] shrink-0">
                        {formatRupiah(entry.subtotal)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {fullRemainingAcrossOrders > selectedBreakdown.totalAmount && (
                <p className="text-xs text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3 py-2">
                  Sisa terhutang dari pesanan ini setelah pembayaran dikonfirmasi:{' '}
                  <span className="font-mono font-bold">
                    {formatRupiah(
                      Math.max(0, fullRemainingAcrossOrders - selectedBreakdown.totalAmount)
                    )}
                  </span>
                </p>
              )}
            </div>
          ) : isBatch ? (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[#6B7280]">
                Pesanan yang Dibayar ({activeOrders.length})
              </h4>
              <div className="divide-y divide-[#E5E2DC] border border-[#E5E2DC] rounded-lg bg-white">
                {activeOrders.map((o) => {
                  const rem = getOrderRemainingAmount(o) || o.totalAmount;
                  const unpaidList = getOrderUnpaidItems(o);
                  return (
                    <div key={o.id} className="px-3.5 py-2.5 flex items-start justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-[#14171A]">{o.orderCode}</p>
                        <p className="text-[#4B5563]">
                          {(unpaidList.length > 0 ? unpaidList.map((u) => u.item) : o.items)
                            .map((i) => `${i.name} (${i.qty}x)`)
                            .join(', ')}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums font-semibold text-[#14171A] shrink-0">
                        {formatRupiah(rem)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[#6B7280]">Rincian Pesanan</h4>
              <div className="divide-y divide-[#E5E2DC] border border-[#E5E2DC] rounded-lg bg-white">
                {primaryOrder.items.map((item, idx) => {
                  const isPaidItem = getOrderPaidItemIndices(primaryOrder).includes(idx);
                  return (
                    <div
                      key={`${item.productId}-${idx}`}
                      className={`flex items-center justify-between px-3.5 py-2.5 text-sm ${
                        isPaidItem ? 'opacity-55 bg-[#F0FDF4]/50' : ''
                      }`}
                    >
                      <div className="min-w-0 pr-3">
                        <p
                          className={`font-medium truncate ${
                            isPaidItem ? 'line-through text-[#6B7280]' : 'text-[#14171A]'
                          }`}
                        >
                          {item.name}
                          {isPaidItem ? ' (Sudah Dibayar)' : ''}
                        </p>
                        <p className="text-xs text-[#6B7280] font-mono tabular-nums">
                          {item.qty} x {formatRupiah(item.price)}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums font-medium text-[#14171A] shrink-0">
                        {formatRupiah(item.subtotal)}
                      </span>
                    </div>
                  );
                })}
              </div>
              {primaryOrder.notes && (
                <p className="text-xs text-[#4B5563]">Catatan: {primaryOrder.notes}</p>
              )}
            </div>
          )}

          {!isBatch && primaryOrder.status === 'sudah_bayar' && (
            <div className="p-3.5 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg flex items-center gap-2.5 text-sm text-[#166534]">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <div>
                <p className="font-semibold">Pembayaran Terkonfirmasi (Sudah Bayar)</p>
                <p className="text-xs">Dikonfirmasi pada {formatDateTime(primaryOrder.confirmedAt)}</p>
              </div>
            </div>
          )}

          {!isBatch && primaryOrder.status === 'menunggu_konfirmasi' && (
            <div className="p-3.5 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg text-xs text-[#92400E]">
              Konfirmasi pembayaran{' '}
              {(primaryOrder.pendingPaymentAmount || 0) > 0
                ? `sebesar ${formatRupiah(primaryOrder.pendingPaymentAmount || 0)} `
                : ''}
              sudah dikirim ke pemilik usaha pada {formatDateTime(primaryOrder.buyerPaidAt)}. Status history belanja Anda akan diperbarui setelah diverifikasi pemilik usaha.
            </div>
          )}

          {error && (
            <p className="text-xs text-[#DC2626] font-medium">{error}</p>
          )}
        </div>

        <div className="px-6 py-4 bg-[#F8F7F4] border-t border-[#E5E2DC] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-[#4B5563] hover:text-[#14171A] transition-colors cursor-pointer"
          >
            Tutup
          </button>
          {canPay && (
            <button
              type="button"
              onClick={handleMarkPaid}
              disabled={submitting || !isPartialValid}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              {submitting
                ? 'Mengirim...'
                : isBatch
                  ? `Saya Sudah Bayar (${formatRupiah(qrAmount)})`
                  : isPerItem
                    ? `Saya Sudah Bayar (${formatRupiah(qrAmount)})`
                    : payMode === 'partial' && allowPartialAmount
                      ? `Saya Sudah Bayar Sebagian (${formatRupiah(qrAmount)})`
                      : `Saya Sudah Bayar (${formatRupiah(qrAmount)})`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
