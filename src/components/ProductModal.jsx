import React, { useState, useEffect, useRef, useCallback } from 'react';
import { X, Link2, AlertCircle, Tag, Check, RefreshCw, Star, Gift, Copy, Globe } from 'lucide-react';
import ModalShell from './ui/ModalShell';
import ProxyPixModal from './ProxyPixModal';
import { useCart } from '../contexts/CartContext';
import {
  calculateItemTotal,
  calculateMontanteApValidaItem,
  calculateMontanteItem,
  getAccountSubcategory,
  isComboProduct,
  isMontanteApValidaProduct,
  isMontanteProduct,
  isValidMontanteSelection,
  resolveApValidaBounds,
} from '../services/orderService';
import {
  copyToClipboardSafe,
  createProxyOrder,
  fetchProxyAccountState,
  getEffectiveProxyStock,
  isRecargasProduct,
} from '../services/proxyService';
import { useNavigate } from 'react-router-dom';
import { capitalizeProductName } from '../utils/textUtils';
import { getProductHouses } from '../utils/housesCatalog';

const DEFAULT_PRODUCT_IMAGE = '/default-product.svg';
const DRAFT_PREFIX = 'vendario_pwa_draft_';

function getProductDraft(productId) {
  if (!productId || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${DRAFT_PREFIX}${productId}`);
    if (!raw) return null;
    const data = JSON.parse(raw);
    // Expira após 24 horas para evitar rascunhos obsoletos
    if (Date.now() - (data.updatedAt || 0) > 24 * 60 * 60 * 1000) {
      localStorage.removeItem(`${DRAFT_PREFIX}${productId}`);
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

function saveProductDraft(productId, draft) {
  if (!productId || typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      `${DRAFT_PREFIX}${productId}`,
      JSON.stringify({ ...draft, updatedAt: Date.now() })
    );
  } catch {}
}

function clearProductDraft(productId) {
  if (!productId || typeof window === 'undefined') return;
  try {
    localStorage.removeItem(`${DRAFT_PREFIX}${productId}`);
  } catch {}
}

export default function ProductModal({ product, isOpen, onClose }) {
  const navigate = useNavigate();
  const { addToCart } = useCart();

  const minQty = product?.minOrderQuantity || 1;
  const montanteMin = Number(product?.montanteMin) || 10;
  const montanteMax = Math.max(montanteMin, Number(product?.montanteMax) || 1000);
  const { min: apValidaMin, max: apValidaMax } = resolveApValidaBounds(product);

  const [quantity, setQuantity] = useState(minQty);
  const [montanteInput, setMontanteInput] = useState(String(montanteMin));
  const [apValidaInput, setApValidaInput] = useState(String(apValidaMin));
  const [customLink, setCustomLink] = useState('');
  const [selectedHouse, setSelectedHouse] = useState('');
  const [contasInput, setContasInput] = useState(1);
  const [linkError, setLinkError] = useState(false);
  const [houseError, setHouseError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [mixedCartPendingAction, setMixedCartPendingAction] = useState(null);
  const [addedSuccess, setAddedSuccess] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [showPrizesModal, setShowPrizesModal] = useState(false);
  const [proxyAccountState, setProxyAccountState] = useState({
    isLocalMode: false,
    dynamicStockGb: null,
    proxies: [],
    pendingOrders: [],
  });
  const [loadingProxyState, setLoadingProxyState] = useState(false);
  const [submittingProxyPix, setSubmittingProxyPix] = useState(false);
  const [activeProxyPixOrder, setActiveProxyPixOrder] = useState(null);
  const [copiedProxyUrl, setCopiedProxyUrl] = useState(false);
  const [gbDraft, setGbDraft] = useState(String(minQty));

  useEffect(() => {
    setGbDraft(String(quantity));
  }, [quantity]);

  const prevOpenRef = useRef(false);
  const prevProductIdRef = useRef(null);
  const closeTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setImgError(false);
  }, [product?.imageUrl]);

  // Inicialização e recuperação de rascunho:
  // Executa ESTRITAMENTE quando o modal abre (transição de fechado para aberto) ou quando muda de produto.
  // NUNCA reseta os dados preenchidos se o catálogo atualizar ou o componente re-renderizar enquanto aberto.
  useEffect(() => {
    if (!isOpen || !product) {
      prevOpenRef.current = false;
      return;
    }

    const isOpening = !prevOpenRef.current && isOpen;
    const isDifferentProduct = prevProductIdRef.current !== product.id;

    if (isOpening || isDifferentProduct) {
      prevOpenRef.current = true;
      prevProductIdRef.current = product.id;

      const draft = getProductDraft(product.id);
      if (draft) {
        setQuantity(
          typeof draft.quantity === 'number' && draft.quantity >= (product?.minOrderQuantity || 1)
            ? draft.quantity
            : product?.minOrderQuantity || 1
        );
        setMontanteInput(
          draft.montanteInput != null && String(draft.montanteInput).trim() !== ''
            ? String(draft.montanteInput)
            : String(Number(product?.montanteMin) || 10)
        );
        const draftApBounds = resolveApValidaBounds(product);
        setApValidaInput(
          draft.apValidaInput != null && String(draft.apValidaInput).trim() !== ''
            ? String(draft.apValidaInput)
            : String(draftApBounds.min)
        );
        setCustomLink(draft.customLink || '');
        const draftHouses = getProductHouses(product);
        setSelectedHouse(
          typeof draft.selectedHouse === 'string' && draftHouses.includes(draft.selectedHouse)
            ? draft.selectedHouse
            : ''
        );
        setContasInput(
          typeof draft.contasInput === 'number' && draft.contasInput >= 1
            ? draft.contasInput
            : 1
        );
      } else {
        setQuantity(product?.minOrderQuantity || 1);
        setMontanteInput(String(Number(product?.montanteMin) || 10));
        setApValidaInput(String(resolveApValidaBounds(product).min));
        setCustomLink('');
        setSelectedHouse('');
        setContasInput(1);
      }

      setErrorMessage('');
      setLinkError(false);
      setHouseError(false);
      setMixedCartPendingAction(null);
      setAddedSuccess(false);
    }
  }, [isOpen, product]);

  const syncProxyState = useCallback(async ({ refresh = false } = {}) => {
    setLoadingProxyState(true);
    try {
      const data = await fetchProxyAccountState({ refresh });
      setProxyAccountState({
        isLocalMode: Boolean(data.isLocalMode),
        dynamicStockGb: data.dynamicStockGb ?? null,
        proxies: Array.isArray(data.proxies) ? data.proxies : [],
        pendingOrders: Array.isArray(data.pendingOrders) ? data.pendingOrders : [],
      });
    } catch {
      // Mantém estado padrão caso a consulta pontual falhe
    } finally {
      setLoadingProxyState(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !product || !isRecargasProduct(product)) {
      return;
    }
    void syncProxyState();
  }, [isOpen, product, syncProxyState]);

  // Persistência em tempo real: salva escolhas, casa e link no localStorage
  // Garante que, ao sair do app para buscar um link e voltar (mesmo com reload de memória no mobile), nada se perca.
  useEffect(() => {
    if (!isOpen || !product?.id) return;
    saveProductDraft(product.id, {
      montanteInput,
      apValidaInput,
      quantity,
      customLink,
      selectedHouse,
      contasInput,
    });
  }, [isOpen, product?.id, montanteInput, apValidaInput, quantity, customLink, selectedHouse, contasInput]);

  if (!isOpen || !product) return null;

  const normCategory = (product.category || '').toLowerCase();
  const isRecargas = isRecargasProduct(product);
  const isMontante = isMontanteProduct(product);
  const isMontanteApValida = isMontanteApValidaProduct(product);
  const isAnyMontante = isMontante || isMontanteApValida;
  const isCombo = isComboProduct(product);
  const isRaspadinha = normCategory === 'raspadinha';
  const isService =
    !isRecargas &&
    !isCombo &&
    !isAnyMontante &&
    (normCategory === 'service' ||
      normCategory === 'serviço' ||
      normCategory === 'servico' ||
      normCategory === 'contas' ||
      normCategory === 'conta');
  const requiresLink = !isRaspadinha && !isRecargas && (isService || isAnyMontante || isCombo);
  const availableHouses = isRaspadinha || isRecargas ? [] : getProductHouses(product);
  const requiresHouse = !isRaspadinha && !isRecargas && (isService || isAnyMontante || isCombo) && availableHouses.length > 0;
  const hasFiniteRaspadinhaStock =
    isRaspadinha && typeof product.stock === 'number' && Number.isFinite(product.stock);
  const raspadinhaAvailableStock = hasFiniteRaspadinhaStock
    ? Math.max(0, Math.floor(product.stock))
    : null;
  const isRaspadinhaOutOfStock = hasFiniteRaspadinhaStock && raspadinhaAvailableStock <= 0;

  const ownedProxy = isRecargas ? proxyAccountState.proxies[0] || null : null;
  const recargaAvailableStock = isRecargas
    ? getEffectiveProxyStock(product, proxyAccountState.dynamicStockGb)
    : null;
  const isRecargaOutOfStock = recargaAvailableStock !== null && recargaAvailableStock <= 0;
  const isOutOfStock = isRaspadinhaOutOfStock || isRecargaOutOfStock;
  const maxSelectableQuantity = hasFiniteRaspadinhaStock
    ? raspadinhaAvailableStock
    : recargaAvailableStock;

  const parsedTypedMontante = Number(montanteInput);
  const displayMontanteNumber =
    montanteInput.trim() !== '' && Number.isFinite(parsedTypedMontante) && parsedTypedMontante > 0
      ? Math.floor(parsedTypedMontante)
      : montanteMin;

  const parsedTypedApValida = Number(apValidaInput);
  const displayApValidaNumber =
    apValidaInput.trim() !== '' && Number.isFinite(parsedTypedApValida) && parsedTypedApValida > 0
      ? Math.floor(parsedTypedApValida)
      : apValidaMin;

  const calculation = isMontanteApValida
    ? calculateMontanteApValidaItem(product, displayMontanteNumber, displayApValidaNumber)
    : isMontante
    ? calculateMontanteItem(product, displayMontanteNumber)
    : calculateItemTotal(product.price, quantity, isCombo ? [] : product.quantityPromotions);

  const sortedMontanteTiers = isAnyMontante && Array.isArray(product.montanteTiers)
    ? [...product.montanteTiers].sort((a, b) => Number(a.minAmount) - Number(b.minAmount))
    : [];

  const sortedApValidaTiers = isMontanteApValida && Array.isArray(product.apValidaTiers)
    ? [...product.apValidaTiers].sort((a, b) => Number(a.minAmount) - Number(b.minAmount))
    : [];

  // Identifica qual faixa de montante está ativa no momento
  const activeMontanteTier = (() => {
    if (!isAnyMontante || sortedMontanteTiers.length === 0) return null;
    let matched = sortedMontanteTiers[0];
    for (const tier of sortedMontanteTiers) {
      if (calculation.montanteAmount >= Number(tier.minAmount)) {
        matched = tier;
      }
    }
    return matched;
  })();

  const activeApValidaTier = (() => {
    if (!isMontanteApValida || sortedApValidaTiers.length === 0) return null;
    let matched = sortedApValidaTiers[0];
    for (const tier of sortedApValidaTiers) {
      if (calculation.apValidaAmount >= Number(tier.minAmount)) {
        matched = tier;
      }
    }
    return matched;
  })();

  const activeMontanteTierMin = activeMontanteTier ? Number(activeMontanteTier.minAmount) : null;
  const activeApValidaTierMin = activeApValidaTier ? Number(activeApValidaTier.minAmount) : null;
  const maxContas = Math.max(1, Number(activeMontanteTier?.contas) || 1);
  const effectiveContas = Math.min(maxContas, Math.max(1, Number(contasInput) || 1));

  const imgSrc = !imgError && product.imageUrl ? product.imageUrl : DEFAULT_PRODUCT_IMAGE;

  const handleQuantityChange = (delta) => {
    const next = quantity + delta;
    if (next < minQty) return;
    if (maxSelectableQuantity !== null && next > maxSelectableQuantity) {
      return;
    }
    setQuantity(next);
  };

  const handleProxyPixCheckout = async () => {
    setErrorMessage('');
    if (isRecargaOutOfStock) {
      setErrorMessage('Sem estoque disponível no momento.');
      return;
    }
    if (recargaAvailableStock !== null && quantity > recargaAvailableStock) {
      setErrorMessage(`Estoque disponível insuficiente (${recargaAvailableStock} GB).`);
      return;
    }
    if (calculation.total < 1.0) {
      setErrorMessage('O valor mínimo para geração de Pix é de R$ 1,00 (aumente a quantidade de GB).');
      return;
    }

    setSubmittingProxyPix(true);
    try {
      const res = await createProxyOrder({
        action: ownedProxy ? 'recharge' : 'purchase',
        productId: product.id,
        ...(ownedProxy ? { proxyId: ownedProxy.id } : {}),
        gb: quantity,
      });
      if (res?.pendingOrder) {
        setActiveProxyPixOrder(res.pendingOrder);
        void syncProxyState();
      }
    } catch (err) {
      setErrorMessage(err?.message || 'Não foi possível gerar o pagamento Pix.');
    } finally {
      setSubmittingProxyPix(false);
    }
  };

  const handleProxyPixUpdate = (res, opts = {}) => {
    if (!res) return;
    setProxyAccountState((prev) => ({
      ...prev,
      isLocalMode: Boolean(res.isLocalMode),
      dynamicStockGb: res.dynamicStockGb ?? prev.dynamicStockGb,
      proxies: Array.isArray(res.proxies) ? res.proxies : prev.proxies,
      pendingOrders: Array.isArray(res.pendingOrders) ? res.pendingOrders : prev.pendingOrders,
    }));
    if (res.checkedOrder) {
      setActiveProxyPixOrder(res.checkedOrder);
    } else if (opts.delivered) {
      setActiveProxyPixOrder((prev) =>
        prev
          ? {
              ...prev,
              paymentStatus: 'approved',
              deliveryStatus: 'delivered',
            }
          : null
      );
    }
  };

  const handleMontanteStep = (delta) => {
    setErrorMessage('');
    setMixedCartPendingAction(null);
    const currentNumeric = Number(montanteInput);
    const base = Number.isFinite(currentNumeric) && currentNumeric > 0
      ? Math.round(currentNumeric / 10) * 10
      : montanteMin;
    const next = Math.min(montanteMax, Math.max(montanteMin, base + delta));
    setMontanteInput(String(next));
  };

  const handleApValidaStep = (delta) => {
    setErrorMessage('');
    setMixedCartPendingAction(null);
    const currentNumeric = Number(apValidaInput);
    const base = Number.isFinite(currentNumeric) && currentNumeric > 0
      ? Math.round(currentNumeric / 10) * 10
      : apValidaMin;
    const next = Math.min(apValidaMax, Math.max(apValidaMin, base + delta));
    setApValidaInput(String(next));
  };

  const executeAdd = (actionType, replaceCart = false) => {
    setErrorMessage('');
    setLinkError(false);
    setHouseError(false);
    setMixedCartPendingAction(null);

    if (isRaspadinhaOutOfStock) {
      setErrorMessage('Os bilhetes desta raspadinha estão esgotados.');
      return;
    }
    if (
      hasFiniteRaspadinhaStock &&
      raspadinhaAvailableStock !== null &&
      quantity > raspadinhaAvailableStock
    ) {
      setErrorMessage(`Restam apenas ${raspadinhaAvailableStock} bilhete(s) disponível(is).`);
      return;
    }

    if (requiresHouse && !selectedHouse) {
      setHouseError(true);
      if (requiresLink && !customLink.trim()) {
        setLinkError(true);
      }
      setErrorMessage('Selecione a casa e informe o link de destino.');
      return;
    }

    if (requiresLink && !customLink.trim()) {
      setLinkError(true);
      setErrorMessage('Informe o link de destino.');
      return;
    }

    if (isMontanteApValida) {
      const exactMontante = Number(montanteInput);
      if (!isValidMontanteSelection(exactMontante, montanteMin, montanteMax)) {
        setErrorMessage(
          `Informe um montante múltiplo de 10 entre ${montanteMin} e ${montanteMax}.`
        );
        return;
      }
      const exactApValida = Number(apValidaInput);
      if (!isValidMontanteSelection(exactApValida, apValidaMin, apValidaMax)) {
        setErrorMessage(
          `Informe uma AP Válida múltipla de 10 entre ${apValidaMin} e ${apValidaMax}.`
        );
        return;
      }

      try {
        addToCart(product, 1, customLink, {
          montanteAmount: exactMontante,
          apValidaAmount: exactApValida,
          contas: effectiveContas,
          house: selectedHouse,
          replaceCart,
        });

        clearProductDraft(product.id);
        setCustomLink('');
        setSelectedHouse('');

        if (actionType === 'buyNow') {
          onClose();
          navigate('/carrinho');
        } else {
          setAddedSuccess(true);
          if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
          closeTimerRef.current = setTimeout(() => {
            setAddedSuccess(false);
            onClose();
          }, 900);
        }
      } catch (err) {
        if (err?.code === 'MIXED_CART_CATEGORY') {
          setMixedCartPendingAction(actionType);
          setErrorMessage(err.message);
        } else {
          setErrorMessage(err.message || 'Erro ao processar item.');
        }
      }
      return;
    }

    if (isMontante) {
      const exactAmount = Number(montanteInput);
      if (!isValidMontanteSelection(exactAmount, montanteMin, montanteMax)) {
        setErrorMessage(
          `Informe um montante entre ${montanteMin} e ${montanteMax}.`
        );
        return;
      }

      try {
        addToCart(product, 1, customLink, {
          montanteAmount: exactAmount,
          contas: effectiveContas,
          house: selectedHouse,
          replaceCart,
        });

        clearProductDraft(product.id);
        setCustomLink('');
        setSelectedHouse('');

        if (actionType === 'buyNow') {
          onClose();
          navigate('/carrinho');
        } else {
          setAddedSuccess(true);
          if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
          closeTimerRef.current = setTimeout(() => {
            setAddedSuccess(false);
            onClose();
          }, 900);
        }
      } catch (err) {
        if (err?.code === 'MIXED_CART_CATEGORY') {
          setMixedCartPendingAction(actionType);
          setErrorMessage(err.message);
        } else {
          setErrorMessage(err.message || 'Erro ao processar item.');
        }
      }
      return;
    }

    try {
      addToCart(product, quantity, customLink, {
        ...(requiresHouse ? { house: selectedHouse } : {}),
        replaceCart,
      });

      clearProductDraft(product.id);
      setCustomLink('');
      setSelectedHouse('');

      if (actionType === 'buyNow') {
        onClose();
        navigate('/carrinho');
      } else {
        setAddedSuccess(true);
        setTimeout(() => {
          setAddedSuccess(false);
          onClose();
        }, 900);
      }
    } catch (err) {
      if (err?.code === 'MIXED_CART_CATEGORY') {
        setMixedCartPendingAction(actionType);
        setErrorMessage(err.message);
      } else {
        setErrorMessage(err.message || 'Erro ao processar item.');
      }
    }
  };

  const modalTitle = isMontanteApValida
    ? `Montante de ${displayMontanteNumber} · AP Válida ${displayApValidaNumber}`
    : isMontante
    ? `Montante de ${displayMontanteNumber} Ap de ${product.montanteAp}x`
    : capitalizeProductName(product.name);
  const accountSub = getAccountSubcategory(product);

  const prizesList = Array.isArray(product?.prizes) ? product.prizes : [];

  return (
    <>
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm transition-opacity">
      <div 
        className="relative w-full max-w-lg bg-white dark:bg-[#16122c] rounded-t-3xl sm:rounded-3xl border border-purple-200 dark:border-purple-900/60 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col animate-in slide-in-from-bottom duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Fechar"
          className="absolute top-3.5 right-3.5 z-20 w-9 h-9 rounded-full bg-black/45 hover:bg-black/65 text-white flex items-center justify-center backdrop-blur-md transition active:scale-95 border border-white/15 shadow-lg"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Scrollable Area: Imagem dinâmica até a borda + Conteúdo */}
        <div className="flex-1 overflow-y-auto">
          {/* Imagem Dinâmica Edge-to-Edge */}
          <div className="relative w-full bg-slate-100 dark:bg-[#120d26] overflow-hidden">
            <img
              src={imgSrc}
              alt={modalTitle}
              onError={() => setImgError(true)}
              className="w-full h-auto max-h-[65vh] object-cover block"
            />
            <div className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-16 bg-gradient-to-b from-black/35 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-12 bg-gradient-to-t from-white dark:from-[#16122c] via-white/20 dark:via-[#16122c]/20 to-transparent" />

            <div className="absolute top-3.5 left-3.5 z-10">
              <span className={`text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full shadow-md backdrop-blur-md ${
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
                {isRecargas ? 'Proxy' : isMontanteApValida ? 'Montante AP Válida' : isMontante ? 'Montante' : isCombo ? `Combo ${accountSub}` : isRaspadinha ? 'Prêmios' : isService ? `Contas ${accountSub}` : 'Produto'}
              </span>
            </div>
          </div>

          {/* Content Body */}
          <div className="px-5 pb-5 pt-2 space-y-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {modalTitle}
            </h2>

            {/* Avaliações do Produto */}
            {Number(product.ratingCount) > 0 && (
              <div className="flex items-center gap-2 mt-1.5">
                <div className="flex items-center text-amber-400">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      className={`w-4 h-4 ${
                        s <= Math.round(Number(product.ratingAverage || 5))
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-slate-200 dark:text-purple-900/40'
                      }`}
                    />
                  ))}
                </div>
                <span className="text-xs font-bold text-amber-500">
                  {Number(product.ratingAverage || 5).toFixed(1)}
                </span>
                <span className="text-xs text-slate-400 dark:text-purple-300/70">
                  ({product.ratingCount} {product.ratingCount === 1 ? 'avaliação' : 'avaliações'})
                </span>
              </div>
            )}

            <p className="text-sm text-slate-600 dark:text-purple-300/80 mt-1 leading-relaxed">
              {product.description || (isMontanteApValida
                ? `Escolha o valor do montante (${montanteMin} a ${montanteMax}) e o valor de AP Válida (${apValidaMin} a ${apValidaMax}).`
                : isMontante
                ? `Selecione ou digite o montante desejado entre ${montanteMin} e ${montanteMax}.`
                : 'Disponível para entrega imediata.')}
            </p>
          </div>

          {/* Composição do Combo */}
          {isCombo && Array.isArray(product?.comboItems) && product.comboItems.length > 0 && (
            <div className="bg-violet-50/70 dark:bg-violet-950/25 border border-violet-200 dark:border-violet-800/50 rounded-2xl p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-violet-800 dark:text-violet-300">
                <span>Contas incluídas neste combo</span>
                <span>
                  {product.comboItems.reduce((acc, ci) => acc + Math.max(1, Number(ci?.quantity) || 1), 0)} contas
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {product.comboItems.map((ci, idx) => (
                  <span
                    key={`${ci.productId || idx}_${idx}`}
                    className="text-xs px-2.5 py-1 rounded-lg bg-white dark:bg-[#20193d] text-violet-700 dark:text-violet-200 border border-violet-200 dark:border-violet-800/60 font-semibold"
                  >
                    {ci.quantity}x {capitalizeProductName(ci.productName || 'Conta')}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Premiações do Combo */}
          {isCombo && Array.isArray(product?.comboRewards) && product.comboRewards.length > 0 && (
            <div className="bg-emerald-50/75 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/50 rounded-2xl p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-emerald-800 dark:text-emerald-300">
                <span className="flex items-center gap-1.5">
                  <Gift className="w-3.5 h-3.5 shrink-0" />
                  <span>Premiações incluídas</span>
                </span>
                <span>
                  {product.comboRewards.length} {product.comboRewards.length === 1 ? 'prêmio' : 'prêmios'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {product.comboRewards.map((rw, idx) => {
                  let label = 'Prêmio';
                  if (rw.type === 'produto') {
                    label = `${Math.max(1, Number(rw.quantity) || 1)}x ${capitalizeProductName(rw.productName || 'Produto')}`;
                  } else if (rw.type === 'vip') {
                    const rawTier = String(rw.vipTierName || '').trim();
                    const tierLabel = rawTier
                      ? /^vip\b/i.test(rawTier)
                        ? rawTier
                        : `VIP ${rawTier}`
                      : `VIP ${rw.vipLevel || 1}`;
                    const days = Math.max(1, Number(rw.vipDays) || 15);
                    label = `${tierLabel} (${days} ${days === 1 ? 'dia' : 'dias'})`;
                  } else if (rw.type === 'pix') {
                    label = `Pix R$ ${Number(rw.amount || 0).toFixed(2).replace('.', ',')}`;
                  } else if (rw.type === 'saldo_carteira') {
                    label = `Saldo R$ ${Number(rw.amount || 0).toFixed(2).replace('.', ',')}`;
                  }
                  return (
                    <span
                      key={`${rw.id || idx}_${idx}`}
                      className="text-xs px-2.5 py-1 rounded-lg bg-white dark:bg-[#112622] text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/60 font-semibold"
                    >
                      {label}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tabela de % por Faixa de Montante */}
          {isAnyMontante && sortedMontanteTiers.length > 0 && (
            <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 rounded-2xl p-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 mb-2">
                <Tag className="w-4 h-4" />
                <span>Tabela de Taxas (%) por Montante:</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {sortedMontanteTiers.map((tier, idx) => {
                  const isActiveTier = Number(tier.minAmount) === activeMontanteTierMin;
                  return (
                    <button
                      type="button"
                      key={idx}
                      onClick={() => {
                        setErrorMessage('');
                        setMontanteInput(String(Number(tier.minAmount)));
                      }}
                      className={`text-xs px-2.5 py-1 rounded-lg border font-medium transition active:scale-95 ${
                        isActiveTier
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                          : 'bg-white dark:bg-[#20193d] text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60 hover:border-emerald-400'
                      }`}
                    >
                      A partir de {tier.minAmount}: <strong>{tier.ratePercent}%</strong>
                      {tier.contas && Number(tier.contas) > 1 ? ` (até ${tier.contas} contas)` : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tabela de % por Faixa de AP Válida */}
          {isMontanteApValida && sortedApValidaTiers.length > 0 && (
            <div className="bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/50 rounded-2xl p-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-sky-700 dark:text-sky-300 mb-2">
                <Tag className="w-4 h-4" />
                <span>Tabela de Taxas (%) por AP Válida:</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {sortedApValidaTiers.map((tier, idx) => {
                  const isActiveTier = Number(tier.minAmount) === activeApValidaTierMin;
                  return (
                    <button
                      type="button"
                      key={idx}
                      onClick={() => {
                        setErrorMessage('');
                        setApValidaInput(String(Number(tier.minAmount)));
                      }}
                      className={`text-xs px-2.5 py-1 rounded-lg border font-medium transition active:scale-95 ${
                        isActiveTier
                          ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                          : 'bg-white dark:bg-[#20193d] text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/60 hover:border-sky-400'
                      }`}
                    >
                      A partir de {tier.minAmount}: <strong>{tier.ratePercent}%</strong>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Botão para ver Prêmios e Probabilidades antes da compra */}
          {isRaspadinha && Array.isArray(product?.prizes) && product.prizes.length > 0 && (
            <button
              type="button"
              onClick={() => setShowPrizesModal(true)}
              className="w-full py-2.5 px-3.5 rounded-2xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/75 dark:bg-indigo-950/35 hover:bg-indigo-100/80 dark:hover:bg-indigo-950/55 text-indigo-700 dark:text-indigo-300 text-xs font-bold flex items-center justify-between transition active:scale-[0.99]"
            >
              <span className="flex items-center gap-2">
                <Gift className="w-4 h-4 shrink-0" />
                <span>Ver Prêmios</span>
              </span>
              <span className="text-[11px] font-semibold opacity-80">
                {product.prizes.filter((p) => p.type !== 'sem_premio').length} prêmios
              </span>
            </button>
          )}

          {/* Status do Proxy Atual (quando cliente já possui 1 proxy ativo) */}
          {isRecargas && ownedProxy && (
            <div className="p-3.5 rounded-2xl bg-sky-50/70 dark:bg-sky-950/25 border border-sky-200 dark:border-sky-800/60 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-sky-800 dark:text-sky-300">
                  <Globe className="w-4 h-4" />
                  <span>Seu Proxy Ativo (Recarga)</span>
                </div>
                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                  {ownedProxy.liveAvailableLabel || `${ownedProxy.purchasedGb} GB disponíveis`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-[11px] font-mono bg-white dark:bg-[#100c22] border border-sky-200/80 dark:border-sky-900/60 px-2.5 py-1.5 rounded-lg text-slate-800 dark:text-purple-100 truncate">
                  {ownedProxy.url}
                </code>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyToClipboardSafe(ownedProxy.url);
                    if (ok) {
                      setCopiedProxyUrl(true);
                      window.setTimeout(() => setCopiedProxyUrl(false), 2000);
                    }
                  }}
                  className="shrink-0 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#16122c] border border-sky-200 dark:border-sky-800 text-[11px] font-bold text-sky-700 dark:text-sky-300 flex items-center gap-1"
                >
                  {copiedProxyUrl ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedProxyUrl ? 'Copiado' : 'Copiar'}</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-purple-300">
                Comprado: <strong>{ownedProxy.purchasedGb} GB</strong> · Os novos GB serão adicionados neste acesso após o pagamento.
              </p>
            </div>
          )}

          {/* Faixas de Desconto por Quantidade (Serviço / Recargas GB) */}
          {!isAnyMontante && product.quantityPromotions && product.quantityPromotions.length > 0 && (
            <div className="bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/50 rounded-2xl p-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-purple-700 dark:text-purple-300 mb-2">
                <Tag className="w-4 h-4" />
                <span>{isRecargas ? 'Descontos por GB:' : 'Promoção por Quantidade:'}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {product.quantityPromotions.map((promo, idx) =>
                  isRecargas ? (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        const targetQty = Math.max(minQty, Number(promo.quantity) || minQty);
                        const bounded =
                          maxSelectableQuantity !== null
                            ? Math.min(maxSelectableQuantity, targetQty)
                            : targetQty;
                        setQuantity(bounded);
                        setGbDraft(String(bounded));
                        setErrorMessage('');
                      }}
                      className={`text-xs px-2.5 py-1 rounded-lg border font-medium transition active:scale-95 ${
                        quantity >= promo.quantity
                          ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                          : 'bg-white dark:bg-[#20193d] text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800 hover:border-purple-400'
                      }`}
                    >
                      A partir de {promo.quantity} GB: <strong>-{promo.discountPercent}%</strong>
                    </button>
                  ) : (
                    <span
                      key={idx}
                      className={`text-xs px-2.5 py-1 rounded-lg border font-medium transition ${
                        quantity >= promo.quantity
                          ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                          : 'bg-white dark:bg-[#20193d] text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800'
                      }`}
                    >
                      A partir de {promo.quantity} un: <strong>-{promo.discountPercent}%</strong>
                    </span>
                  )
                )}
              </div>
            </div>
          )}

          {/* Seletor Obrigatório de Casa (Serviço / Contas e Montante) */}
          {requiresHouse && availableHouses.length > 0 && (
            <div
              className={`space-y-2 p-3.5 rounded-2xl border transition ${
                houseError
                  ? 'bg-red-50/70 dark:bg-red-950/20 border-red-400 dark:border-red-700'
                  : 'bg-purple-50/60 dark:bg-purple-950/20 border-purple-200/70 dark:border-purple-900/50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300 block">
                  Casa
                </span>
                <span className="text-[11px] text-slate-500 dark:text-purple-300">
                  {selectedHouse ? `Selecionada: ${selectedHouse}` : 'Obrigatório'}
                </span>
              </div>

              {houseError && (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-red-500 dark:text-red-400">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Selecione a casa de destino</span>
                </div>
              )}

              <div className="flex items-center gap-2 flex-wrap pt-0.5">
                {availableHouses.map((house) => {
                  const isSelected = selectedHouse === house;
                  return (
                    <button
                      key={house}
                      type="button"
                      onClick={() => {
                        setSelectedHouse(house);
                        if (houseError) setHouseError(false);
                        if (errorMessage) setErrorMessage('');
                      }}
                      className={`min-w-[46px] h-10 px-3 rounded-xl font-black text-xs flex items-center justify-center transition active:scale-95 ${
                        isSelected
                          ? 'bg-purple-600 text-white border-2 border-purple-600 shadow-md shadow-purple-600/30'
                          : 'bg-white dark:bg-[#100c22] border border-purple-200 dark:border-purple-800 text-slate-700 dark:text-purple-300 hover:border-purple-400'
                      }`}
                    >
                      {house}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Link do Pedido */}
          {requiresLink && (
            <div className="space-y-1.5">
              {linkError && (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-red-500 dark:text-red-400">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Informe o link de destino</span>
                </div>
              )}
              <div className="relative">
                <Link2
                  className={`w-4 h-4 absolute left-3.5 top-3.5 transition ${
                    linkError ? 'text-red-500' : 'text-slate-400 dark:text-purple-400'
                  }`}
                />
                <input
                  type="text"
                  value={customLink}
                  onChange={(e) => {
                    setCustomLink(e.target.value);
                    if (linkError) setLinkError(false);
                    if (errorMessage) setErrorMessage('');
                  }}
                  placeholder="Link de destino"
                  className={`w-full pl-10 pr-3.5 py-2.5 bg-purple-50/40 dark:bg-[#100c22] rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-purple-400/50 focus:outline-none transition ${
                    linkError
                      ? 'border-2 border-red-500 ring-2 ring-red-500/20'
                      : 'border border-purple-200 dark:border-purple-800 focus:ring-2 focus:ring-purple-600'
                  }`}
                />
              </div>
            </div>
          )}

          {/* Seletor de Valor do Montante OU Quantidade */}
          {isAnyMontante ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 p-3.5 bg-emerald-50/60 dark:bg-emerald-950/20 rounded-2xl border border-emerald-200/70 dark:border-emerald-900/50">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 block">
                    Valor do Montante
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-purple-300">
                    Mín: <strong>{montanteMin}</strong> · Máx: <strong>{montanteMax}</strong>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleMontanteStep(-10)}
                    disabled={Number(montanteInput) <= montanteMin}
                    className="px-2.5 h-9 rounded-xl bg-white dark:bg-purple-900/60 border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-extrabold text-xs disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition"
                  >
                    -10
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={montanteMin}
                    max={montanteMax}
                    step="10"
                    value={montanteInput}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/[^\d]/g, '');
                      setMontanteInput(cleaned);
                      if (errorMessage) setErrorMessage('');
                    }}
                    onBlur={() => {
                      if (!montanteInput.trim()) {
                        setMontanteInput(String(montanteMin));
                      }
                    }}
                    aria-label="Valor do montante"
                    className="w-20 h-9 text-center font-extrabold text-sm rounded-xl bg-white dark:bg-[#100c22] border border-emerald-300 dark:border-emerald-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleMontanteStep(10)}
                    disabled={Number(montanteInput) >= montanteMax}
                    className="px-2.5 h-9 rounded-xl bg-white dark:bg-purple-900/60 border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-extrabold text-xs disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition"
                  >
                    +10
                  </button>
                </div>
              </div>

              {isMontanteApValida && (
                <div className="flex items-center justify-between gap-3 p-3.5 bg-sky-50/60 dark:bg-sky-950/20 rounded-2xl border border-sky-200/70 dark:border-sky-900/50">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300 block">
                      Valor da AP Válida
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-purple-300">
                      Mín: <strong>{apValidaMin}</strong> · Máx: <strong>{apValidaMax}</strong>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleApValidaStep(-10)}
                      disabled={Number(apValidaInput) <= apValidaMin}
                      className="px-2.5 h-9 rounded-xl bg-white dark:bg-purple-900/60 border border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300 flex items-center justify-center font-extrabold text-xs disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition"
                    >
                      -10
                    </button>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={apValidaMin}
                      max={apValidaMax}
                      step="10"
                      value={apValidaInput}
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/[^\d]/g, '');
                        setApValidaInput(cleaned);
                        if (errorMessage) setErrorMessage('');
                      }}
                      onBlur={() => {
                        if (!apValidaInput.trim()) {
                          setApValidaInput(String(apValidaMin));
                        }
                      }}
                      aria-label="Valor da AP Válida"
                      className="w-20 h-9 text-center font-extrabold text-sm rounded-xl bg-white dark:bg-[#100c22] border border-sky-300 dark:border-sky-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                    <button
                      type="button"
                      onClick={() => handleApValidaStep(10)}
                      disabled={Number(apValidaInput) >= apValidaMax}
                      className="px-2.5 h-9 rounded-xl bg-white dark:bg-purple-900/60 border border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300 flex items-center justify-center font-extrabold text-xs disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition"
                    >
                      +10
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between p-3 bg-purple-50/60 dark:bg-purple-950/20 rounded-2xl border border-purple-100 dark:border-purple-900/40">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300 block">
                  {isRecargas ? 'Quantidade (GB)' : 'Quantidade'}
                </span>
                {minQty > 1 && (
                  <span className="text-[10px] text-purple-500 dark:text-purple-400 block">
                    Mínimo: {minQty} {isRecargas ? 'GB' : 'unidades'}
                  </span>
                )}
                {maxSelectableQuantity !== null && (
                  <span className={`text-[10px] block ${isOutOfStock ? 'text-rose-500 font-semibold' : 'text-purple-500 dark:text-purple-400'}`}>
                    {isOutOfStock
                      ? 'Esgotado'
                      : isRecargas
                      ? `${maxSelectableQuantity} GB disponíveis`
                      : `${maxSelectableQuantity} disponível(is)`}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleQuantityChange(-1)}
                  disabled={quantity <= minQty || isOutOfStock}
                  className="w-9 h-9 rounded-xl bg-white dark:bg-purple-900/60 border border-purple-200 dark:border-purple-700 text-purple-700 dark:text-purple-200 flex items-center justify-center font-bold text-lg disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition"
                >
                  -
                </button>
                {isRecargas ? (
                  <input
                    type="number"
                    inputMode="numeric"
                    min={minQty}
                    max={maxSelectableQuantity ?? 10000}
                    step="1"
                    disabled={isOutOfStock}
                    value={gbDraft}
                    onChange={(e) => {
                      const clean = e.target.value.replace(/[^\d]/g, '');
                      setGbDraft(clean);
                      setErrorMessage('');
                      if (!clean) return;
                      const parsed = Math.floor(Number(clean));
                      if (Number.isFinite(parsed) && parsed >= 1) {
                        const upper = maxSelectableQuantity ?? 10000;
                        setQuantity(Math.min(upper, parsed));
                      }
                    }}
                    onBlur={() => {
                      const upper = maxSelectableQuantity ?? 10000;
                      const parsed = Math.floor(Number(gbDraft || minQty));
                      const clamped = Math.min(upper, Math.max(minQty, Number.isFinite(parsed) ? parsed : minQty));
                      setQuantity(clamped);
                      setGbDraft(String(clamped));
                    }}
                    aria-label="Quantidade de GB"
                    className="w-16 h-9 text-center font-extrabold text-sm rounded-xl bg-white dark:bg-[#100c22] border border-purple-200 dark:border-purple-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-600"
                  />
                ) : (
                  <span className="font-extrabold text-base w-8 text-center text-slate-900 dark:text-white">
                    {quantity}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleQuantityChange(1)}
                  disabled={
                    isOutOfStock ||
                    (maxSelectableQuantity !== null && quantity >= maxSelectableQuantity)
                  }
                  className="w-9 h-9 rounded-xl bg-white dark:bg-purple-900/60 border border-purple-200 dark:border-purple-700 text-purple-700 dark:text-purple-200 flex items-center justify-center font-bold text-lg disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition"
                >
                  +
                </button>
              </div>
            </div>
          )}

          {/* Seletor de Contas para Montante */}
          {isAnyMontante && (
            <div className="space-y-2 p-3.5 bg-purple-50/60 dark:bg-purple-950/20 rounded-2xl border border-purple-200/70 dark:border-purple-900/50">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300 block">
                  Quantidade de Contas
                </span>
                <span className="text-[11px] text-slate-500 dark:text-purple-300">
                  {maxContas === 1 ? '1 conta permitida' : `Escolha de 1 a ${maxContas} contas`}
                </span>
              </div>

              {/* Botões numéricos (1, 2, 3, 4, 5...) */}
              <div className="flex items-center gap-2 flex-wrap pt-0.5">
                {Array.from({ length: maxContas }, (_, i) => i + 1).map((num) => {
                  const isSelected = effectiveContas === num;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setContasInput(num)}
                      className={`min-w-[42px] h-10 px-3.5 rounded-xl font-black text-sm flex items-center justify-center transition active:scale-95 ${
                        isSelected
                          ? 'bg-purple-600 text-white border-2 border-purple-600 shadow-md shadow-purple-600/30'
                          : 'bg-white dark:bg-[#100c22] border border-purple-200 dark:border-purple-800 text-slate-700 dark:text-purple-300 hover:border-purple-400'
                      }`}
                    >
                      {num}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Resumo de Preço e Taxa/Desconto */}
          <div className="p-3 bg-white dark:bg-[#1f173b] rounded-2xl border border-purple-200 dark:border-purple-800/60 flex items-center justify-between gap-2 flex-wrap">
            <div>
              <span className="text-xs text-slate-500 dark:text-purple-300 block">Valor a Pagar:</span>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-purple-700 dark:text-purple-300">
                  R$ {calculation.total.toFixed(2)}
                </span>
                {!isAnyMontante && calculation.discountPercent > 0 && (
                  <span className="text-xs line-through text-slate-400 dark:text-purple-400/60">
                    R$ {calculation.subtotal.toFixed(2)}
                  </span>
                )}
              </div>
              {isMontanteApValida && (
                <span className="text-[11px] text-slate-500 dark:text-purple-300/80 block mt-0.5">
                  Montante R$ {calculation.montantePrice.toFixed(2)} ({calculation.montanteRatePercent}%) + AP Válida R$ {calculation.apValidaPrice.toFixed(2)} ({calculation.apValidaRatePercent}%)
                </span>
              )}
            </div>

            {isMontanteApValida ? (
              <span className="text-xs font-bold bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-500/30 px-2.5 py-1 rounded-full">
                {effectiveContas} {effectiveContas === 1 ? 'conta' : 'contas'}
              </span>
            ) : isMontante ? (
              <span className="text-xs font-bold bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 px-2.5 py-1 rounded-full">
                Taxa: {calculation.ratePercent}% · {effectiveContas} {effectiveContas === 1 ? 'conta' : 'contas'}
              </span>
            ) : calculation.discountPercent > 0 ? (
              <span className="text-xs font-bold bg-green-500/20 text-green-600 dark:text-green-400 border border-green-500/30 px-2.5 py-1 rounded-full">
                {calculation.discountPercent}% OFF aplicado!
              </span>
            ) : null}
          </div>

          {/* Alerta de Erro / Conflito de Carrinho Misto */}
          {errorMessage && (
            <div className="space-y-2.5 p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-red-600 dark:text-red-400 text-xs font-medium">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>

              {mixedCartPendingAction && (
                <button
                  type="button"
                  onClick={() => executeAdd(mixedCartPendingAction, true)}
                  className="w-full py-2 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-95"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Substituir carrinho atual por este pedido</span>
                </button>
              )}
            </div>
          )}
          </div>
        </div>

        {/* Action Buttons */}
        {isRecargas ? (
          <div className="p-4 bg-slate-50 dark:bg-[#120e26] border-t border-purple-100 dark:border-purple-900/50 shrink-0">
            <button
              type="button"
              onClick={() => void handleProxyPixCheckout()}
              disabled={isOutOfStock || submittingProxyPix || loadingProxyState}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-indigo-600/25 transition active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <span>
                {loadingProxyState
                  ? 'Verificando...'
                  : isOutOfStock
                  ? 'Esgotado'
                  : submittingProxyPix
                  ? 'Gerando Pix...'
                  : ownedProxy
                  ? 'Recarregar Proxy via Pix'
                  : 'Comprar Proxy via Pix'}
              </span>
            </button>
          </div>
        ) : (
          <div className="p-4 bg-slate-50 dark:bg-[#120e26] border-t border-purple-100 dark:border-purple-900/50 grid grid-cols-2 gap-3 shrink-0">
            <button
              type="button"
              onClick={() => executeAdd('addToCart', false)}
              disabled={addedSuccess || isRaspadinhaOutOfStock}
              className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-purple-300 dark:border-purple-700 bg-white dark:bg-purple-950/40 hover:bg-purple-50 dark:hover:bg-purple-900/40 text-purple-700 dark:text-purple-200 font-bold text-xs uppercase tracking-wider transition active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {addedSuccess ? (
                <>
                  <Check className="w-4 h-4 text-green-500" />
                  <span className="text-green-600 dark:text-green-400">Adicionado!</span>
                </>
              ) : (
                <span>{isRaspadinhaOutOfStock ? 'Esgotado' : 'Adicionar ao Carrinho'}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => executeAdd('buyNow', false)}
              disabled={isRaspadinhaOutOfStock}
              className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-indigo-600/25 transition active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <span>{isRaspadinhaOutOfStock ? 'Esgotado' : 'Comprar Agora'}</span>
            </button>
          </div>
        )}
      </div>
    </div>

    <ProxyPixModal
      isOpen={Boolean(activeProxyPixOrder)}
      onClose={() => {
        setActiveProxyPixOrder(null);
        void syncProxyState({ refresh: true });
      }}
      order={activeProxyPixOrder}
      isLocalMode={proxyAccountState.isLocalMode}
      deliveredProxy={ownedProxy}
      onOrderStateChange={handleProxyPixUpdate}
    />

    <ModalShell
      isOpen={showPrizesModal}
      onClose={() => setShowPrizesModal(false)}
      title="Tabela de Prêmios"
      subtitle={modalTitle}
      maxWidth="max-w-md"
    >
      <div className="rounded-2xl border border-purple-100 dark:border-purple-900/60 overflow-hidden">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-purple-50/80 dark:bg-purple-950/50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-purple-300">
              <th className="py-2.5 px-3">Prêmio</th>
              <th className="py-2.5 px-3 text-right">Valor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-purple-100/80 dark:divide-purple-900/40 text-xs">
            {prizesList.map((prize, idx) => {
              const isNoPrize = prize.type === 'sem_premio';
              const valNum = Number(prize.rewardValue || 0);
              const valLabel = isNoPrize
                ? '—'
                : valNum > 0
                ? `R$ ${valNum.toFixed(2).replace('.', ',')}`
                : prize.type === 'conta'
                ? 'Conta'
                : prize.type === 'montante' || prize.type === 'montante_catalogo'
                ? 'Montante'
                : 'Prêmio';

              return (
                <tr
                  key={prize.id || idx}
                  className={isNoPrize ? 'opacity-60' : 'bg-white dark:bg-transparent'}
                >
                  <td className="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-100">
                    {prize.title || (isNoPrize ? 'Sem prêmio' : 'Prêmio')}
                  </td>
                  <td className="py-2.5 px-3 text-right font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                    {valLabel}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </ModalShell>
    </>
  );
}
