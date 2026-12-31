import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useCart } from '../contexts/CartContext';
import { useAuth } from '../contexts/AuthContext';
import { usePlatform } from '../contexts/PlatformContext';
import { createPixPayment } from '../services/mercadopago';
import { fetchCatalogVersion, useCatalogProducts } from '../services/catalogCache';
import { getAccountSubcategory, isComboProduct, isMontanteApValidaProduct, isMontanteProduct } from '../services/orderService';
import { capitalizeProductName } from '../utils/textUtils';
import { getOffHoursNotice } from '../utils/operatingHours';
import TurnstileWidget from '../components/TurnstileWidget';
import { 
  ShoppingBag, 
  Trash2, 
  Link2, 
  Tag, 
  ArrowRight, 
  ShieldCheck, 
  Sparkles, 
  AlertCircle,
  AlertTriangle,
  Wallet,
  CheckCircle2,
  Moon,
  CalendarClock,
  X,
  Award
} from 'lucide-react';

export default function Cart() {
  const { cartItems, updateQuantity, updateMontanteAmount, updateApValidaAmount, removeFromCart, clearCart, subtotal, total, totalDiscount } = useCart();
  const { currentUser, userProfile, userWallet, userVip, refreshWallet } = useAuth();
  const { platformSettings } = usePlatform();
  const { data: catalogProducts = [], mutate: mutateCatalog } = useCatalogProducts({
    revalidateOnFocus: true,
    dedupingInterval: 10_000,
  });
  const navigate = useNavigate();

  useEffect(() => {
    void fetchCatalogVersion(true)
      .then((ver) => {
        if (ver > 0) void mutateCatalog();
      })
      .catch(() => {});
  }, [mutateCatalog]);

  const [loadingCheckout, setLoadingCheckout] = useState(false);
  const [errorCheckout, setErrorCheckout] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [showNightModal, setShowNightModal] = useState(false);
  const [showPixPausedModal, setShowPixPausedModal] = useState(false);
  const [activeOffHoursNotice, setActiveOffHoursNotice] = useState(() => getOffHoursNotice());
  const isSubmittingRef = useRef(false);
  const isPixPaused = Boolean(platformSettings?.toggles?.paymentDelayAlert);
  const hasCartItems = cartItems.length > 0;

  useEffect(() => {
    if (isPixPaused && hasCartItems) {
      setShowNightModal(false);
      setShowPixPausedModal(true);
    } else if (!isPixPaused) {
      setShowPixPausedModal(false);
    }
  }, [isPixPaused, hasCartItems]);

  useEffect(() => {
    const timer = setInterval(() => {
      setActiveOffHoursNotice(getOffHoursNotice());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  // Pré-carrega o chunk de /pedidos em segundo plano enquanto o usuário revisa o carrinho (evita falha no 4G)
  useEffect(() => {
    void import('./Orders').catch(() => {});
  }, []);

  const handleTurnstileVerify = useCallback((token) => {
    setTurnstileToken(token);
    setErrorCheckout('');
  }, []);

  const handleTurnstileExpire = useCallback(() => {
    setTurnstileToken('');
  }, []);

  // Saldo da carteira (indicações + cashback de compras)
  const referralBalance = Number(userWallet?.referralBalance ?? userProfile?.referralEarnings ?? 0);
  const cashbackBalance = Number(userWallet?.cashbackBalance ?? 0);
  const totalWalletBalance = Number(userWallet?.totalBalance ?? (referralBalance + cashbackBalance));

  // Role e regras de Administrador do Grupo e Toggles de Plataforma
  const isGroupAdmin = userProfile?.role === 'group_admin';
  const isWalletEnabled = platformSettings?.toggles?.walletPayment !== false;
  const groupCommissionPercent = Number(userProfile?.groupCommissionPercent) || 3;
  const estimatedGroupCommission = Number(((total * groupCommissionPercent) / 100).toFixed(2));

  // Validação e cálculo do benefício VIP (absorvido 100% pela plataforma)
  const isVipSystemEnabled = platformSettings?.toggles?.vipSystem !== false && platformSettings?.vipConfig?.enabled !== false;
  const isVipActive = Boolean(isVipSystemEnabled && !isGroupAdmin && userVip?.isActive && userVip?.discountPercent > 0);
  const vipDiscountPercent = isVipActive ? Number(userVip.discountPercent) : 0;
  const vipDiscountAmount = isVipActive ? Number(((total * vipDiscountPercent) / 100).toFixed(2)) : 0;
  const totalAfterVip = Math.max(0, Number((total - vipDiscountAmount).toFixed(2)));

  // Porcentagem máxima permitida para abater com saldo — definida individualmente em cada produto
  // (Serviço/Montante padrão 5%, Raspadinha padrão 100%, Recargas padrão 0%), espelhando o cálculo exato do servidor
  const catalogById = new Map((catalogProducts || []).map((p) => [p.id, p]));
  let allocatedVipForCap = 0;
  let maxWalletCentsTotal = 0;
  let weightedCapNumerator = 0;
  cartItems.forEach((item, idx) => {
    const liveProd = catalogById.get(item.id);
    const itemLineTotal = Number(
      item.totalPrice ??
        (Number(item.discountPercent || 0) > 0
          ? Number(item.price || 0) * (1 - Number(item.discountPercent || 0) / 100)
          : Number(item.price || 0)) * Math.max(1, Number(item.quantity || 1))
    );
    const isLast = idx === cartItems.length - 1;
    const rawVip =
      vipDiscountAmount > 0
        ? isLast
          ? Math.max(0, vipDiscountAmount - allocatedVipForCap)
          : (itemLineTotal / Math.max(0.01, total)) * vipDiscountAmount
        : 0;
    const itemVip = Number(Math.min(itemLineTotal, Math.max(0, rawVip)).toFixed(2));
    allocatedVipForCap = Number((allocatedVipForCap + itemVip).toFixed(2));
    const itemAfterVip = Math.max(0, Number((itemLineTotal - itemVip).toFixed(2)));
    const cat = String(liveProd?.category || item.category || '').trim().toLowerCase();
    const rawCap = liveProd?.maxWalletPercent ?? item.maxWalletPercent;
    const capPercent =
      typeof rawCap === 'number' && !isNaN(rawCap)
        ? Math.max(0, Math.min(100, Number(rawCap)))
        : cat.includes('raspadinha')
        ? 100
        : cat.includes('recarga')
        ? 0
        : 5;
    const afterVipCents = Math.round(itemAfterVip * 100);
    maxWalletCentsTotal += Math.min(afterVipCents, Math.round(afterVipCents * (capPercent / 100)));
    weightedCapNumerator += itemAfterVip * capPercent;
  });
  const maxWalletAllowedForOrder = Number((maxWalletCentsTotal / 100).toFixed(2));
  const maxWalletPercent =
    totalAfterVip > 0
      ? Number(Math.min(100, Math.max(0, weightedCapNumerator / totalAfterVip)).toFixed(2))
      : 0;
  const maxUsableWallet = Math.min(totalWalletBalance, maxWalletAllowedForOrder);

  // Controle de saldo aplicado na compra (apenas para clientes normais se o uso estiver habilitado)
  const [useWallet, setUseWallet] = useState(false);
  const [walletAmount, setWalletAmount] = useState(0);

  // Se o total do carrinho mudar ou o saldo mudar, ajusta o valor padrão se ativo
  useEffect(() => {
    if (!isGroupAdmin && isWalletEnabled && useWallet) {
      if (maxUsableWallet <= 0) {
        setUseWallet(false);
        setWalletAmount(0);
      } else {
        setWalletAmount(maxUsableWallet);
      }
    }
  }, [totalAfterVip, totalWalletBalance, useWallet, isGroupAdmin, isWalletEnabled, maxUsableWallet]);

  const numWalletAmount = typeof walletAmount === 'number' ? walletAmount : parseFloat(walletAmount) || 0;
  const appliedWalletDiscount = (!isGroupAdmin && isWalletEnabled && useWallet && maxWalletPercent > 0)
    ? Math.max(0, Math.min(maxUsableWallet, numWalletAmount))
    : 0;
  const finalTotalToPay = Number(Math.max(0, totalAfterVip - appliedWalletDiscount).toFixed(2));

  // Configurações de cashback da plataforma (calculado exclusivamente sobre o valor efetivo pago em dinheiro real)
  const cashbackPercent = Number(platformSettings?.cashbackPercent ?? 5);
  const effectiveCashbackBase = isGroupAdmin ? 0 : finalTotalToPay;
  const estimatedCashback = Number((effectiveCashbackBase * (cashbackPercent / 100)).toFixed(2));

  const proceedWithCheckout = async () => {
    if (cartItems.length === 0 || isSubmittingRef.current || loadingCheckout) return;

    if (isPixPaused) {
      setErrorCheckout('Por problemas no Pix, não estamos aceitando novos pedidos no momento. Tente novamente em breve.');
      return;
    }

    if (!currentUser) {
      navigate('/login', { state: { from: '/carrinho' } });
      return;
    }

    const isAntibotActive =
      platformSettings?.toggles?.antibot !== false &&
      platformSettings?.turnstileEnabled !== false &&
      platformSettings?.antibotEnabled !== false &&
      Boolean(platformSettings?.turnstileSiteKey);

    if (isAntibotActive && !turnstileToken) {
      setErrorCheckout('Por favor, aguarde a verificação de segurança para prosseguir.');
      return;
    }

    if (finalTotalToPay > 0 && finalTotalToPay < 1.00) {
      setErrorCheckout(
        maxWalletPercent >= 100
          ? 'O valor restante a pagar via Pix deve ser de no mínimo R$ 1,00 (regra do Mercado Pago). Ajuste o valor de saldo utilizado ou cubra 100% da compra com o saldo.'
          : 'O valor restante a pagar via Pix deve ser de no mínimo R$ 1,00 (regra do Mercado Pago). Reduza o valor do saldo utilizado para deixar ao menos R$ 1,00 no Pix.'
      );
      return;
    }

    const invalidServiceOrMontante = cartItems.find((it) => {
      const cat = String(it.category || '').trim().toLowerCase();
      if (cat === 'raspadinha') return false;
      return !String(it.house || '').trim() || !String(it.customLink || '').trim();
    });
    if (invalidServiceOrMontante) {
      setErrorCheckout(
        'Selecione a casa e informe o link em todos os itens antes de finalizar. Se algum item foi adicionado anteriormente, remova e adicione novamente.'
      );
      return;
    }

    isSubmittingRef.current = true;
    setErrorCheckout('');
    setLoadingCheckout(true);

    try {
      let idToken = '';
      try {
        idToken = await currentUser.getIdToken();
      } catch (tokenErr) {
        console.warn('Erro ao obter idToken do usuário:', tokenErr);
      }

      // 1. Gera cobrança Pix com dedução segura do saldo da carteira no servidor
      const pixData = await createPixPayment({
        amount: total,
        cartItems: cartItems,
        idToken,
        payerEmail: currentUser.email || 'cliente@vendario.com',
        payerName: userProfile?.displayName || currentUser.displayName || 'Cliente Vendário',
        walletAmount: isGroupAdmin ? 0 : appliedWalletDiscount,
        turnstileToken,
      });

      // Os pedidos já foram criados pelo servidor
      const createdOrderIds = pixData.orderIds || [];

      // Salva IDs rastreados no localStorage para acesso offline e sincronização garantida
      try {
        const prev = JSON.parse(
          localStorage.getItem('vendario_pwa_created_orders') || '[]'
        );
        const next = Array.from(
          new Set([...prev, ...createdOrderIds, ...(pixData.id ? [pixData.id] : [])])
        );
        localStorage.setItem('vendario_pwa_created_orders', JSON.stringify(next));
      } catch {}

      // 2. Limpa o carrinho de compras após os pedidos serem criados
      clearCart();

      // Atualiza saldo local da carteira
      if (typeof refreshWallet === 'function') {
        void refreshWallet();
      }

      // 3. Ao comprar raspadinha exclusivamente com saldo da carteira (já confirmado no ato), leva direto para /draws
      const isOnlyRaspadinhaCart = cartItems.length > 0 && cartItems.every((it) => (it.category || '').toLowerCase().includes('raspadinha'));
      const hasQrCode = Boolean(pixData.qr_code);

      if (!hasQrCode && isOnlyRaspadinhaCart) {
        navigate('/draws', {
          replace: true,
          state: {
            newlyPurchased: true,
            walletScratchcardPurchase: true,
            orderIds: createdOrderIds,
          },
        });
        return;
      }

      // Se gerou Pix (ou pedido regular pago com carteira), leva para /pedidos na aba correspondente
      navigate('/pedidos', {
        state: {
          initialTab: hasQrCode ? 'Aguardando Pagamento' : 'Em Progresso',
          orderSuccess: true,
          waitingOperator: Boolean(pixData.waitingOperator),
          orderIds: createdOrderIds,
          isOnlyRaspadinha: isOnlyRaspadinhaCart,
          paidWithWallet: appliedWalletDiscount,
          pixAmount: finalTotalToPay,
          vipDiscount: pixData.vipDiscount || vipDiscountAmount,
          cashbackEarned: pixData.cashbackEarned || estimatedCashback,
          qrCode: pixData.qr_code,
          qrCodeBase64: pixData.qr_code_base64,
          expiration: pixData.expiration,
        }
      });
    } catch (err) {
      console.error('Erro ao processar checkout:', err);
      setTurnstileResetKey((k) => k + 1);
      const rawMessage = String(err?.message || '');
      const isNetworkError = /failed to fetch|networkerror|load failed/i.test(rawMessage);
      setErrorCheckout(
        isNetworkError
          ? 'Conexão instável, verifique sua internet e tente novamente.'
          : rawMessage || 'Falha ao processar checkout. Tente novamente.'
      );
    } finally {
      setLoadingCheckout(false);
      isSubmittingRef.current = false;
    }
  };

  const handleCheckoutClick = () => {
    if (cartItems.length === 0 || isSubmittingRef.current || loadingCheckout) return;

    if (isPixPaused) {
      setShowPixPausedModal(true);
      return;
    }

    const hasOperationalItems = cartItems.some(
      (item) => String(item.category || '').trim().toLowerCase() !== 'raspadinha'
    );

    // Se estiver no período sem atendimento (horário especial de Natal 24 e 25/12 ou madrugada 00h às 07h) com itens operacionais, exibe o aviso antes de gerar o Pix
    const currentOffHours = getOffHoursNotice();
    if (hasOperationalItems && currentOffHours) {
      setActiveOffHoursNotice(currentOffHours);
      setShowNightModal(true);
      return;
    }

    void proceedWithCheckout();
  };

  const confirmNightShiftAndProceed = () => {
    setShowNightModal(false);
    void proceedWithCheckout();
  };

  if (cartItems.length === 0) {
    return (
      <div className="py-12 text-center animate-in fade-in duration-200">
        <div className="w-20 h-20 bg-purple-100 dark:bg-purple-950/50 rounded-3xl flex items-center justify-center mx-auto mb-4 text-purple-600 dark:text-purple-300">
          <ShoppingBag className="w-10 h-10" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Seu carrinho está vazio
        </h2>
        <p className="text-xs text-slate-500 dark:text-purple-300/80 mt-1 max-w-xs mx-auto">
          Dê uma olhada nos produtos e serviços disponíveis no catálogo.
        </p>
        <button
          onClick={() => navigate('/')}
          className="mt-6 inline-flex items-center gap-2 py-3 px-6 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-purple-600/30 transition active:scale-95"
        >
          <Sparkles className="w-4 h-4" />
          <span>Ver Catálogo</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* Top Header */}
      <div className="flex items-center justify-between pb-1 border-b border-purple-100 dark:border-purple-900/40">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            Meu Carrinho
          </h1>
          <p className="text-[11px] text-slate-500 dark:text-purple-400">
            {cartItems.length} {cartItems.length === 1 ? 'item configurado' : 'itens configurados'}
          </p>
        </div>

        <button
          onClick={clearCart}
          className="text-xs font-semibold text-red-500 hover:text-red-600 dark:text-red-400 flex items-center gap-1 transition"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Limpar</span>
        </button>
      </div>

      {errorCheckout && (
        <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-red-600 dark:text-red-400 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorCheckout}</span>
        </div>
      )}

      {/* Lista de Itens do Carrinho */}
      <div className="space-y-3">
        {cartItems.map((item) => {
          const isMontante = isMontanteProduct(item);
          const isMontanteApValida = isMontanteApValidaProduct(item);
          const isAnyMontante = isMontante || isMontanteApValida;
          const isCombo = isComboProduct(item);
          const accountSub = getAccountSubcategory(item);
          const normCategory = (item.category || '').toLowerCase();
          const isService =
            !isAnyMontante &&
            !isCombo &&
            (normCategory === 'service' ||
              normCategory === 'serviço' ||
              normCategory === 'servico' ||
              normCategory === 'contas' ||
              normCategory === 'conta');

          return (
            <div
              key={item.cartItemId}
              className="bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl p-4 shadow-sm flex flex-col gap-3"
            >
              <div className="flex items-start gap-3">
                {/* Imagem */}
                <div className="w-14 h-14 rounded-xl bg-purple-950/20 overflow-hidden shrink-0 border border-purple-200/50 dark:border-purple-800">
                  <img
                    src={item.imageUrl || '/default-product.svg'}
                    alt={item.name}
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = '/default-product.svg';
                    }}
                    className="w-full h-full object-cover"
                  />
                </div>

                {/* Título e Preço Unitário */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                    <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${
                      isMontanteApValida
                        ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                        : isMontante
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : isCombo
                        ? (accountSub === 'II' ? 'bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400' : 'bg-violet-500/15 text-violet-600 dark:text-violet-400')
                        : isService
                        ? (accountSub === 'II' ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400' : 'bg-amber-500/15 text-amber-600 dark:text-amber-400')
                        : 'bg-purple-600/15 text-purple-600 dark:text-purple-400'
                    }`}>
                      {isMontanteApValida ? 'Montante AP Válida' : isMontante ? 'Montante' : isCombo ? `Combo ${accountSub}` : isService ? `Contas ${accountSub}` : 'Produto'}
                    </span>
                    {isAnyMontante && item.montanteRatePercent > 0 && (
                      <span className="text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 rounded">
                        {isMontanteApValida ? `Mont. ${item.montanteRatePercent}%` : `Taxa ${item.montanteRatePercent}%`}
                      </span>
                    )}
                    {isMontanteApValida && item.apValidaRatePercent > 0 && (
                      <span className="text-[10px] font-bold bg-sky-500/15 text-sky-700 dark:text-sky-300 px-1.5 py-0.5 rounded">
                        AP Vál. {item.apValidaRatePercent}%
                      </span>
                    )}
                    {isAnyMontante && item.contas > 0 && (
                      <span className="text-[10px] font-bold bg-purple-500/15 text-purple-700 dark:text-purple-300 px-1.5 py-0.5 rounded">
                        {item.contas} {item.contas === 1 ? 'conta' : 'contas'}
                      </span>
                    )}
                    {item.house && (
                      <span className="text-[10px] font-bold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 px-1.5 py-0.5 rounded">
                        Casa: {item.house}
                      </span>
                    )}
                    {!isAnyMontante && item.discountPercent > 0 && (
                      <span className="text-[10px] font-bold bg-green-500/15 text-green-600 dark:text-green-400 px-1.5 py-0.5 rounded">
                        -{item.discountPercent}% OFF
                      </span>
                    )}
                  </div>

                  <h3 className={`font-bold text-xs text-slate-900 dark:text-white truncate ${isAnyMontante ? '' : 'capitalize'}`}>
                    {isMontanteApValida
                      ? `Montante de ${item.montanteAmount} · AP Válida ${item.apValidaAmount}`
                      : isMontante
                      ? `Montante de ${item.montanteAmount} Ap de ${item.montanteAp}x`
                      : capitalizeProductName(item.name)}
                  </h3>
                  {isCombo && Array.isArray(item.comboItems) && item.comboItems.length > 0 && (
                    <p className="text-[11px] text-violet-600 dark:text-violet-300 mt-0.5 leading-snug">
                      {item.comboItems.map((ci) => `${ci.quantity * item.quantity}x ${capitalizeProductName(ci.productName || 'Conta')}`).join(' · ')}
                    </p>
                  )}

                  <p className="text-[11px] text-slate-500 dark:text-purple-400 mt-0.5">
                    {isMontanteApValida
                      ? `Montante: ${item.montanteMin}–${item.montanteMax} · AP Válida: ${item.apValidaMin}–${item.apValidaMax}`
                      : isMontante
                      ? `Faixa: ${item.montanteMin} a ${item.montanteMax}`
                      : `Preço: R$ ${item.price.toFixed(2)}`}
                  </p>
                </div>

                {/* Remover Botão */}
                <button
                  onClick={() => removeFromCart(item.cartItemId)}
                  className="w-7 h-7 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-500 flex items-center justify-center hover:bg-red-100 transition active:scale-95 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Link Customizado Associado (Serviço, Montante ou Combo) */}
              {(isService || isAnyMontante || isCombo) && item.customLink && (
                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 rounded-xl p-2.5 flex items-center gap-2">
                  <Link2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <span className="text-[10px] text-amber-700 dark:text-amber-300 font-bold block">
                      Link de destino:
                    </span>
                    <span className="text-xs text-slate-800 dark:text-white truncate block font-mono">
                      {item.customLink}
                    </span>
                  </div>
                </div>
              )}

              {/* Controles de Quantidade / Montante e Total do Item */}
              <div className="flex items-center justify-between pt-1 border-t border-purple-50 dark:border-purple-900/30 gap-2 flex-wrap">
                {isMontanteApValida ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">Mont.</span>
                      <button
                        onClick={() => updateMontanteAmount(item.cartItemId, (item.montanteAmount || item.montanteMin || 10) - 10)}
                        disabled={(item.montanteAmount || 0) <= (item.montanteMin || 10)}
                        aria-label={`Diminuir montante de ${item.name}`}
                        className="px-2 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center justify-center disabled:opacity-40 transition active:scale-95"
                      >
                        -10
                      </button>
                      <span className="font-extrabold text-xs min-w-[2.75rem] text-center text-slate-900 dark:text-white">
                        {item.montanteAmount}
                      </span>
                      <button
                        onClick={() => updateMontanteAmount(item.cartItemId, (item.montanteAmount || item.montanteMin || 10) + 10)}
                        disabled={item.montanteMax ? (item.montanteAmount || 0) >= item.montanteMax : false}
                        aria-label={`Aumentar montante de ${item.name}`}
                        className="px-2 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center justify-center disabled:opacity-40 transition active:scale-95"
                      >
                        +10
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold text-sky-600 dark:text-sky-400">AP</span>
                      <button
                        onClick={() => updateApValidaAmount(item.cartItemId, (item.apValidaAmount || item.apValidaMin || 10) - 10)}
                        disabled={(item.apValidaAmount || 0) <= (item.apValidaMin || 10)}
                        aria-label={`Diminuir AP válida de ${item.name}`}
                        className="px-2 h-7 rounded-lg bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 font-bold text-xs flex items-center justify-center disabled:opacity-40 transition active:scale-95"
                      >
                        -10
                      </button>
                      <span className="font-extrabold text-xs min-w-[2.75rem] text-center text-slate-900 dark:text-white">
                        {item.apValidaAmount}
                      </span>
                      <button
                        onClick={() => updateApValidaAmount(item.cartItemId, (item.apValidaAmount || item.apValidaMin || 10) + 10)}
                        disabled={item.apValidaMax ? (item.apValidaAmount || 0) >= item.apValidaMax : false}
                        aria-label={`Aumentar AP válida de ${item.name}`}
                        className="px-2 h-7 rounded-lg bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 font-bold text-xs flex items-center justify-center disabled:opacity-40 transition active:scale-95"
                      >
                        +10
                      </button>
                    </div>
                  </div>
                ) : isMontante ? (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => updateMontanteAmount(item.cartItemId, (item.montanteAmount || item.montanteMin || 10) - 10)}
                      disabled={(item.montanteAmount || 0) <= (item.montanteMin || 10)}
                      aria-label={`Diminuir montante de ${item.name}`}
                      className="px-2 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center justify-center disabled:opacity-40 transition active:scale-95"
                    >
                      -10
                    </button>
                    <span className="font-extrabold text-xs min-w-[3.5rem] text-center text-slate-900 dark:text-white">
                      {item.montanteAmount}
                    </span>
                    <button
                      onClick={() => updateMontanteAmount(item.cartItemId, (item.montanteAmount || item.montanteMin || 10) + 10)}
                      disabled={item.montanteMax ? (item.montanteAmount || 0) >= item.montanteMax : false}
                      aria-label={`Aumentar montante de ${item.name}`}
                      className="px-2 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center justify-center disabled:opacity-40 transition active:scale-95"
                    >
                      +10
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => updateQuantity(item.cartItemId, item.quantity - 1)}
                      disabled={item.quantity <= (item.minOrderQuantity || 1)}
                      aria-label={`Diminuir quantidade de ${item.name}`}
                      className="w-7 h-7 rounded-lg bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-200 font-bold text-sm flex items-center justify-center disabled:opacity-40 transition active:scale-95"
                    >
                      -
                    </button>
                    <span className="font-extrabold text-xs w-6 text-center text-slate-900 dark:text-white">
                      {item.quantity}
                    </span>
                    <button
                      onClick={() => updateQuantity(item.cartItemId, item.quantity + 1)}
                      aria-label={`Aumentar quantidade de ${item.name}`}
                      className="w-7 h-7 rounded-lg bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-200 font-bold text-sm flex items-center justify-center transition active:scale-95"
                    >
                      +
                    </button>
                  </div>
                )}

                <div className="text-right">
                  <span className="text-xs font-black text-purple-700 dark:text-purple-300 block">
                    R$ {(item.totalPrice || item.price * item.quantity).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Opção de Usar Saldo da Carteira (Clientes Normais) ou Informação de Comissão (Administrador de Grupo) */}
      {isGroupAdmin ? (
        <div className="bg-gradient-to-r from-emerald-50 to-teal-50 dark:from-emerald-950/40 dark:to-teal-950/30 border border-emerald-200 dark:border-emerald-800/60 rounded-2xl p-4 shadow-sm space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-600/15 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-300" />
            </div>
            <div>
              <span className="font-bold text-xs text-slate-900 dark:text-white block">
                Conta de Administrador do Grupo ({groupCommissionPercent}% de Comissão)
              </span>
              <span className="text-[11px] text-emerald-700 dark:text-emerald-300">
                Você acumulará R$ {estimatedGroupCommission.toFixed(2)} em seu saldo exclusivo para saque via Pix após a aprovação do pedido.
              </span>
            </div>
          </div>
          <p className="text-[10px] text-slate-500 dark:text-emerald-400/80 pl-1">
            ✦ Administradores de grupo pagam via Pix e recebem a comissão exclusiva em dinheiro (saque Pix).
          </p>
        </div>
      ) : totalWalletBalance > 0 && isWalletEnabled && maxWalletPercent > 0 && maxWalletAllowedForOrder > 0 ? (
        <div className="bg-gradient-to-r from-purple-50 to-indigo-50 dark:from-purple-950/40 dark:to-indigo-950/30 border border-purple-200 dark:border-purple-800/60 rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-purple-600/15 text-purple-600 dark:text-purple-300 flex items-center justify-center">
                <Wallet className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-xs text-slate-900 dark:text-white block">
                  Usar Saldo da Carteira (até {maxWalletPercent}% do pedido)
                </span>
                <span className="text-[10px] text-purple-700 dark:text-purple-300">
                  R$ {totalWalletBalance.toFixed(2)} disponível (Abatimento máx. de {maxWalletPercent}%: R$ {maxUsableWallet.toFixed(2)})
                </span>
              </div>
            </div>

            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={useWallet}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setUseWallet(checked);
                  if (checked) {
                    setWalletAmount(maxUsableWallet);
                  } else {
                    setWalletAmount(0);
                  }
                }}
                className="sr-only peer"
              />
              <div className="w-10 h-5 bg-slate-300 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-purple-600"></div>
            </label>
          </div>

          {useWallet && (
            <div className="pt-2 border-t border-purple-200/60 dark:border-purple-900/40 space-y-2 animate-in fade-in duration-150">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-600 dark:text-purple-300 font-medium">
                  Quanto você quer usar nesta compra?
                </span>
                <button
                  type="button"
                  onClick={() => setWalletAmount(maxUsableWallet)}
                  className="text-purple-600 dark:text-purple-400 font-bold hover:underline"
                >
                  Usar máximo ({maxWalletPercent}%: R$ {maxUsableWallet.toFixed(2)})
                </button>
              </div>

              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 dark:text-purple-400">
                  R$
                </span>
                <input
                  type="number"
                  min="0"
                  max={maxUsableWallet}
                  step="0.01"
                  value={walletAmount}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === "") {
                      setWalletAmount("");
                      return;
                    }
                    const val = parseFloat(raw);
                    if (isNaN(val) || val < 0) {
                      setWalletAmount("");
                    } else {
                      const maxAllowed = maxUsableWallet;
                      if (val > maxAllowed) {
                        setWalletAmount(maxAllowed);
                      } else {
                        setWalletAmount(raw);
                      }
                    }
                  }}
                  className="w-full pl-9 pr-3 py-2 text-xs font-bold rounded-xl bg-white dark:bg-[#16122c] border border-purple-200 dark:border-purple-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                  placeholder="0.00"
                />
              </div>

              {totalWalletBalance > maxWalletAllowedForOrder && (
                <p className="text-[10px] text-purple-700/80 dark:text-purple-300/80 pl-1">
                  ✦ Limite da plataforma: você pode abater até {maxWalletPercent}% desta compra (R$ {maxWalletAllowedForOrder.toFixed(2)}). O restante do seu saldo permanece guardado para suas compras seguintes.
                </p>
              )}
            </div>
          )}
        </div>
      ) : totalWalletBalance > 0 && !isWalletEnabled ? (
        <div className="bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 flex items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
          <Wallet className="w-4 h-4 shrink-0 text-slate-400" />
          <span>O uso de saldo da carteira está temporariamente desativado pela administração.</span>
        </div>
      ) : null}

      {/* Resumo da Compra */}
      <div className="bg-white dark:bg-[#16122c] border border-purple-200 dark:border-purple-900/60 rounded-2xl p-4 shadow-md space-y-2.5">
        <h4 className="text-xs font-bold text-slate-700 dark:text-purple-200 uppercase tracking-wider">
          Resumo do Pedido
        </h4>

        <div className="flex justify-between text-xs text-slate-600 dark:text-purple-300">
          <span>Subtotal</span>
          <span>R$ {subtotal.toFixed(2)}</span>
        </div>

        {totalDiscount > 0 && (
          <div className="flex justify-between text-xs font-bold text-green-600 dark:text-green-400">
            <span className="flex items-center gap-1">
              <Tag className="w-3.5 h-3.5" />
              Descontos de Quantidade
            </span>
            <span>- R$ {totalDiscount.toFixed(2)}</span>
          </div>
        )}

        {vipDiscountAmount > 0 && (
          <div className="flex justify-between text-xs font-bold text-amber-600 dark:text-amber-400">
            <span className="flex items-center gap-1">
              <Award className="w-3.5 h-3.5" />
              Desconto VIP {userVip?.tierName || (userVip?.level === 1 ? "Bronze" : "Prata")} ({vipDiscountPercent}%)
            </span>
            <span>- R$ {vipDiscountAmount.toFixed(2)}</span>
          </div>
        )}

        {appliedWalletDiscount > 0 && (
          <div className="flex justify-between text-xs font-bold text-purple-700 dark:text-purple-300">
            <span className="flex items-center gap-1">
              <Wallet className="w-3.5 h-3.5" />
              Desconto com Saldo (Carteira)
            </span>
            <span>- R$ {appliedWalletDiscount.toFixed(2)}</span>
          </div>
        )}

        <div className="pt-2 border-t border-purple-100 dark:border-purple-900/50 flex justify-between items-baseline">
          <span className="text-sm font-bold text-slate-900 dark:text-white">Total a Pagar</span>
          <span className="text-xl font-black text-purple-700 dark:text-purple-300">
            R$ {finalTotalToPay.toFixed(2)}
          </span>
        </div>

        {/* Teaser de Cashback Ganho (Clientes normais) ou Comissão Pix (Administrador de Grupo) */}
        {isGroupAdmin ? (
          estimatedGroupCommission > 0 && (
            <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-2.5 flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Comissão de Administrador ({groupCommissionPercent}%):</span>
              </div>
              <span className="font-extrabold">+ R$ {estimatedGroupCommission.toFixed(2)} (Saque Pix)</span>
            </div>
          )
        ) : (
          estimatedCashback > 0 && (
            <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-2.5 flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Cashback nesta compra ({cashbackPercent}%):</span>
              </div>
              <span className="font-extrabold">+ R$ {estimatedCashback.toFixed(2)}</span>
            </div>
          )
        )}

        {finalTotalToPay === 0 ? (
          <div className="flex items-center gap-2 pt-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Compra 100% coberta pelo saldo da sua carteira!</span>
          </div>
        ) : (
          <div className="flex items-center gap-2 pt-1 text-[11px] text-purple-700 dark:text-purple-400">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Pagamento rápido e seguro via Pix.</span>
          </div>
        )}

        <TurnstileWidget
          onVerify={handleTurnstileVerify}
          onExpire={handleTurnstileExpire}
          resetKey={turnstileResetKey}
        />

        {errorCheckout && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-3 text-red-600 dark:text-red-400 text-xs font-medium flex items-center gap-2 animate-in fade-in">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
            <span>{errorCheckout}</span>
          </div>
        )}

        {activeOffHoursNotice && (
          <div className={`rounded-xl p-2.5 flex items-center gap-2 text-xs animate-in fade-in border ${
            activeOffHoursNotice.isHoliday
              ? 'bg-rose-500/10 border-amber-500/25 text-rose-950 dark:text-amber-100'
              : 'bg-amber-500/10 border-amber-500/20 text-amber-900 dark:text-amber-200'
          }`}>
            {activeOffHoursNotice.isHoliday ? (
              <CalendarClock className="w-4 h-4 text-rose-600 dark:text-amber-300 shrink-0" />
            ) : (
              <Moon className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            )}
            <span className="text-[11px] leading-tight">
              {activeOffHoursNotice.shortText}
            </span>
          </div>
        )}

        {isPixPaused && (
          <button
            type="button"
            onClick={() => setShowPixPausedModal(true)}
            className="w-full text-left bg-rose-500/10 border border-rose-500/30 rounded-xl p-2.5 flex items-center gap-2.5 text-xs text-rose-700 dark:text-rose-200 animate-in fade-in transition hover:bg-rose-500/15"
          >
            <AlertTriangle className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0" />
            <span className="text-[11px] leading-tight font-medium">
              Por problemas no Pix, não estamos aceitando novos pedidos no momento.
            </span>
          </button>
        )}

        {/* Banner de Incentivo VIP ou Confirmação de Benefício */}
        {!isGroupAdmin && isVipSystemEnabled && (
          vipDiscountAmount > 0 ? (
            <div className="bg-amber-500/10 border border-amber-500/25 rounded-xl p-2.5 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300 font-semibold">
              <Award className="w-4 h-4 text-amber-500 shrink-0" />
              <span>Desconto de {vipDiscountPercent}% aplicado pelo seu VIP {userVip?.tierName || "Ativo"}.</span>
            </div>
          ) : (
            <div className="bg-purple-500/10 border border-purple-500/20 rounded-xl p-2.5 flex items-center justify-between text-xs text-purple-800 dark:text-purple-200">
              <div className="flex items-center gap-1.5">
                <Award className="w-4 h-4 text-purple-500 shrink-0" />
                <span>
                  Desbloqueie até{' '}
                  {(() => {
                    const rawTiers = platformSettings?.vipConfig?.tiers;
                    const tiers = Array.isArray(rawTiers)
                      ? rawTiers
                      : rawTiers && typeof rawTiers === 'object'
                      ? Object.values(rawTiers)
                      : [];
                    const maxDiscount = tiers.reduce(
                      (max, t) => Math.max(max, Number(t?.discountPercent || 0)),
                      0
                    );
                    const pct = maxDiscount > 0 ? maxDiscount : 1;
                    return pct.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
                  })()}
                  % de desconto acumulando compras no seu ciclo!
                </span>
              </div>
              <Link to="/perfil" className="font-bold underline text-purple-600 dark:text-purple-300 ml-2 whitespace-nowrap">
                Ver VIP
              </Link>
            </div>
          )
        )}

        <button
          onClick={handleCheckoutClick}
          disabled={loadingCheckout}
          aria-disabled={isPixPaused}
          className={`w-full py-3.5 px-4 font-bold text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 transition mt-3 ${
            isPixPaused
              ? 'bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-200 hover:bg-rose-500/20'
              : 'bg-gradient-to-r from-purple-700 via-purple-600 to-indigo-600 hover:from-purple-800 hover:to-indigo-700 disabled:opacity-50 text-white shadow-lg shadow-purple-600/30 active:scale-95'
          }`}
        >
          {loadingCheckout ? (
            <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
          ) : isPixPaused ? (
            <span>Pedidos temporariamente pausados</span>
          ) : finalTotalToPay === 0 ? (
            <>
              <CheckCircle2 className="w-4 h-4" />
              <span>Finalizar Compra com Saldo</span>
            </>
          ) : (
            <>
              <span>Confirmar Pedido • R$ {finalTotalToPay.toFixed(2)}</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </div>

      {/* Modal de Pix Temporariamente Indisponível (mesmo padrão visual do modal de horário noturno) */}
      {showPixPausedModal && isPixPaused && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setShowPixPausedModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-[#120f24] border border-rose-500/30 dark:border-rose-500/25 w-full max-w-sm rounded-2xl shadow-2xl p-5 text-slate-900 dark:text-purple-100 relative space-y-4 animate-in zoom-in-95 duration-200"
          >
            <button
              type="button"
              onClick={() => setShowPixPausedModal(false)}
              className="absolute top-3.5 right-3.5 p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white transition"
              aria-label="Fechar"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex flex-col items-center text-center pt-1 space-y-2">
              <div className="w-12 h-12 rounded-2xl border bg-gradient-to-tr from-rose-500/20 to-red-600/20 border-rose-500/30 text-rose-500 dark:text-rose-400 flex items-center justify-center shadow-md">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-0.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full text-rose-700 dark:text-rose-300 bg-rose-500/10">
                  Pix indisponível
                </span>
                <h3 className="text-base font-black text-slate-900 dark:text-white pt-1">
                  Pix temporariamente indisponível
                </h3>
              </div>
            </div>

            <div className="border rounded-xl p-3 text-xs space-y-2 leading-relaxed bg-rose-500/10 border-rose-500/25 text-rose-950 dark:text-rose-100">
              <p>
                Por problemas no Pix, não estamos aceitando novos pedidos no momento.
              </p>
              <p className="text-[11px] opacity-90">
                Seus itens continuam salvos no carrinho. Assim que o sistema voltar ao normal, as compras serão liberadas automaticamente.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowPixPausedModal(false)}
              className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-rose-600 to-purple-700 hover:from-rose-700 hover:to-purple-800 text-white text-xs font-bold transition active:scale-95"
            >
              Entendi
            </button>
          </div>
        </div>
      )}

      {/* Modal Intuitivo de Horário Fora de Atendimento (Natal 24/25 ou Madrugada 00h às 07h) */}
      {showNightModal && activeOffHoursNotice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#120f24] border border-amber-500/30 dark:border-amber-500/20 w-full max-w-sm rounded-2xl shadow-2xl p-5 text-slate-900 dark:text-purple-100 relative space-y-4 animate-in zoom-in-95 duration-200">
            <button
              type="button"
              onClick={() => setShowNightModal(false)}
              className="absolute top-3.5 right-3.5 p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white transition"
              aria-label="Fechar"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Ícone e Cabeçalho */}
            <div className="flex flex-col items-center text-center pt-1 space-y-2">
              <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center shadow-md ${
                activeOffHoursNotice.isHoliday
                  ? 'bg-gradient-to-tr from-rose-500/20 via-amber-500/20 to-emerald-500/20 border-amber-500/30 text-rose-600 dark:text-amber-300'
                  : 'bg-gradient-to-tr from-amber-500/20 to-purple-600/20 border-amber-500/30 text-amber-500'
              }`}>
                {activeOffHoursNotice.isHoliday ? (
                  <CalendarClock className="w-6 h-6" />
                ) : (
                  <Moon className="w-6 h-6 animate-pulse" />
                )}
              </div>
              <div className="space-y-0.5">
                <span className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                  activeOffHoursNotice.isHoliday
                    ? 'text-rose-700 dark:text-amber-300 bg-rose-500/10'
                    : 'text-amber-600 dark:text-amber-400 bg-amber-500/10'
                }`}>
                  {activeOffHoursNotice.badge}
                </span>
                <h3 className="text-base font-black text-slate-900 dark:text-white pt-1">
                  {activeOffHoursNotice.title}
                </h3>
              </div>
            </div>

            {/* Explicação Clara e Intuitiva */}
            <div className={`border rounded-xl p-3 text-xs space-y-2 leading-relaxed ${
              activeOffHoursNotice.isHoliday
                ? 'bg-rose-500/10 border-amber-500/25 text-rose-950 dark:text-amber-100'
                : 'bg-amber-500/10 dark:bg-amber-500/10 border-amber-500/20 text-amber-900 dark:text-amber-200'
            }`}>
              <p>{activeOffHoursNotice.detailMain}</p>
              <p className="text-[11px] opacity-95">{activeOffHoursNotice.detailSub}</p>
              {activeOffHoursNotice.isHoliday && (
                <div className="pt-2 border-t border-amber-500/20 flex items-center justify-between text-[11px]">
                  <span className="opacity-80">Previsão de retorno</span>
                  <span className="font-extrabold tabular-nums">{activeOffHoursNotice.resumeLabel}</span>
                </div>
              )}
            </div>

            {isPixPaused && (
              <div className="bg-red-500/10 border border-red-500/35 rounded-xl p-2.5 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
                <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <div className="leading-snug">
                  <strong className="block font-bold text-red-700 dark:text-red-200">
                    Pix temporariamente indisponível
                  </strong>
                  <span className="text-[11px] font-medium">
                    Por problemas no Pix, não estamos aceitando novos pedidos no momento. Tente novamente em breve.
                  </span>
                </div>
              </div>
            )}

            <p className="text-center text-xs font-semibold text-slate-600 dark:text-purple-300">
              {isPixPaused
                ? 'Aguarde o retorno do Pix para concluir seu pedido.'
                : 'Deseja continuar e gerar o QR Code de pagamento agora?'}
            </p>

            {/* Botões de Ação */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowNightModal(false)}
                className="w-full py-2.5 px-3 rounded-xl border border-slate-200 dark:border-purple-800 text-slate-700 dark:text-purple-200 text-xs font-bold hover:bg-slate-50 dark:hover:bg-purple-950/40 transition active:scale-95"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={confirmNightShiftAndProceed}
                disabled={isPixPaused}
                className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-500 via-purple-600 to-indigo-600 hover:from-amber-600 hover:to-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center justify-center gap-1 shadow-md shadow-purple-600/30 transition active:scale-95"
              >
                Sim, Continuar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
