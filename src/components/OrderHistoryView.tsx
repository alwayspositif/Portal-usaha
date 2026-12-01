import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, QrCode, Receipt, Search, X } from 'lucide-react';
import type { Order, OrderItem, Usaha } from '../types';
import { formatDateTime, formatRupiah, getTimestampMs } from '../utils/format';
import {
  aggregateOrderItems,
  getOrderPaidItemIndices,
  getOrderRemainingAmount,
  getOrderUnpaidItems,
  getOrderUnpaidQtyTotal,
} from '../services/firestoreService';
import { OrderStatusText } from './StatusText';

interface OrderHistoryViewProps {
  orders: Order[];
  usahas: Usaha[];
  onOpenPayment: (order: Order) => void;
  onOpenBatchPayment: (orders: Order[]) => void;
  onPaySelectedItems: (
    orders: Order[],
    selectedItemsByOrder: Record<string, number[]>
  ) => void;
}

export function OrderHistoryView({
  orders,
  usahas,
  onOpenPayment,
  onOpenBatchPayment,
  onPaySelectedItems,
}: OrderHistoryViewProps) {
  const [search, setSearch] = useState('');
  const [selectedItemsByOrder, setSelectedItemsByOrder] = useState<
    Record<string, number[]>
  >({});

  // Prune selections for orders or items that are no longer unpaid/payable
  useEffect(() => {
    setSelectedItemsByOrder((prev) => {
      let changed = false;
      const next: Record<string, number[]> = {};
      for (const [orderId, indices] of Object.entries(prev)) {
        const ord = orders.find((o) => o.id === orderId);
        if (
          !ord ||
          (ord.status !== 'menunggu_pembayaran' && ord.status !== 'ditolak')
        ) {
          if (indices.length > 0) changed = true;
          continue;
        }
        const paidSet = new Set(getOrderPaidItemIndices(ord));
        const valid = indices.filter(
          (idx) => idx >= 0 && idx < ord.items.length && !paidSet.has(idx)
        );
        if (valid.length !== indices.length) changed = true;
        if (valid.length > 0) next[orderId] = valid;
      }
      return changed ? next : prev;
    });
  }, [orders]);

  const ownerNameByUsahaId = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of usahas) {
      if (u.ownerName) map.set(u.id, u.ownerName);
    }
    return map;
  }, [usahas]);

  const sortedOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? orders.filter((o) => {
          const itemNames = o.items.map((i) => i.name).join(' ');
          const ownerName = ownerNameByUsahaId.get(o.usahaId) || '';
          return `${o.usahaName} ${ownerName} ${o.buyerName} ${o.orderCode} ${itemNames}`
            .toLowerCase()
            .includes(q);
        })
      : orders;

    const getPriority = (o: Order) => {
      if (o.status === 'menunggu_pembayaran' || o.status === 'ditolak') return 0;
      if (o.status === 'menunggu_konfirmasi') return 1;
      return 2;
    };

    return [...filtered].sort((a, b) => {
      const pDiff = getPriority(a) - getPriority(b);
      if (pDiff !== 0) return pDiff;

      const dateDiff = getTimestampMs(a.createdAt) - getTimestampMs(b.createdAt);
      if (dateDiff !== 0) return dateDiff;

      return (a.usahaName || '').localeCompare(b.usahaName || '', 'id');
    });
  }, [orders, search, ownerNameByUsahaId]);

  const unpaidOrders = useMemo(
    () =>
      sortedOrders.filter(
        (o) => o.status === 'menunggu_pembayaran' || o.status === 'ditolak'
      ),
    [sortedOrders]
  );

  // Also keep track of all unpaid orders (ignoring search) for accurate cross-order selection calculation
  const allPayableUnpaidOrders = useMemo(
    () =>
      orders.filter(
        (o) => o.status === 'menunggu_pembayaran' || o.status === 'ditolak'
      ),
    [orders]
  );

  const totalUnpaidAmount = useMemo(
    () =>
      unpaidOrders.reduce(
        (sum, o) => sum + (getOrderRemainingAmount(o) || o.totalAmount),
        0
      ),
    [unpaidOrders]
  );

  const totalUnpaidQty = useMemo(
    () => unpaidOrders.reduce((sum, o) => sum + getOrderUnpaidQtyTotal(o), 0),
    [unpaidOrders]
  );

  // Recalculate all checked items across ALL unpaid orders
  const selectionSummary = useMemo(() => {
    const selectedOrders: Order[] = [];
    const cleanMap: Record<string, number[]> = {};
    const selectedItems: OrderItem[] = [];
    let selectedTotalAmount = 0;
    let selectedLineCount = 0;

    for (const order of allPayableUnpaidOrders) {
      const raw = selectedItemsByOrder[order.id];
      if (!raw || raw.length === 0) continue;
      const paidSet = new Set(getOrderPaidItemIndices(order));
      const cleanIndices = Array.from(
        new Set(
          raw.filter(
            (idx) =>
              Number.isInteger(idx) &&
              idx >= 0 &&
              idx < order.items.length &&
              !paidSet.has(idx)
          )
        )
      ).sort((a, b) => a - b);

      if (cleanIndices.length === 0) continue;

      const items = cleanIndices.map((idx) => order.items[idx]).filter(Boolean);
      const orderRemaining = getOrderRemainingAmount(order) || order.totalAmount;
      const orderRawSubtotal = items.reduce((s, it) => s + it.subtotal, 0);
      const orderPayTotal = Math.min(orderRemaining, orderRawSubtotal);

      selectedOrders.push(order);
      cleanMap[order.id] = cleanIndices;
      selectedItems.push(...items);
      selectedTotalAmount += orderPayTotal;
      selectedLineCount += items.length;
    }

    const aggregatedItems = aggregateOrderItems(selectedItems);
    const selectedTotalQty = selectedItems.reduce((s, it) => s + it.qty, 0);

    return {
      selectedOrders,
      cleanMap,
      aggregatedItems,
      selectedTotalAmount,
      selectedTotalQty,
      selectedLineCount,
      hasSelection: selectedOrders.length > 0 && selectedTotalAmount > 0,
    };
  }, [allPayableUnpaidOrders, selectedItemsByOrder]);

  const effectiveRemainingDebt = Math.max(
    0,
    totalUnpaidAmount - selectionSummary.selectedTotalAmount
  );
  const effectiveRemainingQty = Math.max(
    0,
    totalUnpaidQty - selectionSummary.selectedTotalQty
  );

  const debtsByOwner = useMemo(() => {
    const map = new Map<
      string,
      {
        usahaId: string;
        usahaName: string;
        ownerName: string;
        totalDebt: number;
        unpaidQty: number;
        selectedDebt: number;
        selectedQty: number;
        orders: Order[];
      }
    >();
    for (const order of unpaidOrders) {
      const rem = getOrderRemainingAmount(order) || order.totalAmount;
      const ordQty = getOrderUnpaidQtyTotal(order);
      const selIndices = selectionSummary.cleanMap[order.id] || [];
      const selItems = selIndices.map((idx) => order.items[idx]).filter(Boolean);
      const selDebt = Math.min(
        rem,
        selItems.reduce((s, it) => s + it.subtotal, 0)
      );
      const selQty = selItems.reduce((s, it) => s + it.qty, 0);

      const ownerName = ownerNameByUsahaId.get(order.usahaId) || 'Pemilik Usaha';
      const existing = map.get(order.usahaId);
      if (existing) {
        existing.totalDebt += rem;
        existing.unpaidQty += ordQty;
        existing.selectedDebt += selDebt;
        existing.selectedQty += selQty;
        existing.orders.push(order);
      } else {
        map.set(order.usahaId, {
          usahaId: order.usahaId,
          usahaName: order.usahaName,
          ownerName,
          totalDebt: rem,
          unpaidQty: ordQty,
          selectedDebt: selDebt,
          selectedQty: selQty,
          orders: [order],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalDebt - a.totalDebt);
  }, [unpaidOrders, ownerNameByUsahaId, selectionSummary.cleanMap]);

  const toggleSelectItem = (orderId: string, itemIdx: number) => {
    setSelectedItemsByOrder((prev) => {
      const current = prev[orderId] || [];
      const next = current.includes(itemIdx)
        ? current.filter((i) => i !== itemIdx)
        : [...current, itemIdx];
      return { ...prev, [orderId]: next };
    });
  };

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#E5E2DC]">
        <div>
          <h2 className="text-2xl font-bold text-[#14171A]">History Belanja Saya</h2>
          <p className="text-sm text-[#4B5563]">
            Pesanan yang belum dibayar (terhutang) ditampilkan paling atas dengan penanda merah. Centang barang dari satu atau beberapa pesanan untuk menghitung ulang total QRIS.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#6B7280] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari usaha, pemilik, atau produk..."
            className="w-full pl-10 pr-4 py-2 text-sm bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
          />
        </div>
      </div>

      {/* Unpaid Debt Summary Banner (Live Recalculation when items are checked) */}
      {unpaidOrders.length > 0 && (
        <section className="bg-[#FEF2F2] border border-[#FECACA] rounded-xl overflow-hidden">
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#FECACA]">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                {selectionSummary.hasSelection ? (
                  <>
                    <h3 className="text-sm font-bold text-[#991B1B]">
                      Sisa Terhutang Setelah Dipilih: {formatRupiah(effectiveRemainingDebt)} ·{' '}
                      {effectiveRemainingQty} barang belum dibayar
                    </h3>
                    <p className="text-xs text-[#B91C1C]">
                      Total hutang saat ini {formatRupiah(totalUnpaidAmount)} ({totalUnpaidQty} barang) dikurangi{' '}
                      <span className="font-semibold text-[#0F766E]">
                        {formatRupiah(selectionSummary.selectedTotalAmount)} ({selectionSummary.selectedTotalQty} barang dipilih)
                      </span>
                      .
                    </p>
                  </>
                ) : (
                  <>
                    <h3 className="text-sm font-bold text-[#991B1B]">
                      Tagihan Belum Dibayar · Total {formatRupiah(totalUnpaidAmount)} ({totalUnpaidQty} barang)
                    </h3>
                    <p className="text-xs text-[#B91C1C]">
                      Centang barang yang ingin dibayar di bawah untuk menghitung ulang totalnya dan membuat QRIS gabungan.
                    </p>
                  </>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenBatchPayment(unpaidOrders)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] cursor-pointer whitespace-nowrap self-start sm:self-auto"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Bayar Semua ({formatRupiah(totalUnpaidAmount)})</span>
            </button>
          </div>

          {/* Live Recalculated Selected Items Panel */}
          {selectionSummary.hasSelection && (
            <div className="px-5 py-4 bg-[#F0FDFA] border-b border-[#99F6E4] flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[#0F766E]">
                    Barang Terpilih (Dihitung Ulang · {selectionSummary.selectedTotalQty} barang dari{' '}
                    {selectionSummary.selectedOrders.length} pesanan):
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {selectionSummary.aggregatedItems.map((agg) => (
                    <span
                      key={agg.key}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-white border border-[#99F6E4] rounded-md text-[#14171A]"
                    >
                      <span>
                        {agg.name} ({agg.qty}x)
                      </span>
                      <span className="font-mono tabular-nums text-[#0F766E]">
                        {formatRupiah(agg.subtotal)}
                      </span>
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedItemsByOrder({})}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-[#4B5563] bg-white border border-[#E5E2DC] rounded-lg hover:bg-[#F3F1EC] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onPaySelectedItems(
                      selectionSummary.selectedOrders,
                      selectionSummary.cleanMap
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] cursor-pointer whitespace-nowrap shadow-xs"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>
                    Buat QRIS Total ({formatRupiah(selectionSummary.selectedTotalAmount)})
                  </span>
                </button>
              </div>
            </div>
          )}

          {debtsByOwner.length > 0 && (
            <div className="px-5 py-3 bg-white/70 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {debtsByOwner.map((group) => {
                const groupRemainingDebt = Math.max(0, group.totalDebt - group.selectedDebt);
                const groupRemainingQty = Math.max(0, group.unpaidQty - group.selectedQty);
                return (
                  <div
                    key={group.usahaId}
                    className="bg-white border border-[#FECACA] rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#14171A] truncate">
                        {group.usahaName}
                      </p>
                      <p className="text-[11px] text-[#6B7280] truncate">
                        Pemilik: {group.ownerName} · {group.orders.length} pesanan ·{' '}
                        {group.selectedQty > 0
                          ? `sisa ${groupRemainingQty} dari ${group.unpaidQty} barang`
                          : `${group.unpaidQty} barang belum dibayar`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <span className="block text-sm font-mono tabular-nums font-bold text-[#DC2626]">
                          {formatRupiah(
                            group.selectedDebt > 0 ? groupRemainingDebt : group.totalDebt
                          )}
                        </span>
                        {group.selectedDebt > 0 && (
                          <span className="block text-[10px] font-mono text-[#6B7280]">
                            awal {formatRupiah(group.totalDebt)}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenBatchPayment(group.orders)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-[#0F766E] bg-[#0F766E]/10 rounded-md hover:bg-[#0F766E]/20 cursor-pointer"
                      >
                        Bayar Usaha
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {sortedOrders.length === 0 ? (
        <div className="bg-white border border-[#E5E2DC] rounded-xl p-12 text-center space-y-2">
          <Receipt className="w-10 h-10 mx-auto text-[#9CA3AF]" />
          <p className="text-sm font-semibold text-[#14171A]">Belum ada riwayat pesanan</p>
          <p className="text-xs text-[#6B7280]">
            Pesanan yang Anda buat dari katalog usaha akan muncul di sini.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sortedOrders.map((order) => {
            const isUnpaid =
              order.status === 'menunggu_pembayaran' || order.status === 'ditolak';
            const isWaitingConfirm = order.status === 'menunggu_konfirmasi';
            const remaining = getOrderRemainingAmount(order) || order.totalAmount;
            const ownerName = ownerNameByUsahaId.get(order.usahaId);
            const paidSet = new Set(getOrderPaidItemIndices(order));
            const pendingSet = new Set(
              isWaitingConfirm && Array.isArray(order.pendingItemIndices)
                ? order.pendingItemIndices
                : []
            );
            const unpaidItems = getOrderUnpaidItems(order);
            const unpaidQtyInOrder = unpaidItems.reduce((s, u) => s + u.item.qty, 0);

            const selectedItemIndices = selectionSummary.cleanMap[order.id] || [];
            const selectedItemsSubtotal = Math.min(
              remaining,
              selectedItemIndices.reduce(
                (sum, idx) => sum + (order.items[idx]?.subtotal || 0),
                0
              )
            );
            const selectedQtyInOrder = selectedItemIndices.reduce(
              (sum, idx) => sum + (order.items[idx]?.qty || 0),
              0
            );
            const orderRemainingAfterSel = Math.max(0, remaining - selectedItemsSubtotal);
            const orderRemainingQtyAfterSel = Math.max(
              0,
              unpaidQtyInOrder - selectedQtyInOrder
            );
            const multiOrderSelected =
              selectionSummary.selectedOrders.length > 1 &&
              selectedItemIndices.length > 0;

            return (
              <div
                key={order.id}
                className={`rounded-xl border p-4 sm:p-5 space-y-3 transition-colors ${
                  isUnpaid
                    ? 'bg-[#FEF2F2] border-[#FECACA]'
                    : isWaitingConfirm
                      ? 'bg-[#FFFBEB] border-[#FDE68A]'
                      : 'bg-white border-[#E5E2DC]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280]">
                      <span className="font-mono font-bold text-[#14171A]">
                        {order.orderCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-bold text-[#14171A]">
                        {order.usahaName}
                        {ownerName ? ` (Pemilik: ${ownerName})` : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateTime(order.createdAt)}</span>
                    </div>

                    {!isUnpaid && (
                      <div className="space-y-0.5">
                        {order.items.map((item, idx) => {
                          const isPaidItem = paidSet.has(idx);
                          const isPendingItem = pendingSet.has(idx);
                          return (
                            <p
                              key={`${order.id}-ro-${idx}`}
                              className={`text-sm ${
                                isPaidItem
                                  ? 'line-through text-[#6B7280]'
                                  : 'text-[#14171A]'
                              }`}
                            >
                              {item.name} ({item.qty}x) · {formatRupiah(item.subtotal)}
                              {isPaidItem
                                ? ' · Sudah Dibayar ✓'
                                : isPendingItem
                                  ? ' · Sedang Dikonfirmasi'
                                  : ''}
                            </p>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-4 pt-1">
                      <OrderStatusText
                        status={order.status}
                        paidAmount={order.paidAmount}
                        totalAmount={order.totalAmount}
                      />
                      {isUnpaid && (
                        <span className="text-xs font-medium text-[#991B1B]">
                          {selectedQtyInOrder > 0
                            ? `Sisa ${orderRemainingQtyAfterSel} dari ${unpaidQtyInOrder} barang belum dibayar`
                            : `${unpaidQtyInOrder} barang belum dibayar`}
                        </span>
                      )}
                    </div>

                    {order.status === 'ditolak' && order.rejectionReason && (
                      <p className="text-xs font-medium text-[#DC2626]">
                        Ditolak: {order.rejectionReason}
                      </p>
                    )}

                    {(order.paidAmount || 0) > 0 && order.status !== 'sudah_bayar' && (
                      <p className="text-xs font-medium text-[#0F766E]">
                        Sudah dibayar {formatRupiah(order.paidAmount || 0)} · Sisa hutang{' '}
                        {formatRupiah(remaining)}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="text-right">
                      <span
                        className={`block text-base font-mono tabular-nums font-bold ${
                          isUnpaid ? 'text-[#DC2626]' : 'text-[#14171A]'
                        }`}
                      >
                        {formatRupiah(
                          isUnpaid
                            ? selectedItemsSubtotal > 0
                              ? orderRemainingAfterSel
                              : remaining
                            : order.totalAmount
                        )}
                      </span>
                      {isUnpaid && selectedItemsSubtotal > 0 && (
                        <span className="block text-[10px] font-mono text-[#6B7280]">
                          dari hutang {formatRupiah(remaining)}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (multiOrderSelected) {
                          onPaySelectedItems(
                            selectionSummary.selectedOrders,
                            selectionSummary.cleanMap
                          );
                        } else if (isUnpaid && selectedItemIndices.length > 0) {
                          onPaySelectedItems([order], {
                            [order.id]: selectedItemIndices,
                          });
                        } else {
                          onOpenPayment(order);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                        isUnpaid
                          ? 'bg-[#0F766E] text-white hover:bg-[#115E59]'
                          : 'bg-white text-[#14171A] border border-[#E5E2DC] hover:bg-[#F3F1EC]'
                      }`}
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>
                        {isUnpaid
                          ? multiOrderSelected
                            ? `Buat QRIS Total (${formatRupiah(selectionSummary.selectedTotalAmount)})`
                            : selectedItemIndices.length > 0
                              ? `Bayar ${selectedItemIndices.length} Produk (${formatRupiah(selectedItemsSubtotal)})`
                              : 'Bayar Pesanan Ini'
                          : 'Detail'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Per-Product Checklist on Unpaid Orders */}
                {isUnpaid && (
                  <div className="pt-1 space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#991B1B]">
                      Centang barang yang ingin dibayar (bisa digabung antar pesanan):
                    </p>
                    <div className="bg-white/90 border border-[#FECACA] rounded-lg divide-y divide-[#FECACA]/70">
                      {order.items.map((item, idx) => {
                        const isPaidItem = paidSet.has(idx);
                        const itemChecked = selectedItemIndices.includes(idx);

                        if (isPaidItem) {
                          return (
                            <div
                              key={`${order.id}-item-${idx}`}
                              className="px-3 py-2 flex items-center justify-between gap-3 text-xs bg-[#F0FDF4]/70 text-[#15803D]"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span className="font-medium line-through truncate">
                                  {item.name} ({item.qty}x)
                                </span>
                                <span className="text-[11px] font-semibold">
                                  Sudah Dibayar
                                </span>
                              </div>
                              <span className="font-mono tabular-nums font-semibold line-through shrink-0">
                                {formatRupiah(item.subtotal)}
                              </span>
                            </div>
                          );
                        }

                        return (
                          <label
                            key={`${order.id}-item-${idx}`}
                            className={`px-3 py-2 flex items-center justify-between gap-3 text-xs cursor-pointer select-none transition-colors ${
                              itemChecked
                                ? 'bg-[#F0FDFA]'
                                : 'hover:bg-[#FEF2F2]/60'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={itemChecked}
                                onChange={() => toggleSelectItem(order.id, idx)}
                                className="w-3.5 h-3.5 rounded border-[#D1D5DB] text-[#0F766E] focus:ring-[#0F766E] cursor-pointer"
                              />
                              <span className="font-medium text-[#14171A] truncate">
                                {item.name} ({item.qty}x)
                              </span>
                            </div>
                            <span className="font-mono tabular-nums font-semibold text-[#14171A] shrink-0">
                              {formatRupiah(item.subtotal)}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Sticky Floating Summary Bar when items are checked */}
      {selectionSummary.hasSelection && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-4xl bg-[#14171A] text-white rounded-xl px-4 py-3 shadow-xl border border-[#374151] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-semibold text-[#5EEAD4] truncate">
              {selectionSummary.aggregatedItems
                .map((a) => `${a.name} (${a.qty}x)`)
                .join(' + ')}
            </p>
            <p className="text-[11px] text-[#D1D5DB]">
              Total Dipilih: <span className="font-mono font-bold text-white">{formatRupiah(selectionSummary.selectedTotalAmount)}</span> · Sisa Terhutang:{' '}
              <span className="font-mono font-bold text-[#FCA5A5]">
                {formatRupiah(effectiveRemainingDebt)}
              </span>{' '}
              ({effectiveRemainingQty} barang belum dibayar)
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSelectedItemsByOrder({})}
              className="px-3 py-2 text-xs font-medium text-[#D1D5DB] hover:text-white cursor-pointer"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() =>
                onPaySelectedItems(
                  selectionSummary.selectedOrders,
                  selectionSummary.cleanMap
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#0D9488] cursor-pointer whitespace-nowrap"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>
                Buat QRIS Total ({formatRupiah(selectionSummary.selectedTotalAmount)})
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
