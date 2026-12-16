import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { ref as dbRef, onValue, query as rtdbQuery, orderByChild, equalTo, limitToLast } from 'firebase/database';
import { rtdb } from '../services/firebase';
import StatusBadge from '../components/StatusBadge';
import ChatModal from '../components/ChatModal';
import FeedbackModal from '../components/FeedbackModal';
import ArchiveCalendarModal from '../components/ArchiveCalendarModal';
import { QRCodeSVG } from 'qrcode.react';
import { 
  Package, 
  MessageSquare, 
  Link2, 
  Clock, 
  ShoppingBag, 
  CheckCircle, 
  UserCheck, 
  ChevronLeft,
  ChevronRight,
  Archive,
  Calendar,
  Eye,
  X,
  Loader2,
  ShieldCheck,
  QrCode,
  Copy,
  Check,
  AlertCircle,
  Zap,
  Star,
  Gift,
  Ticket
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  deleteOrderTotally,
  getMercadoPagoExpirationTime,
  getPixRemainingSeconds,
  isOrderPaymentExpired,
  verifyPixPaymentOnServer,
  simulatePixPaymentOnServer
} from '../services/mercadopago';
import { getSyncCachedProducts } from '../services/catalogCache';
import { capitalizeProductName, getFirstName } from '../utils/textUtils';
import { formatMontanteTitle } from '../services/orderService';
import { fetchDashboardApi } from '../services/apiConfig';
import { nativeNotifications } from '../utils/nativeNotifications';

/**
 * Categoriza o pedido ativo em uma das categorias canônicas:
 * 1. 'Em Progresso': Operador assumiu o atendimento
 * 2. 'Na Fila': Pago e aguardando operador assumir
 * 3. 'Aguardando Pagamento': Pix pendente de pagamento
 * 4. 'Concluído': Atendimento finalizado
 * 5. 'Cancelado': Cancelado ou cobrança Pix expirada
 */
function formatComboRewardBadgeLabel(rw, comboQty = 1) {
  const qty = Math.max(1, Number(comboQty) || 1);
  if (rw.type === 'produto') {
    return `${Math.max(1, Number(rw.quantity) || 1) * qty}x ${capitalizeProductName(rw.productName || 'Produto')}`;
  }
  if (rw.type === 'vip') {
    const rawTier = String(rw.vipTierName || '').trim();
    const tierLabel = rawTier
      ? /^vip\b/i.test(rawTier)
        ? rawTier
        : `VIP ${rawTier}`
      : `VIP ${rw.vipLevel || 1}`;
    const days = Math.max(1, Number(rw.vipDays) || 15) * qty;
    return `${tierLabel} (${days} ${days === 1 ? 'dia' : 'dias'})`;
  }
  if (rw.type === 'pix') {
    return `Pix R$ ${(Number(rw.amount || 0) * qty).toFixed(2).replace('.', ',')}`;
  }
  return `Saldo R$ ${(Number(rw.amount || 0) * qty).toFixed(2).replace('.', ',')}`;
}

function ComboOrderBreakdown({ order }) {
  const comboItems = Array.isArray(order?.comboItems) ? order.comboItems : [];
  const comboRewards = Array.isArray(order?.comboRewards) ? order.comboRewards : [];
  if (comboItems.length === 0 && comboRewards.length === 0) return null;

  return (
    <div className="space-y-1.5">
      {comboItems.length > 0 && (
        <div className="bg-violet-50/70 dark:bg-violet-950/25 border border-violet-200/80 dark:border-violet-800/50 rounded-xl px-2.5 py-2">
          <span className="text-[10px] uppercase font-bold text-violet-700 dark:text-violet-300 block mb-1">
            Contas do combo
          </span>
          <div className="flex flex-wrap gap-1">
            {comboItems.map((ci, idx) => (
              <span
                key={`${ci.productId || idx}_${idx}`}
                className="text-[11px] px-2 py-0.5 rounded-md bg-white dark:bg-[#20193d] text-violet-700 dark:text-violet-200 border border-violet-200/80 dark:border-violet-800/60 font-semibold"
              >
                {ci.quantity || 1}x {capitalizeProductName(ci.productName || 'Conta')}
              </span>
            ))}
          </div>
        </div>
      )}
      {comboRewards.length > 0 && (
        <div className="bg-emerald-50/75 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/50 rounded-xl px-2.5 py-2">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-300">
              Premiações do combo
            </span>
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
              {order.comboRewardsGranted ? 'Liberado' : 'Na conclusão'}
            </span>
          </div>
          <div className="flex flex-wrap gap-1">
            {comboRewards.map((rw, idx) => (
              <span
                key={`${rw.id || idx}_${idx}`}
                className="text-[11px] px-2 py-0.5 rounded-md bg-white dark:bg-[#112622] text-emerald-800 dark:text-emerald-200 border border-emerald-200/80 dark:border-emerald-800/60 font-semibold"
              >
                {formatComboRewardBadgeLabel(rw, order.quantity)}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function getOrderCategory(order) {
  const st = String(order?.status || '').trim().toLowerCase();
  const ps = String(order?.paymentStatus || '').trim().toLowerCase();

  if (st === 'concluído' || st === 'concluido' || st === 'completed') {
    return 'Concluído';
  }
  if (st === 'em progresso' || st === 'in_progress') {
    return 'Em Progresso';
  }
  if (
    st === 'cancelled' ||
    st === 'cancelado' ||
    ps === 'expired' ||
    isOrderPaymentExpired(order)
  ) {
    return 'Cancelado';
  }
  if (st === 'aguardando pagamento' || st === 'pending_payment' || (ps === 'pending' && Boolean(order?.qrCode))) {
    return 'Aguardando Pagamento';
  }
  return 'Na Fila';
}

function formatArchiveDateFriendly(dateStr) {
  if (!dateStr) return '';
  try {
    const parts = String(dateStr).split('-');
    if (parts.length !== 3) return dateStr;
    const year = Number(parts[0]);
    const month = Number(parts[1]);
    const day = Number(parts[2]);
    const dateObj = new Date(year, month - 1, day);

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const target = new Date(year, month - 1, day);
    const diffDays = Math.round((today - target) / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return 'Hoje';
    if (diffDays === 1) return `Ontem (${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')})`;
    if (diffDays === 2) return `Anteontem (${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')})`;
    if (diffDays > 2 && diffDays < 7) {
      const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
      return `${weekdays[dateObj.getDay()]} (${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')})`;
    }

    const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    return `${day} ${monthNames[month - 1]} ${year}`;
  } catch {
    return dateStr;
  }
}

function formatArchiveDateFull(dateStr) {
  if (!dateStr) return '';
  try {
    const parts = String(dateStr).split('-');
    if (parts.length !== 3) return dateStr;
    const year = Number(parts[0]);
    const month = Number(parts[1]);
    const day = Number(parts[2]);
    const dateObj = new Date(year, month - 1, day);
    const weekdays = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
    const monthNames = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    return `${weekdays[dateObj.getDay()]}, ${day} de ${monthNames[month - 1]} de ${year}`;
  } catch {
    return dateStr;
  }
}

function formatArchivedChatDateBadge(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  const now = new Date();
  const dateMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const nowMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const oneDayMs = 24 * 60 * 60 * 1000;
  const diffDays = Math.round((nowMidnight - dateMidnight) / oneDayMs);

  if (diffDays === 0) return 'Hoje';
  if (diffDays === 1) return 'Ontem';

  const isSameYear = date.getFullYear() === now.getFullYear();
  if (isSameYear) {
    return date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
  }
  return date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
}

function isArchivedDifferentDay(d1, d2) {
  if (!d1 || !d2) return true;
  return (
    d1.getDate() !== d2.getDate() ||
    d1.getMonth() !== d2.getMonth() ||
    d1.getFullYear() !== d2.getFullYear()
  );
}

/**
 * 📜 Modal dedicado para exibição de Pedido Arquivado e seu Histórico de Conversa
 */
function ArchivedOrderModal({ order, isOpen, onClose }) {
  const PAGE_SIZE = 15;
  const [displayLimit, setDisplayLimit] = useState(PAGE_SIZE);
  const chatViewportRef = useRef(null);
  const shouldScrollToBottomRef = useRef(true);
  const preserveScrollHeightRef = useRef(null);
  const loadingEarlierRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      setDisplayLimit(PAGE_SIZE);
      shouldScrollToBottomRef.current = true;
      preserveScrollHeightRef.current = null;
      loadingEarlierRef.current = false;
    }
  }, [isOpen, order?.id]);

  const chatEntries = order?.chatHistory
    ? Object.entries(order.chatHistory).map(([id, msg]) => ({
        id,
        ...msg,
        createdAtMillis:
          typeof msg.createdAt === 'number'
            ? msg.createdAt
            : typeof msg.createdAtMillis === 'number'
            ? msg.createdAtMillis
            : typeof msg.createdAtIso === 'string'
            ? Date.parse(msg.createdAtIso) || Date.now()
            : Date.now(),
      })).sort((a, b) => (a.createdAtMillis || 0) - (b.createdAtMillis || 0))
    : [];

  const hasMore = chatEntries.length > displayLimit;
  const visibleMessages = chatEntries.slice(-displayLimit);

  const loadEarlierMessages = () => {
    if (!hasMore || loadingEarlierRef.current) return;
    loadingEarlierRef.current = true;
    const viewport = chatViewportRef.current;
    if (viewport) {
      preserveScrollHeightRef.current = viewport.scrollHeight;
    }
    setDisplayLimit((prev) => prev + PAGE_SIZE);
  };

  const handleChatScroll = () => {
    const viewport = chatViewportRef.current;
    if (!viewport) return;
    shouldScrollToBottomRef.current =
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 80;

    if (
      !loadingEarlierRef.current &&
      viewport.scrollHeight > viewport.clientHeight + 60 &&
      viewport.scrollTop < 40 &&
      hasMore
    ) {
      loadEarlierMessages();
    }
  };

  useEffect(() => {
    const viewport = chatViewportRef.current;
    if (!viewport) return;
    loadingEarlierRef.current = false;
    const previousHeight = preserveScrollHeightRef.current;
    if (previousHeight !== null) {
      viewport.scrollTop += viewport.scrollHeight - previousHeight;
      preserveScrollHeightRef.current = null;
    } else if (shouldScrollToBottomRef.current) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }, [chatEntries.length, displayLimit]);

  if (!isOpen || !order) return null;

  const isOrderMontante = (order.category || '').toLowerCase() === 'montante' || Number(order.montanteAmount || 0) > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white dark:bg-[#15112b] rounded-3xl border border-purple-200 dark:border-purple-800/60 shadow-2xl overflow-hidden flex flex-col h-[600px] animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 bg-gradient-to-r from-purple-900 via-purple-800 to-indigo-800 text-white flex items-center justify-between shadow-md shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center text-white">
              <Archive className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm text-white">Histórico do Pedido</h3>
                <span className="text-[10px] bg-emerald-500/30 text-emerald-200 px-2 py-0.5 rounded-full font-bold">
                  Concluído
                </span>
              </div>
              <p className="text-[11px] text-purple-200 truncate max-w-[220px]">
                {(isOrderMontante ? formatMontanteTitle(order.productName || order.montanteAmount, order.montanteAp) : (order.productName || order.items?.[0]?.name || 'Atendimento'))} • {order.customerName || 'Cliente'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Resumo do Pedido */}
        <div className="bg-purple-50 dark:bg-purple-950/40 p-3.5 border-b border-purple-100 dark:border-purple-900/40 text-xs space-y-1.5 shrink-0">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-800 dark:text-purple-100">
              {isOrderMontante ? formatMontanteTitle(order.productName || order.montanteAmount, order.montanteAp) : (order.productName || 'Serviço')}
            </span>
            <span className="font-extrabold text-purple-700 dark:text-purple-300">
              R$ {Number(order.totalPrice || order.total || 0).toFixed(2)}
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-purple-400">
            <span>Cliente: <strong>{order.customerName || order.customerEmail || 'Não informado'}</strong></span>
            <span>Operador: <strong>{order.assignedOperatorName || 'Não atribuído'}</strong></span>
          </div>
          {order.house && (
            <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50/80 dark:bg-indigo-950/40 px-2 py-1 rounded-lg border border-indigo-200/70 dark:border-indigo-900/40 inline-block">
              Casa: {order.house}
            </div>
          )}
          {order.customLink && (
            <div className="text-[11px] font-mono text-purple-600 dark:text-purple-400 truncate bg-white/60 dark:bg-black/30 p-1.5 rounded-lg border border-purple-100 dark:border-purple-900/40">
              Link: {order.customLink}
            </div>
          )}
          <ComboOrderBreakdown order={order} />
        </div>

        {/* Histórico da Conversa */}
        <div ref={chatViewportRef} onScroll={handleChatScroll} className="flex-1 min-h-0 p-4 overflow-y-auto space-y-3 bg-[#faf8ff] dark:bg-[#100d22]">
          <div className="text-center pb-2">
            <span className="text-[10px] uppercase font-bold text-slate-400 dark:text-purple-400 bg-purple-100/50 dark:bg-purple-950/50 px-2.5 py-1 rounded-full">
              Histórico de Mensagens Preservado
            </span>
          </div>

          {hasMore && (
            <div className="flex justify-center py-1">
              <button
                type="button"
                onClick={loadEarlierMessages}
                className="text-[11px] font-semibold text-purple-600 dark:text-purple-300 bg-purple-100/70 dark:bg-purple-900/40 hover:bg-purple-200/70 dark:hover:bg-purple-900/60 px-3.5 py-1 rounded-full border border-purple-200/80 dark:border-purple-800/60 transition shadow-xs"
              >
                Carregar mensagens anteriores
              </button>
            </div>
          )}

          {visibleMessages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400 dark:text-purple-400/60">
              <MessageSquare className="w-10 h-10 mb-2 opacity-40" />
              <p className="text-xs font-medium">Nenhuma mensagem registrada neste pedido.</p>
              <p className="text-[11px] text-slate-400">O pedido foi atendido sem troca de mensagens ou fotos no chat.</p>
            </div>
          ) : (
            visibleMessages.map((msg, index) => {
              const isCustomer = msg.senderRole === 'customer';
              const isOwnerSender = msg.senderRole === 'owner';
              const msgDate = msg.createdAtMillis ? new Date(msg.createdAtMillis) : null;
              const prevMsg = index > 0 ? visibleMessages[index - 1] : null;
              const prevDate = prevMsg?.createdAtMillis ? new Date(prevMsg.createdAtMillis) : null;
              const showDate = msgDate && (!prevDate || isArchivedDifferentDay(msgDate, prevDate));
              const timeStr = msgDate
                ? msgDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                : '';

              return (
                <div key={msg.id || index} className="w-full">
                  {showDate && (
                    <div className="flex justify-center my-2.5 select-none pointer-events-none">
                      <span className="text-[10px] font-medium px-3 py-0.5 rounded-full bg-purple-100/70 dark:bg-purple-950/60 border border-purple-200/60 dark:border-purple-800/40 text-purple-700 dark:text-purple-300 shadow-xs">
                        {formatArchivedChatDateBadge(msgDate)}
                      </span>
                    </div>
                  )}
                  <div
                    className={`flex flex-col ${isCustomer ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-baseline gap-1.5 mb-1 px-1">
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-purple-400">
                        {isCustomer
                          ? (msg.senderName || 'Cliente')
                          : (msg.senderName || (isOwnerSender ? 'Operador' : 'Operador'))}
                      </span>
                      <span className="text-[10px] text-slate-400 dark:text-purple-500">
                        {timeStr}
                      </span>
                    </div>

                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow-sm space-y-1.5 ${
                        isCustomer
                          ? 'bg-gradient-to-r from-purple-700 to-indigo-600 text-white rounded-tr-none'
                          : 'bg-white dark:bg-[#20193d] border border-purple-100 dark:border-purple-800 text-slate-800 dark:text-purple-100 rounded-tl-none'
                      }`}
                    >
                      {msg.imageUrl && (
                        <div className="rounded-xl overflow-hidden bg-black/20 my-1 max-w-full">
                          <a
                            href={msg.imageUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Toque para abrir imagem em tamanho original"
                            className="block"
                          >
                            <img
                              src={msg.imageUrl}
                              alt="Anexo arquivado"
                              className="rounded-xl max-h-80 sm:max-h-96 w-auto max-w-full object-contain mx-auto block border border-white/20 hover:opacity-95 transition"
                              loading="lazy"
                            />
                          </a>
                        </div>
                      )}
                      {msg.text && <div>{msg.text}</div>}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-3 bg-white dark:bg-[#15112b] border-t border-purple-100 dark:border-purple-900/50 flex items-center justify-between text-xs shrink-0">
          <span className="text-[11px] text-slate-500 dark:text-purple-400">
            Total de mensagens: <strong>{chatEntries.length}</strong>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="py-1.5 px-4 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl shadow-sm transition active:scale-95"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

function PixCountdownTimer({ order, onExpire }) {
  const [seconds, setSeconds] = useState(() => getPixRemainingSeconds(order));
  const expiredFiredRef = useRef(false);

  useEffect(() => {
    expiredFiredRef.current = false;
    const sync = () => {
      const rem = getPixRemainingSeconds(order);
      setSeconds(rem);
      if (rem <= 0 && !expiredFiredRef.current) {
        expiredFiredRef.current = true;
        onExpire?.();
      }
    };
    sync();
    const id = setInterval(sync, 1000);
    return () => clearInterval(id);
  }, [order, onExpire]);

  const mins = String(Math.floor(seconds / 60)).padStart(2, '0');
  const secs = String(seconds % 60).padStart(2, '0');

  return (
    <span className="font-mono text-[11px] font-bold text-amber-700 dark:text-amber-300 tabular-nums shrink-0">
      {mins}:{secs}
    </span>
  );
}

export default function Orders() {
  const { currentUser, userProfile, refreshWallet } = useAuth();
  const location = useLocation();

  const isOwner = userProfile?.role === 'owner';
  const navigate = useNavigate();

  // Navegação Principal de Abas (igual à fila de operadores: Pedidos Ativos vs Pedidos Concluídos)
  const initialMainTab = location.state?.mainTab || (location.state?.initialTab === 'Concluído' ? 'completed' : 'active');
  const [mainTab, setMainTab] = useState(initialMainTab);

  // Sub-abas de Pedidos Ativos: 'Em Progresso' (Em Andamento) | 'Na Fila'
  const initialActiveCategory = location.state?.initialTab && location.state?.initialTab !== 'Concluído'
    ? location.state.initialTab
    : 'Em Progresso';
  const [activeFilter, setActiveFilter] = useState(initialActiveCategory);
  const [copiedPixOrderId, setCopiedPixOrderId] = useState(null);

  const copyPixKey = (key, orderId) => {
    if (!key) return;
    try {
      if (navigator?.clipboard?.writeText) {
        void navigator.clipboard.writeText(key);
      } else {
        const el = document.createElement('textarea');
        el.value = key;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedPixOrderId(orderId);
      window.setTimeout(() => setCopiedPixOrderId(null), 3000);
    } catch {}
  };

  // Verificação ativa de pagamento Pix
  const [verifyingOrderId, setVerifyingOrderId] = useState(null);

  const handleVerifyPix = async (order) => {
    if (!order?.paymentId || verifyingOrderId === order.id) return;
    setVerifyingOrderId(order.id);
    try {
      const res = await verifyPixPaymentOnServer(order.paymentId);
      const isApproved = res?.approved === true || res?.status === 'approved' || res?.paymentStatus === 'approved';
      if (isApproved) {
        const isRaspadinha =
          (order.category || '').toLowerCase().includes('raspadinha') ||
          (order.productName || '').toLowerCase().includes('raspadinha') ||
          (Array.isArray(order.items) && order.items.some((i) => (i.category || '').toLowerCase().includes('raspadinha') || (i.name || '').toLowerCase().includes('raspadinha')));
        if (isRaspadinha) {
          navigate('/draws', { replace: true, state: { newlyPurchased: true } });
          return;
        }
      }
    } catch (err) {
      console.warn("Aviso ao verificar status do Pix:", err);
    } finally {
      window.setTimeout(() => setVerifyingOrderId(null), 2500);
    }
  };

  const handleSimulatePix = async (order) => {
    if (!order?.paymentId || verifyingOrderId === order.id) return;
    setVerifyingOrderId(order.id);
    try {
      await simulatePixPaymentOnServer(order.paymentId);
      const isRaspadinha =
        (order.category || '').toLowerCase().includes('raspadinha') ||
        (order.productName || '').toLowerCase().includes('raspadinha') ||
        (Array.isArray(order.items) && order.items.some((i) => (i.category || '').toLowerCase().includes('raspadinha') || (i.name || '').toLowerCase().includes('raspadinha')));
      if (isRaspadinha) {
        navigate('/draws', { replace: true, state: { newlyPurchased: true } });
        return;
      }
    } catch (err) {
      console.warn("Aviso ao simular pagamento Pix:", err);
    } finally {
      window.setTimeout(() => setVerifyingOrderId(null), 2500);
    }
  };

  // Modal de confirmação de cancelamento
  const [orderToCancel, setOrderToCancel] = useState(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [cancelError, setCancelError] = useState('');

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [completedPage, setCompletedPage] = useState(1);
  const [activeChatOrder, setActiveChatOrder] = useState(null);
  const [feedbackOrder, setFeedbackOrder] = useState(null);
  const [now, setNow] = useState(Date.now());
  const unsubscribeRef = useRef(null);
  const prevOrdersStatusRef = useRef({});
  const isFirstOrdersLoadRef = useRef(true);

  // Solicita permissão nativa de notificações no navegador/SO
  useEffect(() => {
    nativeNotifications.ensureUserGestureUnlock();
  }, []);

  // Estados do Histórico Anterior
  const [archiveDates, setArchiveDates] = useState([]);
  const [loadingArchiveDates, setLoadingArchiveDates] = useState(false);
  const [selectedArchiveDate, setSelectedArchiveDate] = useState(null);
  const [archivedOrdersOfDay, setArchivedOrdersOfDay] = useState([]);
  const [loadingDayArchive, setLoadingDayArchive] = useState(false);
  const [selectedArchivedModalOrder, setSelectedArchivedModalOrder] = useState(null);
  const [datePickerOpen, setDatePickerOpen] = useState(false);

  const awaitingPaymentKey = Array.from(
    new Set(
      orders
        .filter((o) => getOrderCategory(o) === 'Aguardando Pagamento' && o.paymentId)
        .map((o) => o.paymentId)
    )
  ).join(',');

  // Atualiza relógio local apenas quando houver pedido em andamento/na fila/aguardando pagamento na aba visível
  const hasActiveOrdersForClock = orders.some((o) => {
    const cat = getOrderCategory(o);
    return cat === 'Aguardando Pagamento' || cat === 'Em Progresso' || cat === 'Na Fila';
  });
  useEffect(() => {
    if (!hasActiveOrdersForClock) return;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setNow(Date.now());
    }, 25_000);
    return () => clearInterval(timer);
  }, [hasActiveOrdersForClock]);

  const ordersRef = useRef(orders);
  ordersRef.current = orders;

  // Polling de fallback para checagem rápida de Pix na aba 'Aguardando Pagamento' e ao retornar do app do banco
  useEffect(() => {
    const awaitingPaymentIds = awaitingPaymentKey ? awaitingPaymentKey.split(',').filter(Boolean) : [];
    if (awaitingPaymentIds.length === 0) return;

    let active = true;
    let checking = false;

    const runCheck = async () => {
      if (!active || checking) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      checking = true;
      try {
        for (const pid of awaitingPaymentIds) {
          try {
            const res = await verifyPixPaymentOnServer(pid);
            if (!active) return;
            const isApproved = res?.approved === true || res?.status === 'approved' || res?.paymentStatus === 'approved';
            if (isApproved) {
              const ord = ordersRef.current.find((o) => o.paymentId === pid);
              const isRaspadinha =
                ord &&
                ((ord.category || '').toLowerCase().includes('raspadinha') ||
                  (ord.productName || '').toLowerCase().includes('raspadinha') ||
                  (Array.isArray(ord.items) && ord.items.some((i) => (i.category || '').toLowerCase().includes('raspadinha') || (i.name || '').toLowerCase().includes('raspadinha'))));
              if (isRaspadinha) {
                navigate('/draws', { replace: true, state: { newlyPurchased: true } });
                return;
              }
            }
          } catch {}
        }
      } finally {
        checking = false;
      }
    };

    const interval = setInterval(() => {
      void runCheck();
    }, 8_000);

    const earliestExp = ordersRef.current
      .filter((o) => awaitingPaymentIds.includes(o.paymentId))
      .reduce((min, o) => {
        const t = getMercadoPagoExpirationTime(o);
        return t > 0 && (min === 0 || t < min) ? t : min;
      }, 0);
    const msUntilExpire = earliestExp > 0 ? Math.max(0, earliestExp - Date.now()) : 0;
    const expireTimer = earliestExp > 0
      ? setTimeout(() => {
          void runCheck();
          setNow(Date.now());
        }, msUntilExpire + 250)
      : null;

    const handleReturnVisible = () => {
      if (document.visibilityState === 'visible') {
        void runCheck();
      }
    };
    document.addEventListener('visibilitychange', handleReturnVisible);

    return () => {
      active = false;
      clearInterval(interval);
      if (expireTimer) clearTimeout(expireTimer);
      document.removeEventListener('visibilitychange', handleReturnVisible);
    };
  }, [awaitingPaymentKey, navigate]);

  // 3. Listener em tempo real do RTDB
  useEffect(() => {
    if (!currentUser?.uid) {
      setOrders([]);
      setLoading(false);
      return;
    }

    let active = true;
    let unsubUid = null;

    const cachedOrdersKey = `vendario_pwa_cached_orders_${currentUser.uid}`;
    const saved = localStorage.getItem(cachedOrdersKey);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const sorted = [...parsed].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setOrders(sorted);
          setLoading(false);
        }
      } catch {}
    }

    const connectListeners = () => {
      try {
        const ordersRef = dbRef(rtdb, 'orders');
        const userOrdersQuery = rtdbQuery(
          ordersRef,
          orderByChild('customerId'),
          equalTo(currentUser.uid),
          limitToLast(25)
        );

        unsubUid = onValue(userOrdersQuery, (snap) => {
          if (!active) return;
          const val = snap.val() || {};
          const currentArr = Object.entries(val)
            .map(([id, data]) => {
              const sanitized = { id, ...data };
              delete sanitized.internalOperatorName;
              delete sanitized.chatAliasName;
              delete sanitized.transferredAt;
              delete sanitized.transferredFromOperatorId;
              delete sanitized.splitPaymentOperatorId;
              delete sanitized.operatorSplitAmount;
              delete sanitized.marketplaceFee;
              delete sanitized.operatorCommissionPercent;
              delete sanitized.operatorCommissionPercentMontante;
              return sanitized;
            })
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

          // Dispara notificação nativa do SO e reação em tempo real quando o Webhook aprovar o pagamento
          if (!isFirstOrdersLoadRef.current) {
            let switchedTab = null;
            currentArr.forEach((o) => {
              const prevCat = prevOrdersStatusRef.current[o.id] || null;
              const currentCat = getOrderCategory(o);

              // 1. Pedido Concluído
              if (prevCat && prevCat === 'Em Progresso' && currentCat === 'Concluído') {
                const prodName = o.productName || (Array.isArray(o.items) && o.items[0]?.name) || 'seu pedido';
                nativeNotifications.notifyOrder(
                  '✅ Pedido Concluído!',
                  `Seu pedido de ${prodName} foi finalizado com sucesso.`,
                  `order-completed-${o.id}`
                );
              }

              // 2. Pagamento Pix confirmado em tempo real via Webhook (inclusive 1º Pix pago após gerar 2º Pix)
              const isRaspadinha =
                (o.category || '').toLowerCase().includes('raspadinha') ||
                (o.productName || '').toLowerCase().includes('raspadinha') ||
                (Array.isArray(o.items) && o.items.some((i) => (i.category || '').toLowerCase().includes('raspadinha') || (i.name || '').toLowerCase().includes('raspadinha')));
              const wasAwaitingOrReplaced = prevCat === 'Aguardando Pagamento' || prevCat === 'Cancelado';
              const isNowPaid = currentCat === 'Em Progresso' || currentCat === 'Na Fila' || currentCat === 'Concluído' || o.paymentStatus === 'approved';
              if (wasAwaitingOrReplaced && isNowPaid) {
                if (isRaspadinha) {
                  navigate('/draws', { replace: true, state: { newlyPurchased: true } });
                  return;
                }
                if (currentCat === 'Em Progresso' || currentCat === 'Na Fila') {
                  switchedTab = currentCat;
                }
              }
            });
            if (switchedTab) {
              setMainTab('active');
              setActiveFilter(switchedTab);
            }
          } else {
            isFirstOrdersLoadRef.current = false;
            // Se o usuário veio de uma compra 100% paga no ato (ex: saldo da carteira) onde o pedido já nasce aprovado
            const targetOrderIds = Array.isArray(location.state?.orderIds) ? location.state.orderIds : [];
            if (targetOrderIds.length > 0 && location.state?.initialTab !== 'Aguardando Pagamento') {
              const alreadyPaidRaspadinha = currentArr.find((o) => {
                const isTarget = targetOrderIds.includes(o.id);
                const isRasp =
                  (o.category || '').toLowerCase().includes('raspadinha') ||
                  (o.productName || '').toLowerCase().includes('raspadinha') ||
                  (Array.isArray(o.items) && o.items.some((i) => (i.category || '').toLowerCase().includes('raspadinha') || (i.name || '').toLowerCase().includes('raspadinha')));
                const isPaid = o.status === 'completed' || o.paymentStatus === 'approved';
                return isTarget && isRasp && isPaid;
              });
              if (alreadyPaidRaspadinha) {
                navigate('/draws', { replace: true, state: { newlyPurchased: true } });
                return;
              }
            }
          }

          // Atualiza mapa de categorias anteriores
          const newMap = {};
          currentArr.forEach((o) => {
            newMap[o.id] = getOrderCategory(o);
          });
          prevOrdersStatusRef.current = newMap;

          setOrders(currentArr);
          setLoading(false);
          try {
            localStorage.setItem(cachedOrdersKey, JSON.stringify(currentArr));
          } catch {}
        });
      } catch (err) {
        console.warn('Erro ao conectar listener de pedidos no RTDB:', err);
        setLoading(false);
      }
    };

    const disconnectListeners = () => {
      if (unsubUid) {
        try { unsubUid(); } catch {}
        unsubUid = null;
      }
    };

    connectListeners();

    let disconnectTimer = null;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        // Tolerância de 2 min antes de desconectar o WebSocket ao alternar para o banco/WhatsApp.
        if (disconnectTimer) clearTimeout(disconnectTimer);
        disconnectTimer = setTimeout(() => {
          disconnectListeners();
        }, 120_000);
      } else if (document.visibilityState === 'visible') {
        if (disconnectTimer) {
          clearTimeout(disconnectTimer);
          disconnectTimer = null;
        }
        if (!unsubUid && active) {
          connectListeners();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    unsubscribeRef.current = disconnectListeners;

    return () => {
      active = false;
      if (disconnectTimer) clearTimeout(disconnectTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      disconnectListeners();
      unsubscribeRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.uid]);

  // 4. Carrega a lista de datas arquivadas no Cloud Storage (para Clientes e Administradores)
  useEffect(() => {
    if (mainTab !== 'completed') return;
    if (archiveDates.length > 0) return;

    let active = true;
    setLoadingArchiveDates(true);

    const loadDates = async () => {
      try {
        const todayDayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
        // Verifica cache de datas em sessionStorage (expira na virada do dia em Brasília)
        const cachedDatesRaw = sessionStorage.getItem('vendario_archive_dates');
        if (cachedDatesRaw) {
          try {
            const parsed = JSON.parse(cachedDatesRaw);
            if (
              active &&
              parsed &&
              !Array.isArray(parsed) &&
              parsed.dayKey === todayDayKey &&
              Array.isArray(parsed.dates) &&
              parsed.dates.length > 0
            ) {
              setArchiveDates(parsed.dates);
              setLoadingArchiveDates(false);
              return;
            }
          } catch {}
        }

        const token = await currentUser.getIdToken();
        const res = await fetchDashboardApi('/api/orders/archives?action=dates', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (active && Array.isArray(data.dates)) {
          setArchiveDates(data.dates);
          sessionStorage.setItem('vendario_archive_dates', JSON.stringify({ dayKey: todayDayKey, dates: data.dates }));
        }
      } catch (err) {
        console.warn('Erro ao carregar datas arquivadas:', err);
      } finally {
        if (active) setLoadingArchiveDates(false);
      }
    };

    loadDates();
    return () => { active = false; };
  }, [mainTab, currentUser, archiveDates.length]);

  // 5. Carrega o arquivo JSON consolidado de uma data específica
  const loadArchiveDateDetails = async (date) => {
    setSelectedArchiveDate(date);
    setLoadingDayArchive(true);

    const cacheKey = `vendario_archive_day_${date}_${currentUser?.uid || 'guest'}`;
    const ARCHIVE_DAY_CACHE_TTL_MS = 30 * 60 * 1000; // 30 min para arquivos de dias anteriores
    const cachedDay = localStorage.getItem(cacheKey);
    if (cachedDay) {
      try {
        const rawCached = JSON.parse(cachedDay);
        const isFreshEnvelope =
          rawCached &&
          typeof rawCached.cachedAt === 'number' &&
          Date.now() - rawCached.cachedAt < ARCHIVE_DAY_CACHE_TTL_MS &&
          rawCached.data;
        if (isFreshEnvelope) {
          const ordersList = Object.entries(rawCached.data.orders || {}).map(([id, o]) => ({ id, ...o }));
          setArchivedOrdersOfDay(ordersList);
          setLoadingDayArchive(false);
          return;
        }
      } catch {}
    }

    try {
      const token = await currentUser.getIdToken();
      const res = await fetchDashboardApi(`/api/orders/archives?date=${date}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.orders) {
        const ordersList = Object.entries(data.orders).map(([id, o]) => ({ id, ...o }));
        setArchivedOrdersOfDay(ordersList);
        localStorage.setItem(cacheKey, JSON.stringify({ cachedAt: Date.now(), data }));
      } else {
        setArchivedOrdersOfDay([]);
      }
    } catch (err) {
      console.warn('Erro ao consultar arquivo do dia:', err);
      setArchivedOrdersOfDay([]);
    } finally {
      setLoadingDayArchive(false);
    }
  };

  // Contadores
  const countInProgress = orders.filter((o) => getOrderCategory(o) === 'Em Progresso').length;
  const countAwaitingPayment = orders.filter((o) => getOrderCategory(o) === 'Aguardando Pagamento').length;
  const countInQueue = orders.filter((o) => getOrderCategory(o) === 'Na Fila').length;
  const countCompletedToday = orders.filter((o) => getOrderCategory(o) === 'Concluído').length;
  const countActiveTotal = countInProgress + countInQueue + countAwaitingPayment;

  // Sub-abas da aba de Pedidos Ativos (Em Andamento sempre em 1º lugar)
  const activeTabs = [
    { id: 'Em Progresso', label: 'Em Andamento', count: countInProgress },
    ...(countAwaitingPayment > 0 || activeFilter === 'Aguardando Pagamento'
      ? [{ id: 'Aguardando Pagamento', label: 'Pagar Pix', count: countAwaitingPayment }]
      : []),
    { id: 'Na Fila', label: 'Na Fila', count: countInQueue },
  ];

  // Filtro de pedidos ativos
  const filteredActiveOrders = orders.filter((o) => getOrderCategory(o) === activeFilter);

  // Pedidos Concluídos de Hoje (RTDB) com paginação
  const completedTodayOrders = orders.filter((o) => getOrderCategory(o) === 'Concluído');
  const COMPLETED_PAGE_SIZE = 5;
  const totalCompletedPages = Math.ceil(completedTodayOrders.length / COMPLETED_PAGE_SIZE) || 1;
  const displayedCompletedTodayOrders = completedTodayOrders.slice(
    (completedPage - 1) * COMPLETED_PAGE_SIZE,
    completedPage * COMPLETED_PAGE_SIZE
  );


  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-3 pb-2 border-b border-purple-100 dark:border-purple-900/40">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold text-slate-900 dark:text-white leading-tight">
              Gestão de Pedidos
            </h1>
            {isOwner && (
              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold bg-gradient-to-r from-purple-700 to-indigo-600 text-white px-2 py-0.5 rounded-full shadow-sm">
                <ShieldCheck className="w-3 h-3" />
                <span>Admin</span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-purple-400 truncate">
            {isOwner
              ? 'Visualize pedidos ativos e consulte o histórico'
              : 'Acompanhe aqui seus pedidos'}
          </p>
        </div>
      </div>

      {/* ─── NAVEGAÇÃO PRINCIPAL (Abas: Pedidos Ativos vs Pedidos Concluídos) ─── */}
      <div className="flex bg-slate-100 dark:bg-[#16122c] p-1 rounded-2xl border border-purple-100 dark:border-purple-900/50">
        <button
          type="button"
          onClick={() => {
            setMainTab('active');
            setCompletedPage(1);
          }}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 ${
            mainTab === 'active'
              ? 'bg-purple-600 text-white shadow-md shadow-purple-600/30'
              : 'text-slate-600 dark:text-purple-300 hover:text-slate-900'
          }`}
        >
          <Package className="w-4 h-4" />
          <span>Pedidos</span>
          {countActiveTotal > 0 && (
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
              mainTab === 'active' ? 'bg-white/20 text-white' : 'bg-purple-200 dark:bg-purple-900 text-purple-800 dark:text-purple-200'
            }`}>
              {countActiveTotal}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setMainTab('completed');
            setCompletedPage(1);
          }}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 ${
            mainTab === 'completed'
              ? 'bg-purple-600 text-white shadow-md shadow-purple-600/30'
              : 'text-slate-600 dark:text-purple-300 hover:text-slate-900'
          }`}
        >
          <CheckCircle className="w-4 h-4" />
          <span>Pedidos Concluídos</span>
          {countCompletedToday > 0 && (
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
              mainTab === 'completed' ? 'bg-white/20 text-white' : 'bg-purple-200 dark:bg-purple-900 text-purple-800 dark:text-purple-200'
            }`}>
              {countCompletedToday}
            </span>
          )}
        </button>
      </div>

      {/* ────────────────────────────────────────────────────────────────────────── */}
      {/* 1. ABA DE PEDIDOS ATIVOS (Sem o status 'Concluído'!)                      */}
      {/* ────────────────────────────────────────────────────────────────────────── */}
      {mainTab === 'active' && (
        <div className="space-y-4">
          {/* Sub-abas de filtro de pedidos ativos */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {activeTabs.map((tab) => {
              const isSelected = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition active:scale-95 flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-purple-600 text-white shadow-md shadow-purple-600/30'
                      : 'bg-white dark:bg-[#16122c] text-slate-600 dark:text-purple-300 border border-purple-100 dark:border-purple-900/50 hover:bg-purple-50 dark:hover:bg-purple-950/40'
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && tab.count > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                        isSelected
                          ? 'bg-white/20 text-white'
                          : 'bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Atalho Rápido para Atendimento Ativo */}
          {activeFilter !== 'Em Progresso' && countInProgress > 0 && (
            <button
              type="button"
              onClick={() => setActiveFilter('Em Progresso')}
              className="w-full p-2.5 bg-purple-500/10 hover:bg-purple-500/15 border border-purple-500/30 rounded-2xl flex items-center justify-between text-xs text-purple-700 dark:text-purple-300 transition text-left"
            >
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                <span>
                  Você tem <strong>{countInProgress} {countInProgress === 1 ? 'pedido em atendimento' : 'pedidos em atendimento'}</strong>.
                </span>
              </div>
              <span className="font-bold underline text-[11px] shrink-0 ml-2">Abrir chat →</span>
            </button>
          )}

          {/* Lista de Pedidos Ativos */}
          {loading ? (
            <div className="space-y-3 py-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-36 bg-purple-100/50 dark:bg-purple-950/20 rounded-2xl animate-pulse" />
              ))}
            </div>
          ) : filteredActiveOrders.length === 0 ? (
            <div className="py-12 text-center bg-white dark:bg-[#16122c] rounded-3xl border border-purple-100 dark:border-purple-900/50 p-6">
              <div className="w-16 h-16 bg-purple-50 dark:bg-purple-950/50 rounded-2xl flex items-center justify-center mx-auto mb-3 text-purple-600 dark:text-purple-400">
                <Package className="w-8 h-8" />
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Nenhum pedido em &quot;{activeFilter}&quot;
              </h3>
              <p className="text-xs text-slate-500 dark:text-purple-300/80 mt-1 max-w-xs mx-auto">
                {activeFilter === 'Em Progresso'
                  ? 'Nenhum pedido está sendo atendido no momento.'
                  : 'Nenhum pedido na fila aguardando operador no momento.'}
              </p>
              <Link
                to="/"
                className="mt-5 inline-flex items-center gap-2 py-2.5 px-5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-purple-600/30 transition active:scale-95"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>Ver Produtos da Loja</span>
              </Link>
            </div>
          ) : (
            <div className="space-y-3.5">
              {filteredActiveOrders.map((order) => {
                const categoryType = getOrderCategory(order);
                const normCategory = (order.category || '').toLowerCase();
                const isMontante = normCategory === 'montante' || Number(order.montanteAmount || 0) > 0;
                const isCombo = normCategory === 'combo';
                const isService = !isMontante && !isCombo && (normCategory === 'service' || normCategory === 'serviço' || normCategory === 'servico');
                const inProgress = categoryType === 'Em Progresso';
                const isPendingPayment = categoryType === 'Aguardando Pagamento';

                return (
                  <div
                    key={order.id}
                    className="bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl p-4 shadow-sm hover:border-purple-300 dark:hover:border-purple-700 transition space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono font-semibold text-slate-400 dark:text-purple-400">
                        ID: #{order.id?.slice(-8)}
                      </span>
                      <StatusBadge status={isPendingPayment ? 'Aguardando Pagamento' : inProgress ? 'Em Progresso' : 'Na Fila'} />
                    </div>

                    <div className="flex items-start gap-3">
                      <div className="w-14 h-14 rounded-xl bg-purple-950/20 overflow-hidden shrink-0 border border-purple-200/50 dark:border-purple-800">
                        {(() => {
                          let imgSrc = order.productImage;
                          if (!imgSrc) {
                            const cachedCat = getSyncCachedProducts()?.products || [];
                            const matched = cachedCat.find((p) => p.id === order.productId || p.name === order.productName);
                            imgSrc = matched?.imageUrl || matched?.imagePath || '';
                          }
                          return imgSrc ? (
                            <img src={imgSrc} alt={order.productName} loading="lazy" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-purple-400">
                              <Package className="w-6 h-6" />
                            </div>
                          );
                        })()}
                      </div>

                      <div className="flex-1 min-w-0">
                        <h3 className={`font-bold text-xs text-slate-900 dark:text-white truncate ${isMontante ? '' : 'capitalize'}`}>
                          {isMontante
                            ? (order.productName ? formatMontanteTitle(order.productName, order.montanteAp) : `Montante de ${order.montanteAmount}${order.montanteAp ? ` Ap de ${order.montanteAp}x` : ''}`)
                            : capitalizeProductName(order.productName)}
                        </h3>
                        <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500 dark:text-purple-400 flex-wrap">
                          {isMontante ? (
                            <>
                              <span>
                                {Number(order.apValidaAmount) > 0
                                  ? <>Mont.: <strong>{Number(order.montanteRatePercent || 0)}%</strong> · AP Vál.: <strong>{Number(order.apValidaRatePercent || 0)}%</strong></>
                                  : <>Taxa: <strong>{Number(order.montanteRatePercent || 0)}%</strong></>}
                              </span>
                              {order.contas && (
                                <span>
                                  · Contas: <strong>{order.contas}</strong>
                                </span>
                              )}
                            </>
                          ) : (
                            <span>Qtd: <strong>{order.quantity}</strong></span>
                          )}
                          <span>•</span>
                          <span>Total: <strong className="text-purple-700 dark:text-purple-300 font-extrabold">R$ {Number(order.totalPrice || order.total || 0).toFixed(2)}</strong></span>
                        </div>
                      </div>
                    </div>

                    <ComboOrderBreakdown order={order} />

                    {(isService || isMontante || isCombo) && order.customLink && (
                      <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-2.5 flex items-center gap-2">
                        <Link2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <span className="text-[10px] uppercase font-bold text-amber-700 dark:text-amber-300 block">
                            Link de destino:
                          </span>
                          <span className="text-xs font-mono text-slate-800 dark:text-white truncate block">
                            {order.customLink}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Ação Em Atendimento (Operador aceitou o pedido OU Raspadinha Automática) */}
                    {inProgress && (
                      <div className="pt-2 border-t border-purple-50 dark:border-purple-900/30 space-y-2.5">
                        {((order.category || '').toLowerCase() === 'raspadinha' || order.items?.some((i) => (i.category || '').toLowerCase() === 'raspadinha')) ? (
                          <div className="space-y-2">
                            <div className="bg-amber-400/15 border border-amber-400/30 rounded-xl p-2.5 flex items-center justify-between text-xs text-amber-800 dark:text-amber-200">
                              <div className="flex items-center gap-2">
                                <Ticket className="w-4 h-4 text-amber-500 shrink-0" />
                                <div>
                                  <span className="font-bold block">
                                    Prêmios Liberados
                                  </span>
                                  <span className="text-[11px] text-amber-700 dark:text-amber-300">
                                    Seus bilhetes foram gerados e estão prontos para raspar.
                                  </span>
                                </div>
                              </div>
                              <span className="text-[10px] font-extrabold bg-amber-400/20 text-amber-700 dark:text-amber-300 px-2 py-0.5 rounded-full shrink-0">
                                Disponível
                              </span>
                            </div>

                            <Link
                              to="/draws"
                              className="w-full py-2.5 px-3 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black rounded-xl text-xs flex items-center justify-center gap-2 shadow-md transition active:scale-95"
                            >
                              <Ticket className="w-4 h-4" />
                              <span>Abrir Meus Prêmios</span>
                            </Link>
                          </div>
                        ) : (
                          <>
                            <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-2.5 flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-300">
                              <div className="flex items-center gap-2">
                                <UserCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                                <div>
                                  <span className="font-bold block">
                                    Atendido por: {order.assignedOperatorName ? getFirstName(order.assignedOperatorName) : 'Operador'}
                                  </span>
                                  <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                                    Pagamento confirmado • Pedido em preparação
                                  </span>
                                </div>
                              </div>
                              <span className="text-[10px] font-extrabold bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-full shrink-0">
                                Em Atendimento
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => setActiveChatOrder(order)}
                              className="w-full py-2.5 px-3 bg-gradient-to-r from-purple-700 to-indigo-600 hover:from-purple-800 hover:to-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-purple-600/30 transition active:scale-95"
                            >
                              <MessageSquare className="w-4 h-4" />
                              <span>
                                {order.assignedOperatorName
                                  ? `Falar com ${getFirstName(order.assignedOperatorName)}`
                                  : 'Abrir Chat do Pedido'}
                              </span>
                            </button>
                          </>
                        )}
                      </div>
                    )}

                    {/* Ação Aguardando Pagamento (Mercado Pago Pix / Split Payment) */}
                    {categoryType === 'Aguardando Pagamento' && (
                      <div className="pt-2 border-t border-purple-50 dark:border-purple-900/30 space-y-2.5">
                        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 flex items-center justify-between text-xs text-amber-800 dark:text-amber-200">
                          <div className="flex items-center gap-2">
                            <Clock className="w-4 h-4 text-amber-500 shrink-0 animate-pulse" />
                            <div>
                              <span className="font-bold block">Aguardando Pagamento Pix</span>
                              <span className="text-[11px] text-amber-700 dark:text-amber-300">
                                {order.assignedOperatorName
                                  ? `Operador: ${getFirstName(order.assignedOperatorName)}`
                                  : 'Pagamento processado com segurança via Mercado Pago.'}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <PixCountdownTimer order={order} onExpire={() => setNow(Date.now())} />
                            <span className="text-[10px] font-extrabold bg-amber-500/20 text-amber-800 dark:text-amber-200 px-2 py-0.5 rounded-full">
                              Pendente
                            </span>
                          </div>
                        </div>

                        {order.qrCode && (
                          <div className="bg-purple-50/80 dark:bg-purple-950/40 border border-purple-200/80 dark:border-purple-800/60 rounded-xl p-3 space-y-2.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-slate-800 dark:text-purple-100 flex items-center gap-1.5">
                                <QrCode className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                                Pague com Pix (Mercado Pago)
                              </span>
                              <span className="text-[10px] font-extrabold uppercase tracking-wider text-purple-700 dark:text-purple-300 bg-purple-100 dark:bg-purple-900/60 px-2 py-0.5 rounded-md">
                                QR Code Oficial
                              </span>
                            </div>

                            <div className="flex flex-col sm:flex-row items-center gap-3 p-2.5 bg-white dark:bg-[#120e24] border border-purple-200/60 dark:border-purple-900/60 rounded-xl shadow-sm">
                              <div className="p-2 bg-white rounded-lg shadow-sm shrink-0 border border-purple-100 flex items-center justify-center">
                                <QRCodeSVG value={order.qrCode} size={105} level="M" />
                              </div>

                              <div className="flex-1 min-w-0 w-full space-y-2">
                                <span className="text-[11px] font-bold text-slate-600 dark:text-purple-300 block">
                                  Pix Copia e Cola:
                                </span>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs text-slate-800 dark:text-purple-100 select-all truncate flex-1 font-semibold pl-1 bg-slate-50 dark:bg-purple-950/40 py-1.5 px-2 rounded-lg border border-slate-200 dark:border-purple-900/40">
                                    {order.qrCode}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => copyPixKey(order.qrCode, order.id)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 shrink-0 active:scale-95 shadow-sm ${
                                      copiedPixOrderId === order.id
                                        ? 'bg-emerald-600 text-white shadow-emerald-600/30'
                                        : 'bg-purple-600 hover:bg-purple-700 text-white shadow-purple-600/20'
                                    }`}
                                  >
                                    {copiedPixOrderId === order.id ? (
                                      <>
                                        <Check className="w-3.5 h-3.5" />
                                        <span>Copiado!</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3.5 h-3.5" />
                                        <span>Copiar</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                                <span className="text-[10px] text-slate-500 dark:text-purple-400 block">
                                  Abra o app do seu banco e cole o código acima ou escaneie o QR Code.
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-purple-300/80 px-0.5 pt-0.5">
                              <span>
                                Valor:{' '}
                                <strong className="text-slate-900 dark:text-white font-bold">
                                  R$ {Number(order.pixAmount || order.totalPrice || order.total || 0).toFixed(2)}
                                </strong>
                              </span>
                              <span className="text-purple-600 dark:text-purple-400 font-medium">
                                Confirmação automática em segundos
                              </span>
                            </div>

                            <button
                              type="button"
                              disabled={verifyingOrderId === order.id}
                              onClick={() => handleVerifyPix(order)}
                              className="w-full mt-2 py-2 px-3 bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition active:scale-95 shadow-sm shadow-purple-600/30"
                            >
                              {verifyingOrderId === order.id ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>Verificando pagamento...</span>
                                </>
                              ) : (
                                <>
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                  <span>Já paguei / Verificar agora</span>
                                </>
                              )}
                            </button>

                            {Boolean(
                              typeof window !== 'undefined' &&
                              (window.location.hostname === 'localhost' ||
                               window.location.hostname === '127.0.0.1' ||
                               window.location.hostname.startsWith('192.168.') ||
                               window.location.hostname.startsWith('10.') ||
                               process.env.NODE_ENV === 'development' ||
                               Boolean(order.isTestMode) ||
                               String(order.paymentId || '').startsWith('sim_'))
                            ) && (
                              <button
                                type="button"
                                disabled={verifyingOrderId === order.id}
                                onClick={() => handleSimulatePix(order)}
                                className="w-full mt-2 py-2 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition active:scale-95 shadow-sm shadow-emerald-600/30"
                              >
                                {verifyingOrderId === order.id ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Simulando aprovação...</span>
                                  </>
                                ) : (
                                  <>
                                    <Zap className="w-3.5 h-3.5 text-yellow-300 fill-yellow-300" />
                                    <span>Simular Pagamento Pix (Ambiente Local)</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        )}

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setActiveChatOrder(order)}
                            className="flex-1 py-2 px-3 bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 dark:hover:bg-purple-900/50 text-purple-700 dark:text-purple-300 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border border-purple-200 dark:border-purple-800 transition active:scale-95"
                          >
                            <MessageSquare className="w-4 h-4" />
                            <span>Chat do Pedido</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCancelError('');
                              setOrderToCancel(order);
                            }}
                            className="py-2 px-3 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 rounded-xl text-xs font-bold border border-red-500/20 transition active:scale-95"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Ação Na Fila (Aguardando Operador com Tempo Estimado) */}
                    {!inProgress && categoryType !== 'Aguardando Pagamento' && (() => {
                      const createdAtMs = order.createdAt ? new Date(order.createdAt).getTime() : 0;
                      const elapsedMinutes = createdAtMs > 0 ? Math.max(0, Math.floor((now - createdAtMs) / 60000)) : 0;
                      const waitEstimate = elapsedMinutes === 0 ? '~1 a 2 min' : elapsedMinutes >= 3 ? 'Em instantes' : '~1 a 3 min';

                      return (
                        <div className="pt-2 border-t border-purple-50 dark:border-purple-900/30 space-y-2">
                          <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-2.5 flex items-center justify-between text-xs text-blue-700 dark:text-blue-300">
                            <div className="flex items-center gap-2">
                              <Clock className="w-4 h-4 text-blue-500 shrink-0" />
                              <span className="font-bold">Aguardando atendimento ({waitEstimate})</span>
                            </div>
                            <span className="inline-flex items-center gap-1 text-[10px] font-extrabold bg-blue-500/20 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded-full shrink-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-ping" />
                              Na Fila
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveChatOrder(order)}
                              className="w-full py-2 px-3 bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 dark:hover:bg-purple-900/50 text-purple-700 dark:text-purple-300 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border border-purple-200 dark:border-purple-800 transition active:scale-95"
                            >
                              <MessageSquare className="w-4 h-4" />
                              <span>Chat do Pedido</span>
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ────────────────────────────────────────────────────────────────────────── */}
      {/* 2. ABA DE PEDIDOS CONCLUÍDOS (Histórico Consolidado)                       */}
      {/* ────────────────────────────────────────────────────────────────────────── */}
      {mainTab === 'completed' && (
        <div className="space-y-6">
          {/* Seção 1: Concluídos Hoje */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-purple-200 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-purple-600" />
                <span>Concluídos Hoje ({completedTodayOrders.length})</span>
              </h3>
            </div>

            {loading ? (
              <div className="space-y-3 py-2">
                {[1, 2].map((i) => (
                  <div key={i} className="h-28 bg-purple-100/50 dark:bg-purple-950/20 rounded-2xl animate-pulse" />
                ))}
              </div>
            ) : completedTodayOrders.length === 0 ? (
              <div className="py-6 text-center bg-white dark:bg-[#16122c] rounded-2xl border border-purple-100 dark:border-purple-900/50 p-4">
                <p className="text-xs text-slate-500 dark:text-purple-400">
                  Nenhum pedido concluído hoje. Seus pedidos finalizados no dia aparecerão aqui.
                </p>
              </div>
            ) : (
              <>
                {displayedCompletedTodayOrders.map((order) => {
                  const isMontante = (order.category || '').toLowerCase() === 'montante' || Number(order.montanteAmount || 0) > 0;
                  return (
                  <div
                    key={order.id}
                    className="bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl p-4 shadow-sm space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono font-semibold text-slate-400">ID: #{order.id?.slice(-8)}</span>
                      <StatusBadge status="Concluído" />
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h4 className={`font-bold text-xs text-slate-900 dark:text-white ${isMontante ? '' : 'capitalize'}`}>
                          {isMontante
                            ? (order.productName ? formatMontanteTitle(order.productName, order.montanteAp) : `Montante de ${order.montanteAmount}${order.montanteAp ? ` Ap de ${order.montanteAp}x` : ''}`)
                            : capitalizeProductName(order.productName)}
                        </h4>
                        <p className="text-[11px] text-slate-500 dark:text-purple-400 mt-0.5">
                          {isMontante
                            ? (Number(order.apValidaAmount) > 0
                                ? `Mont.: ${Number(order.montanteRatePercent || 0)}% · AP Vál.: ${Number(order.apValidaRatePercent || 0)}%${order.contas ? ` · ${order.contas} ${order.contas === 1 ? 'conta' : 'contas'}` : ''}`
                                : `Taxa: ${Number(order.montanteRatePercent || 0)}%${order.contas ? ` · ${order.contas} ${order.contas === 1 ? 'conta' : 'contas'}` : ''}`)
                            : `Qtd: ${order.quantity}`} • Total: <strong className="text-purple-700 dark:text-purple-300">R$ {Number(order.totalPrice || order.total || 0).toFixed(2)}</strong>
                        </p>
                      </div>
                      {order.completedAt && (
                        <span className="text-[10px] font-mono text-slate-400">
                          {new Date(order.completedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                    <div className="pt-2 border-t border-purple-50 dark:border-purple-900/30 flex items-center justify-between text-xs text-slate-500 dark:text-purple-400">
                      <span>Concluído por: <strong>{order.assignedOperatorName || 'Operador'}</strong></span>
                      <button
                        type="button"
                        onClick={() => setActiveChatOrder(order)}
                        className="font-bold text-purple-600 dark:text-purple-400 underline text-[11px] flex items-center gap-1"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Ver Chat</span>
                      </button>
                    </div>

                    {/* Bloco de Avaliação com 5 Estrelas & Liberação de Cashback */}
                    {order.rated || order.feedback ? (
                      <div className="pt-2 border-t border-purple-50 dark:border-purple-900/30 flex items-center justify-between text-xs bg-amber-500/5 dark:bg-amber-500/10 p-2.5 rounded-xl border border-amber-500/20">
                        <div className="flex items-center gap-1.5">
                          <div className="flex items-center text-amber-400">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star
                                key={s}
                                className={`w-3.5 h-3.5 ${
                                  s <= Number(order.feedback?.rating || 5)
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-slate-300 dark:text-purple-900/40'
                                }`}
                              />
                            ))}
                          </div>
                          <span className="font-bold text-amber-800 dark:text-amber-200 text-[11px]">
                            {order.feedback?.rating || 5}/5
                          </span>
                        </div>
                        {order.cashbackCredited && (
                          <span className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 bg-emerald-500/15 px-2 py-0.5 rounded-md">
                            <Gift className="w-3 h-3" />
                            +R$ {Number(order.cashbackAmount || 0).toFixed(2)} cashback
                          </span>
                        )}
                      </div>
                    ) : (!order.rated && !order.feedback) ? (
                      <div className="pt-2 border-t border-purple-50 dark:border-purple-900/30">
                        <button
                          type="button"
                          onClick={() => setFeedbackOrder(order)}
                          className="w-full py-2.5 px-3.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-sm shadow-amber-500/15 transition active:scale-95"
                        >
                          <Star className="w-4 h-4 fill-amber-200 text-amber-200" />
                          <span>Avaliar Atendimento</span>
                        </button>
                      </div>
                    ) : null}

                    {((order.category || '').toLowerCase() === 'raspadinha' || order.items?.some((i) => (i.category || '').toLowerCase() === 'raspadinha')) && (
                      <div className="pt-2 border-t border-purple-50 dark:border-purple-900/30">
                        <Link
                          to="/draws"
                          className="w-full py-2.5 px-3 bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition active:scale-95"
                        >
                          <Ticket className="w-4 h-4" />
                          <span>Abrir Meus Prêmios</span>
                        </Link>
                      </div>
                    )}
                  </div>
                  );
                })}

                {/* Paginação de Concluídos Hoje */}
                {totalCompletedPages > 1 && (
                  <div className="flex items-center justify-between p-3 bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl shadow-sm text-xs">
                    <button
                      type="button"
                      onClick={() => setCompletedPage((p) => Math.max(1, p - 1))}
                      disabled={completedPage === 1}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50/50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 font-bold transition disabled:opacity-40"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>Anterior</span>
                    </button>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-purple-300">
                      Página <strong>{completedPage}</strong> de <strong>{totalCompletedPages}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setCompletedPage((p) => Math.min(totalCompletedPages, p + 1))}
                      disabled={completedPage === totalCompletedPages}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50/50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 font-bold transition disabled:opacity-40"
                    >
                      <span>Próxima</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Seção 2: Atendimentos de Dias Anteriores */}
          <div className="pt-3 border-t border-purple-100 dark:border-purple-900/40 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-purple-600" />
                  <span>Atendimentos Anteriores</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-purple-400 mt-0.5">
                  Consulte pedidos e atendimentos finalizados em datas anteriores
                </p>
              </div>
              {archiveDates.length > 0 && (
                <span className="text-[10px] text-slate-400 font-medium">
                  {archiveDates.length} {archiveDates.length === 1 ? 'data' : 'datas'}
                </span>
              )}
            </div>

            {loadingArchiveDates ? (
              <div className="py-6 flex flex-col items-center justify-center text-xs text-purple-600 gap-2">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Buscando histórico anterior...</span>
              </div>
            ) : archiveDates.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400 dark:text-purple-400 bg-purple-50/30 dark:bg-purple-950/20 rounded-2xl border border-purple-100/60 dark:border-purple-900/40 p-4">
                Nenhum histórico anterior registrado ainda.
              </div>
            ) : (
              <div className="space-y-3">
                {/* Seletor Profissional e Elegante de Data */}
                {!selectedArchiveDate ? (
                  <button
                    type="button"
                    onClick={() => setDatePickerOpen(true)}
                    className="w-full p-3.5 bg-white dark:bg-[#16122c] hover:bg-purple-50/50 dark:hover:bg-purple-950/30 border border-purple-200/80 dark:border-purple-900/60 rounded-2xl flex items-center justify-between text-left transition shadow-xs group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-300 flex items-center justify-center shrink-0 border border-purple-100 dark:border-purple-900/40 group-hover:scale-105 transition">
                        <Calendar className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-slate-900 dark:text-white block">
                          Filtrar Atendimentos Anteriores
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-purple-300/80 block truncate">
                          Toque para escolher uma data do histórico
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                        {archiveDates.length} {archiveDates.length === 1 ? 'data' : 'datas'}
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-400 group-hover:translate-x-0.5 transition" />
                    </div>
                  </button>
                ) : (
                  <div className="p-3.5 bg-gradient-to-r from-purple-500/10 via-purple-600/10 to-indigo-500/10 border border-purple-300/70 dark:border-purple-800/80 rounded-2xl shadow-xs space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-purple-600/30">
                          <Calendar className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300 block">
                            Data Selecionada
                          </span>
                          <h4 className="text-xs font-black text-slate-900 dark:text-white truncate">
                            {formatArchiveDateFull(selectedArchiveDate)}
                          </h4>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedArchiveDate(null);
                          setArchivedOrdersOfDay([]);
                        }}
                        className="w-7 h-7 rounded-full bg-slate-200/60 dark:bg-purple-900/40 text-slate-600 dark:text-purple-300 hover:text-red-500 flex items-center justify-center transition active:scale-90 shrink-0"
                        title="Limpar filtro"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between pt-1 border-t border-purple-200/50 dark:border-purple-900/40 text-[11px]">
                      <span className="text-slate-500 dark:text-purple-300/80">
                        {archivedOrdersOfDay.length} {archivedOrdersOfDay.length === 1 ? 'pedido encontrado' : 'pedidos encontrados'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setDatePickerOpen(true)}
                        className="text-xs font-bold text-purple-600 dark:text-purple-400 hover:underline"
                      >
                        Trocar data
                      </button>
                    </div>
                  </div>
                )}

                {/* Pedidos da data selecionada */}
                {selectedArchiveDate ? (
                  <div className="space-y-2.5 pt-1">
                    {loadingDayArchive ? (
                      <div className="py-6 text-center text-xs text-purple-600 flex flex-col items-center justify-center gap-2">
                        <Loader2 className="w-5 h-5 animate-spin" />
                        <span>Carregando pedidos de {formatArchiveDateFriendly(selectedArchiveDate)}...</span>
                      </div>
                    ) : archivedOrdersOfDay.length === 0 ? (
                      <div className="py-6 text-center bg-white dark:bg-[#16122c] rounded-2xl border border-purple-100 dark:border-purple-900/50 p-4 text-xs text-slate-400">
                        Nenhum pedido encontrado nesta data.
                      </div>
                    ) : (
                      archivedOrdersOfDay.map((order) => {
                        const hasChat = order.chatHistory && Object.keys(order.chatHistory).length > 0;
                        const msgCount = hasChat ? Object.keys(order.chatHistory).length : 0;
                        const isMontante = (order.category || '').toLowerCase() === 'montante' || Number(order.montanteAmount || 0) > 0;

                        return (
                          <div
                            key={order.id}
                            className="bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl p-3.5 shadow-sm space-y-2 hover:border-purple-400 transition"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono text-xs font-semibold text-slate-400">
                                ID: #{order.id?.slice(-8) || order.id}
                              </span>
                              {(() => {
                                const st = String(order.status || '').trim().toLowerCase();
                                const ps = String(order.paymentStatus || '').trim().toLowerCase();
                                const isRefunded = ps === 'refunded';
                                const isRefundPending = ps === 'refund_pending';
                                const isCancelled = st === 'cancelled' || st === 'cancelado' || ps === 'cancelled';
                                return (
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                      isCancelled || isRefunded
                                        ? 'bg-red-500/10 text-red-600 dark:text-red-400'
                                        : 'bg-green-500/10 text-green-700 dark:text-green-400'
                                    }`}
                                  >
                                    {isRefundPending ? 'Estorno pendente' : isRefunded ? 'Estornado' : isCancelled ? 'Cancelado' : 'Concluído'}
                                  </span>
                                );
                              })()}
                            </div>

                            <div className="flex items-start justify-between gap-3 text-xs">
                              <div>
                                <h5 className={`font-bold text-slate-900 dark:text-white ${isMontante ? '' : 'capitalize'}`}>
                                  {isMontante
                                    ? (order.productName ? formatMontanteTitle(order.productName, order.montanteAp) : `Montante de ${order.montanteAmount}${order.montanteAp ? ` Ap de ${order.montanteAp}x` : ''}`)
                                    : capitalizeProductName(order.productName || 'Serviço')}
                                </h5>
                                <p className="text-[11px] text-slate-500 dark:text-purple-400 mt-0.5">
                                  Cliente: <strong>{order.customerName || order.customerEmail || 'Cliente'}</strong>
                                </p>
                              </div>
                              <div className="text-right">
                                <span className="font-extrabold text-purple-700 dark:text-purple-300 block">
                                  R$ {Number(order.totalPrice || order.total || 0).toFixed(2)}
                                </span>
                                <span className="text-[10px] text-slate-400 block">
                                  {isMontante
                                    ? (Number(order.apValidaAmount) > 0
                                        ? `Mont.: ${Number(order.montanteRatePercent || 0)}% · AP Vál.: ${Number(order.apValidaRatePercent || 0)}%${order.contas ? ` · ${order.contas} ${order.contas === 1 ? 'conta' : 'contas'}` : ''}`
                                        : `Taxa: ${Number(order.montanteRatePercent || 0)}%${order.contas ? ` · ${order.contas} ${order.contas === 1 ? 'conta' : 'contas'}` : ''}`)
                                    : `Qtd: ${order.quantity || 1}`}
                                </span>
                              </div>
                            </div>

                            <div className="pt-2 border-t border-purple-50 dark:border-purple-900/30 flex items-center justify-between text-xs">
                              <span className="text-[11px] text-slate-500 dark:text-purple-400">
                                Atendido por: <strong>{order.assignedOperatorName || 'Operador'}</strong>
                              </span>

                              <button
                                type="button"
                                onClick={() => setSelectedArchivedModalOrder(order)}
                                className="py-1.5 px-3 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold text-[11px] flex items-center gap-1.5 shadow-sm transition active:scale-95"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Ver Conversa {msgCount > 0 ? `(${msgCount})` : ''}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                ) : (
                  <div className="py-4 text-center text-xs text-slate-400 dark:text-purple-400/80 bg-purple-50/20 dark:bg-purple-950/10 rounded-2xl border border-purple-100/50 dark:border-purple-900/30">
                    Selecione uma data acima para visualizar o histórico de atendimentos.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Cancelamento de Pedido */}
      {orderToCancel && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
            <div className="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Cancelar Pedido?
              </h3>
              <p className="text-xs text-slate-500 dark:text-purple-300">
                Tem certeza que deseja cancelar este pedido? Se você realizou o pagamento com saldo, o valor será estornado para sua conta.
              </p>
            </div>

            <div className="bg-slate-50 dark:bg-purple-950/30 rounded-2xl p-3 border border-purple-100 dark:border-purple-900/40 text-xs space-y-1">
              <div className="flex justify-between text-slate-700 dark:text-purple-200">
                <span className="font-medium">Item:</span>
                <span className="font-bold truncate max-w-[180px]">
                  {((orderToCancel?.category || '').toLowerCase() === 'montante' || Number(orderToCancel?.montanteAmount || 0) > 0)
                    ? formatMontanteTitle(orderToCancel.productName || orderToCancel.montanteAmount, orderToCancel.montanteAp)
                    : capitalizeProductName(orderToCancel.productName || 'Pedido')}
                </span>
              </div>
              <div className="flex justify-between text-slate-700 dark:text-purple-200">
                <span className="font-medium">Valor:</span>
                <span className="font-bold text-purple-700 dark:text-purple-300">R$ {Number(orderToCancel.totalPrice || orderToCancel.total || 0).toFixed(2)}</span>
              </div>
            </div>

            {cancelError && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-2.5 text-red-600 dark:text-red-400 text-xs font-medium flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{cancelError}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                disabled={cancellingOrder}
                onClick={() => {
                  setCancelError('');
                  setOrderToCancel(null);
                }}
                className="w-full py-2.5 px-3 rounded-xl border border-slate-200 dark:border-purple-800 text-slate-700 dark:text-purple-200 text-xs font-bold hover:bg-slate-50 dark:hover:bg-purple-950/40 transition disabled:opacity-50"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={cancellingOrder}
                onClick={async () => {
                  setCancellingOrder(true);
                  setCancelError('');
                  try {
                    await deleteOrderTotally(orderToCancel.id, orderToCancel);
                    if (Number(orderToCancel?.paidWithWallet || 0) > 0 && typeof refreshWallet === 'function') {
                      void refreshWallet();
                    }
                    setOrderToCancel(null);
                  } catch (err) {
                    if (err?.alreadyApproved) {
                      setOrderToCancel(null);
                      setActiveFilter('Em Progresso');
                    } else {
                      setCancelError(err?.message || 'Não foi possível cancelar o pedido.');
                    }
                  } finally {
                    setCancellingOrder(false);
                  }
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition active:scale-95 disabled:opacity-50"
              >
                {cancellingOrder ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Cancelando...</span>
                  </>
                ) : (
                  <span>Sim, Cancelar</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Chat ao Vivo (Para pedidos ativos do RTDB) */}
      <ChatModal
        order={activeChatOrder}
        isOpen={Boolean(activeChatOrder)}
        onClose={() => setActiveChatOrder(null)}
      />

      {/* Modal de Avaliação 5 Estrelas */}
      <FeedbackModal
        order={feedbackOrder}
        isOpen={Boolean(feedbackOrder)}
        onClose={() => setFeedbackOrder(null)}
        onSuccess={({ orderId, rating }) => {
          // Atualiza o pedido localmente para reflexo instantâneo
          setOrders((prev) =>
            prev.map((o) =>
              o.id === orderId
                ? {
                    ...o,
                    rated: true,
                    feedback: { rating, ratedAt: new Date().toISOString() },
                  }
                : o
            )
          );
        }}
      />

      {/* Modal Profissional de Escolha de Data do Histórico com Calendário Mensal */}
      <ArchiveCalendarModal
        isOpen={datePickerOpen}
        onClose={() => setDatePickerOpen(false)}
        archiveDates={archiveDates}
        selectedDate={selectedArchiveDate}
        onSelectDate={(dStr) => loadArchiveDateDetails(dStr)}
      />

      {/* Modal de Pedido e Conversa Arquivada */}
      <ArchivedOrderModal
        order={selectedArchivedModalOrder}
        isOpen={Boolean(selectedArchivedModalOrder)}
        onClose={() => setSelectedArchivedModalOrder(null)}
      />
    </div>
  );
}
