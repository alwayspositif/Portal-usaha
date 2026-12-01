import { useMemo, useState } from 'react';
import { Minus, Plus, Search, Store, UtensilsCrossed } from 'lucide-react';
import type { CartItem, Product, UserProfile, Usaha } from '../types';
import { formatRupiah } from '../utils/format';

interface CatalogViewProps {
  usahas: Usaha[];
  products: Product[];
  cart: CartItem[];
  currentUser: UserProfile | null;
  onAddToCart: (product: Product) => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onOpenCart: () => void;
}

export function CatalogView({
  usahas,
  products,
  cart,
  currentUser,
  onAddToCart,
  onUpdateQty,
}: CatalogViewProps) {
  const [selectedUsahaId, setSelectedUsahaId] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.category) set.add(p.category);
    }
    return ['all', ...Array.from(set)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedUsahaId !== 'all' && p.usahaId !== selectedUsahaId) return false;
      if (selectedCategory !== 'all' && p.category !== selectedCategory) return false;
      if (q) {
        const hay = `${p.name} ${p.description} ${p.usahaName} ${p.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [products, selectedUsahaId, selectedCategory, searchQuery]);

  const cartQtyMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of cart) {
      map[item.product.id] = item.qty;
    }
    return map;
  }, [cart]);

  return (
    <div className="space-y-10">
      {/* Storefront Hero */}
      <section className="relative rounded-2xl overflow-hidden border border-[#E5E2DC] bg-[#14171A] min-h-[280px] lg:min-h-[340px] flex items-end">
        <img
          src="/src/assets/images/hero_warung_modern_1796009284838.jpg"
          alt="Suasana UsahaNiaga dengan sajian kopi dan sembako"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/15"
          aria-hidden="true"
        />
        <div className="relative z-10 p-6 sm:p-10 max-w-2xl space-y-3">
          <p className="text-xs font-medium text-white/80 tracking-wide">
            Belanja Harian · Pembayaran QRIS Otomatis
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold text-white leading-tight [text-wrap:balance]">
            Pesan Menu & Kebutuhan Usaha Langsung dari Pemilik Toko
          </h1>
          <p className="text-sm sm:text-base text-white/85 leading-relaxed max-w-xl">
            Total belanja dihitung otomatis dengan kode QRIS yang langsung menyesuaikan nominal tagihan Anda.
          </p>
          <div className="pt-2">
            <a
              href="#katalog-produk"
              className="inline-flex items-center px-5 py-2.5 text-sm font-semibold text-[#14171A] bg-white rounded-lg hover:bg-[#F3F1EC] transition-colors"
            >
              Jelajahi Produk Usaha
            </a>
          </div>
        </div>
      </section>

      {/* Filter & Search Bar */}
      <section id="katalog-produk" className="space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#E5E2DC]">
          <div className="space-y-1">
            <h2 className="text-2xl font-bold text-[#14171A]">Katalog Usaha</h2>
            <p className="text-sm text-[#4B5563]">
              {usahas.length} usaha terdaftar · {filteredProducts.length} produk tersedia
            </p>
          </div>

          <div className="relative w-full lg:w-80">
            <Search className="w-4 h-4 text-[#6B7280] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari menu, sembako, atau usaha..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#0F766E]"
            />
          </div>
        </div>

        {/* Interactive Usaha & Category Filter Controls */}
        <div className="flex flex-wrap items-center gap-3">
          {usahas.length > 0 && (
            <div className="flex items-center gap-1 p-1 bg-[#EDEAE4] rounded-lg overflow-x-auto max-w-full">
              <button
                type="button"
                onClick={() => setSelectedUsahaId('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedUsahaId === 'all'
                    ? 'bg-white text-[#14171A] shadow-xs'
                    : 'text-[#4B5563] hover:text-[#14171A]'
                }`}
              >
                Semua Usaha
              </button>
              {usahas.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setSelectedUsahaId(w.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedUsahaId === w.id
                      ? 'bg-white text-[#14171A] shadow-xs'
                      : 'text-[#4B5563] hover:text-[#14171A]'
                  }`}
                >
                  {w.name}
                </button>
              ))}
            </div>
          )}

          {categories.length > 2 && (
            <div className="flex items-center gap-1 p-1 bg-[#EDEAE4] rounded-lg overflow-x-auto max-w-full">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-white text-[#14171A] shadow-xs'
                      : 'text-[#4B5563] hover:text-[#14171A]'
                  }`}
                >
                  {cat === 'all' ? 'Semua Kategori' : cat}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Product Grid */}
        {filteredProducts.length === 0 ? (
          <div className="bg-white border border-[#E5E2DC] rounded-xl p-12 text-center space-y-4">
            <Store className="w-10 h-10 mx-auto text-[#9CA3AF]" />
            <div className="space-y-1">
              <h3 className="text-lg font-semibold text-[#14171A]">
                Belum Ada Produk yang Ditampilkan
              </h3>
              <p className="text-sm text-[#4B5563] max-w-md mx-auto">
                {products.length === 0
                  ? 'Pemilik usaha belum menambahkan item dagangan ke katalog.'
                  : 'Tidak ada produk yang cocok dengan filter pencarian Anda.'}
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredProducts.map((product) => {
              const qty = cartQtyMap[product.id] || 0;
              const usahaObj = usahas.find((w) => w.id === product.usahaId);
              const isAvailable =
                product.isAvailable && (usahaObj ? usahaObj.isOpen : true);
              const isOwnUsaha = Boolean(
                currentUser &&
                  currentUser.role === 'pemilik_usaha' &&
                  (product.ownerUid === currentUser.uid ||
                    usahaObj?.ownerUid === currentUser.uid)
              );

              return (
                <article
                  key={product.id}
                  className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden flex flex-col transition-transform duration-150 hover:-translate-y-0.5"
                >
                  <div className="aspect-[4/3] bg-[#F3F1EC] relative overflow-hidden border-b border-[#E5E2DC]">
                    {product.imageUrl ? (
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-[#9CA3AF] gap-2">
                        <UtensilsCrossed className="w-8 h-8" />
                        <span className="text-xs font-medium">{product.category}</span>
                      </div>
                    )}
                    {!isAvailable && (
                      <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                        <span className="text-xs font-semibold text-white px-3 py-1 bg-black/70 rounded-md">
                          {usahaObj && !usahaObj.isOpen ? 'Usaha Tutup' : 'Tidak Tersedia'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs text-[#6B7280] truncate">
                        <span>{product.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{product.usahaName}</span>
                      </div>
                      <h3 className="text-base font-bold text-[#14171A] leading-snug">
                        {product.name}
                      </h3>
                      {product.description && (
                        <p className="text-xs text-[#4B5563] line-clamp-2 leading-relaxed">
                          {product.description}
                        </p>
                      )}
                      {isOwnUsaha && (
                        <p className="text-[11px] font-medium text-[#B45309]">
                          Produk usaha Anda sendiri (tidak dapat dibeli)
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[#E5E2DC] flex items-center justify-between gap-3">
                      <div>
                        <p className="text-base font-bold font-mono tabular-nums text-[#14171A]">
                          {formatRupiah(product.price)}
                        </p>
                      </div>

                      {isOwnUsaha ? (
                        <span className="px-3 py-2 text-xs font-semibold text-[#6B7280] bg-[#F3F1EC] border border-[#E5E2DC] rounded-lg whitespace-nowrap shrink-0">
                          Usaha Sendiri
                        </span>
                      ) : qty > 0 ? (
                        <div className="flex items-center gap-1.5 bg-[#F8F7F4] border border-[#E5E2DC] rounded-lg p-1">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(product.id, -1)}
                            aria-label={`Kurangi ${product.name}`}
                            className="w-8 h-8 rounded-md bg-white border border-[#E5E2DC] flex items-center justify-center text-[#14171A] hover:bg-[#F3F1EC] cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-7 text-center text-xs font-mono tabular-nums font-bold text-[#14171A]">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateQty(product.id, 1)}
                            disabled={!isAvailable}
                            aria-label={`Tambah ${product.name}`}
                            className="w-8 h-8 rounded-md bg-[#0F766E] text-white flex items-center justify-center hover:bg-[#115E59] disabled:opacity-40 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onAddToCart(product)}
                          disabled={!isAvailable}
                          className="px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:bg-[#D1D5DB] disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          + Tambah
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
