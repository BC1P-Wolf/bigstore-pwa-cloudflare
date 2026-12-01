import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Globe,
  Copy,
  Check,
  RefreshCw,
  AlertCircle,
  HardDrive,
  Database,
  Clock,
  Tag,
} from 'lucide-react';
import { useCatalogProducts } from '../services/catalogCache';
import {
  calculateProxyOrderTotals,
  copyToClipboardSafe,
  createProxyOrder,
  fetchProxyAccountState,
  getEffectiveProxyStock,
  isRecargasProduct,
  retryProxyOrderDelivery,
} from '../services/proxyService';
import { useToast } from '../contexts/ToastContext';
import { capitalizeProductName } from '../utils/textUtils';
import ProxyPixModal from '../components/ProxyPixModal';

function formatCurrency(val) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(val) || 0);
}

function formatDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export default function Proxy() {
  const toast = useToast();
  const { data: catalogProducts = [] } = useCatalogProducts({
    revalidateOnFocus: true,
    dedupingInterval: 10_000,
  });

  const recargaPackages = useMemo(
    () =>
      (Array.isArray(catalogProducts) ? catalogProducts : []).filter(
        (p) => isRecargasProduct(p) && p.status !== 'Inativo'
      ),
    [catalogProducts]
  );

  const [proxyState, setProxyState] = useState({
    isLocalMode: false,
    dynamicStockGb: null,
    proxies: [],
    pendingOrders: [],
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [selectedProductId, setSelectedProductId] = useState('');
  const [gbInput, setGbInput] = useState(1);
  const [gbDraft, setGbDraft] = useState('1');
  const [submitting, setSubmitting] = useState(false);
  const [retryingOrderId, setRetryingOrderId] = useState(null);

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [activePixOrder, setActivePixOrder] = useState(null);

  const loadProxyState = useCallback(async ({ refresh = false } = {}) => {
    if (refresh) setRefreshing(true);
    setErrorMsg('');
    try {
      const data = await fetchProxyAccountState({ refresh });
      setProxyState({
        isLocalMode: Boolean(data.isLocalMode),
        dynamicStockGb: data.dynamicStockGb ?? null,
        proxies: Array.isArray(data.proxies) ? data.proxies : [],
        pendingOrders: Array.isArray(data.pendingOrders) ? data.pendingOrders : [],
      });
    } catch (err) {
      setErrorMsg(err?.message || 'Não foi possível carregar os dados do proxy.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadProxyState();
  }, [loadProxyState]);

  const ownedProxy = proxyState.proxies[0] || null;

  const selectedPackage = useMemo(() => {
    if (recargaPackages.length === 0) return null;
    if (ownedProxy) {
      return (
        recargaPackages.find((p) => p.id === ownedProxy.productId) ||
        recargaPackages.find((p) => (p.deliveryMode || 'manual') === (ownedProxy.deliveryMode || 'manual')) ||
        recargaPackages[0]
      );
    }
    return recargaPackages.find((p) => p.id === selectedProductId) || recargaPackages[0];
  }, [recargaPackages, ownedProxy, selectedProductId]);

  useEffect(() => {
    if (!selectedPackage) return;
    setSelectedProductId(selectedPackage.id);
    const minGb = Math.max(1, Number(selectedPackage.minOrderQuantity) || 1);
    setGbInput((prev) => (prev < minGb ? minGb : prev));
    setGbDraft((prev) => {
      const n = Number(prev);
      return !Number.isFinite(n) || n < minGb ? String(minGb) : prev;
    });
  }, [selectedPackage]);

  const minGb = Math.max(1, Number(selectedPackage?.minOrderQuantity) || 1);
  const effectiveStock = getEffectiveProxyStock(selectedPackage, proxyState.dynamicStockGb);
  const isOutOfStock = effectiveStock !== null && effectiveStock <= 0;
  const maxGb = effectiveStock !== null && effectiveStock > 0 ? effectiveStock : 10000;

  const quote = calculateProxyOrderTotals(selectedPackage, gbInput);

  const clampGb = (val) => {
    const parsed = Math.floor(Number(val));
    if (!Number.isFinite(parsed)) return minGb;
    return Math.min(maxGb, Math.max(minGb, parsed));
  };

  const updateGb = (nextVal) => {
    const clamped = clampGb(nextVal);
    setGbInput(clamped);
    setGbDraft(String(clamped));
  };

  const handleGbDraftChange = (raw) => {
    const clean = raw.replace(/[^\d]/g, '');
    setGbDraft(clean);
    if (!clean) return;
    const parsed = Math.floor(Number(clean));
    if (Number.isFinite(parsed) && parsed >= 1) {
      setGbInput(Math.min(maxGb, Math.max(1, parsed)));
    }
  };

  const handleCopyUrl = async () => {
    if (!ownedProxy?.url) return;
    const ok = await copyToClipboardSafe(ownedProxy.url);
    if (ok) {
      setCopiedUrl(true);
      toast.success('URL do proxy copiada.');
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } else {
      toast.error('Não foi possível copiar a URL.');
    }
  };

  const handleGeneratePix = async (e) => {
    e.preventDefault();
    if (!selectedPackage || submitting || isOutOfStock) return;

    const finalGb = clampGb(gbInput);
    setGbInput(finalGb);
    setGbDraft(String(finalGb));
    const checkTotals = calculateProxyOrderTotals(selectedPackage, finalGb);

    if (checkTotals.total < 1.0) {
      toast.error('O valor mínimo do Pix é de R$ 1,00. Aumente a quantidade de GB.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await createProxyOrder({
        action: ownedProxy ? 'recharge' : 'purchase',
        productId: selectedPackage.id,
        ...(ownedProxy ? { proxyId: ownedProxy.id } : {}),
        gb: finalGb,
      });
      if (res?.pendingOrder) {
        setActivePixOrder(res.pendingOrder);
        void loadProxyState();
      }
    } catch (err) {
      toast.error(err?.message || 'Não foi possível gerar o pagamento Pix.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryDelivery = async (orderId) => {
    setRetryingOrderId(orderId);
    try {
      await retryProxyOrderDelivery(orderId);
      toast.success('Proxy liberado com sucesso.');
      await loadProxyState({ refresh: true });
    } catch (err) {
      toast.error(err?.message || 'Não foi possível liberar o proxy.');
    } finally {
      setRetryingOrderId(null);
    }
  };

  const handlePixOrderUpdate = useCallback((res, opts = {}) => {
    if (!res) return;
    setProxyState((prev) => ({
      ...prev,
      isLocalMode: Boolean(res.isLocalMode),
      dynamicStockGb: res.dynamicStockGb ?? prev.dynamicStockGb,
      proxies: Array.isArray(res.proxies) ? res.proxies : prev.proxies,
      pendingOrders: Array.isArray(res.pendingOrders) ? res.pendingOrders : prev.pendingOrders,
    }));
    if (res.checkedOrder) {
      setActivePixOrder(res.checkedOrder);
    } else if (opts.delivered) {
      setActivePixOrder((prev) =>
        prev
          ? {
              ...prev,
              paymentStatus: 'approved',
              deliveryStatus: 'delivered',
            }
          : null
      );
    }
  }, []);

  const failedOrders = proxyState.pendingOrders.filter((o) => o.deliveryStatus === 'failed');
  const waitingOrders = proxyState.pendingOrders.filter(
    (o) => o.deliveryStatus !== 'failed' && o.status === 'Aguardando Pagamento'
  );

  return (
    <div className="space-y-4 animate-in fade-in duration-300 pb-6">
      {/* Cabeçalho com botão de voltar */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/perfil"
            className="w-10 h-10 rounded-xl bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 flex items-center justify-center text-slate-700 dark:text-purple-200 shadow-sm active:scale-95 transition"
            aria-label="Voltar para o perfil"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="text-lg font-extrabold text-slate-900 dark:text-white leading-tight">
              Meu Proxy
            </h1>
            <p className="text-xs text-slate-500 dark:text-purple-300">
              URL de acesso, saldo disponível e recargas
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading || refreshing}
          onClick={() => void loadProxyState({ refresh: true })}
          className="px-3 py-2 rounded-xl bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 text-xs font-bold text-purple-700 dark:text-purple-200 flex items-center gap-1.5 shadow-sm active:scale-95 transition disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? 'Atualizando...' : 'Atualizar'}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Pedidos já pagos com entrega pendente */}
      {failedOrders.map((ord) => (
        <div
          key={ord.id}
          className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 space-y-2.5"
        >
          <div className="text-xs">
            <p className="font-bold text-red-700 dark:text-red-300">
              {ord.action === 'recharge' ? 'Recarga' : 'Compra'} de {ord.gb} GB ({formatCurrency(ord.totalPrice)})
            </p>
            <p className="text-red-600/90 dark:text-red-300/80 mt-0.5">
              {ord.deliveryError || 'Pagamento aprovado, aguardando liberação do acesso.'}
            </p>
          </div>
          <button
            type="button"
            disabled={retryingOrderId === ord.id}
            onClick={() => void handleRetryDelivery(ord.id)}
            className="w-full py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition active:scale-95 disabled:opacity-50"
          >
            {retryingOrderId === ord.id ? 'Liberando...' : 'Tentar liberar novamente'}
          </button>
        </div>
      ))}

      {/* Pix aguardando pagamento */}
      {waitingOrders.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-3">
          <div className="text-xs">
            <p className="font-bold text-amber-800 dark:text-amber-300">
              Pix pendente ({waitingOrders[0].gb} GB · {formatCurrency(waitingOrders[0].totalPrice)})
            </p>
            <p className="text-amber-700/80 dark:text-amber-300/80 mt-0.5">
              Conclua o pagamento para liberar automaticamente.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActivePixOrder(waitingOrders[0])}
            className="shrink-0 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition active:scale-95"
          >
            Pagar Pix
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          <div className="h-44 rounded-2xl bg-purple-100/50 dark:bg-purple-950/30 animate-pulse" />
          <div className="h-48 rounded-2xl bg-purple-100/40 dark:bg-purple-950/20 animate-pulse" />
        </div>
      ) : ownedProxy ? (
        <>
          {/* Card com URL Mascarada e Quantidades */}
          <div className="p-4 bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                  <Globe className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-bold text-sm text-slate-900 dark:text-white">
                    {ownedProxy.name || 'Proxy'}
                  </h2>
                  <span className="text-[11px] text-slate-500 dark:text-purple-400">
                    {ownedProxy.label || 'Acesso ativo'}
                  </span>
                </div>
              </div>

              <span className="text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 px-2.5 py-1 rounded-full">
                Ativo
              </span>
            </div>

            {/* URL de Conexão */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-purple-300 block">
                URL de Conexão
              </span>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#100c22] border border-purple-100 dark:border-purple-900/60 font-mono text-xs text-slate-800 dark:text-purple-100 break-all select-all">
                {ownedProxy.url}
              </div>
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="w-full py-2.5 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50/70 dark:bg-purple-950/40 hover:bg-purple-100/70 dark:hover:bg-purple-900/50 text-purple-700 dark:text-purple-200 text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-[0.99]"
              >
                {copiedUrl ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                <span>{copiedUrl ? 'URL Copiada' : 'Copiar URL'}</span>
              </button>
            </div>

            {/* Métricas de GB Disponível & GB Comprada */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>GB Disponível</span>
                </div>
                <p className="text-lg font-black text-emerald-700 dark:text-emerald-300 mt-1">
                  {ownedProxy.liveAvailableLabel || `${ownedProxy.purchasedGb} GB`}
                </p>
                {ownedProxy.liveUsedLabel && (
                  <span className="text-[11px] text-emerald-700/75 dark:text-emerald-300/75 block">
                    Usado: {ownedProxy.liveUsedLabel}
                  </span>
                )}
              </div>

              <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/35 border border-purple-200/80 dark:border-purple-800/50">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-purple-700 dark:text-purple-300">
                  <Database className="w-3.5 h-3.5" />
                  <span>GB Comprado</span>
                </div>
                <p className="text-lg font-black text-slate-900 dark:text-white mt-1">
                  {ownedProxy.purchasedGb} GB
                </p>
                <span className="text-[11px] text-slate-500 dark:text-purple-400 block">
                  Total acumulado
                </span>
              </div>
            </div>
          </div>

          {/* Formulário de Recarga Direta */}
          {selectedPackage && (
            <form
              onSubmit={handleGeneratePix}
              className="p-4 bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl shadow-sm space-y-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-sm text-slate-900 dark:text-white">
                    Recarregar Proxy
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-purple-300">
                    Adicione mais GB ao seu acesso atual via Pix.
                  </p>
                </div>
                {effectiveStock !== null && (
                  <span className={`text-[11px] font-bold ${isOutOfStock ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {isOutOfStock ? 'Esgotado' : `${effectiveStock} GB disponíveis`}
                  </span>
                )}
              </div>

              {Array.isArray(selectedPackage.quantityPromotions) && selectedPackage.quantityPromotions.length > 0 && (
                <div className="bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/50 rounded-xl p-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-purple-700 dark:text-purple-300 mb-1.5">
                    <Tag className="w-3.5 h-3.5" />
                    <span>Descontos por GB</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedPackage.quantityPromotions.map((promo, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => updateGb(promo.quantity)}
                        className={`text-[11px] px-2 py-1 rounded-lg border font-semibold transition ${
                          gbInput >= promo.quantity
                            ? 'bg-purple-600 text-white border-purple-600'
                            : 'bg-white dark:bg-[#20193d] text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800'
                        }`}
                      >
                        {promo.quantity}+ GB: -{promo.discountPercent}%
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between p-3 bg-purple-50/60 dark:bg-[#100c22] rounded-xl border border-purple-100 dark:border-purple-900/50">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300 block">
                    Quantidade (GB)
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-purple-400">
                    {formatCurrency(quote.unitPrice)} / GB
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting || isOutOfStock || gbInput <= minGb}
                    onClick={() => updateGb(gbInput - 1)}
                    className="w-9 h-9 rounded-xl bg-white dark:bg-purple-900/60 border border-purple-200 dark:border-purple-700 text-purple-700 dark:text-purple-200 font-bold text-lg disabled:opacity-40 transition active:scale-95"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min={minGb}
                    max={maxGb}
                    step="1"
                    value={gbDraft}
                    disabled={submitting || isOutOfStock}
                    onChange={(e) => handleGbDraftChange(e.target.value)}
                    onBlur={() => updateGb(Number(gbDraft || gbInput))}
                    className="w-16 h-9 text-center font-extrabold text-sm rounded-xl bg-white dark:bg-[#16122c] border border-purple-200 dark:border-purple-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-600"
                    aria-label="Quantidade de GB"
                  />
                  <button
                    type="button"
                    disabled={submitting || isOutOfStock || gbInput >= maxGb}
                    onClick={() => updateGb(gbInput + 1)}
                    className="w-9 h-9 rounded-xl bg-white dark:bg-purple-900/60 border border-purple-200 dark:border-purple-700 text-purple-700 dark:text-purple-200 font-bold text-lg disabled:opacity-40 transition active:scale-95"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between px-1">
                <div>
                  <span className="text-xs text-slate-500 dark:text-purple-300 block">Valor da recarga</span>
                  <div className="flex items-baseline gap-2">
                    <span className="text-xl font-black text-purple-700 dark:text-purple-300">
                      {formatCurrency(quote.total)}
                    </span>
                    {quote.discountPercent > 0 && (
                      <span className="text-xs line-through text-slate-400">
                        {formatCurrency(quote.subtotal)}
                      </span>
                    )}
                  </div>
                </div>
                {quote.discountPercent > 0 && (
                  <span className="text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 px-2.5 py-1 rounded-full">
                    {quote.discountPercent}% OFF
                  </span>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || isOutOfStock}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-indigo-600/20 transition active:scale-[0.99] disabled:opacity-50"
              >
                {submitting
                  ? 'Gerando Pix...'
                  : isOutOfStock
                  ? 'Indisponível'
                  : 'Recarregar Proxy via Pix'}
              </button>
            </form>
          )}

          {/* Histórico de Compras e Recargas */}
          {Array.isArray(ownedProxy.purchaseHistory) && ownedProxy.purchaseHistory.length > 0 && (
            <div className="p-4 bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl shadow-sm space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-purple-200">
                <Clock className="w-4 h-4 text-purple-500" />
                <span>Histórico de Compras e Recargas</span>
              </div>

              <div className="divide-y divide-purple-100 dark:divide-purple-900/40">
                {ownedProxy.purchaseHistory.slice(0, 15).map((item) => (
                  <div key={item.id} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {item.type === 'recharge' ? 'Recarga' : 'Compra Inicial'} · +{item.gb} GB
                      </span>
                      <span className="block text-[11px] text-slate-500 dark:text-purple-400">
                        {formatDateTime(item.createdAt)}
                      </span>
                    </div>
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(item.totalPrice)}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        /* Estado sem Proxy: permite adquirir o primeiro Proxy */
        <div className="p-5 bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl shadow-sm space-y-4">
          <div className="text-center space-y-1.5">
            <div className="w-12 h-12 rounded-2xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center mx-auto">
              <Globe className="w-6 h-6" />
            </div>
            <h2 className="font-bold text-base text-slate-900 dark:text-white">
              Você ainda não possui um proxy
            </h2>
            <p className="text-xs text-slate-500 dark:text-purple-300 max-w-xs mx-auto">
              Adquira seu acesso agora para liberar sua URL exclusiva e acompanhar seus GB disponíveis.
            </p>
          </div>

          {selectedPackage ? (
            <form onSubmit={handleGeneratePix} className="space-y-4 pt-2 border-t border-purple-100 dark:border-purple-900/50">
              {recargaPackages.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {recargaPackages.map((pkg) => (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => setSelectedProductId(pkg.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                        pkg.id === selectedPackage.id
                          ? 'bg-purple-600 text-white border-purple-600'
                          : 'bg-slate-50 dark:bg-[#100c22] text-slate-700 dark:text-purple-200 border-purple-200 dark:border-purple-800'
                      }`}
                    >
                      {capitalizeProductName(pkg.name)}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between p-3 bg-purple-50/60 dark:bg-[#100c22] rounded-xl border border-purple-100 dark:border-purple-900/50">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300 block">
                    Quantidade (GB)
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-purple-400">
                    {formatCurrency(quote.unitPrice)} / GB
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting || isOutOfStock || gbInput <= minGb}
                    onClick={() => updateGb(gbInput - 1)}
                    className="w-9 h-9 rounded-xl bg-white dark:bg-purple-900/60 border border-purple-200 dark:border-purple-700 text-purple-700 dark:text-purple-200 font-bold text-lg disabled:opacity-40 transition active:scale-95"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min={minGb}
                    max={maxGb}
                    step="1"
                    value={gbDraft}
                    disabled={submitting || isOutOfStock}
                    onChange={(e) => handleGbDraftChange(e.target.value)}
                    onBlur={() => updateGb(Number(gbDraft || gbInput))}
                    className="w-16 h-9 text-center font-extrabold text-sm rounded-xl bg-white dark:bg-[#16122c] border border-purple-200 dark:border-purple-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-600"
                    aria-label="Quantidade de GB"
                  />
                  <button
                    type="button"
                    disabled={submitting || isOutOfStock || gbInput >= maxGb}
                    onClick={() => updateGb(gbInput + 1)}
                    className="w-9 h-9 rounded-xl bg-white dark:bg-purple-900/60 border border-purple-200 dark:border-purple-700 text-purple-700 dark:text-purple-200 font-bold text-lg disabled:opacity-40 transition active:scale-95"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between px-1">
                <div>
                  <span className="text-xs text-slate-500 dark:text-purple-300 block">Valor a pagar</span>
                  <span className="text-xl font-black text-purple-700 dark:text-purple-300">
                    {formatCurrency(quote.total)}
                  </span>
                </div>
                {effectiveStock !== null && (
                  <span className={`text-[11px] font-bold ${isOutOfStock ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {isOutOfStock ? 'Esgotado' : `${effectiveStock} GB disponíveis`}
                  </span>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || isOutOfStock}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-indigo-600/20 transition active:scale-[0.99] disabled:opacity-50"
              >
                {submitting
                  ? 'Gerando Pix...'
                  : isOutOfStock
                  ? 'Indisponível'
                  : 'Comprar Proxy via Pix'}
              </button>
            </form>
          ) : (
            <div className="text-center pt-2">
              <Link
                to="/"
                className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition active:scale-95"
              >
                Ver catálogo de produtos
              </Link>
            </div>
          )}
        </div>
      )}

      <ProxyPixModal
        isOpen={Boolean(activePixOrder)}
        onClose={() => {
          setActivePixOrder(null);
          void loadProxyState({ refresh: true });
        }}
        order={activePixOrder}
        isLocalMode={proxyState.isLocalMode}
        deliveredProxy={ownedProxy}
        onOrderStateChange={handlePixOrderUpdate}
      />
    </div>
  );
}
