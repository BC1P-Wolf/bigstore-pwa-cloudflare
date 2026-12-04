import React, { useState, useEffect } from 'react';
import WhatsAppSupportCard from '../components/WhatsAppSupportCard';
import ReferralBanner from '../components/ReferralBanner';
import ProductCard from '../components/ProductCard';
import { Search, Layers } from 'lucide-react';
import { getActiveProducts, getCachedProducts } from '../services/productCacheService';
import { sortProductsByLowestPrice } from '../utils/textUtils';

export default function Home() {
  const [products, setProducts] = useState(() => getCachedProducts()?.products || []);
  const [loading, setLoading] = useState(() => !getCachedProducts()?.products?.length);
  const [catalogError, setCatalogError] = useState(false);
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');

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
                    p.deliveryMode === n?.deliveryMode &&
                    p.montanteMin === n?.montanteMin &&
                    p.montanteMax === n?.montanteMax &&
                    p.montanteAp === n?.montanteAp &&
                    p.name === n?.name &&
                    JSON.stringify(p.houses || null) === JSON.stringify(n?.houses || null) &&
                    JSON.stringify(p.montanteTiers || null) === JSON.stringify(n?.montanteTiers || null) &&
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
    const isMontante = normCategory === 'montante';
    const isRaspadinha = normCategory === 'raspadinha';
    const isCombo = normCategory === 'combo';
    const isService =
      !isRecargas &&
      !isCombo &&
      (normCategory === 'service' ||
        normCategory === 'serviço' ||
        normCategory === 'servico' ||
        normCategory === 'contas' ||
        normCategory === 'conta');

    let matchCategory = true;
    if (selectedCategory === 'service') {
      matchCategory = isService;
    } else if (selectedCategory === 'combo') {
      matchCategory = isCombo;
    } else if (selectedCategory === 'montante') {
      matchCategory = isMontante;
    } else if (selectedCategory === 'raspadinha') {
      matchCategory = isRaspadinha;
    } else if (selectedCategory === 'recargas') {
      matchCategory = isRecargas;
    }

    const displayName = isMontante ? `Montante de ${product.montanteMin || 100} Ap de ${product.montanteAp}x` : (product.name || '');
    const matchSearch =
      displayName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      product.description?.toLowerCase().includes(searchTerm.toLowerCase());
    return matchCategory && matchSearch;
  });

  const sortedProducts = sortProductsByLowestPrice(filteredProducts);

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      {/* Card de Atendimento / Suporte WhatsApp */}
      <WhatsAppSupportCard />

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

        {/* Categorias PWA */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          <button
            onClick={() => setSelectedCategory('all')}
            className={`px-3.5 py-1.5 rounded-xl text-sm font-bold whitespace-nowrap transition active:scale-95 ${
              selectedCategory === 'all'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-600/30'
                : 'bg-white dark:bg-[#16122c] text-slate-600 dark:text-purple-300 border border-purple-200 dark:border-purple-900/50 hover:bg-purple-50 dark:hover:bg-purple-950/40'
            }`}
          >
            Todos
          </button>

          <button
            onClick={() => setSelectedCategory('service')}
            className={`px-3.5 py-1.5 rounded-xl text-sm font-bold whitespace-nowrap transition active:scale-95 flex items-center gap-1.5 ${
              selectedCategory === 'service'
                ? 'bg-amber-500 text-white shadow-md shadow-amber-500/30'
                : 'bg-white dark:bg-[#16122c] text-slate-600 dark:text-purple-300 border border-purple-200 dark:border-purple-900/50 hover:bg-purple-50 dark:hover:bg-purple-950/40'
            }`}
          >
            <span>Contas</span>
          </button>

          <button
            onClick={() => setSelectedCategory('combo')}
            className={`px-3.5 py-1.5 rounded-xl text-sm font-bold whitespace-nowrap transition active:scale-95 flex items-center gap-1.5 ${
              selectedCategory === 'combo'
                ? 'bg-violet-600 text-white shadow-md shadow-violet-600/30'
                : 'bg-white dark:bg-[#16122c] text-slate-600 dark:text-purple-300 border border-purple-200 dark:border-purple-900/50 hover:bg-purple-50 dark:hover:bg-purple-950/40'
            }`}
          >
            <span>Combos</span>
          </button>

          <button
            onClick={() => setSelectedCategory('montante')}
            className={`px-3.5 py-1.5 rounded-xl text-sm font-bold whitespace-nowrap transition active:scale-95 flex items-center gap-1.5 ${
              selectedCategory === 'montante'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                : 'bg-white dark:bg-[#16122c] text-slate-600 dark:text-purple-300 border border-purple-200 dark:border-purple-900/50 hover:bg-purple-50 dark:hover:bg-purple-950/40'
            }`}
          >
            <span>Montante</span>
          </button>

          <button
            onClick={() => setSelectedCategory('raspadinha')}
            className={`px-3.5 py-1.5 rounded-xl text-sm font-bold whitespace-nowrap transition active:scale-95 flex items-center gap-1.5 ${
              selectedCategory === 'raspadinha'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-600/30'
                : 'bg-white dark:bg-[#16122c] text-slate-600 dark:text-purple-300 border border-purple-200 dark:border-purple-900/50 hover:bg-purple-50 dark:hover:bg-purple-950/40'
            }`}
          >
            <span>Prêmios</span>
          </button>

          <button
            onClick={() => setSelectedCategory('recargas')}
            className={`px-3.5 py-1.5 rounded-xl text-sm font-bold whitespace-nowrap transition active:scale-95 flex items-center gap-1.5 ${
              selectedCategory === 'recargas'
                ? 'bg-sky-600 text-white shadow-md shadow-sky-600/30'
                : 'bg-white dark:bg-[#16122c] text-slate-600 dark:text-purple-300 border border-purple-200 dark:border-purple-900/50 hover:bg-purple-50 dark:hover:bg-purple-950/40'
            }`}
          >
            <span>Proxy</span>
          </button>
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
        <div className="grid grid-cols-2 gap-3 py-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-56 bg-purple-100/40 dark:bg-purple-950/30 rounded-2xl animate-pulse" />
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
