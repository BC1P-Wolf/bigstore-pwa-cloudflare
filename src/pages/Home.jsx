import React, { useState, useEffect, useRef, useCallback } from 'react';
import HomeAnnouncementCarousel from '../components/HomeAnnouncementCarousel';
import ReferralBanner from '../components/ReferralBanner';
import ProductCard from '../components/ProductCard';
import { Search, Layers, ChevronLeft, ChevronRight } from 'lucide-react';
import { getActiveProducts, getCachedProducts } from '../services/productCacheService';
import { sortProductsByLowestPrice } from '../utils/textUtils';
import { getAccountSubcategory, isMontanteApValidaProduct, isMontanteProduct, resolveApValidaBounds } from '../services/orderService';

export default function Home() {
  const [products, setProducts] = useState(() => getCachedProducts()?.products || []);
  const [loading, setLoading] = useState(() => !getCachedProducts()?.products?.length);
  const [catalogError, setCatalogError] = useState(false);
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const categoryScrollRef = useRef(null);
  const dragStateRef = useRef({ isDown: false, startX: 0, scrollLeft: 0, moved: false });
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateCategoryScrollButtons = useCallback(() => {
    const el = categoryScrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateCategoryScrollButtons();
    window.addEventListener('resize', updateCategoryScrollButtons);
    return () => window.removeEventListener('resize', updateCategoryScrollButtons);
  }, [updateCategoryScrollButtons]);

  const scrollCategoriesBy = (delta) => {
    const el = categoryScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleCategoryMouseDown = (e) => {
    const el = categoryScrollRef.current;
    if (!el) return;
    dragStateRef.current = {
      isDown: true,
      startX: e.pageX - el.offsetLeft,
      scrollLeft: el.scrollLeft,
      moved: false,
    };
  };

  const handleCategoryMouseMove = (e) => {
    const el = categoryScrollRef.current;
    const state = dragStateRef.current;
    if (!el || !state.isDown) return;
    const x = e.pageX - el.offsetLeft;
    const walk = x - state.startX;
    if (Math.abs(walk) > 5) {
      state.moved = true;
    }
    if (state.moved) {
      e.preventDefault();
      el.scrollLeft = state.scrollLeft - walk;
    }
  };

  const stopCategoryDrag = () => {
    dragStateRef.current.isDown = false;
    window.setTimeout(() => {
      dragStateRef.current.moved = false;
    }, 0);
  };

  const handleSelectCategory = (catKey, event) => {
    if (dragStateRef.current.moved) {
      event.preventDefault();
      return;
    }
    setSelectedCategory(catKey);
    event.currentTarget?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  };

  useEffect(() => {
    let active = true;
    const syncCatalog = (force = false) => {
      getActiveProducts(force)
        .then((list) => {
          if (active && Array.isArray(list)) {
            setProducts((prev) => {
              if (Array.isArray(prev) && prev.length === list.length) {
                const isIdentical = prev.every((p, idx) => {
                  const n = list[idx];
                  return (
                    p.id === n?.id &&
                    p.price === n?.price &&
                    p.status === n?.status &&
                    p.stock === n?.stock &&
                    p.accountSubcategory === n?.accountSubcategory &&
                    p.deliveryMode === n?.deliveryMode &&
                    p.montanteMin === n?.montanteMin &&
                    p.montanteMax === n?.montanteMax &&
                    p.apValidaMin === n?.apValidaMin &&
                    p.apValidaMax === n?.apValidaMax &&
                    p.montanteAp === n?.montanteAp &&
                    p.name === n?.name &&
                    JSON.stringify(p.houses || null) === JSON.stringify(n?.houses || null) &&
                    JSON.stringify(p.montanteTiers || null) === JSON.stringify(n?.montanteTiers || null) &&
                    JSON.stringify(p.apValidaTiers || null) === JSON.stringify(n?.apValidaTiers || null) &&
                    JSON.stringify(p.prizes || null) === JSON.stringify(n?.prizes || null) &&
                    JSON.stringify(p.quantityPromotions || null) === JSON.stringify(n?.quantityPromotions || null)
                  );
                });
                if (isIdentical) return prev;
              }
              return list;
            });
            setLoading(false);
            setCatalogError(false);
          }
        })
        .catch((err) => {
          console.warn('Erro ao carregar produtos:', err);
          if (active) {
            setLoading(false);
            setCatalogError(true);
          }
        });
    };

    syncCatalog(catalogRetry > 0);

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        syncCatalog();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [catalogRetry]);

  const filteredProducts = products.filter((product) => {
    const normCategory = (product.category || '').toLowerCase();
    const isRecargas =
      normCategory === 'recargas' ||
      normCategory === 'recarga' ||
      normCategory === 'proxy' ||
      product.deliveryMode === 'proxy_impulse';
    const isMontante = isMontanteProduct(product);
    const isMontanteApValida = isMontanteApValidaProduct(product);
    const isRaspadinha = normCategory === 'raspadinha';
    const isCombo = normCategory === 'combo';
    const isService =
      !isRecargas &&
      !isCombo &&
      !isMontante &&
      !isMontanteApValida &&
      (normCategory === 'service' ||
        normCategory === 'serviço' ||
        normCategory === 'servico' ||
        normCategory === 'contas' ||
        normCategory === 'conta');

    const accountSub = getAccountSubcategory(product);

    let matchCategory = true;
    if (selectedCategory === 'service_1') {
      matchCategory = isService && accountSub === 'I';
    } else if (selectedCategory === 'service_2') {
      matchCategory = isService && accountSub === 'II';
    } else if (selectedCategory === 'combo_1') {
      matchCategory = isCombo && accountSub === 'I';
    } else if (selectedCategory === 'combo_2') {
      matchCategory = isCombo && accountSub === 'II';
    } else if (selectedCategory === 'montante') {
      matchCategory = isMontante || isMontanteApValida;
    } else if (selectedCategory === 'raspadinha') {
      matchCategory = isRaspadinha;
    } else if (selectedCategory === 'recargas') {
      matchCategory = isRecargas;
    }

    const displayName = isMontanteApValida
      ? `Montante de ${product.montanteMin || 200} · AP Válida ${resolveApValidaBounds(product).min}`
      : isMontante
      ? `Montante de ${product.montanteMin || 100} Ap de ${product.montanteAp}x`
      : (product.name || '');
    const matchSearch =
      displayName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      product.description?.toLowerCase().includes(searchTerm.toLowerCase());
    return matchCategory && matchSearch;
  });

  const sortedProducts = sortProductsByLowestPrice(filteredProducts);

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      {/* Carrossel de Avisos (Horário de Natal + Suporte WhatsApp) */}
      <HomeAnnouncementCarousel />

      {/* Barra de Pesquisa e Filtros */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 dark:text-purple-400 absolute left-3.5 top-3.5" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="O que você está procurando hoje?"
            aria-label="Pesquisar produtos e serviços"
            className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-[#16122c] border border-purple-200 dark:border-purple-900/60 rounded-2xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-purple-400/60 focus:outline-none focus:ring-2 focus:ring-purple-600 transition shadow-sm"
          />
        </div>

        {/* Categorias PWA (arraste no mobile/mouse e setas no PC) */}
        <div className="relative group/cats">
          {canScrollLeft && (
            <>
              <div className="pointer-events-none absolute left-0 top-0 bottom-1 w-8 bg-gradient-to-r from-[#f8f7fc] dark:from-[#0f0b21] to-transparent z-10" />
              <button
                type="button"
                aria-label="Rolar categorias para a esquerda"
                onClick={() => scrollCategoriesBy(-180)}
                className="hidden sm:flex items-center justify-center absolute left-0 top-1/2 -translate-y-[55%] z-20 w-7 h-7 rounded-full bg-white/95 dark:bg-[#1e183a]/95 border border-purple-200 dark:border-purple-700/60 text-purple-700 dark:text-purple-200 shadow-md hover:bg-purple-50 dark:hover:bg-purple-900/70 transition active:scale-95"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </>
          )}

          <div
            ref={categoryScrollRef}
            onScroll={updateCategoryScrollButtons}
            onMouseDown={handleCategoryMouseDown}
            onMouseMove={handleCategoryMouseMove}
            onMouseUp={stopCategoryDrag}
            onMouseLeave={stopCategoryDrag}
            className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar select-none cursor-grab active:cursor-grabbing scroll-smooth touch-pan-x"
          >
            {[
              { key: 'all', label: 'Todos', activeClass: 'bg-purple-600 text-white shadow-md shadow-purple-600/30' },
              { key: 'service_1', label: 'Contas I', activeClass: 'bg-amber-500 text-white shadow-md shadow-amber-500/30' },
              { key: 'combo_1', label: 'Combos I', activeClass: 'bg-violet-600 text-white shadow-md shadow-violet-600/30' },
              { key: 'service_2', label: 'Contas II', activeClass: 'bg-cyan-600 text-white shadow-md shadow-cyan-600/30' },
              { key: 'combo_2', label: 'Combos II', activeClass: 'bg-fuchsia-600 text-white shadow-md shadow-fuchsia-600/30' },
              { key: 'montante', label: 'Montante', activeClass: 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30' },
              { key: 'raspadinha', label: 'Prêmios', activeClass: 'bg-purple-600 text-white shadow-md shadow-purple-600/30' },
              { key: 'recargas', label: 'Proxy', activeClass: 'bg-sky-600 text-white shadow-md shadow-sky-600/30' },
            ].map((cat) => (
              <button
                key={cat.key}
                type="button"
                onClick={(e) => handleSelectCategory(cat.key, e)}
                className={`px-3.5 py-1.5 rounded-xl text-sm font-bold whitespace-nowrap transition active:scale-95 shrink-0 flex items-center gap-1.5 ${
                  selectedCategory === cat.key
                    ? cat.activeClass
                    : 'bg-white dark:bg-[#16122c] text-slate-600 dark:text-purple-300 border border-purple-200 dark:border-purple-900/50 hover:bg-purple-50 dark:hover:bg-purple-950/40'
                }`}
              >
                <span>{cat.label}</span>
              </button>
            ))}
          </div>

          {canScrollRight && (
            <>
              <div className="pointer-events-none absolute right-0 top-0 bottom-1 w-8 bg-gradient-to-l from-[#f8f7fc] dark:from-[#0f0b21] to-transparent z-10" />
              <button
                type="button"
                aria-label="Rolar categorias para a direita"
                onClick={() => scrollCategoriesBy(180)}
                className="hidden sm:flex items-center justify-center absolute right-0 top-1/2 -translate-y-[55%] z-20 w-7 h-7 rounded-full bg-white/95 dark:bg-[#1e183a]/95 border border-purple-200 dark:border-purple-700/60 text-purple-700 dark:text-purple-200 shadow-md hover:bg-purple-50 dark:hover:bg-purple-900/70 transition active:scale-95"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Banner Principal de Indicação */}
      <ReferralBanner />

      {/* Grid de Produtos */}
      {catalogError && (
        <div className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm" role="status">
          <span>Não foi possível atualizar o catálogo.</span>
          <button type="button" className="text-purple-700 dark:text-purple-300 font-semibold" onClick={() => {
            setCatalogError(false);
            setLoading(products.length === 0);
            setCatalogRetry((attempt) => attempt + 1);
          }}>Tentar novamente</button>
        </div>
      )}
      {loading ? (
        <div className="grid grid-cols-2 gap-3.5 py-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-white dark:bg-[#18132d] rounded-2xl border border-purple-100/80 dark:border-purple-900/50 overflow-hidden animate-pulse">
              <div className="aspect-[4/5] w-full bg-purple-100/60 dark:bg-purple-950/50" />
              <div className="p-3.5 space-y-2">
                <div className="h-3.5 w-3/4 rounded bg-purple-100/70 dark:bg-purple-900/40" />
                <div className="h-3 w-full rounded bg-purple-100/50 dark:bg-purple-900/30" />
                <div className="h-4 w-1/2 rounded bg-purple-100/70 dark:bg-purple-900/40 pt-1" />
              </div>
            </div>
          ))}
        </div>
      ) : catalogError && products.length === 0 ? null : sortedProducts.length === 0 ? (
        <div className="text-center py-12 bg-white dark:bg-[#16122c] rounded-2xl border border-purple-100 dark:border-purple-900/50 p-6">
          <Layers className="w-10 h-10 text-purple-400/40 mx-auto mb-2" />
          <h4 className="font-bold text-sm text-slate-700 dark:text-purple-200">Nenhum item encontrado</h4>
          <p className="text-xs text-slate-500 dark:text-purple-400 mt-1">Tente buscar por outro termo ou navegue pelas categorias acima.</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3.5">
          {sortedProducts.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </div>
  );
}
