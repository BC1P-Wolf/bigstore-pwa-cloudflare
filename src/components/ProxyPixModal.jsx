import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Check, RefreshCw, AlertCircle, CheckCircle2, Globe } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import ModalShell from './ui/ModalShell';
import { getPixRemainingSeconds } from '../services/mercadopago';
import {
  copyToClipboardSafe,
  fetchProxyAccountState,
  retryProxyOrderDelivery,
  simulateApproveProxyOrder,
} from '../services/proxyService';

export default function ProxyPixModal({
  isOpen,
  onClose,
  order,
  isLocalMode = false,
  deliveredProxy = null,
  onOrderStateChange,
}) {
  const navigate = useNavigate();
  const [copiedKey, setCopiedKey] = useState(null);
  const [simulating, setSimulating] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [checkingNow, setCheckingNow] = useState(false);
  const [actionError, setActionError] = useState('');
  const [remainingSeconds, setRemainingSeconds] = useState(() => getPixRemainingSeconds(order));

  useEffect(() => {
    setActionError('');
    setCopiedKey(null);
  }, [order?.id, isOpen]);

  useEffect(() => {
    if (!isOpen || !order?.id || order.deliveryStatus === 'delivered' || order.deliveryStatus === 'failed') return;
    setRemainingSeconds(getPixRemainingSeconds(order));
    const timer = window.setInterval(() => {
      setRemainingSeconds(getPixRemainingSeconds(order));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, order]);

  // Polling automático a cada 3 segundos enquanto aguarda confirmação do Pix
  useEffect(() => {
    if (!isOpen || !order?.id) return;
    if (order.deliveryStatus === 'delivered' || order.deliveryStatus === 'failed') return;
    if (order.simulated && isLocalMode) return;

    let active = true;
    let checking = false;
    const check = async () => {
      if (!active || checking || document.visibilityState === 'hidden') return;
      checking = true;
      try {
        const res = await fetchProxyAccountState({ checkOrderId: order.id });
        if (active) onOrderStateChange?.(res);
      } catch {
        // Silencia erro transitório de rede durante polling
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(check, 3000);
    document.addEventListener('visibilitychange', check);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [isOpen, order?.id, order?.deliveryStatus, order?.simulated, isLocalMode, onOrderStateChange]);

  if (!isOpen || !order) return null;

  const isDelivered = order.deliveryStatus === 'delivered' || Boolean(deliveredProxy && order.paymentStatus === 'approved');
  const isFailed = order.deliveryStatus === 'failed';

  const handleCopy = async (value, key) => {
    const ok = await copyToClipboardSafe(value);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    }
  };

  const handleManualCheck = async () => {
    setActionError('');
    setCheckingNow(true);
    try {
      const res = await fetchProxyAccountState({ checkOrderId: order.id, refresh: true });
      if (onOrderStateChange) onOrderStateChange(res);
    } catch (err) {
      setActionError(err?.message || 'Não foi possível verificar o pagamento.');
    } finally {
      setCheckingNow(false);
    }
  };

  const handleRetryDelivery = async () => {
    setActionError('');
    setRetrying(true);
    try {
      await retryProxyOrderDelivery(order.id);
      const res = await fetchProxyAccountState({ checkOrderId: order.id, refresh: true });
      if (onOrderStateChange) onOrderStateChange(res);
    } catch (err) {
      setActionError(err?.message || 'Não foi possível liberar o proxy agora.');
    } finally {
      setRetrying(false);
    }
  };

  const handleSimulateApprove = async () => {
    setActionError('');
    setSimulating(true);
    try {
      await simulateApproveProxyOrder(order.id);
      const res = await fetchProxyAccountState({ refresh: true });
      if (onOrderStateChange) onOrderStateChange(res, { delivered: true });
    } catch (err) {
      setActionError(err?.message || 'Erro ao simular pagamento.');
    } finally {
      setSimulating(false);
    }
  };

  const subtitle = `${order.action === 'recharge' ? 'Recarga' : 'Compra'} de ${order.gb} GB · R$ ${Number(order.totalPrice || 0).toFixed(2).replace('.', ',')}`;

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={
        isDelivered
          ? order.action === 'recharge'
            ? 'Recarga Confirmada'
            : 'Proxy Liberado'
          : order.simulated
          ? 'Pagamento Pix (Simulado)'
          : 'Pagamento Pix'
      }
      subtitle={subtitle}
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        {isDelivered ? (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-3 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <div className="text-xs">
                <p className="font-bold">
                  {order.action === 'recharge'
                    ? `${order.gb} GB adicionados ao seu proxy.`
                    : 'Seu acesso proxy já está ativo e pronto para uso.'}
                </p>
              </div>
            </div>

            {deliveredProxy && (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#100c22] border border-purple-200 dark:border-purple-900/60 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-purple-300">
                    URL de Conexão
                  </span>
                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    {deliveredProxy.liveAvailableLabel || `${deliveredProxy.purchasedGb} GB disponíveis`}
                  </span>
                </div>

                <div className="p-2.5 rounded-xl bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-800/60 font-mono text-xs text-slate-800 dark:text-purple-100 break-all select-all">
                  {deliveredProxy.url}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy(deliveredProxy.url, 'url')}
                    className="py-2.5 px-3 rounded-xl border border-purple-200 dark:border-purple-800 bg-white dark:bg-purple-950/40 text-xs font-bold text-purple-700 dark:text-purple-200 flex items-center justify-center gap-1.5 transition active:scale-95"
                  >
                    {copiedKey === 'url' ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedKey === 'url' ? 'Copiado' : 'Copiar URL'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate('/perfil/proxy');
                    }}
                    className="py-2.5 px-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-95"
                  >
                    <Globe className="w-4 h-4" />
                    <span>Ver Meu Proxy</span>
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-full py-3 rounded-xl bg-slate-100 dark:bg-purple-950/50 text-slate-700 dark:text-purple-200 text-xs font-bold transition active:scale-95"
            >
              Fechar
            </button>
          </div>
        ) : isFailed ? (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 flex items-start gap-2.5 text-xs text-red-600 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {order.deliveryError || 'Pagamento confirmado, aguardando liberação do acesso.'}
              </span>
            </div>

            {actionError && (
              <p className="text-xs text-red-500 dark:text-red-400 font-medium">{actionError}</p>
            )}

            <button
              type="button"
              disabled={retrying}
              onClick={() => void handleRetryDelivery()}
              className="w-full py-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs flex items-center justify-center gap-2 transition active:scale-95 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${retrying ? 'animate-spin' : ''}`} />
              <span>{retrying ? 'Liberando acesso...' : 'Tentar liberar novamente'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* QR Code */}
            <div className="flex flex-col items-center justify-center p-4 rounded-2xl bg-white border border-purple-100 dark:border-purple-900/40">
              {order.qrCode ? (
                <QRCodeSVG value={order.qrCode} size={184} level="M" />
              ) : order.qrCodeBase64 ? (
                <img
                  src={`data:image/png;base64,${order.qrCodeBase64}`}
                  alt="QR Code Pix"
                  className="w-44 h-44 object-contain"
                />
              ) : null}
              <span className="mt-2.5 text-[11px] font-semibold text-slate-500">
                {remainingSeconds > 0
                  ? `Expira em ${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')} · Confirmação automática`
                  : 'Tempo do Pix expirado · Gere um novo se ainda não pagou'}
              </span>
            </div>

            {/* Copia e Cola */}
            {order.qrCode && (
              <div className="space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-purple-300 block">
                  Pix Copia e Cola
                </span>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#100c22] border border-purple-100 dark:border-purple-900/60 font-mono text-[11px] text-slate-700 dark:text-purple-200 break-all max-h-20 overflow-y-auto select-all">
                  {order.qrCode}
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy(order.qrCode, 'pix')}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-indigo-600/20 transition active:scale-95"
                >
                  {copiedKey === 'pix' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedKey === 'pix' ? 'Código Pix Copiado' : 'Copiar Código Pix'}</span>
                </button>
              </div>
            )}

            {actionError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300 font-medium">
                {actionError}
              </div>
            )}

            <div className="flex items-center gap-2">
              {!order.simulated && (
                <button
                  type="button"
                  disabled={checkingNow}
                  onClick={() => void handleManualCheck()}
                  className="flex-1 py-2.5 px-3 rounded-xl border border-purple-200 dark:border-purple-800 bg-white dark:bg-[#100c22] text-purple-700 dark:text-purple-200 font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-95 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingNow ? 'animate-spin' : ''}`} />
                  <span>{checkingNow ? 'Verificando...' : 'Já paguei'}</span>
                </button>
              )}

              {isLocalMode && order.simulated && (
                <button
                  type="button"
                  disabled={simulating}
                  onClick={() => void handleSimulateApprove()}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition active:scale-95 disabled:opacity-50"
                >
                  {simulating ? 'Simulando...' : 'Simular Pagamento (Local)'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
