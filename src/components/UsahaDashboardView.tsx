import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  ImagePlus,
  Minus,
  Plus,
  QrCode,
  Search,
  ShoppingCart,
  Store,
  Trash2,
  UserPlus,
  XCircle,
} from 'lucide-react';
import type {
  BuyerDirectoryEntry,
  Order,
  OrderItem,
  Product,
  UserProfile,
  UserRole,
  Usaha,
} from '../types';
import {
  compressImageFile,
  formatDateTime,
  formatRupiah,
  getTimestampMs,
} from '../utils/format';
import {
  buildDynamicQris,
  createSampleStaticQris,
  decodeQrisFromFile,
  isSimulatedQrisPayload,
  parseQrisMetadata,
  renderQrToDataUrl,
} from '../utils/qris';
import {
  addItemsToOrderByOwner,
  confirmBatchOrderPayments,
  confirmOrderPayment,
  createOrderByOwnerForBuyer,
  createProduct,
  deleteOrderHistoryByOwner,
  deleteProduct,
  getOrderPaidItemIndices,
  getOrderRemainingAmount,
  getOrderUnpaidQtyTotal,
  updateOrderHistoryStatusByOwner,
  updateProduct,
  updateUsahaDetails,
} from '../services/firestoreService';
import {
  getRoleLabel,
  OrderStatusText,
} from './StatusText';

interface UsahaDashboardViewProps {
  currentUser: UserProfile;
  usahas: Usaha[];
  products: Product[];
  orders: Order[];
  userDirectory: BuyerDirectoryEntry[];
}

const PRESET_PRODUCT_PHOTOS = [
  { label: 'Nasi Goreng', url: '/src/assets/images/prod_nasi_goreng_1796009285191.jpg' },
  { label: 'Es Kopi Susu', url: '/src/assets/images/prod_es_kopi_susu_1796009284790.jpg' },
  { label: 'Bakmi Ayam', url: '/src/assets/images/prod_bakmi_ayam_1796009285677.jpg' },
  { label: 'Paket Sembako', url: '/src/assets/images/prod_paket_sembako_1796009285885.jpg' },
];

export function UsahaDashboardView({
  currentUser,
  usahas,
  products,
  orders,
  userDirectory,
}: UsahaDashboardViewProps) {
  const myUsahas = useMemo(() => {
    if (currentUser.role === 'super_admin') return usahas;
    return usahas.filter((w) => w.ownerUid === currentUser.uid);
  }, [usahas, currentUser]);

  const [selectedUsahaId, setSelectedUsahaId] = useState<string>('');
  const activeUsaha = useMemo(
    () => myUsahas.find((w) => w.id === selectedUsahaId) || myUsahas[0] || null,
    [myUsahas, selectedUsahaId]
  );

  const [subTab, setSubTab] = useState<
    'orders' | 'hutang' | 'products' | 'qris'
  >('orders');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Search & collapsible states for Pesanan & Hutang Member
  const [orderSearch, setOrderSearch] = useState('');
  const [debtSearch, setDebtSearch] = useState('');
  const [expandedOrderBuyers, setExpandedOrderBuyers] = useState<Record<string, boolean>>({});
  const [expandedDebtorUid, setExpandedDebtorUid] = useState<string | null>(null);

  // Order rejection, batch selection, edit & delete states
  const [selectedConfirmOrderIds, setSelectedConfirmOrderIds] = useState<string[]>([]);
  const [batchConfirmBusy, setBatchConfirmBusy] = useState(false);

  const [rejectingOrderId, setRejectingOrderId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [editOrderStatus, setEditOrderStatus] = useState<
    'sudah_bayar' | 'ditolak' | 'menunggu_pembayaran'
  >('sudah_bayar');
  const [editOrderNote, setEditOrderNote] = useState('');

  // Owner-recorded purchase ("Tambah Belanjaan Pembeli") state
  const [showAddPurchaseForm, setShowAddPurchaseForm] = useState(false);
  const [purchaseBuyerUid, setPurchaseBuyerUid] = useState('');
  const [purchaseQtyByProduct, setPurchaseQtyByProduct] = useState<
    Record<string, number>
  >({});
  const [purchaseNotes, setPurchaseNotes] = useState('');
  const [purchaseMarkPaid, setPurchaseMarkPaid] = useState(false);
  const [savingPurchase, setSavingPurchase] = useState(false);

  // Add items directly to an existing unpaid/rejected order
  const [addingToOrderId, setAddingToOrderId] = useState<string | null>(null);
  const [addOrderItemQty, setAddOrderItemQty] = useState<Record<string, number>>(
    {}
  );
  const [addOrderNote, setAddOrderNote] = useState('');

  // Product form
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [prodName, setProdName] = useState('');
  const [prodCategory, setProdCategory] = useState('Makanan Berat');
  const [prodPrice, setProdPrice] = useState('15000');
  const [prodDesc, setProdDesc] = useState('');
  const [prodImage, setProdImage] = useState('');
  const [prodAvailable, setProdAvailable] = useState(true);
  const [savingProduct, setSavingProduct] = useState(false);

  // Usaha & QRIS form
  const [usahaName, setUsahaName] = useState('');
  const [usahaAddress, setUsahaAddress] = useState('');
  const [usahaDesc, setUsahaDesc] = useState('');
  const [usahaOpen, setUsahaOpen] = useState(true);
  const [qrisImage, setQrisImage] = useState('');
  const [qrisPayload, setQrisPayload] = useState('');
  const [qrisMerchantName, setQrisMerchantName] = useState('');
  const [qrisNmid, setQrisNmid] = useState('');
  const [previewDynamicQr, setPreviewDynamicQr] = useState('');
  const [savingUsaha, setSavingUsaha] = useState(false);

  useEffect(() => {
    if (activeUsaha) {
      setUsahaName(activeUsaha.name);
      setUsahaAddress(activeUsaha.address);
      setUsahaDesc(activeUsaha.description);
      setUsahaOpen(activeUsaha.isOpen);
      setQrisImage(activeUsaha.qrisImage);
      setQrisPayload(activeUsaha.qrisPayload);
      setQrisMerchantName(activeUsaha.qrisMerchantName);
      setQrisNmid(activeUsaha.qrisNmid);
    }
    setShowAddPurchaseForm(false);
    setPurchaseBuyerUid('');
    setPurchaseQtyByProduct({});
    setPurchaseNotes('');
    setPurchaseMarkPaid(false);
    setAddingToOrderId(null);
    setAddOrderItemQty({});
    setAddOrderNote('');
  }, [activeUsaha?.id]);

  useEffect(() => {
    let active = true;
    if (qrisPayload && qrisPayload.startsWith('000201')) {
      const sampleDyn = buildDynamicQris(qrisPayload, 25000);
      renderQrToDataUrl(sampleDyn)
        .then((url) => {
          if (active) setPreviewDynamicQr(url);
        })
        .catch(() => {
          if (active) setPreviewDynamicQr('');
        });
    } else {
      setPreviewDynamicQr('');
    }
    return () => {
      active = false;
    };
  }, [qrisPayload]);

  const usahaProducts = useMemo(
    () => (activeUsaha ? products.filter((p) => p.usahaId === activeUsaha.id) : []),
    [products, activeUsaha]
  );

  const activeUsahaProducts = useMemo(
    () => usahaProducts.filter((p) => p.isAvailable),
    [usahaProducts]
  );

  const shopOrders = useMemo(() => {
    if (!activeUsaha) return [];
    return orders.filter((o) => o.usahaId === activeUsaha.id);
  }, [orders, activeUsaha]);

  const availableBuyers = useMemo(() => {
    const map = new Map<
      string,
      { uid: string; name: string; role: UserRole }
    >();

    for (const u of userDirectory) {
      if (u.status !== 'active' || !u.uid) continue;
      map.set(u.uid, {
        uid: u.uid,
        name: u.name || 'Pengguna',
        role: u.role,
      });
    }

    for (const w of usahas) {
      if (!w.ownerUid || map.has(w.ownerUid)) continue;
      map.set(w.ownerUid, {
        uid: w.ownerUid,
        name: w.ownerName || 'Pemilik Usaha',
        role: 'pemilik_usaha',
      });
    }

    for (const o of shopOrders) {
      if (!o.buyerUid || map.has(o.buyerUid)) continue;
      map.set(o.buyerUid, {
        uid: o.buyerUid,
        name: o.buyerName || 'Pembeli',
        role: (o.buyerRole || 'member') as UserRole,
      });
    }

    return Array.from(map.values())
      .filter(
        (b) =>
          b.uid !== currentUser.uid &&
          b.uid !== (activeUsaha?.ownerUid || '')
      )
      .sort((a, b) =>
        a.name.toLowerCase().localeCompare(b.name.toLowerCase(), 'id')
      );
  }, [userDirectory, usahas, shopOrders, currentUser.uid, activeUsaha?.ownerUid]);

  const selectedPurchaseBuyer = useMemo(
    () => availableBuyers.find((b) => b.uid === purchaseBuyerUid) || null,
    [availableBuyers, purchaseBuyerUid]
  );

  const selectedPurchaseItems = useMemo<OrderItem[]>(() => {
    const items: OrderItem[] = [];
    for (const p of activeUsahaProducts) {
      const qty = purchaseQtyByProduct[p.id] || 0;
      if (qty > 0) {
        items.push({
          productId: p.id,
          name: p.name,
          price: p.price,
          qty,
          subtotal: p.price * qty,
          imageUrl: p.imageUrl || '',
        });
      }
    }
    return items;
  }, [activeUsahaProducts, purchaseQtyByProduct]);

  const purchaseDraftTotal = useMemo(
    () => selectedPurchaseItems.reduce((sum, item) => sum + item.subtotal, 0),
    [selectedPurchaseItems]
  );

  // Group ALL shop orders by buyer (sorted by buyer name & date, unpaid on top with red background)
  const buyerOrderGroups = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    const filtered = q
      ? shopOrders.filter((o) => {
          const itemNames = o.items.map((i) => i.name).join(' ');
          return `${o.buyerName} ${o.orderCode} ${itemNames}`
            .toLowerCase()
            .includes(q);
        })
      : shopOrders;

    const map = new Map<
      string,
      {
        buyerKey: string;
        buyerUid: string;
        buyerName: string;
        buyerRole: UserRole;
        orders: Order[];
        unpaidDebt: number;
        unpaidCount: number;
        waitingConfirmCount: number;
      }
    >();

    for (const o of filtered) {
      const buyerKey = o.buyerUid || (o.buyerName || 'pembeli').toLowerCase();
      const isUnpaid = o.status === 'menunggu_pembayaran' || o.status === 'ditolak';
      const isWaiting = o.status === 'menunggu_konfirmasi';
      const rem = isUnpaid ? getOrderRemainingAmount(o) || o.totalAmount : 0;

      const existing = map.get(buyerKey);
      if (existing) {
        existing.orders.push(o);
        existing.unpaidDebt += rem;
        if (isUnpaid) existing.unpaidCount += 1;
        if (isWaiting) existing.waitingConfirmCount += 1;
      } else {
        map.set(buyerKey, {
          buyerKey,
          buyerUid: o.buyerUid,
          buyerName: o.buyerName || 'Pembeli',
          buyerRole: (o.buyerRole || 'member') as UserRole,
          orders: [o],
          unpaidDebt: rem,
          unpaidCount: isUnpaid ? 1 : 0,
          waitingConfirmCount: isWaiting ? 1 : 0,
        });
      }
    }

    const orderPriority = (o: Order) => {
      if (o.status === 'menunggu_pembayaran' || o.status === 'ditolak') return 0; // Terhutang paling atas
      if (o.status === 'menunggu_konfirmasi') return 1;
      return 2;
    };

    const groups = Array.from(map.values());
    for (const g of groups) {
      g.orders.sort((a, b) => {
        const pDiff = orderPriority(a) - orderPriority(b);
        if (pDiff !== 0) return pDiff;
        const dateDiff = getTimestampMs(a.createdAt) - getTimestampMs(b.createdAt);
        if (dateDiff !== 0) return dateDiff;
        return a.orderCode.localeCompare(b.orderCode, 'id');
      });
    }

    // Sort buyer groups: buyers with unpaid debt on top, then waiting confirmation, then alphabetical by buyer name
    return groups.sort((a, b) => {
      const aHasDebt = a.unpaidCount > 0 ? 0 : a.waitingConfirmCount > 0 ? 1 : 2;
      const bHasDebt = b.unpaidCount > 0 ? 0 : b.waitingConfirmCount > 0 ? 1 : 2;
      if (aHasDebt !== bHasDebt) return aHasDebt - bHasDebt;

      const nameCmp = a.buyerName.toLowerCase().localeCompare(b.buyerName.toLowerCase(), 'id');
      if (nameCmp !== 0) return nameCmp;

      const aDate = getTimestampMs(a.orders[0]?.createdAt);
      const bDate = getTimestampMs(b.orders[0]?.createdAt);
      return aDate - bDate;
    });
  }, [shopOrders, orderSearch]);

  const unpaidShopOrders = useMemo(
    () =>
      shopOrders.filter(
        (o) => o.status === 'menunggu_pembayaran' || o.status === 'ditolak'
      ),
    [shopOrders]
  );

  // Prune owner confirmation selections if orders are confirmed or no longer pending confirmation
  useEffect(() => {
    setSelectedConfirmOrderIds((prev) => {
      const next = prev.filter((id) => {
        const o = shopOrders.find((ord) => ord.id === id);
        return Boolean(o && o.status === 'menunggu_konfirmasi');
      });
      return next.length === prev.length ? prev : next;
    });
  }, [shopOrders]);

  const confirmableOrdersInView = useMemo(
    () =>
      buyerOrderGroups
        .flatMap((g) => g.orders)
        .filter((o) => o.status === 'menunggu_konfirmasi'),
    [buyerOrderGroups]
  );

  const allConfirmableSelected =
    confirmableOrdersInView.length > 0 &&
    confirmableOrdersInView.every((o) => selectedConfirmOrderIds.includes(o.id));

  const confirmSelectionSummary = useMemo(() => {
    const entries: Array<{
      order: Order;
      payAmount: number;
    }> = [];

    for (const order of shopOrders) {
      if (order.status !== 'menunggu_konfirmasi') continue;
      if (!selectedConfirmOrderIds.includes(order.id)) continue;
      const remaining = getOrderRemainingAmount(order) || order.totalAmount;
      const payAmount =
        order.pendingPaymentAmount && order.pendingPaymentAmount > 0
          ? Math.min(remaining, order.pendingPaymentAmount)
          : remaining;
      entries.push({ order, payAmount });
    }

    const totalAmount = entries.reduce((s, e) => s + e.payAmount, 0);
    return {
      entries,
      totalAmount,
      hasSelection: entries.length > 0,
    };
  }, [shopOrders, selectedConfirmOrderIds]);

  const debtorsList = useMemo(() => {
    const q = debtSearch.trim().toLowerCase();
    const map = new Map<
      string,
      {
        buyerUid: string;
        buyerName: string;
        buyerRole: UserRole;
        totalDebt: number;
        unpaidQty: number;
        unpaidOrders: Order[];
      }
    >();
    for (const o of unpaidShopOrders) {
      if (q) {
        const itemNames = o.items.map((i) => i.name).join(' ');
        if (!`${o.buyerName} ${o.orderCode} ${itemNames}`.toLowerCase().includes(q)) {
          continue;
        }
      }
      const rem = getOrderRemainingAmount(o) || o.totalAmount;
      const qty = getOrderUnpaidQtyTotal(o);
      const existing = map.get(o.buyerUid);
      if (existing) {
        existing.totalDebt += rem;
        existing.unpaidQty += qty;
        existing.unpaidOrders.push(o);
      } else {
        map.set(o.buyerUid, {
          buyerUid: o.buyerUid,
          buyerName: o.buyerName || 'Pembeli',
          buyerRole: (o.buyerRole || 'member') as UserRole,
          totalDebt: rem,
          unpaidQty: qty,
          unpaidOrders: [o],
        });
      }
    }
    const list = Array.from(map.values());
    for (const d of list) {
      d.unpaidOrders.sort(
        (a, b) => getTimestampMs(a.createdAt) - getTimestampMs(b.createdAt)
      );
    }
    return list.sort((a, b) =>
      a.buyerName.toLowerCase().localeCompare(b.buyerName.toLowerCase(), 'id')
    );
  }, [unpaidShopOrders, debtSearch]);

  const totalShopDebt = useMemo(
    () =>
      unpaidShopOrders.reduce(
        (sum, o) => sum + (getOrderRemainingAmount(o) || o.totalAmount),
        0
      ),
    [unpaidShopOrders]
  );

  const pendingConfirmCount = shopOrders.filter(
    (o) => o.status === 'menunggu_konfirmasi'
  ).length;

  const resetProductForm = () => {
    setEditingProductId(null);
    setProdName('');
    setProdCategory('Makanan Berat');
    setProdPrice('15000');
    setProdDesc('');
    setProdImage('');
    setProdAvailable(true);
  };

  const handleEditProduct = (p: Product) => {
    setEditingProductId(p.id);
    setProdName(p.name);
    setProdCategory(p.category);
    setProdPrice(String(p.price));
    setProdDesc(p.description);
    setProdImage(p.imageUrl);
    setProdAvailable(p.isAvailable);
    setSubTab('products');
  };

  const handleProductPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 720, 0.76);
      setProdImage(compressed);
      setFeedback(null);
    } catch {
      setFeedback({ type: 'err', text: 'Gagal memproses foto produk.' });
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeUsaha) return;
    if (!prodName.trim()) {
      setFeedback({ type: 'err', text: 'Nama produk wajib diisi.' });
      return;
    }

    setSavingProduct(true);
    setFeedback(null);
    try {
      const payload = {
        name: prodName,
        description: prodDesc,
        category: prodCategory,
        price: Number(prodPrice) || 1000,
        imageUrl: prodImage,
        isAvailable: prodAvailable,
      };
      if (editingProductId) {
        await updateProduct(editingProductId, {
          ...payload,
          usahaName: activeUsaha.name,
        });
        setFeedback({ type: 'ok', text: `Produk "${prodName}" berhasil diperbarui.` });
      } else {
        await createProduct(activeUsaha, payload);
        setFeedback({ type: 'ok', text: `Produk "${prodName}" ditambahkan ke katalog.` });
      }
      resetProductForm();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan produk.',
      });
    } finally {
      setSavingProduct(false);
    }
  };

  const handleQrisUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    try {
      const compressed = await compressImageFile(file, 1000, 0.85);
      setQrisImage(compressed);

      const decoded =
        (await decodeQrisFromFile(file)) ||
        (await decodeQrisFromFile(compressed));

      if (decoded && decoded.startsWith('000201')) {
        setQrisPayload(decoded);
        const meta = parseQrisMetadata(decoded);
        setQrisMerchantName(meta.merchantName || activeUsaha?.name || '');
        setQrisNmid(meta.nmid || '');
        setFeedback({
          type: 'ok',
          text: `QRIS asli berhasil dibaca (${meta.merchantName || 'Merchant Terdeteksi'}). Tekan "Simpan Pengaturan Usaha & QRIS" untuk menyimpan.`,
        });
      } else {
        setFeedback({
          type: 'err',
          text: 'Gambar QRIS diunggah, namun kode QR belum terbaca otomatis. Pastikan gambar QRIS jelas atau tempel string QRIS di kolom bawah.',
        });
      }
    } catch {
      setFeedback({ type: 'err', text: 'Gagal membaca file gambar QRIS.' });
    }
  };

  const handleUseSampleQris = () => {
    const sample = createSampleStaticQris(usahaName || activeUsaha?.name || 'USAHA NIAGA');
    const meta = parseQrisMetadata(sample);
    setQrisPayload(sample);
    setQrisMerchantName(meta.merchantName);
    setQrisNmid(meta.nmid || 'ID1026540724691');
    setFeedback({
      type: 'err',
      text: 'Mode Simulasi Demo dimuat. Catatan: QRIS simulasi hanya untuk uji tampilan dan tidak bisa dibayar di m-banking/e-wallet asli. Unggah gambar QRIS asli Anda agar bisa di-scan.',
    });
  };

  const handleManualQrisPayloadChange = (val: string) => {
    setQrisPayload(val);
    if (val.trim().startsWith('000201')) {
      const meta = parseQrisMetadata(val);
      if (meta.merchantName) setQrisMerchantName(meta.merchantName);
      if (meta.nmid) setQrisNmid(meta.nmid);
    }
  };

  const handleSaveUsaha = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeUsaha) return;
    setSavingUsaha(true);
    setFeedback(null);
    try {
      await updateUsahaDetails(activeUsaha.id, {
        name: usahaName,
        address: usahaAddress,
        description: usahaDesc,
        isOpen: usahaOpen,
        qrisImage,
        qrisPayload,
        qrisMerchantName,
        qrisNmid,
      });
      setFeedback({
        type: 'ok',
        text: 'Profil usaha & konfigurasi QRIS berhasil disimpan.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan usaha.',
      });
    } finally {
      setSavingUsaha(false);
    }
  };

  const handleConfirmPayment = async (order: Order, approved: boolean) => {
    setBusyOrderId(order.id);
    setFeedback(null);
    try {
      await confirmOrderPayment(order, currentUser, approved, rejectReason);
      setRejectingOrderId(null);
      setRejectReason('');
      setSelectedConfirmOrderIds((prev) => prev.filter((id) => id !== order.id));
      const prevPaid = order.paidAmount || 0;
      const remaining = Math.max(0, order.totalAmount - prevPaid);
      const submitted =
        order.pendingPaymentAmount && order.pendingPaymentAmount > 0
          ? order.pendingPaymentAmount
          : remaining || order.totalAmount;
      const willBeFull = prevPaid + submitted >= order.totalAmount;
      setFeedback({
        type: 'ok',
        text: !approved
          ? `Pembayaran ${order.orderCode} ditolak dan dikembalikan ke pembeli (${order.buyerName}).`
          : willBeFull
            ? `Pembayaran ${order.orderCode} dikonfirmasi ("Sudah Bayar").`
            : `Pembayaran sebagian ${formatRupiah(submitted)} untuk ${order.orderCode} dikonfirmasi. Sisa tagihan: ${formatRupiah(Math.max(0, order.totalAmount - (prevPaid + submitted)))}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memperbarui status pembayaran.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleBatchConfirmPayments = async () => {
    if (!confirmSelectionSummary.hasSelection) return;
    setBatchConfirmBusy(true);
    setFeedback(null);
    try {
      const { count, totalConfirmed } = await confirmBatchOrderPayments(
        confirmSelectionSummary.entries.map((e) => ({ order: e.order })),
        currentUser
      );
      setSelectedConfirmOrderIds([]);
      setFeedback({
        type: 'ok',
        text: `${count} pesanan (${formatRupiah(totalConfirmed)}) berhasil dikonfirmasi "Sudah Bayar".`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal mengonfirmasi pembayaran terpilih.',
      });
    } finally {
      setBatchConfirmBusy(false);
    }
  };

  const toggleSelectAllConfirmable = () => {
    if (allConfirmableSelected) {
      setSelectedConfirmOrderIds([]);
    } else {
      setSelectedConfirmOrderIds(confirmableOrdersInView.map((o) => o.id));
    }
  };

  const toggleSelectBuyerOrders = (buyerOrders: Order[]) => {
    const confirmable = buyerOrders.filter(
      (o) => o.status === 'menunggu_konfirmasi'
    );
    if (confirmable.length === 0) return;
    const ids = confirmable.map((o) => o.id);
    const allChecked = ids.every((id) => selectedConfirmOrderIds.includes(id));

    if (allChecked) {
      setSelectedConfirmOrderIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedConfirmOrderIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  const toggleConfirmOrder = (orderId: string) => {
    setSelectedConfirmOrderIds((prev) =>
      prev.includes(orderId)
        ? prev.filter((id) => id !== orderId)
        : [...prev, orderId]
    );
  };

  const startEditOrder = (order: Order) => {
    setEditingOrderId(order.id);
    setEditOrderStatus(
      order.status === 'sudah_bayar'
        ? 'sudah_bayar'
        : order.status === 'ditolak'
          ? 'ditolak'
          : 'menunggu_pembayaran'
    );
    setEditOrderNote(order.rejectionReason || '');
    setFeedback(null);
  };

  const handleSaveOrderEdit = async (order: Order) => {
    setBusyOrderId(order.id);
    setFeedback(null);
    try {
      await updateOrderHistoryStatusByOwner(
        order,
        currentUser,
        editOrderStatus,
        editOrderNote
      );
      setEditingOrderId(null);
      setEditOrderNote('');
      setFeedback({
        type: 'ok',
        text:
          editOrderStatus === 'sudah_bayar'
            ? `Status pesanan ${order.orderCode} diperbarui menjadi "Sudah Bayar".`
            : editOrderStatus === 'ditolak'
              ? `Status pesanan ${order.orderCode} diperbarui menjadi "Belum Bayar (Ditolak)".`
              : `Status pesanan ${order.orderCode} diperbarui menjadi "Belum Bayar (Menunggu Pembayaran)".`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memperbarui status pesanan.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleDeleteOrder = async (order: Order) => {
    setBusyOrderId(order.id);
    setFeedback(null);
    try {
      await deleteOrderHistoryByOwner(order.id);
      setConfirmDeleteOrderId(null);
      if (editingOrderId === order.id) {
        setEditingOrderId(null);
      }
      setFeedback({
        type: 'ok',
        text: `Pesanan ${order.orderCode} (${order.buyerName}) berhasil dihapus.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus pesanan.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const toggleBuyerCard = (buyerKey: string, defaultExpanded: boolean) => {
    setExpandedOrderBuyers((prev) => {
      const current = prev[buyerKey] ?? defaultExpanded;
      return { ...prev, [buyerKey]: !current };
    });
  };

  const handlePurchaseQtyDelta = (productId: string, delta: number) => {
    setPurchaseQtyByProduct((prev) => {
      const current = prev[productId] || 0;
      const next = Math.max(0, Math.min(99, current + delta));
      if (next === 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: next };
    });
  };

  const openAddPurchaseForBuyer = (buyerUid?: string) => {
    setFeedback(null);
    if (buyerUid && availableBuyers.some((b) => b.uid === buyerUid)) {
      setPurchaseBuyerUid(buyerUid);
    } else if (!purchaseBuyerUid && availableBuyers.length > 0) {
      setPurchaseBuyerUid(availableBuyers[0].uid);
    }
    setShowAddPurchaseForm(true);
  };

  const handleSubmitOwnerPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeUsaha) return;
    if (!selectedPurchaseBuyer) {
      setFeedback({
        type: 'err',
        text: 'Pilih pembeli terlebih dahulu (tidak boleh usaha sendiri).',
      });
      return;
    }
    if (
      selectedPurchaseBuyer.uid === currentUser.uid ||
      selectedPurchaseBuyer.uid === activeUsaha.ownerUid
    ) {
      setFeedback({
        type: 'err',
        text: 'Pemilik usaha tidak dapat menambahkan barang belanjaan untuk usahanya sendiri.',
      });
      return;
    }
    if (selectedPurchaseItems.length === 0) {
      setFeedback({
        type: 'err',
        text: 'Pilih minimal 1 produk yang dibeli.',
      });
      return;
    }

    setSavingPurchase(true);
    setFeedback(null);
    try {
      const created = await createOrderByOwnerForBuyer(
        currentUser,
        activeUsaha,
        selectedPurchaseBuyer,
        selectedPurchaseItems,
        purchaseNotes,
        { markAsPaid: purchaseMarkPaid }
      );
      setExpandedOrderBuyers((prev) => ({
        ...prev,
        [selectedPurchaseBuyer.uid]: true,
      }));
      setPurchaseQtyByProduct({});
      setPurchaseNotes('');
      setPurchaseMarkPaid(false);
      setShowAddPurchaseForm(false);
      setFeedback({
        type: 'ok',
        text: `Belanjaan ${created.orderCode} untuk ${selectedPurchaseBuyer.name} (${formatRupiah(created.totalAmount)}) dicatat sebagai ${purchaseMarkPaid ? 'Sudah Bayar' : 'Belum Bayar'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal mencatat barang belanjaan pembeli.',
      });
    } finally {
      setSavingPurchase(false);
    }
  };

  const handleAddOrderQtyDelta = (productId: string, delta: number) => {
    setAddOrderItemQty((prev) => {
      const current = prev[productId] || 0;
      const next = Math.max(0, Math.min(99, current + delta));
      if (next === 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: next };
    });
  };

  const openAddItemsToOrder = (order: Order) => {
    setFeedback(null);
    setEditingOrderId(null);
    setRejectingOrderId(null);
    setConfirmDeleteOrderId(null);
    if (addingToOrderId === order.id) {
      setAddingToOrderId(null);
      setAddOrderItemQty({});
      setAddOrderNote('');
      return;
    }
    setAddingToOrderId(order.id);
    setAddOrderItemQty({});
    setAddOrderNote('');
  };

  const handleSaveAddedItemsToOrder = async (order: Order) => {
    if (!activeUsaha) return;
    const addedItems: OrderItem[] = [];
    for (const p of activeUsahaProducts) {
      const qty = addOrderItemQty[p.id] || 0;
      if (qty > 0) {
        addedItems.push({
          productId: p.id,
          name: p.name,
          price: p.price,
          qty,
          subtotal: p.price * qty,
          imageUrl: p.imageUrl || '',
        });
      }
    }
    if (addedItems.length === 0) {
      setFeedback({
        type: 'err',
        text: 'Pilih minimal 1 produk yang akan ditambahkan ke pesanan ini.',
      });
      return;
    }

    setBusyOrderId(order.id);
    setFeedback(null);
    try {
      const { nextTotalAmount, addedSubtotal } = await addItemsToOrderByOwner(
        order,
        currentUser,
        activeUsaha,
        addedItems,
        addOrderNote
      );
      setAddingToOrderId(null);
      setAddOrderItemQty({});
      setAddOrderNote('');
      setFeedback({
        type: 'ok',
        text: `Berhasil menambahkan item (${formatRupiah(addedSubtotal)}) ke pesanan ${order.orderCode} milik ${order.buyerName}. Total baru: ${formatRupiah(nextTotalAmount)}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menambahkan item ke pesanan.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  if (!activeUsaha) {
    return (
      <div className="bg-white border border-[#E5E2DC] rounded-xl p-12 text-center space-y-3">
        <Store className="w-10 h-10 mx-auto text-[#9CA3AF]" />
        <h2 className="text-xl font-bold text-[#14171A]">Belum Ada Usaha Terhubung</h2>
        <p className="text-sm text-[#4B5563] max-w-md mx-auto">
          {currentUser.role === 'super_admin'
            ? 'Belum ada usaha terdaftar. Super Admin dapat membuat usaha baru melalui Pusat Admin atau memuat contoh.'
            : 'Akun Pemilik Usaha Anda sedang menunggu persetujuan dari Super Admin.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#E5E2DC]">
        <div>
          <p className="text-xs text-[#6B7280]">
            Dasbor Pemilik Usaha · {activeUsaha.ownerName}
          </p>
          <h2 className="text-2xl font-bold text-[#14171A]">{activeUsaha.name}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {myUsahas.length > 1 && (
            <select
              value={activeUsaha.id}
              onChange={(e) => setSelectedUsahaId(e.target.value)}
              className="px-3 py-2 text-xs font-medium bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
            >
              {myUsahas.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center gap-1 p-1 bg-[#EDEAE4] rounded-lg overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setSubTab('orders')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'orders'
                  ? 'bg-white text-[#14171A] shadow-xs'
                  : 'text-[#4B5563] hover:text-[#14171A]'
              }`}
            >
              Pesanan{pendingConfirmCount > 0 ? ` (${pendingConfirmCount} baru)` : shopOrders.length > 0 ? ` (${shopOrders.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('hutang')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'hutang'
                  ? 'bg-white text-[#14171A] shadow-xs'
                  : 'text-[#4B5563] hover:text-[#14171A]'
              }`}
            >
              Hutang Member{debtorsList.length > 0 ? ` (${debtorsList.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('products')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'products'
                  ? 'bg-white text-[#14171A] shadow-xs'
                  : 'text-[#4B5563] hover:text-[#14171A]'
              }`}
            >
              Tambah Produk ({usahaProducts.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('qris')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'qris'
                  ? 'bg-white text-[#14171A] shadow-xs'
                  : 'text-[#4B5563] hover:text-[#14171A]'
              }`}
            >
              Upload QRIS &amp; Profil
            </button>
          </div>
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

      {/* TAB 1: PESANAN (GROUPED PER BUYER COLLAPSIBLE CARDS + SEARCH + BATCH/PARTIAL CONFIRM) */}
      {subTab === 'orders' && (
        <div className="space-y-4 pb-20">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs text-[#6B7280]">
                Pesanan dikelompokkan per pembeli dan diurutkan berdasarkan tanggal. Pesanan terhutang tampil paling atas dengan warna merah.
              </p>
              {confirmableOrdersInView.length > 0 && (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#14171A] cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={allConfirmableSelected}
                    onChange={toggleSelectAllConfirmable}
                    className="w-4 h-4 rounded border-[#D1D5DB] text-[#15803D] focus:ring-[#15803D] cursor-pointer"
                  />
                  <span>
                    Pilih Semua Menunggu Konfirmasi ({confirmableOrdersInView.length})
                  </span>
                </label>
              )}
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  if (showAddPurchaseForm) {
                    setShowAddPurchaseForm(false);
                  } else {
                    openAddPurchaseForBuyer();
                  }
                }}
                className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showAddPurchaseForm
                    ? 'bg-[#EDEAE4] text-[#14171A]'
                    : 'bg-[#0F766E] text-white hover:bg-[#115E59]'
                }`}
              >
                <UserPlus className="w-4 h-4" />
                <span>
                  {showAddPurchaseForm
                    ? 'Tutup Form Belanjaan'
                    : '+ Tambah Belanjaan Pembeli'}
                </span>
              </button>

              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-[#6B7280] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Cari nama pembeli, kode, atau produk..."
                  className="w-full pl-10 pr-4 py-2 text-sm bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>
          </div>

          {showAddPurchaseForm && (
            <form
              onSubmit={handleSubmitOwnerPurchase}
              className="bg-white border border-[#99F6E4] rounded-xl p-5 space-y-4 shadow-xs"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E5E2DC]">
                <div className="flex items-start gap-2.5">
                  <ShoppingCart className="w-5 h-5 text-[#0F766E] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-[#14171A]">
                      Tambah Barang Belanjaan Pembeli
                    </h3>
                    <p className="text-xs text-[#6B7280]">
                      Catat belanjaan user lain (Super Admin, Pemilik Usaha lain, atau Member). Anda tidak dapat mencatat belanjaan untuk usaha sendiri.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddPurchaseForm(false)}
                  className="text-xs font-medium text-[#6B7280] hover:text-[#14171A] self-start sm:self-auto cursor-pointer"
                >
                  Tutup
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#374151]">
                    Pilih Pembeli
                  </label>
                  {availableBuyers.length === 0 ? (
                    <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg text-xs text-[#92400E]">
                      Belum ada user lain yang aktif. Super Admin, Pemilik Usaha lain, atau Member yang sudah aktif akan muncul otomatis di daftar ini.
                    </div>
                  ) : (
                    <select
                      required
                      value={purchaseBuyerUid}
                      onChange={(e) => setPurchaseBuyerUid(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                    >
                      <option value="">-- Pilih pembeli --</option>
                      {availableBuyers.map((b) => (
                        <option key={b.uid} value={b.uid}>
                          {b.name} ({getRoleLabel(b.role)})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#374151]">
                    Status Pembayaran Awal
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPurchaseMarkPaid(false)}
                      className={`px-3 py-2 text-xs font-semibold rounded-lg border text-center cursor-pointer transition-colors ${
                        !purchaseMarkPaid
                          ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                          : 'bg-white border-[#E5E2DC] text-[#4B5563] hover:bg-[#F8F7F4]'
                      }`}
                    >
                      Belum Bayar (Tagihan)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPurchaseMarkPaid(true)}
                      className={`px-3 py-2 text-xs font-semibold rounded-lg border text-center cursor-pointer transition-colors ${
                        purchaseMarkPaid
                          ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                          : 'bg-white border-[#E5E2DC] text-[#4B5563] hover:bg-[#F8F7F4]'
                      }`}
                    >
                      Sudah Bayar (Lunas)
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#374151]">
                  Pilih Barang Belanjaan ({activeUsahaProducts.length} produk aktif)
                </label>
                {activeUsahaProducts.length === 0 ? (
                  <div className="p-4 bg-[#F8F7F4] border border-[#E5E2DC] rounded-lg text-xs text-[#6B7280]">
                    Belum ada produk aktif di usaha ini. Tambahkan produk terlebih dahulu di tab Tambah Produk.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-64 overflow-y-auto pr-1">
                    {activeUsahaProducts.map((prod) => {
                      const qty = purchaseQtyByProduct[prod.id] || 0;
                      return (
                        <div
                          key={prod.id}
                          className={`flex items-center justify-between gap-3 p-3 rounded-lg border transition-colors ${
                            qty > 0
                              ? 'bg-[#F0FDFA] border-[#99F6E4]'
                              : 'bg-[#F8F7F4]/60 border-[#E5E2DC]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-[#14171A] truncate">
                              {prod.name}
                            </p>
                            <p className="text-xs font-mono tabular-nums text-[#0F766E]">
                              {formatRupiah(prod.price)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handlePurchaseQtyDelta(prod.id, -1)}
                              disabled={qty === 0}
                              aria-label={`Kurangi ${prod.name}`}
                              className="w-7 h-7 flex items-center justify-center rounded-md border border-[#E5E2DC] bg-white text-[#14171A] hover:bg-[#EDEAE4] disabled:opacity-40 cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-6 text-center text-xs font-mono font-bold tabular-nums">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => handlePurchaseQtyDelta(prod.id, 1)}
                              aria-label={`Tambah ${prod.name}`}
                              className="w-7 h-7 flex items-center justify-center rounded-md border border-[#0F766E] bg-[#0F766E] text-white hover:bg-[#115E59] cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-2 border-t border-[#E5E2DC]">
                <div className="flex-1 space-y-1.5">
                  <label className="block text-xs font-semibold text-[#374151]">
                    Catatan (opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={purchaseNotes}
                    onChange={(e) => setPurchaseNotes(e.target.value)}
                    placeholder="Mis. titip ambil di kasir atau catatan belanja"
                    className="w-full px-3.5 py-2 text-xs bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                  <div className="text-left sm:text-right">
                    <p className="text-[11px] text-[#6B7280]">
                      Total ({selectedPurchaseItems.reduce((s, i) => s + i.qty, 0)} item)
                    </p>
                    <p className="text-base font-bold font-mono tabular-nums text-[#14171A]">
                      {formatRupiah(purchaseDraftTotal)}
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={
                      savingPurchase ||
                      !selectedPurchaseBuyer ||
                      selectedPurchaseItems.length === 0
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>
                      {savingPurchase ? 'Menyimpan...' : 'Catat Belanjaan'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {buyerOrderGroups.length === 0 ? (
            <div className="bg-white border border-[#E5E2DC] rounded-xl p-10 text-center text-sm text-[#6B7280]">
              {orderSearch.trim()
                ? 'Tidak ditemukan pesanan dengan nama pembeli tersebut.'
                : 'Belum ada pesanan masuk untuk usaha ini.'}
            </div>
          ) : (
            <div className="space-y-3">
              {buyerOrderGroups.map((group) => {
                const hasActionNeeded =
                  group.unpaidCount > 0 || group.waitingConfirmCount > 0;
                const isExpanded =
                  expandedOrderBuyers[group.buyerKey] ?? hasActionNeeded;
                const groupConfirmable = group.orders.filter(
                  (o) => o.status === 'menunggu_konfirmasi'
                );
                const groupAllChecked =
                  groupConfirmable.length > 0 &&
                  groupConfirmable.every((o) =>
                    selectedConfirmOrderIds.includes(o.id)
                  );

                return (
                  <div
                    key={group.buyerKey}
                    className={`bg-white border rounded-xl overflow-hidden transition-colors ${
                      group.unpaidCount > 0
                        ? 'border-[#FECACA]'
                        : 'border-[#E5E2DC]'
                    }`}
                  >
                    {/* Buyer Collapsible Card Header */}
                    <div
                      className={`px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                        group.unpaidCount > 0
                          ? 'bg-[#FEF2F2]/70 hover:bg-[#FEF2F2]'
                          : 'bg-[#F8F7F4]/60 hover:bg-[#F8F7F4]'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        {groupConfirmable.length > 0 && (
                          <input
                            type="checkbox"
                            checked={groupAllChecked}
                            onChange={() => toggleSelectBuyerOrders(group.orders)}
                            aria-label={`Pilih semua pesanan menunggu konfirmasi dari ${group.buyerName}`}
                            className="mt-1 w-4 h-4 rounded border-[#D1D5DB] text-[#15803D] focus:ring-[#15803D] cursor-pointer shrink-0"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => toggleBuyerCard(group.buyerKey, hasActionNeeded)}
                          className="flex-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left cursor-pointer min-w-0"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-base font-bold text-[#14171A] truncate">
                                {group.buyerName}
                              </h3>
                              <span className="text-xs text-[#6B7280]">
                                ({getRoleLabel(group.buyerRole)})
                              </span>
                              {group.waitingConfirmCount > 0 && (
                                <span className="text-xs font-semibold text-[#B45309]">
                                  · {group.waitingConfirmCount} menunggu konfirmasi
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#6B7280]">
                              {group.orders.length} pesanan
                              {group.unpaidCount > 0
                                ? ` · ${group.unpaidCount} belum lunas`
                                : ' · Semua terbayar'}
                            </p>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                            {group.unpaidDebt > 0 ? (
                              <span className="text-sm font-mono tabular-nums font-bold text-[#DC2626]">
                                Hutang: {formatRupiah(group.unpaidDebt)}
                              </span>
                            ) : (
                              <span className="text-xs font-semibold text-[#15803D]">
                                Lunas
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E]">
                              <span>{isExpanded ? 'Tutup' : 'Buka'}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </span>
                          </div>
                        </button>
                        {group.buyerUid &&
                          group.buyerUid !== currentUser.uid &&
                          group.buyerUid !== activeUsaha.ownerUid && (
                            <button
                              type="button"
                              onClick={() => openAddPurchaseForBuyer(group.buyerUid)}
                              className="px-2.5 py-1.5 text-[11px] font-semibold text-[#0F766E] bg-white border border-[#99F6E4] rounded-lg hover:bg-[#F0FDFA] cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                            >
                              + Tambah Belanjaan
                            </button>
                          )}
                      </div>
                    </div>

                    {/* Buyer Orders List (Pull-down content) */}
                    {isExpanded && (
                      <div className="p-4 space-y-3 border-t border-[#E5E2DC] bg-white">
                        {group.orders.map((order) => {
                          const isUnpaid =
                            order.status === 'menunggu_pembayaran' ||
                            order.status === 'ditolak';
                          const isWaitingConfirm = order.status === 'menunggu_konfirmasi';
                          const canConfirm = isWaitingConfirm;
                          const canDelete =
                            order.status === 'sudah_bayar' || order.status === 'ditolak';
                          const canAddItemsToOrder =
                            (order.status === 'menunggu_pembayaran' ||
                              order.status === 'ditolak') &&
                            Boolean(order.buyerUid) &&
                            order.buyerUid !== currentUser.uid &&
                            order.buyerUid !== activeUsaha.ownerUid;
                          const isRejecting = rejectingOrderId === order.id;
                          const isEditing = editingOrderId === order.id;
                          const isAddingItems = addingToOrderId === order.id;
                          const remaining = getOrderRemainingAmount(order) || order.totalAmount;
                          const paidSet = new Set(getOrderPaidItemIndices(order));
                          const isOrderChecked = selectedConfirmOrderIds.includes(order.id);
                          const hasSpecificPending =
                            isWaitingConfirm &&
                            Array.isArray(order.pendingItemIndices) &&
                            order.pendingItemIndices.length > 0;
                          const isBuyerPaidAllRemaining =
                            isWaitingConfirm &&
                            (!Array.isArray(order.pendingItemIndices) ||
                              order.pendingItemIndices.length === 0);

                          return (
                            <div
                              key={order.id}
                              className={`rounded-xl border p-4 space-y-3 transition-colors ${
                                isUnpaid
                                  ? 'bg-[#FEF2F2] border-[#FECACA]'
                                  : isWaitingConfirm
                                    ? 'bg-[#FFFBEB] border-[#FDE68A]'
                                    : 'bg-[#F8F7F4]/60 border-[#E5E2DC]'
                              }`}
                            >
                              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                                <div className="space-y-1.5 min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280]">
                                    {canConfirm && (
                                      <input
                                        type="checkbox"
                                        checked={isOrderChecked}
                                        onChange={() => toggleConfirmOrder(order.id)}
                                        aria-label={`Pilih pesanan ${order.orderCode}`}
                                        className="w-4 h-4 rounded border-[#D1D5DB] text-[#15803D] focus:ring-[#15803D] cursor-pointer"
                                      />
                                    )}
                                    <span className="font-mono font-bold text-[#14171A]">
                                      {order.orderCode}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span>{formatDateTime(order.createdAt)}</span>
                                    {order.payLater && order.status === 'menunggu_pembayaran' && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="font-semibold text-[#DC2626]">
                                          Bayar Nanti
                                        </span>
                                      </>
                                    )}
                                  </div>

                                  {/* Product Items List (read-only checkboxes reflecting paid status) */}
                                  <div className="space-y-1 pt-0.5">
                                    {order.items.map((item, idx) => {
                                      const isPaidItem =
                                        order.status === 'sudah_bayar' || paidSet.has(idx);
                                      const isPendingItem =
                                        !isPaidItem &&
                                        isWaitingConfirm &&
                                        (hasSpecificPending
                                          ? order.pendingItemIndices!.includes(idx)
                                          : isBuyerPaidAllRemaining);
                                      const isItemChecked = isPaidItem || isPendingItem;

                                      return (
                                        <div
                                          key={`${order.id}-item-${idx}`}
                                          className={`flex items-center justify-between gap-4 text-xs rounded px-2 py-1 select-none ${
                                            isPaidItem
                                              ? 'bg-[#F0FDF4]/60'
                                              : isPendingItem
                                                ? 'bg-[#ECFDF5]/60'
                                                : ''
                                          }`}
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            <input
                                              type="checkbox"
                                              checked={isItemChecked}
                                              disabled
                                              readOnly
                                              aria-label={`${item.name} (${isPaidItem ? 'Sudah Dibayar' : isPendingItem ? 'Dibayar Pembeli' : 'Belum Dibayar'})`}
                                              className="w-3.5 h-3.5 rounded border-[#D1D5DB] text-[#15803D] opacity-90 cursor-not-allowed"
                                            />
                                            <span
                                              className={`font-medium truncate ${
                                                isPaidItem
                                                  ? 'line-through text-[#15803D]'
                                                  : isPendingItem
                                                    ? 'text-[#0F766E]'
                                                    : 'text-[#14171A]'
                                              }`}
                                            >
                                              {item.name} ({item.qty}x @ {formatRupiah(item.price)})
                                              {isPaidItem
                                                ? ' · Sudah Dibayar ✓'
                                                : isPendingItem
                                                  ? ' · Dibayar Pembeli'
                                                  : ''}
                                            </span>
                                          </div>
                                          <span
                                            className={`font-mono tabular-nums font-semibold shrink-0 ${
                                              isPaidItem
                                                ? 'line-through text-[#15803D]'
                                                : isPendingItem
                                                  ? 'text-[#0F766E]'
                                                  : 'text-[#14171A]'
                                            }`}
                                          >
                                            {formatRupiah(item.subtotal)}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>

                                  {order.notes && (
                                    <p className="text-xs text-[#4B5563]">
                                      Catatan: {order.notes}
                                    </p>
                                  )}

                                  <div className="flex flex-wrap items-center gap-4 pt-1">
                                    <OrderStatusText
                                      status={order.status}
                                      paidAmount={order.paidAmount}
                                      totalAmount={order.totalAmount}
                                    />
                                    {isWaitingConfirm && order.buyerPaidAt && (
                                      <span className="text-xs text-[#6B7280]">
                                        Pembeli klik bayar: {formatDateTime(order.buyerPaidAt)}
                                      </span>
                                    )}
                                  </div>

                                  {order.status === 'ditolak' && order.rejectionReason && (
                                    <p className="text-xs font-medium text-[#DC2626]">
                                      Alasan: {order.rejectionReason}
                                    </p>
                                  )}

                                  {((order.paidAmount || 0) > 0 ||
                                    (order.pendingPaymentAmount || 0) > 0) && (
                                    <div className="flex flex-wrap items-center gap-3 text-xs pt-0.5">
                                      {(order.paidAmount || 0) > 0 && (
                                        <span className="font-medium text-[#15803D]">
                                          Sudah terbayar: {formatRupiah(order.paidAmount || 0)}
                                        </span>
                                      )}
                                      {isWaitingConfirm &&
                                        (order.pendingPaymentAmount || 0) > 0 &&
                                        (order.pendingPaymentAmount || 0) < order.totalAmount && (
                                          <span className="font-semibold text-[#0F766E]">
                                            Nominal konfirmasi ini:{' '}
                                            {formatRupiah(order.pendingPaymentAmount || 0)}
                                          </span>
                                        )}
                                    </div>
                                  )}
                                </div>

                                {/* Right Column: Amount & Action Controls */}
                                <div className="flex flex-col sm:items-end gap-2.5 shrink-0">
                                  <div className="sm:text-right">
                                    <p className="text-[11px] text-[#6B7280]">
                                      {isWaitingConfirm &&
                                      (order.pendingPaymentAmount || 0) > 0 &&
                                      (order.pendingPaymentAmount || 0) < order.totalAmount
                                        ? 'Bayar Sebagian'
                                        : isUnpaid
                                          ? 'Sisa Hutang'
                                          : 'Total Pesanan'}
                                    </p>
                                    <p
                                      className={`text-base font-bold font-mono tabular-nums ${
                                        isUnpaid ? 'text-[#DC2626]' : 'text-[#14171A]'
                                      }`}
                                    >
                                      {formatRupiah(
                                        isWaitingConfirm &&
                                          (order.pendingPaymentAmount || 0) > 0
                                          ? order.pendingPaymentAmount || 0
                                          : isUnpaid
                                            ? remaining
                                            : order.totalAmount
                                      )}
                                    </p>
                                  </div>

                                  {!isEditing && (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {canConfirm && (
                                        <>
                                          <button
                                            type="button"
                                            disabled={busyOrderId === order.id}
                                            onClick={() => handleConfirmPayment(order, true)}
                                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#15803D] rounded-lg hover:bg-[#166534] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                                          >
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                            <span>
                                              {isWaitingConfirm &&
                                              (order.pendingPaymentAmount || 0) > 0 &&
                                              (order.pendingPaymentAmount || 0) < order.totalAmount
                                                ? `Konfirmasi Sudah Bayar (${formatRupiah(order.pendingPaymentAmount || 0)})`
                                                : 'Konfirmasi Sudah Bayar'}
                                            </span>
                                          </button>
                                          <button
                                            type="button"
                                            disabled={busyOrderId === order.id}
                                            onClick={() =>
                                              setRejectingOrderId(
                                                isRejecting ? null : order.id
                                              )
                                            }
                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#DC2626] bg-white border border-[#FECACA] rounded-lg hover:bg-[#FEE2E2] cursor-pointer whitespace-nowrap"
                                          >
                                            <XCircle className="w-3.5 h-3.5" />
                                            <span>Tolak</span>
                                          </button>
                                        </>
                                      )}

                                      {canAddItemsToOrder && (
                                        <button
                                          type="button"
                                          disabled={busyOrderId === order.id}
                                          onClick={() => openAddItemsToOrder(order)}
                                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer whitespace-nowrap ${
                                            isAddingItems
                                              ? 'bg-[#0F766E] text-white border-[#0F766E]'
                                              : 'bg-white text-[#0F766E] border-[#99F6E4] hover:bg-[#F0FDFA]'
                                          }`}
                                        >
                                          <Plus className="w-3.5 h-3.5" />
                                          <span>Tambah Pesanan</span>
                                        </button>
                                      )}

                                      <button
                                        type="button"
                                        onClick={() => {
                                          setConfirmDeleteOrderId(null);
                                          setAddingToOrderId(null);
                                          startEditOrder(order);
                                        }}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#14171A] bg-white border border-[#E5E2DC] rounded-lg hover:bg-[#EDEAE4] cursor-pointer"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                        <span>Edit</span>
                                      </button>

                                      {canDelete &&
                                        (confirmDeleteOrderId === order.id ? (
                                          <>
                                            <button
                                              type="button"
                                              disabled={busyOrderId === order.id}
                                              onClick={() => handleDeleteOrder(order)}
                                              className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#DC2626] rounded-lg hover:bg-[#B91C1C] disabled:opacity-60 cursor-pointer"
                                            >
                                              {busyOrderId === order.id
                                                ? 'Menghapus...'
                                                : 'Yakin Hapus'}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setConfirmDeleteOrderId(null)
                                              }
                                              className="px-2.5 py-1.5 text-xs font-medium text-[#4B5563] bg-white border border-[#E5E2DC] rounded-lg hover:bg-[#EDEAE4] cursor-pointer"
                                            >
                                              Batal
                                            </button>
                                          </>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setConfirmDeleteOrderId(order.id)
                                            }
                                            aria-label={`Hapus pesanan ${order.orderCode}`}
                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#DC2626] bg-white border border-[#FECACA] rounded-lg hover:bg-[#FEE2E2] cursor-pointer"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                            <span>Hapus</span>
                                          </button>
                                        ))}
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* Inline Reject Input */}
                              {isRejecting && (
                                <div className="pt-3 border-t border-[#E5E2DC] flex flex-col sm:flex-row gap-2">
                                  <input
                                    type="text"
                                    value={rejectReason}
                                    onChange={(e) => setRejectReason(e.target.value)}
                                    maxLength={240}
                                    placeholder="Alasan (mis. dana belum terlihat di mutasi QRIS)"
                                    className="flex-1 px-3 py-2 text-xs bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#DC2626]"
                                  />
                                  <button
                                    type="button"
                                    disabled={busyOrderId === order.id}
                                    onClick={() => handleConfirmPayment(order, false)}
                                    className="px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] rounded-lg hover:bg-[#B91C1C] cursor-pointer whitespace-nowrap"
                                  >
                                    Kirim Penolakan
                                  </button>
                                </div>
                              )}

                              {/* Inline Edit Status Form */}
                              {isEditing && (
                                <div className="pt-3 border-t border-[#E5E2DC] space-y-2.5 max-w-md">
                                  <div className="space-y-1">
                                    <label className="block text-[11px] font-semibold text-[#374151]">
                                      Ubah Status Pembayaran
                                    </label>
                                    <select
                                      value={editOrderStatus}
                                      onChange={(e) =>
                                        setEditOrderStatus(
                                          e.target.value as
                                            | 'sudah_bayar'
                                            | 'ditolak'
                                            | 'menunggu_pembayaran'
                                        )
                                      }
                                      className="w-full px-3 py-1.5 text-xs bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                                    >
                                      <option value="sudah_bayar">Sudah Bayar</option>
                                      <option value="ditolak">
                                        Belum Bayar (Ditolak / Dikembalikan)
                                      </option>
                                      <option value="menunggu_pembayaran">
                                        Belum Bayar (Menunggu Pembayaran)
                                      </option>
                                    </select>
                                  </div>
                                  {editOrderStatus !== 'sudah_bayar' && (
                                    <input
                                      type="text"
                                      value={editOrderNote}
                                      onChange={(e) => setEditOrderNote(e.target.value)}
                                      maxLength={240}
                                      placeholder="Catatan (opsional, mis. belum masuk mutasi)"
                                      className="w-full px-3 py-1.5 text-xs bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                                    />
                                  )}
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={busyOrderId === order.id}
                                      onClick={() => handleSaveOrderEdit(order)}
                                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-60 cursor-pointer"
                                    >
                                      {busyOrderId === order.id ? 'Menyimpan...' : 'Simpan'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingOrderId(null)}
                                      className="px-3 py-1.5 text-xs font-medium text-[#4B5563] bg-white border border-[#E5E2DC] rounded-lg hover:bg-[#EDEAE4] cursor-pointer"
                                    >
                                      Batal
                                    </button>
                                  </div>
                                </div>
                              )}

                              {/* Inline Add Items to Existing Order */}
                              {isAddingItems && (
                                <div className="pt-3 border-t border-[#99F6E4] space-y-3">
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="text-xs font-bold text-[#0F766E]">
                                      Tambahkan Item ke Pesanan {order.orderCode} ({order.buyerName})
                                    </p>
                                    <button
                                      type="button"
                                      onClick={() => setAddingToOrderId(null)}
                                      className="text-xs font-medium text-[#6B7280] hover:text-[#14171A] cursor-pointer"
                                    >
                                      Batal
                                    </button>
                                  </div>

                                  {activeUsahaProducts.length === 0 ? (
                                    <p className="text-xs text-[#6B7280]">
                                      Belum ada produk aktif di usaha ini.
                                    </p>
                                  ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-1">
                                      {activeUsahaProducts.map((prod) => {
                                        const qty = addOrderItemQty[prod.id] || 0;
                                        return (
                                          <div
                                            key={`add-${order.id}-${prod.id}`}
                                            className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border ${
                                              qty > 0
                                                ? 'bg-[#F0FDFA] border-[#99F6E4]'
                                                : 'bg-white border-[#E5E2DC]'
                                            }`}
                                          >
                                            <div className="min-w-0 flex-1">
                                              <p className="text-xs font-semibold text-[#14171A] truncate">
                                                {prod.name}
                                              </p>
                                              <p className="text-[11px] font-mono tabular-nums text-[#0F766E]">
                                                {formatRupiah(prod.price)}
                                              </p>
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0">
                                              <button
                                                type="button"
                                                disabled={qty === 0}
                                                onClick={() =>
                                                  handleAddOrderQtyDelta(prod.id, -1)
                                                }
                                                aria-label={`Kurangi ${prod.name}`}
                                                className="w-6 h-6 flex items-center justify-center rounded border border-[#E5E2DC] bg-white text-[#14171A] hover:bg-[#EDEAE4] disabled:opacity-40 cursor-pointer"
                                              >
                                                <Minus className="w-3 h-3" />
                                              </button>
                                              <span className="w-5 text-center text-xs font-mono font-bold tabular-nums">
                                                {qty}
                                              </span>
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handleAddOrderQtyDelta(prod.id, 1)
                                                }
                                                aria-label={`Tambah ${prod.name}`}
                                                className="w-6 h-6 flex items-center justify-center rounded border border-[#0F766E] bg-[#0F766E] text-white hover:bg-[#115E59] cursor-pointer"
                                              >
                                                <Plus className="w-3 h-3" />
                                              </button>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}

                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                    <input
                                      type="text"
                                      maxLength={150}
                                      value={addOrderNote}
                                      onChange={(e) => setAddOrderNote(e.target.value)}
                                      placeholder="Catatan tambahan (opsional)"
                                      className="flex-1 px-3 py-1.5 text-xs bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                                    />
                                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                                      <span className="text-xs font-mono font-bold text-[#0F766E]">
                                        +
                                        {formatRupiah(
                                          activeUsahaProducts.reduce(
                                            (sum, p) =>
                                              sum +
                                              (addOrderItemQty[p.id] || 0) * p.price,
                                            0
                                          )
                                        )}
                                      </span>
                                      <button
                                        type="button"
                                        disabled={
                                          busyOrderId === order.id ||
                                          Object.values(addOrderItemQty).every(
                                            (q) => !q
                                          )
                                        }
                                        onClick={() => handleSaveAddedItemsToOrder(order)}
                                        className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                      >
                                        {busyOrderId === order.id
                                          ? 'Menyimpan...'
                                          : 'Simpan Tambahan'}
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {confirmSelectionSummary.hasSelection && (
            <div className="sticky bottom-4 z-20 bg-white/95 backdrop-blur border border-[#BBF7D0] shadow-lg rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-[#14171A]">
                  {confirmSelectionSummary.entries.length} pesanan dipilih untuk konfirmasi pembayaran
                </p>
                <p className="text-sm font-bold text-[#15803D] font-mono tabular-nums">
                  Total nominal dikonfirmasi: {formatRupiah(confirmSelectionSummary.totalAmount)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={batchConfirmBusy}
                  onClick={() => {
                    setSelectedConfirmOrderIds([]);
                  }}
                  className="px-3 py-2 text-xs font-medium text-[#4B5563] bg-white border border-[#E5E2DC] rounded-lg hover:bg-[#EDEAE4] cursor-pointer disabled:opacity-60"
                >
                  Batal Pilih
                </button>
                <button
                  type="button"
                  disabled={batchConfirmBusy}
                  onClick={handleBatchConfirmPayments}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803D] rounded-lg hover:bg-[#166534] cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {batchConfirmBusy
                      ? 'Mengonfirmasi...'
                      : `Konfirmasi Sudah Bayar (${formatRupiah(confirmSelectionSummary.totalAmount)})`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: HUTANG MEMBER */}
      {subTab === 'hutang' && (
        <div className="space-y-4">
          <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-[#991B1B]">
                Rekapitulasi Hutang Member · Total {formatRupiah(totalShopDebt)}
              </h3>
              <p className="text-xs text-[#B91C1C] mt-0.5">
                Daftar member atau pembeli yang memiliki tagihan belum dibayar di usaha ini. Klik untuk buka/tutup rincian produk.
              </p>
            </div>
            <span className="px-3 py-1 text-xs font-semibold text-[#DC2626] bg-white border border-[#FECACA] rounded-lg self-start sm:self-auto">
              {debtorsList.length} Pembeli Berhutang
            </span>
          </div>

          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-[#6B7280] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={debtSearch}
              onChange={(e) => setDebtSearch(e.target.value)}
              placeholder="Cari nama member berhutang..."
              className="w-full pl-10 pr-4 py-2 text-sm bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          {debtorsList.length === 0 ? (
            <div className="bg-white border border-[#E5E2DC] rounded-xl p-12 text-center text-sm text-[#6B7280]">
              {debtSearch.trim()
                ? 'Tidak ditemukan member berhutang dengan nama tersebut.'
                : 'Tidak ada piutang atau hutang aktif dari pembeli di usaha ini.'}
            </div>
          ) : (
            <div className="space-y-3">
              {debtorsList.map((debtor) => {
                const isExpanded = expandedDebtorUid === debtor.buyerUid;
                return (
                  <div
                    key={debtor.buyerUid}
                    className="bg-white border border-[#FECACA] rounded-xl overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDebtorUid(isExpanded ? null : debtor.buyerUid)
                      }
                      className="w-full px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left cursor-pointer bg-[#FEF2F2]/60 hover:bg-[#FEF2F2] transition-colors"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-bold text-[#14171A]">
                            {debtor.buyerName}
                          </h4>
                          <span className="text-xs text-[#6B7280]">
                            ({getRoleLabel(debtor.buyerRole)})
                          </span>
                        </div>
                        <p className="text-xs text-[#6B7280]">
                          {debtor.unpaidOrders.length} pesanan belum lunas · {debtor.unpaidQty} barang belum dibayar · Klik untuk{' '}
                          {isExpanded ? 'tutup' : 'buka'} rincian produk
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-4">
                        <span className="text-base font-mono tabular-nums font-bold text-[#DC2626]">
                          {formatRupiah(debtor.totalDebt)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E]">
                          <span>{isExpanded ? 'Tutup Rincian' : 'Buka Rincian'}</span>
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </span>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="px-5 py-4 bg-white border-t border-[#FECACA] space-y-3">
                        <p className="text-xs font-semibold text-[#4B5563]">
                          Rincian Pesanan &amp; Produk Belum Dibayar:
                        </p>
                        <div className="space-y-2.5">
                          {debtor.unpaidOrders.map((ord) => {
                            const rem = getOrderRemainingAmount(ord) || ord.totalAmount;
                            const paidSet = new Set(getOrderPaidItemIndices(ord));
                            const ordUnpaidQty = getOrderUnpaidQtyTotal(ord);
                            return (
                              <div
                                key={ord.id}
                                className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-3.5 space-y-2.5"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono font-bold text-[#14171A]">
                                      {ord.orderCode}
                                    </span>
                                    <span className="text-[#6B7280]">
                                      {formatDateTime(ord.createdAt)} · {ordUnpaidQty} barang belum dibayar
                                    </span>
                                    {ord.status === 'ditolak' && (
                                      <span className="text-[11px] font-semibold text-[#DC2626]">
                                        · Ditolak/Dikembalikan
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono tabular-nums font-bold text-[#DC2626]">
                                      Sisa: {formatRupiah(rem)}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={busyOrderId === ord.id}
                                      onClick={() => handleConfirmPayment(ord, true)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#15803D] rounded-md hover:bg-[#166534] disabled:opacity-60 cursor-pointer"
                                    >
                                      <CheckCircle2 className="w-3 h-3" />
                                      <span>Tandai Lunas</span>
                                    </button>
                                  </div>
                                </div>

                                <div className="divide-y divide-[#FECACA]/70 border border-[#FECACA] rounded bg-white">
                                  {ord.items.map((item, idx) => {
                                    const isPaidItem = paidSet.has(idx);
                                    return (
                                      <div
                                        key={`debt-item-${ord.id}-${idx}`}
                                        className={`px-3 py-2 flex items-center justify-between gap-3 text-xs ${
                                          isPaidItem ? 'bg-[#F0FDF4]/60 text-[#15803D]' : ''
                                        }`}
                                      >
                                        <div className="min-w-0 pr-2">
                                          <p
                                            className={`font-medium truncate ${
                                              isPaidItem
                                                ? 'line-through text-[#15803D]'
                                                : 'text-[#14171A]'
                                            }`}
                                          >
                                            {item.name}
                                            {isPaidItem ? ' (Sudah Dibayar ✓)' : ''}
                                          </p>
                                          <p className="text-[11px] text-[#6B7280] font-mono">
                                            {item.qty} x {formatRupiah(item.price)}
                                          </p>
                                        </div>
                                        <span
                                          className={`font-mono tabular-nums font-semibold shrink-0 ${
                                            isPaidItem
                                              ? 'line-through text-[#15803D]'
                                              : 'text-[#14171A]'
                                          }`}
                                        >
                                          {formatRupiah(item.subtotal)}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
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
        </div>
      )}

      {/* TAB 3: TAMBAH PRODUK (PRODUCTS CRUD) */}
      {subTab === 'products' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveProduct}
            className="lg:col-span-5 bg-white border border-[#E5E2DC] rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#14171A]">
                {editingProductId ? 'Edit Item Dagangan' : 'Tambah Item Baru'}
              </h3>
              {editingProductId && (
                <button
                  type="button"
                  onClick={resetProductForm}
                  className="text-xs font-medium text-[#6B7280] hover:text-[#14171A] cursor-pointer"
                >
                  Batal Edit
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">
                Nama Produk / Menu
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={prodName}
                onChange={(e) => setProdName(e.target.value)}
                placeholder="Contoh: Nasi Uduk Komplit"
                className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">
                Harga (Rp)
              </label>
              <input
                type="number"
                required
                min={100}
                max={100000000}
                value={prodPrice}
                onChange={(e) => setProdPrice(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">
                Kategori
              </label>
              <select
                value={prodCategory}
                onChange={(e) => setProdCategory(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              >
                <option value="Makanan Berat">Makanan Berat</option>
                <option value="Minuman">Minuman</option>
                <option value="Camilan">Camilan</option>
                <option value="Sembako">Sembako</option>
                <option value="Kebutuhan Harian">Kebutuhan Harian</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">
                Deskripsi Singkat
              </label>
              <textarea
                rows={2}
                maxLength={500}
                value={prodDesc}
                onChange={(e) => setProdDesc(e.target.value)}
                placeholder="Keterangan porsi, varian, atau kemasan"
                className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#374151]">
                Foto Produk
              </label>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-[#F8F7F4] border border-[#E5E2DC] rounded-lg hover:bg-[#EDEAE4] cursor-pointer">
                  <ImagePlus className="w-4 h-4 text-[#0F766E]" />
                  <span>Unggah Foto</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleProductPhotoUpload}
                    className="hidden"
                  />
                </label>
                {prodImage && (
                  <button
                    type="button"
                    onClick={() => setProdImage('')}
                    className="text-xs text-[#DC2626] hover:underline cursor-pointer"
                  >
                    Hapus Foto
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {PRESET_PRODUCT_PHOTOS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    onClick={() => setProdImage(preset.url)}
                    className={`px-2.5 py-1 text-[11px] rounded-md border cursor-pointer ${
                      prodImage === preset.url
                        ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E] font-semibold'
                        : 'border-[#E5E2DC] text-[#4B5563] hover:bg-[#F8F7F4]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {prodImage && (
                <div className="mt-2 w-full h-36 rounded-lg overflow-hidden border border-[#E5E2DC] bg-[#F3F1EC]">
                  <img
                    src={prodImage}
                    alt="Preview foto produk"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-[#14171A] cursor-pointer">
              <input
                type="checkbox"
                checked={prodAvailable}
                onChange={(e) => setProdAvailable(e.target.checked)}
                className="rounded border-[#D1D5DB] text-[#0F766E] focus:ring-[#0F766E]"
              />
              <span>Tampilkan sebagai produk aktif di katalog</span>
            </label>

            <button
              type="submit"
              disabled={savingProduct}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-60 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>
                {savingProduct
                  ? 'Menyimpan...'
                  : editingProductId
                    ? 'Simpan Perubahan'
                    : 'Daftarkan Item ke Usaha'}
              </span>
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {usahaProducts.length === 0 ? (
              <div className="bg-white border border-[#E5E2DC] rounded-xl p-10 text-center text-sm text-[#6B7280]">
                Belum ada item yang didaftarkan di usaha ini.
              </div>
            ) : (
              usahaProducts.map((item) => (
                <div
                  key={item.id}
                  className="bg-white border border-[#E5E2DC] rounded-xl p-4 flex items-center gap-4"
                >
                  <div className="w-20 h-16 rounded-lg bg-[#F3F1EC] border border-[#E5E2DC] overflow-hidden shrink-0">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-[#9CA3AF]">
                        Tanpa Foto
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-[#6B7280]">
                      {item.category} · {item.isAvailable ? 'Aktif' : 'Nonaktif'}
                    </p>
                    <h4 className="text-sm font-bold text-[#14171A] truncate">{item.name}</h4>
                    <p className="text-sm font-mono tabular-nums font-semibold text-[#0F766E]">
                      {formatRupiah(item.price)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEditProduct(item)}
                      aria-label={`Edit ${item.name}`}
                      className="p-2 text-[#4B5563] hover:text-[#14171A] hover:bg-[#F3F1EC] rounded-lg cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteProduct(item.id)}
                      aria-label={`Hapus ${item.name}`}
                      className="p-2 text-[#9CA3AF] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: QRIS UPLOAD & USAHA SETTINGS */}
      {subTab === 'qris' && (
        <form
          onSubmit={handleSaveUsaha}
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
        >
          <div className="lg:col-span-6 bg-white border border-[#E5E2DC] rounded-xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#14171A]">Profil Usaha</h3>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">Nama Usaha</label>
              <input
                type="text"
                required
                maxLength={120}
                value={usahaName}
                onChange={(e) => setUsahaName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">Alamat Usaha</label>
              <input
                type="text"
                maxLength={240}
                value={usahaAddress}
                onChange={(e) => setUsahaAddress(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">Deskripsi</label>
              <textarea
                rows={3}
                maxLength={500}
                value={usahaDesc}
                onChange={(e) => setUsahaDesc(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <label className="flex items-center gap-2 text-sm font-medium text-[#14171A] cursor-pointer">
              <input
                type="checkbox"
                checked={usahaOpen}
                onChange={(e) => setUsahaOpen(e.target.checked)}
                className="rounded border-[#D1D5DB] text-[#0F766E] focus:ring-[#0F766E]"
              />
              <span>Status Usaha Buka (dapat menerima pesanan)</span>
            </label>

            <button
              type="submit"
              disabled={savingUsaha}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-60 cursor-pointer"
            >
              {savingUsaha ? 'Menyimpan...' : 'Simpan Pengaturan Usaha & QRIS'}
            </button>
          </div>

          <div className="lg:col-span-6 bg-white border border-[#E5E2DC] rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-[#14171A]">Upload QRIS Toko</h3>
                <p className="text-xs text-[#6B7280]">
                  Unggah foto/poster QRIS toko. Sistem otomatis membaca kode QRIS agar nominal total belanja pembeli terisi otomatis saat checkout.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#14171A] rounded-lg hover:bg-[#27272A] cursor-pointer">
                <QrCode className="w-4 h-4" />
                <span>Pilih Gambar QRIS (PNG/JPG)</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleQrisUpload}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={handleUseSampleQris}
                className="px-3.5 py-2.5 text-xs font-medium text-[#6B7280] bg-[#F3F1EC] rounded-lg hover:bg-[#E5E2DC] cursor-pointer"
              >
                Simulasi Tampilan (Demo)
              </button>
            </div>

            {qrisPayload && isSimulatedQrisPayload(qrisPayload) && (
              <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg text-xs text-[#92400E]">
                Perhatian: Payload saat ini masih mode Simulasi Demo dan tidak akan diterima oleh scanner m-banking/e-wallet asli. Silakan unggah foto/poster QRIS resmi toko Anda.
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#374151]">
                Payload EMVCo QRIS (Terisi Otomatis dari Gambar / Tempel Manual)
              </label>
              <textarea
                rows={3}
                maxLength={1024}
                value={qrisPayload}
                onChange={(e) => handleManualQrisPayloadChange(e.target.value)}
                placeholder="000201010211..."
                className="w-full px-3 py-2 text-xs font-mono border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
              />
              {(qrisMerchantName || qrisNmid) && (
                <p className="text-xs text-[#0F766E] font-medium">
                  Merchant: {qrisMerchantName || '-'} · NMID: {qrisNmid || '-'}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              {qrisImage && (
                <div className="border border-[#E5E2DC] rounded-lg p-3 bg-[#F8F7F4] text-center space-y-2">
                  <p className="text-[11px] font-semibold text-[#4B5563]">Gambar QRIS Asli</p>
                  <img
                    src={qrisImage}
                    alt="QRIS Asli Usaha"
                    className="w-full h-44 object-contain mx-auto bg-white rounded"
                  />
                </div>
              )}

              {previewDynamicQr && (
                <div className="border border-[#E5E2DC] rounded-lg p-3 bg-[#F8F7F4] text-center space-y-2">
                  <p className="text-[11px] font-semibold text-[#0F766E]">
                    Pratinjau QRIS Dinamis (Contoh Rp 25.000)
                  </p>
                  <img
                    src={previewDynamicQr}
                    alt="Pratinjau QRIS Dinamis"
                    className="w-44 h-44 object-contain mx-auto bg-white rounded p-1"
                  />
                </div>
              )}
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
