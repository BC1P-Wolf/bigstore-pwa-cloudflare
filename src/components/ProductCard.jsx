import React, { useState, useEffect } from 'react';
import { Tag, Sparkles, Star } from 'lucide-react';
import ProductModal from './ProductModal';
import { capitalizeProductName } from '../utils/textUtils';
import { getAccountSubcategory, isComboProduct, isMontanteApValidaProduct, isMontanteProduct, resolveApValidaBounds } from '../services/orderService';

const DEFAULT_PRODUCT_IMAGE = '/default-product.svg';

export default function ProductCard({ product }) {
  const [modalOpen, setModalOpen] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [product?.imageUrl]);

  const normCategory = (product.category || '').toLowerCase();
  const isRecargas =
    normCategory === 'recargas' ||
    normCategory === 'recarga' ||
    normCategory === 'proxy' ||
    product.deliveryMode === 'proxy_impulse';
  const isMontante = isMontanteProduct(product);
  const isMontanteApValida = isMontanteApValidaProduct(product);
  const isAnyMontante = isMontante || isMontanteApValida;
  const isCombo = isComboProduct(product);
  const isRaspadinha = normCategory === 'raspadinha';
  const accountSub = getAccountSubcategory(product);
  const isService =
    !isRecargas &&
    !isCombo &&
    !isAnyMontante &&
    (normCategory === 'service' ||
      normCategory === 'serviço' ||
      normCategory === 'servico' ||
      normCategory === 'contas' ||
      normCategory === 'conta');
  const comboTotalAccounts = isCombo
    ? Number(product.comboTotalAccounts) ||
      (Array.isArray(product.comboItems)
        ? product.comboItems.reduce((acc, item) => acc + Math.max(1, Number(item?.quantity) || 1), 0)
        : 0)
    : 0;
  const hasFiniteRaspadinhaStock =
    isRaspadinha && typeof product.stock === 'number' && Number.isFinite(product.stock);
  const raspadinhaStock = hasFiniteRaspadinhaStock ? Math.max(0, Math.floor(product.stock)) : null;
  const isRaspadinhaOutOfStock = hasFiniteRaspadinhaStock && raspadinhaStock <= 0;
  const hasPromotions = !isAnyMontante && product.quantityPromotions && product.quantityPromotions.length > 0;

  // Encontra o maior desconto disponível para Serviço
  const maxDiscount = hasPromotions
    ? Math.max(...product.quantityPromotions.map((p) => Number(p.discountPercent) || 0))
    : 0;

  // Menor taxa disponível para Montante (se houver mais de 1 faixa)
  const montanteTiers = Array.isArray(product.montanteTiers) ? product.montanteTiers : [];
  const minMontanteRate = isAnyMontante && montanteTiers.length > 0
    ? Math.min(...montanteTiers.map((t) => Number(t.ratePercent) || 100))
    : null;

  const montanteMin = Number(product.montanteMin) || (isMontanteApValida ? 200 : 100);
  const montanteMax = Number(product.montanteMax) || 1000;
  const { min: apValidaMin, max: apValidaMax } = isMontanteApValida ? resolveApValidaBounds(product) : { min: 200, max: 1000 };
  const cardTitle = isMontanteApValida
    ? `Montante de ${montanteMin} · AP Válida ${apValidaMin}`
    : isMontante
    ? `Montante de ${montanteMin} Ap de ${product.montanteAp}x`
    : capitalizeProductName(product.name);

  const imgSrc = !imgError && product.imageUrl ? product.imageUrl : DEFAULT_PRODUCT_IMAGE;

  return (
    <>
      <div 
        onClick={() => setModalOpen(true)}
        className="group relative bg-white dark:bg-[#18132d] rounded-2xl border border-purple-100 dark:border-purple-900/60 overflow-hidden shadow-sm hover:shadow-xl hover:shadow-purple-500/10 hover:border-purple-300 dark:hover:border-purple-700 transition-all duration-300 cursor-pointer flex flex-col"
      >
        {/* Imagem do Produto (Retrato 4:5) */}
        <div className="relative aspect-[4/5] w-full bg-slate-100 dark:bg-[#120d26] overflow-hidden flex items-center justify-center">
          <img
            src={imgSrc}
            alt={cardTitle}
            onError={() => setImgError(true)}
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500 ease-out"
            loading="lazy"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-14 bg-gradient-to-t from-black/45 via-black/10 to-transparent" />

          {/* Badge de Categoria */}
          <div className="absolute top-2 left-2 z-10">
            <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md shadow-sm backdrop-blur-md ${
              isRecargas
                ? 'bg-sky-600/90 text-white'
                : isMontanteApValida
                ? 'bg-cyan-600/90 text-white'
                : isMontante
                ? 'bg-emerald-600/90 text-white'
                : isCombo
                ? (accountSub === 'II' ? 'bg-fuchsia-600/90 text-white' : 'bg-violet-600/90 text-white')
                : isRaspadinha
                ? 'bg-indigo-600/90 text-white'
                : isService 
                ? (accountSub === 'II' ? 'bg-cyan-600/90 text-white' : 'bg-amber-500/90 text-white') 
                : 'bg-slate-700/90 text-white'
            }`}>
              {isRecargas ? 'Proxy' : isMontanteApValida ? 'AP Válida' : isMontante ? 'Montante' : isCombo ? `Combo ${accountSub}` : isRaspadinha ? 'Prêmios' : isService ? `Contas ${accountSub}` : 'Produto'}
            </span>
          </div>

          {isCombo && comboTotalAccounts > 0 && (
            <div className="absolute top-2 right-2 z-10">
              <span className="text-[10px] font-extrabold bg-slate-950/85 backdrop-blur-md text-violet-200 px-2 py-0.5 rounded-md shadow-md border border-violet-400/25">
                {comboTotalAccounts} contas
              </span>
            </div>
          )}

          {isRaspadinhaOutOfStock && (
            <div className="absolute top-2 right-2 z-10">
              <span className="text-[10px] font-extrabold uppercase tracking-wider bg-rose-600/95 text-white px-2 py-0.5 rounded-md shadow-md">
                Esgotado
              </span>
            </div>
          )}

          {/* Badge de Desconto Máximo (Serviço) ou Menor Taxa (Montante) */}
          {!isAnyMontante && !isRaspadinhaOutOfStock && maxDiscount > 0 && (
            <div className="absolute top-2 right-2 z-10">
              <span className="flex items-center gap-1 text-[10px] font-extrabold bg-gradient-to-r from-pink-500 to-purple-600 text-white px-2 py-0.5 rounded-md shadow-md">
                <Tag className="w-3 h-3" />
                <span>Até -{maxDiscount}%</span>
              </span>
            </div>
          )}

          {isAnyMontante && minMontanteRate !== null && (
            <div className="absolute top-2 right-2 z-10">
              <span className={`flex items-center gap-1 text-[10px] font-extrabold text-white px-2 py-0.5 rounded-md shadow-md ${
                isMontanteApValida
                  ? 'bg-gradient-to-r from-sky-500 to-cyan-600'
                  : 'bg-gradient-to-r from-emerald-500 to-teal-600'
              }`}>
                <Tag className="w-3 h-3" />
                <span>{montanteTiers.length > 1 ? `A partir de ${minMontanteRate}%` : `Taxa ${minMontanteRate}%`}</span>
              </span>
            </div>
          )}

          {/* Badge de Avaliação */}
          {Number(product.ratingCount) > 0 && (
            <div className="absolute bottom-2 left-2 z-10">
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold bg-slate-950/80 backdrop-blur-md text-white px-2 py-0.5 rounded-lg shadow-md border border-white/10">
                <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                <span>{Number(product.ratingAverage || 5).toFixed(1)}</span>
                <span className="text-white/60 font-semibold text-[10px]">({product.ratingCount})</span>
              </span>
            </div>
          )}
        </div>

        {/* Informações */}
        <div className="p-3.5 flex flex-col flex-1 justify-between">
          <div>
            <h3 className="font-bold text-sm text-slate-900 dark:text-white line-clamp-1 group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors">
              {cardTitle}
            </h3>
            <p className="text-xs text-slate-500 dark:text-purple-300/70 line-clamp-2 mt-1 leading-relaxed">
              {product.description || (isMontanteApValida
                ? `Montante ${montanteMin}–${montanteMax} · AP Válida ${apValidaMin}–${apValidaMax}.`
                : isMontante
                ? `Montante de ${montanteMin} até ${montanteMax}.`
                : 'Clique para personalizar.')}
            </p>
          </div>

          <div className="mt-3 pt-2.5 border-t border-purple-50 dark:border-purple-900/40 flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-400 dark:text-purple-400 block -mb-0.5">A partir de</span>
              <span className="text-base font-extrabold text-purple-700 dark:text-purple-300">
                R$ {Number(product.price).toFixed(2)}
                {isRecargas && (
                  <span className="text-[11px] font-semibold text-slate-400 dark:text-purple-400 ml-0.5">
                    /GB
                  </span>
                )}
              </span>
            </div>

            <button
              type="button"
              className="w-8 h-8 rounded-xl bg-purple-50 dark:bg-purple-900/40 group-hover:bg-purple-600 group-hover:text-white text-purple-600 dark:text-purple-300 flex items-center justify-center transition"
            >
              <Sparkles className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <ProductModal
        product={product}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
      />
    </>
  );
}
