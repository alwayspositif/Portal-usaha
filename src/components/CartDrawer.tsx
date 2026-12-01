import { useState } from 'react';
import { Clock, Minus, Plus, QrCode, ShoppingBag, Trash2, X } from 'lucide-react';
import type { CartItem, Order, UserProfile, Usaha } from '../types';
import { formatRupiah } from '../utils/format';
import { createOrderAndNotify } from '../services/firestoreService';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  cart: CartItem[];
  usahas: Usaha[];
  currentUser: UserProfile | null;
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearUsahaCart: (usahaId: string) => void;
  onOrderCreated: (order: Order) => void;
  onOrderPayLaterCreated: (order: Order) => void;
  onRequireLogin: () => void;
}

export function CartDrawer({
  isOpen,
  onClose,
  cart,
  usahas,
  currentUser,
  onUpdateQty,
  onRemoveItem,
  onClearUsahaCart,
  onOrderCreated,
  onOrderPayLaterCreated,
  onRequireLogin,
}: CartDrawerProps) {
  const [notesByUsaha, setNotesByUsaha] = useState<Record<string, string>>({});
  const [submittingAction, setSubmittingAction] = useState<{
    usahaId: string;
    mode: 'qris' | 'later';
  } | null>(null);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const grouped = cart.reduce<Record<string, { usahaName: string; items: CartItem[] }>>(
    (acc, item) => {
      const uId = item.product.usahaId;
      if (!acc[uId]) {
        acc[uId] = {
          usahaName: item.product.usahaName,
          items: [],
        };
      }
      acc[uId].items.push(item);
      return acc;
    },
    {}
  );

  const usahaIds = Object.keys(grouped);

  const handleCheckoutUsaha = async (usahaId: string, mode: 'qris' | 'later') => {
    if (!currentUser) {
      onRequireLogin();
      return;
    }

    const usaha = usahas.find((w) => w.id === usahaId);
    if (!usaha) {
      setError('Data usaha tidak ditemukan.');
      return;
    }
    if (
      currentUser.role === 'pemilik_usaha' &&
      usaha.ownerUid === currentUser.uid
    ) {
      setError('Pemilik usaha tidak dapat berbelanja di usahanya sendiri.');
      return;
    }

    const group = grouped[usahaId];
    if (!group || group.items.length === 0) return;

    setError('');
    setSubmittingAction({ usahaId, mode });
    try {
      const orderItems = group.items.map((c) => ({
        productId: c.product.id,
        name: c.product.name,
        price: c.product.price,
        qty: c.qty,
        subtotal: c.product.price * c.qty,
        imageUrl: c.product.imageUrl,
      }));
      const created = await createOrderAndNotify(
        currentUser,
        usaha,
        orderItems,
        notesByUsaha[usahaId] || '',
        { payLater: mode === 'later' }
      );
      onClearUsahaCart(usahaId);
      onClose();
      if (mode === 'later') {
        onOrderPayLaterCreated(created);
      } else {
        onOrderCreated(created);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat pesanan.');
    } finally {
      setSubmittingAction(null);
    }
  };

  const grandTotal = cart.reduce((sum, item) => sum + item.product.price * item.qty, 0);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45" role="dialog" aria-modal="true">
      <div className="bg-white w-full max-w-md h-full flex flex-col border-l border-[#E5E2DC]">
        <div className="px-6 py-4 border-b border-[#E5E2DC] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-[#0F766E]" />
            <h2 className="text-lg font-bold text-[#14171A]">Keranjang Belanja</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup keranjang"
            className="p-2 text-[#6B7280] hover:text-[#14171A] rounded-lg hover:bg-[#F3F1EC] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B]">
              {error}
            </div>
          )}

          {usahaIds.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <ShoppingBag className="w-10 h-10 mx-auto text-[#9CA3AF]" />
              <p className="text-sm font-semibold text-[#14171A]">Keranjang masih kosong</p>
              <p className="text-xs text-[#6B7280]">
                Pilih produk dari katalog usaha untuk mulai memesan.
              </p>
            </div>
          ) : (
            usahaIds.map((uId) => {
              const group = grouped[uId];
              const usahaObj = usahas.find((w) => w.id === uId);
              const isOwnUsaha = Boolean(
                currentUser &&
                  currentUser.role === 'pemilik_usaha' &&
                  usahaObj?.ownerUid === currentUser.uid
              );
              const usahaTotal = group.items.reduce(
                (s, i) => s + i.product.price * i.qty,
                0
              );
              const isBusy = submittingAction?.usahaId === uId;

              return (
                <div
                  key={uId}
                  className="border border-[#E5E2DC] rounded-xl overflow-hidden bg-[#F8F7F4]/50"
                >
                  <div className="px-4 py-3 bg-[#F8F7F4] border-b border-[#E5E2DC] flex items-center justify-between">
                    <span className="text-sm font-bold text-[#14171A] truncate">
                      {group.usahaName}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-[#6B7280]">
                      {group.items.reduce((s, i) => s + i.qty, 0)} item
                    </span>
                  </div>

                  <div className="divide-y divide-[#E5E2DC] bg-white">
                    {group.items.map(({ product, qty }) => (
                      <div key={product.id} className="p-4 flex items-center gap-3">
                        <div className="w-14 h-14 rounded-lg bg-[#F3F1EC] overflow-hidden shrink-0 border border-[#E5E2DC]">
                          {product.imageUrl ? (
                            <img
                              src={product.imageUrl}
                              alt={product.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs font-semibold text-[#9CA3AF]">
                              {product.name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-[#14171A] truncate">
                            {product.name}
                          </p>
                          <p className="text-xs font-mono tabular-nums text-[#6B7280]">
                            {formatRupiah(product.price)}
                          </p>
                          <div className="flex items-center gap-2 mt-2">
                            <button
                              type="button"
                              onClick={() => onUpdateQty(product.id, -1)}
                              aria-label="Kurangi jumlah"
                              className="w-7 h-7 rounded-md border border-[#E5E2DC] flex items-center justify-center text-[#14171A] hover:bg-[#F3F1EC] cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-xs font-mono tabular-nums font-semibold w-6 text-center">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateQty(product.id, 1)}
                              aria-label="Tambah jumlah"
                              className="w-7 h-7 rounded-md border border-[#E5E2DC] flex items-center justify-center text-[#14171A] hover:bg-[#F3F1EC] cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="text-right space-y-2 shrink-0">
                          <p className="text-sm font-mono tabular-nums font-semibold text-[#14171A]">
                            {formatRupiah(product.price * qty)}
                          </p>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(product.id)}
                            aria-label={`Hapus ${product.name}`}
                            className="text-[#9CA3AF] hover:text-[#DC2626] transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4 ml-auto" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="p-4 bg-white border-t border-[#E5E2DC] space-y-3">
                    {isOwnUsaha && (
                      <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B]">
                        Pemilik usaha tidak dapat berbelanja di usahanya sendiri. Hapus item ini untuk melanjutkan.
                      </div>
                    )}
                    <input
                      type="text"
                      value={notesByUsaha[uId] || ''}
                      onChange={(e) =>
                        setNotesByUsaha((prev) => ({ ...prev, [uId]: e.target.value }))
                      }
                      maxLength={300}
                      placeholder="Catatan pesanan (opsional)"
                      className="w-full px-3 py-2 text-xs border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
                    />
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-[#6B7280]">Total Usaha</span>
                      <span className="font-mono tabular-nums font-bold text-[#14171A]">
                        {formatRupiah(usahaTotal)}
                      </span>
                    </div>
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => handleCheckoutUsaha(uId, 'qris')}
                        disabled={isBusy || isOwnUsaha}
                        className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-60 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
                      >
                        <QrCode className="w-4 h-4 shrink-0" />
                        <span>
                          {isBusy && submittingAction?.mode === 'qris'
                            ? 'Membuat Pesanan...'
                            : `Pesan & Bayar QRIS (${formatRupiah(usahaTotal)})`}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCheckoutUsaha(uId, 'later')}
                        disabled={isBusy || isOwnUsaha}
                        className="w-full py-2.5 px-4 text-xs font-semibold text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg hover:bg-[#FEF3C7] disabled:opacity-60 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
                      >
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {isBusy && submittingAction?.mode === 'later'
                            ? 'Menyimpan Pesanan...'
                            : 'Pesan & Bayar Nanti'}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {cart.length > 0 && (
          <div className="px-6 py-4 border-t border-[#E5E2DC] bg-[#F8F7F4] flex items-center justify-between">
            <span className="text-xs text-[#6B7280]">Total Seluruh Keranjang</span>
            <span className="text-base font-mono tabular-nums font-bold text-[#14171A]">
              {formatRupiah(grandTotal)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
