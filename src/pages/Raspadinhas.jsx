import React, { useState, useEffect, useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { 
  Ticket, 
  Trophy, 
  ChevronLeft, 
  ChevronRight, 
  ShoppingBag, 
  Layers,
  MessageSquare,
  CheckCircle2,
  Wallet
} from 'lucide-react';
import ScratchcardTicketView from '../components/ScratchcardTicketView';
import { 
  subscribeUserScratchcards, 
  getCachedScratchcards, 
  revealScratchcardsApi,
  retryWalletScratchcardIssuance,
  isWinningScratchcard,
  mergeRevealedToCache,
  redeemScratchcardPrizeApi
} from '../services/scratchcardService';
import { useCatalogProducts } from '../services/catalogCache';

const HISTORY_PAGE_SIZE = 6;
const PENDING_SELECTOR_PAGE_SIZE = 6;

function mergeTicketResults(tickets, results) {
  const updated = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  for (const ticket of results) updated.set(ticket.id, ticket);
  return Array.from(updated.values()).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
}

export default function Raspadinhas() {
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const justBoughtWithWallet = state?.walletScratchcardPurchase === true;
  const { data: catalogProducts = [] } = useCatalogProducts();

  const prizesByProductId = useMemo(() => {
    const map = new Map();
    for (const p of catalogProducts) {
      if (p?.id && Array.isArray(p.prizes)) {
        map.set(p.id, p.prizes);
      }
    }
    return map;
  }, [catalogProducts]);

  const [activeTab, setActiveTab] = useState('pending'); // 'pending' | 'history'
  const [historyFilter, setHistoryFilter] = useState('won'); // 'won' | 'loss'
  const [historyPage, setHistoryPage] = useState(1);
  const [pendingSelectorPage, setPendingSelectorPage] = useState(0);

  const [tickets, setTickets] = useState(() => getCachedScratchcards(currentUser?.uid));
  const [activeTicketId, setActiveTicketId] = useState(null);
  const [revealingIds, setRevealingIds] = useState({});
  const [bulkRevealing, setBulkRevealing] = useState(false);
  const [bulkSummaryModal, setBulkSummaryModal] = useState(null);
  const [revealError, setRevealError] = useState('');
  const [issuanceAttempt, setIssuanceAttempt] = useState(0);
  const [issuanceStatus, setIssuanceStatus] = useState(justBoughtWithWallet ? 'checking' : 'idle');

  // Estados dos Modais de Resgate de Prêmios
  const [redeemModalTicket, setRedeemModalTicket] = useState(null);
  const [customLinkInput, setCustomLinkInput] = useState('');
  const [pixKeyInput, setPixKeyInput] = useState('');
  const [pixKeyType, setPixKeyType] = useState('cpf'); // 'cpf' | 'phone' | 'email' | 'random'
  const [redeeming, setRedeeming] = useState(false);
  const [redeemError, setRedeemError] = useState('');
  const [redeemSuccess, setRedeemSuccess] = useState(null);

  // Escuta os bilhetes em tempo real do RTDB com cache persistente
  useEffect(() => {
    if (!currentUser?.uid) return;
    const unsub = subscribeUserScratchcards(currentUser.uid, ({ tickets: list }) => {
      setTickets(list);
    });
    return () => unsub();
  }, [currentUser?.uid]);

  useEffect(() => {
    if (!currentUser) return;
    const controller = new AbortController();
    const announce = justBoughtWithWallet || issuanceAttempt > 0;
    setIssuanceStatus(announce ? 'checking' : 'idle');

    (async () => {
      try {
        const token = await currentUser.getIdToken();
        if (controller.signal.aborted) return;
        const result = await retryWalletScratchcardIssuance(token, controller.signal);
        if (!controller.signal.aborted) setIssuanceStatus(result.pending ? 'pending' : 'idle');
      } catch {
        if (!controller.signal.aborted && announce) setIssuanceStatus('error');
      }
    })();

    return () => controller.abort();
  }, [currentUser, justBoughtWithWallet, issuanceAttempt]);

  const pendingTickets = useMemo(() => {
    return tickets.filter((t) => t.status === 'pending');
  }, [tickets]);

  const revealedTickets = useMemo(() => {
    return tickets.filter((t) => t.status === 'revealed');
  }, [tickets]);

  const wonTickets = useMemo(() => {
    return revealedTickets.filter(isWinningScratchcard);
  }, [revealedTickets]);

  const lossTickets = useMemo(() => {
    return revealedTickets.filter((ticket) => !isWinningScratchcard(ticket));
  }, [revealedTickets]);

  const displayedHistoryTickets = historyFilter === 'won' ? wonTickets : lossTickets;

  // Total de páginas e itens da página atual do Histórico
  const totalHistoryPages = Math.max(1, Math.ceil(displayedHistoryTickets.length / HISTORY_PAGE_SIZE));
  const paginatedHistoryTickets = useMemo(() => {
    const start = (historyPage - 1) * HISTORY_PAGE_SIZE;
    return displayedHistoryTickets.slice(start, start + HISTORY_PAGE_SIZE);
  }, [displayedHistoryTickets, historyPage]);

  // Reseta página quando muda de filtro (Ganhadas vs Sem prêmio)
  const handleSelectHistoryFilter = (filter) => {
    setHistoryFilter(filter);
    setHistoryPage(1);
  };

  // Garante que o activeTicketId sempre inicialize apontando para um bilhete válido
  useEffect(() => {
    if (!activeTicketId && pendingTickets.length > 0) {
      setActiveTicketId(pendingTickets[0].id);
    }
  }, [pendingTickets, activeTicketId]);

  // Bilhete em foco: se o bilhete foi recém revelado, MANTÉM ele em tela para o cliente ver o prêmio!
  const activeTicket = useMemo(() => {
    if (activeTicketId) {
      const found = tickets.find((t) => t.id === activeTicketId);
      if (found) return found;
    }
    return pendingTickets[0] || null;
  }, [tickets, activeTicketId, pendingTickets]);

  const activePendingIndex = useMemo(() => {
    if (!activeTicket) return -1;
    return pendingTickets.findIndex((t) => t.id === activeTicket.id);
  }, [pendingTickets, activeTicket]);

  // Avança para o próximo bilhete pendente sob demanda do usuário
  const handleNextPendingTicket = () => {
    const remaining = pendingTickets.filter((t) => t.id !== activeTicket?.id);
    if (remaining.length > 0) {
      setActiveTicketId(remaining[0].id);
    } else if (pendingTickets.length > 0) {
      setActiveTicketId(pendingTickets[0].id);
    }
  };

  // Revela um único bilhete com atualização otimista de cache e preservação do foco
  const handleRevealTicket = async (ticketId) => {
    if (!currentUser || revealingIds[ticketId]) return false;
    setRevealError('');
    setRevealingIds((prev) => ({ ...prev, [ticketId]: true }));
    setActiveTicketId(ticketId);

    try {
      const idToken = await currentUser.getIdToken();
      const res = await revealScratchcardsApi([ticketId], idToken);
      const serverTickets = Array.isArray(res?.tickets) ? res.tickets : [];
      const ticketsToMerge = serverTickets.filter((ticket) => ticket.id === ticketId && ticket.status === 'revealed');
      if (ticketsToMerge.length === 0) throw new Error('A raspadinha ainda não foi aberta. Tente novamente.');
      mergeRevealedToCache(currentUser.uid, ticketsToMerge);
      setTickets((prev) => mergeTicketResults(prev, ticketsToMerge));
      return true;
    } catch (err) {
      console.warn('Erro ao confirmar revelação da raspadinha:', err);
      setRevealError(err?.message || 'Não foi possível revelar esta raspadinha no momento.');
      return false;
    } finally {
      setRevealingIds((prev) => {
        const next = { ...prev };
        delete next[ticketId];
        return next;
      });
    }
  };

  // Revela todos os bilhetes pendentes de uma vez com atualização otimista
  const handleRevealAll = async () => {
    if (!currentUser || pendingTickets.length === 0 || bulkRevealing) return;
    setRevealError('');
    setBulkRevealing(true);

    const ids = pendingTickets.map((t) => t.id);

    try {
      const idToken = await currentUser.getIdToken();
      const serverTickets = [];
      let walletCredited = 0;
      for (let offset = 0; offset < ids.length; offset += 50) {
        const batch = ids.slice(offset, offset + 50);
        const res = await revealScratchcardsApi(batch, idToken);
        const confirmed = (Array.isArray(res?.tickets) ? res.tickets : [])
          .filter((ticket) => batch.includes(ticket.id) && ticket.status === 'revealed');
        serverTickets.push(...confirmed);
        walletCredited += Number(res?.walletCredited || 0);
        mergeRevealedToCache(currentUser.uid, confirmed);
        setTickets((prev) => mergeTicketResults(prev, confirmed));
      }
      if (serverTickets.length === 0) throw new Error('Nenhuma raspadinha foi aberta. Tente novamente.');

      const winningTickets = serverTickets.filter(isWinningScratchcard);

      setBulkSummaryModal({
        totalOpened: serverTickets.length,
        winningCount: winningTickets.length,
        walletCredited,
        tickets: serverTickets,
      });
    } catch (err) {
      console.warn('Erro ao abrir todas as raspadinhas:', err);
      setRevealError(err?.message || 'Não foi possível abrir os bilhetes no momento.');
    } finally {
      setBulkRevealing(false);
    }
  };

  // Abre modal de resgate para um bilhete premiado
  const handleOpenRedeemModal = (ticket) => {
    setRedeemModalTicket(ticket);
    setCustomLinkInput('');
    setPixKeyInput('');
    setPixKeyType('cpf');
    setRedeemError('');
    setRedeemSuccess(null);
  };

  // Submete resgate de serviço (Conta / Montante)
  const handleSubmitServiceRedeem = async (e) => {
    e?.preventDefault();
    if (!customLinkInput.trim()) {
      setRedeemError('Informe o link.');
      return;
    }
    if (!currentUser || !redeemModalTicket) return;

    setRedeeming(true);
    setRedeemError('');

    try {
      const idToken = await currentUser.getIdToken();
      const res = await redeemScratchcardPrizeApi(
        {
          ticketId: redeemModalTicket.id,
          redemptionType: 'service',
          customLink: customLinkInput.trim(),
        },
        idToken
      );

      // Atualiza cache local
      const updatedTicket = {
        ...redeemModalTicket,
        redemptionStatus: 'in_service',
        associatedOrderId: res.orderId,
        redeemedLink: customLinkInput.trim(),
        redeemedAt: Date.now(),
      };
      mergeRevealedToCache(currentUser.uid, [updatedTicket]);

      // Atualiza estado local
      setTickets((prev) =>
        prev.map((t) => (t.id === redeemModalTicket.id ? updatedTicket : t))
      );

      setRedeemSuccess({
        type: 'service',
        orderId: res.orderId,
        message: 'Serviço enviado ao operador. O atendimento foi iniciado.',
      });
    } catch (err) {
      setRedeemError(err.message || 'Falha ao solicitar resgate.');
    } finally {
      setRedeeming(false);
    }
  };

  // Submete conversão do Pix para saldo de cashback na carteira
  const handleConvertToWallet = async () => {
    if (!currentUser || !redeemModalTicket) return;
    setRedeeming(true);
    setRedeemError('');

    try {
      const idToken = await currentUser.getIdToken();
      const res = await redeemScratchcardPrizeApi(
        {
          ticketId: redeemModalTicket.id,
          redemptionType: 'convert_to_wallet',
        },
        idToken
      );

      const updatedTicket = {
        ...redeemModalTicket,
        redemptionStatus: 'credited',
        redeemedAt: Date.now(),
      };
      mergeRevealedToCache(currentUser.uid, [updatedTicket]);

      setTickets((prev) =>
        prev.map((t) => (t.id === redeemModalTicket.id ? updatedTicket : t))
      );

      setRedeemSuccess({
        type: 'wallet',
        message: res.message || 'Prêmio creditado com sucesso no seu saldo de cashback!',
      });
    } catch (err) {
      setRedeemError(err.message || 'Falha ao converter em saldo.');
    } finally {
      setRedeeming(false);
    }
  };

  // Submete solicitação de Pix bancário
  const handleSubmitPixRedeem = async (e) => {
    e?.preventDefault();
    if (!pixKeyInput.trim()) {
      setRedeemError('Por favor, informe uma chave Pix válida.');
      return;
    }
    if (!currentUser || !redeemModalTicket) return;

    setRedeeming(true);
    setRedeemError('');

    try {
      const idToken = await currentUser.getIdToken();
      await redeemScratchcardPrizeApi(
        {
          ticketId: redeemModalTicket.id,
          redemptionType: 'pix',
          pixKey: pixKeyInput.trim(),
          pixKeyType,
        },
        idToken
      );

      const updatedTicket = {
        ...redeemModalTicket,
        redemptionStatus: 'pix_requested',
        pixKey: pixKeyInput.trim(),
        pixKeyType,
        redeemedAt: Date.now(),
      };
      mergeRevealedToCache(currentUser.uid, [updatedTicket]);

      setTickets((prev) =>
        prev.map((t) => (t.id === redeemModalTicket.id ? updatedTicket : t))
      );

      setRedeemSuccess({
        type: 'pix',
        message: 'Chave Pix registrada com sucesso! A transferência será processada em breve.',
      });
    } catch (err) {
      setRedeemError(err.message || 'Falha ao registrar chave Pix.');
    } finally {
      setRedeeming(false);
    }
  };

  // Miniaturas paginadas de bilhetes pendentes
  const totalPendingPages = Math.ceil(pendingTickets.length / PENDING_SELECTOR_PAGE_SIZE);
  const currentPendingSlice = useMemo(() => {
    const start = pendingSelectorPage * PENDING_SELECTOR_PAGE_SIZE;
    return pendingTickets.slice(start, start + PENDING_SELECTOR_PAGE_SIZE).map((t, idx) => ({
      ticket: t,
      globalIndex: start + idx,
    }));
  }, [pendingTickets, pendingSelectorPage]);

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* Top Banner Clean */}
      <div className="bg-gradient-to-r from-slate-900 via-purple-950 to-slate-900 text-white rounded-2xl p-4 shadow-sm border border-purple-900/40 relative overflow-hidden">
        <div className="flex items-center justify-between relative z-10">
          <div>
            <h1 className="text-lg font-black text-white flex items-center gap-2 tracking-tight">
              <Ticket className="w-5 h-5 text-purple-400" />
              <span>Prêmios</span>
            </h1>
            <p className="text-xs text-purple-200/80 mt-0.5 font-medium">
              Raspe as 4 áreas do bilhete e confira seus prêmios.
            </p>
          </div>

          {pendingTickets.length > 0 && (
            <div className="flex flex-col items-center justify-center text-center select-none shrink-0">
              <span className="text-2xl font-black text-white block leading-none tracking-tight">
                {pendingTickets.length}
              </span>
              <span className="text-xs font-black text-purple-200 uppercase tracking-wider block mt-1.5">
                {pendingTickets.length === 1 ? 'Pendente' : 'Pendentes'}
              </span>
            </div>
          )}
        </div>
      </div>

      {issuanceStatus !== 'idle' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-200 px-4 py-2 text-sm dark:border-purple-900/60">
          <span role="status">
            {issuanceStatus === 'checking' && 'Preparando seus bilhetes…'}
            {issuanceStatus === 'pending' && 'Seus bilhetes ainda estão sendo preparados.'}
            {issuanceStatus === 'error' && 'Não foi possível verificar seus bilhetes agora.'}
          </span>
          {issuanceStatus !== 'checking' && (
            <button type="button" className="font-semibold underline" onClick={() => setIssuanceAttempt((attempt) => attempt + 1)}>
              Tentar novamente
            </button>
          )}
        </div>
      )}

      {/* Navegação por Abas: Para Raspar vs Histórico */}
      <div className="flex items-center gap-2 p-1 bg-white dark:bg-[#16122c] border border-purple-200 dark:border-purple-900/60 rounded-2xl shadow-sm">
        <button
          type="button"
          onClick={() => setActiveTab('pending')}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
            activeTab === 'pending'
              ? 'bg-purple-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-purple-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <span>Para raspar</span>
          {pendingTickets.length > 0 && (
            <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
              activeTab === 'pending'
                ? 'bg-white text-purple-700'
                : 'bg-purple-600/20 text-purple-300'
            }`}>
              {pendingTickets.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
            activeTab === 'history'
              ? 'bg-purple-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-purple-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <span>Já raspadas</span>
          {revealedTickets.length > 0 && (
            <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
              activeTab === 'history'
                ? 'bg-white text-purple-700'
                : 'bg-purple-600/20 text-purple-300'
            }`}>
              {revealedTickets.length}
            </span>
          )}
        </button>
      </div>

      {/* Conteúdo da Aba: Para Raspar */}
      {activeTab === 'pending' && (
        <div className="space-y-4">
          {activeTicket ? (
            <>
              {/* Controles de Navegação entre Bilhetes & Ação em Lote */}
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-purple-200">
                    {activeTicket.status === 'revealed'
                      ? 'Resultado da Raspadinha'
                      : activePendingIndex >= 0
                      ? `Bilhete ${activePendingIndex + 1} de ${pendingTickets.length}`
                      : 'Bilhete Selecionado'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {pendingTickets.length > 1 && (
                    <button
                      type="button"
                      onClick={handleRevealAll}
                      disabled={bulkRevealing}
                      className="text-xs font-semibold bg-purple-600 hover:bg-purple-500 text-white px-3 py-1.5 rounded-xl transition shadow-sm active:scale-95 disabled:opacity-50"
                    >
                      {bulkRevealing ? 'Abrindo...' : 'Abrir todas'}
                    </button>
                  )}
                </div>
              </div>

              {revealError && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-200">
                  {revealError}
                </div>
              )}

              {/* Bilhete Interativo Ativo */}
              <ScratchcardTicketView
                key={activeTicket.id}
                ticket={activeTicket}
                onReveal={handleRevealTicket}
                isRevealing={Boolean(revealingIds[activeTicket.id])}
                fallbackAvailablePrizes={prizesByProductId.get(activeTicket.productId) || []}
              />

              {/* AÇÃO SEGUINTE APÓS A REVELAÇÃO DO BILHETE (MANTÉM EM TELA E DEIXA ESCOLHER O PRÓXIMO) */}
              {activeTicket.status === 'revealed' && (
                <div className="pt-2 space-y-2.5 animate-in fade-in duration-200">
                  {/* Banner / Ação direta de premiação para o bilhete ativo */}
                  {(() => {
                    const prize = activeTicket.prize;
                    const isWinner = isWinningScratchcard(activeTicket);
                    const isService =
                      prize &&
                      (prize.type === 'montante' ||
                        prize.type === 'servico_montante' ||
                        prize.type === 'conta' ||
                        prize.type === 'montante_catalogo' ||
                        prize.type === 'produto_catalogo');
                    const isWallet = prize && (prize.type === 'saldo_carteira' || prize.type === 'carteira');
                    const status = activeTicket.redemptionStatus || (isWallet ? 'credited' : 'pending_redemption');

                    if (!isWinner) return null;

                    if (status === 'credited') {
                      return (
                        <div className="bg-emerald-500/15 border border-emerald-500/30 rounded-2xl p-3 text-center text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                          Prêmio creditado automaticamente no seu saldo de cashback!
                        </div>
                      );
                    }

                    if (status === 'in_service') {
                      return (
                        <Link
                          to="/pedidos"
                          className="w-full bg-sky-500/15 dark:bg-sky-600/30 hover:bg-sky-500/25 dark:hover:bg-sky-600/40 border border-sky-500/40 text-sky-800 dark:text-sky-200 font-bold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 transition"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Acompanhar atendimento com operador</span>
                        </Link>
                      );
                    }

                    if (status === 'pix_requested') {
                      return (
                        <div className="bg-amber-500/15 border border-amber-500/30 rounded-2xl p-3 text-center text-xs font-semibold text-amber-800 dark:text-amber-300">
                          Resgate Pix solicitado ({activeTicket.pixKey})
                        </div>
                      );
                    }

                    return (
                      <div className="bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-500/40 rounded-2xl p-3 text-center space-y-2">
                        <span className="text-xs font-bold text-amber-700 dark:text-amber-400 block">
                          Parabéns! Você ganhou {activeTicket.prize?.title || (isService ? 'um serviço' : 'um prêmio Pix')}!
                        </span>
                        <button
                          type="button"
                          onClick={() => handleOpenRedeemModal(activeTicket)}
                          className="w-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold py-2.5 px-4 rounded-xl text-xs transition shadow-md flex items-center justify-center gap-2 active:scale-95"
                        >
                          <span>{isService ? 'Resgatar serviço agora' : 'Resgatar prêmio Pix'}</span>
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })()}

                  {pendingTickets.filter((t) => t.id !== activeTicket.id).length > 0 ? (
                    <button
                      type="button"
                      onClick={handleNextPendingTicket}
                      className="w-full bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-bold py-2.5 px-4 rounded-xl text-xs transition shadow-md shadow-purple-600/30 flex items-center justify-center gap-2 active:scale-95"
                    >
                      <span>
                        Raspar próximo bilhete (
                        {pendingTickets.filter((t) => t.id !== activeTicket.id).length}{' '}
                        {pendingTickets.filter((t) => t.id !== activeTicket.id).length === 1
                          ? 'restante'
                          : 'restantes'}
                        )
                      </span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <Link
                      to="/"
                      className="w-full bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/40 text-purple-200 font-bold py-2.5 px-4 rounded-xl text-xs transition flex items-center justify-center gap-2"
                    >
                      <ShoppingBag className="w-4 h-4" />
                      <span>Comprar mais raspadinhas</span>
                    </Link>
                  )}
                </div>
              )}

              {/* Seletor Paginado de Bilhetes Pendentes */}
              {pendingTickets.length > 1 && (
                <div className="flex items-center justify-center gap-1 py-1">
                  {totalPendingPages > 1 && (
                    <button
                      type="button"
                      onClick={() => setPendingSelectorPage((p) => Math.max(0, p - 1))}
                      disabled={pendingSelectorPage === 0}
                      className="w-6 h-6 rounded-md bg-white dark:bg-[#16122c] border border-purple-200 dark:border-purple-900/60 flex items-center justify-center text-xs text-purple-300 disabled:opacity-30"
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                  )}

                  <div className="flex items-center gap-1.5">
                    {currentPendingSlice.map(({ ticket: t, globalIndex }) => (
                      <button
                        key={t.id || globalIndex}
                        type="button"
                        onClick={() => setActiveTicketId(t.id)}
                        className={`h-2 rounded-full transition-all ${
                          activeTicket?.id === t.id
                            ? 'w-6 bg-purple-600'
                            : 'w-2 bg-purple-300 dark:bg-purple-900/60'
                        }`}
                        aria-label={`Ir para bilhete ${globalIndex + 1}`}
                      />
                    ))}
                  </div>

                  {totalPendingPages > 1 && (
                    <button
                      type="button"
                      onClick={() => setPendingSelectorPage((p) => Math.min(totalPendingPages - 1, p + 1))}
                      disabled={pendingSelectorPage >= totalPendingPages - 1}
                      className="w-6 h-6 rounded-md bg-white dark:bg-[#16122c] border border-purple-200 dark:border-purple-900/60 flex items-center justify-center text-xs text-purple-300 disabled:opacity-30"
                    >
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
            </>
          ) : issuanceStatus === 'idle' ? (
            /* Estado Vazio: Nenhum bilhete pendente */
            <div className="bg-white dark:bg-[#16122c] rounded-3xl border border-purple-100 dark:border-purple-900/60 p-8 text-center space-y-4 shadow-sm">
              <div className="w-16 h-16 rounded-2xl bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-300 flex items-center justify-center mx-auto">
                <Ticket className="w-8 h-8 text-purple-500" />
              </div>
              <div className="max-w-xs mx-auto space-y-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Nenhum bilhete para raspar
                </h3>
                <p className="text-xs text-slate-500 dark:text-purple-300">
                  Adquira bilhetes de prêmios no catálogo da loja para concorrer a recompensas instantâneas.
                </p>
              </div>
              <Link
                to="/"
                className="inline-flex items-center justify-center gap-2 bg-purple-600 hover:bg-purple-500 text-white font-bold px-5 py-2.5 rounded-xl text-xs shadow-md transition active:scale-95"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>Explorar catálogo</span>
              </Link>
            </div>
          ) : null}
        </div>
      )}

      {/* Conteúdo da Aba: Já Raspadas (Histórico com Subcategorias, Paginação e Resgate) */}
      {activeTab === 'history' && (
        <div className="space-y-3">
          {/* 2 Subcategorias: Ganhadas vs Sem prêmio */}
          <div className="flex items-center gap-2 p-1 bg-white dark:bg-[#16122c] border border-purple-200 dark:border-purple-900/60 rounded-2xl shadow-sm">
            <button
              type="button"
              onClick={() => handleSelectHistoryFilter('won')}
              className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                historyFilter === 'won'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-600 dark:text-purple-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>Ganhadas</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                historyFilter === 'won'
                  ? 'bg-slate-950 text-amber-300'
                  : 'bg-amber-400/20 text-amber-500 dark:text-amber-300'
              }`}>
                {wonTickets.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectHistoryFilter('loss')}
              className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                historyFilter === 'loss'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-purple-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Ticket className="w-3.5 h-3.5" />
              <span>Sem prêmio</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                historyFilter === 'loss'
                  ? 'bg-white text-purple-700'
                  : 'bg-purple-600/20 text-purple-300'
              }`}>
                {lossTickets.length}
              </span>
            </button>
          </div>

          {/* Lista Paginada de Bilhetes */}
          {paginatedHistoryTickets.length > 0 ? (
            <div className="space-y-2.5">
              {paginatedHistoryTickets.map((ticket) => {
                const prize = ticket.prize;
                const isWinner = isWinningScratchcard(ticket);
                const isService =
                  prize &&
                  (prize.type === 'montante' ||
                    prize.type === 'servico_montante' ||
                    prize.type === 'conta' ||
                    prize.type === 'montante_catalogo' ||
                    prize.type === 'produto_catalogo');
                const isPix = prize && (prize.type === 'pix_imediato' || prize.type === 'pix');
                const isWallet = prize && (prize.type === 'saldo_carteira' || prize.type === 'carteira');

                const status = ticket.redemptionStatus || (isWallet ? 'credited' : 'pending_redemption');

                const dateStr = ticket.revealedAt || ticket.createdAt
                  ? new Date(ticket.revealedAt || ticket.createdAt).toLocaleDateString('pt-BR', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Data não informada';

                return (
                  <div
                    key={ticket.id}
                    className="bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl p-3.5 shadow-sm space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          isWinner
                            ? 'bg-amber-400/20 text-amber-500 border border-amber-400/30'
                            : 'bg-purple-100 dark:bg-purple-950/40 text-purple-400 border border-purple-200 dark:border-purple-900/40'
                        }`}>
                          {isWinner ? (
                            <Trophy className="w-5 h-5 text-amber-500" />
                          ) : (
                            <Ticket className="w-5 h-5 text-purple-400" />
                          )}
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {ticket.productName || 'Prêmios'}
                            </span>
                            <span className="text-[10px] text-slate-400 dark:text-purple-400 font-mono">
                              #{ticket.id.slice(-6).toUpperCase()}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-purple-300 mt-0.5">
                            {isWinner ? (
                              <span className="text-amber-500 dark:text-amber-400 font-bold">
                                Ganhou: {prize?.title || 'Prêmio'}
                              </span>
                            ) : (
                              <span>Sem prêmio</span>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="text-[10px] text-slate-400 dark:text-purple-400 block">
                          {dateStr}
                        </span>
                        {isWinner ? (
                          status === 'credited' ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full inline-block mt-1 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                              Creditado em Carteira
                            </span>
                          ) : status === 'in_service' ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full inline-block mt-1 bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30">
                              Em Atendimento
                            </span>
                          ) : status === 'pix_requested' ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full inline-block mt-1 bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                              Pix Solicitado
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full inline-block mt-1 bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/30">
                              Aguardando Resgate
                            </span>
                          )
                        ) : (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full inline-block mt-1 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                            Finalizado
                          </span>
                        )}
                      </div>
                    </div>

                    {/* AÇÕES DE RESGATE QUANDO O BILHETE FOR PREMIADO */}
                    {isWinner && (
                      <div className="pt-1.5 border-t border-purple-100 dark:border-purple-900/40 flex items-center justify-between gap-2 flex-wrap">
                        {status === 'in_service' && ticket.associatedOrderId ? (
                          <Link
                            to="/pedidos"
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-700 dark:text-sky-400 hover:text-sky-600 dark:hover:text-sky-300 transition"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>Acompanhar atendimento com operador</span>
                          </Link>
                        ) : status === 'pix_requested' ? (
                          <span className="text-[11px] text-amber-700 dark:text-amber-400">
                            Chave {ticket.pixKeyType?.toUpperCase()}: {ticket.pixKey}
                          </span>
                        ) : status === 'credited' ? (
                          <span className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Saldo disponível para uso nas compras</span>
                          </span>
                        ) : isService ? (
                          /* BOTÃO DE RESGATAR SERVIÇO (CONTA OU MONTANTE) */
                          <button
                            type="button"
                            onClick={() => handleOpenRedeemModal(ticket)}
                            className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-2 px-3 rounded-xl text-xs transition shadow-sm flex items-center justify-center gap-1.5 active:scale-95"
                          >
                            <span>Resgatar serviço</span>
                          </button>
                        ) : isPix ? (
                          /* BOTÃO DE RESGATAR PIX */
                          <button
                            type="button"
                            onClick={() => handleOpenRedeemModal(ticket)}
                            className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold py-2 px-3 rounded-xl text-xs transition shadow-sm flex items-center justify-center gap-1.5 active:scale-95"
                          >
                            <span>Resgatar Pix</span>
                          </button>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Controles de Paginação do Histórico */}
              {totalHistoryPages > 1 && (
                <div className="flex items-center justify-between pt-2 px-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                    disabled={historyPage === 1}
                    className="px-3 py-1.5 rounded-xl border border-purple-200 dark:border-purple-900/60 bg-white dark:bg-[#16122c] font-bold text-slate-700 dark:text-purple-200 disabled:opacity-40 transition active:scale-95"
                  >
                    Anterior
                  </button>

                  <span className="text-[11px] font-bold text-slate-500 dark:text-purple-300">
                    Página {historyPage} de {totalHistoryPages} ({displayedHistoryTickets.length} bilhetes)
                  </span>

                  <button
                    type="button"
                    onClick={() => setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))}
                    disabled={historyPage === totalHistoryPages}
                    className="px-3 py-1.5 rounded-xl border border-purple-200 dark:border-purple-900/60 bg-white dark:bg-[#16122c] font-bold text-slate-700 dark:text-purple-200 disabled:opacity-40 transition active:scale-95"
                  >
                    Próxima
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white dark:bg-[#16122c] rounded-3xl border border-purple-100 dark:border-purple-900/60 p-8 text-center space-y-2 shadow-sm">
              <Layers className="w-10 h-10 text-purple-400/40 mx-auto" />
              <h4 className="font-bold text-sm text-slate-700 dark:text-purple-200">
                {historyFilter === 'won' ? 'Nenhum bilhete premiado' : 'Nenhum bilhete sem prêmio'}
              </h4>
              <p className="text-xs text-slate-500 dark:text-purple-400">
                {historyFilter === 'won'
                  ? 'Seus bilhetes premiados aparecerão aqui assim que você raspar e vencer.'
                  : 'Nenhum bilhete sem prêmio nesta categoria.'}
              </p>
            </div>
          )}
        </div>
      )}

      {/* MODAL DE RESGATE DE PRÊMIO (SERVIÇOS DE CONTAS/MONTANTE OU PIX) */}
      {redeemModalTicket && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-[#18132e] border border-purple-500/40 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-amber-400/20 text-amber-300 flex items-center justify-center">
                  <Trophy className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-black text-white">
                  Resgatar Prêmio
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRedeemModalTicket(null)}
                className="text-slate-400 hover:text-white text-xs font-bold"
              >
                ✕
              </button>
            </div>

            <div>
              <strong className="text-sm font-bold text-amber-300 block">
                {redeemModalTicket.prize?.title}
              </strong>
              <span className="text-[11px] text-purple-300/80">
                Bilhete #{redeemModalTicket.id.slice(-6).toUpperCase()}
              </span>
            </div>

            {/* SUCESSO DO RESGATE */}
            {redeemSuccess ? (
              <div className="space-y-3 py-2 text-center">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <p className="text-xs font-bold text-slate-200">
                  {redeemSuccess.message}
                </p>

                {redeemSuccess.type === 'service' && (
                  <button
                    type="button"
                    onClick={() => {
                      setRedeemModalTicket(null);
                      navigate('/pedidos');
                    }}
                    className="w-full bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold py-2.5 px-4 rounded-xl text-xs transition flex items-center justify-center gap-1.5"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>Ver atendimento do pedido</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setRedeemModalTicket(null)}
                  className="w-full bg-white/10 hover:bg-white/15 text-white font-bold py-2 px-4 rounded-xl text-xs transition"
                >
                  Fechar
                </button>
              </div>
            ) : (
              <>
                {redeemError && (
                  <div className="bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs p-2.5 rounded-xl">
                    {redeemError}
                  </div>
                )}

                {/* CASO A: SERVIÇO DE CONTA OU MONTANTE */}
                {redeemModalTicket.prize?.type === 'montante' ||
                redeemModalTicket.prize?.type === 'servico_montante' ||
                redeemModalTicket.prize?.type === 'conta' ||
                redeemModalTicket.prize?.type === 'montante_catalogo' ||
                redeemModalTicket.prize?.type === 'produto_catalogo' ? (
                  <form onSubmit={handleSubmitServiceRedeem} className="space-y-3">
                    <p className="text-xs text-purple-200/90 leading-relaxed">
                      Este serviço será atribuído ao <strong>Operador</strong>. Informe o link para iniciarmos seu atendimento:
                    </p>

                    <div>
                      <label className="text-[11px] font-bold text-slate-300 block mb-1">
                        Informe o link:
                      </label>
                      <input
                        type="text"
                        placeholder="Link de destino"
                        value={customLinkInput}
                        onChange={(e) => setCustomLinkInput(e.target.value)}
                        required
                        className="w-full bg-white/5 border border-purple-500/30 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-400"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={redeeming}
                      className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-2.5 px-4 rounded-xl text-xs transition disabled:opacity-50"
                    >
                      {redeeming ? 'Criando atendimento...' : 'Confirmar e iniciar atendimento'}
                    </button>
                  </form>
                ) : null}

                {/* CASO B: PRÊMIO PIX */}
                {redeemModalTicket.prize?.type === 'pix_imediato' ||
                redeemModalTicket.prize?.type === 'pix' ? (
                  <div className="space-y-3">
                    <p className="text-xs text-purple-200/90 leading-relaxed">
                      Escolha como deseja receber seu prêmio de <strong>R$ {Number(redeemModalTicket.prize?.rewardValue || 0).toFixed(2)}</strong>:
                    </p>

                    {/* OPÇÃO 1: CONVERTER EM SALDO IMEDIATO */}
                    <div className="bg-emerald-500/10 border border-emerald-500/30 p-3 rounded-2xl space-y-2">
                      <div>
                        <span className="text-xs font-bold text-emerald-300 block">
                          Crédito Imediato na Carteira
                        </span>
                        <span className="text-[11px] text-slate-300">
                          Saldo de cashback liberado na mesma hora para usar na loja.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleConvertToWallet}
                        disabled={redeeming}
                        className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2 px-3 rounded-xl text-xs transition disabled:opacity-50 flex items-center justify-center gap-1.5"
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        <span>{redeeming ? 'Creditando...' : 'Receber em saldo de cashback agora'}</span>
                      </button>
                    </div>

                    <div className="text-center text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                      ou
                    </div>

                    {/* OPÇÃO 2: TRANSFERÊNCIA PIX */}
                    <form onSubmit={handleSubmitPixRedeem} className="space-y-2.5">
                      <span className="text-xs font-bold text-slate-200 block">
                        Transferência Pix Bancária
                      </span>

                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={pixKeyType}
                          onChange={(e) => setPixKeyType(e.target.value)}
                          className="bg-white/5 border border-purple-500/30 rounded-xl px-2 py-2 text-xs text-white focus:outline-none"
                        >
                          <option value="cpf" className="bg-[#18132e]">CPF</option>
                          <option value="phone" className="bg-[#18132e]">Telefone</option>
                          <option value="email" className="bg-[#18132e]">E-mail</option>
                          <option value="random" className="bg-[#18132e]">Chave Aleatória</option>
                        </select>

                        <input
                          type="text"
                          placeholder="Chave Pix..."
                          value={pixKeyInput}
                          onChange={(e) => setPixKeyInput(e.target.value)}
                          required
                          className="bg-white/5 border border-purple-500/30 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-400"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={redeeming}
                        className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold py-2 px-4 rounded-xl text-xs transition disabled:opacity-50"
                      >
                        {redeeming ? 'Registrando...' : 'Solicitar transferência Pix'}
                      </button>
                    </form>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal de Resumo após "Raspar Tudo" / "Abrir Todas" */}
      {bulkSummaryModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-[#161129] border border-purple-500/40 rounded-3xl p-5 max-w-sm w-full space-y-3.5 shadow-2xl animate-in zoom-in-95 duration-200">
            {/* Cabeçalho do Modal */}
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-sm font-black text-white leading-tight">
                  Resultado da Raspagem
                </h3>
                <span className="text-[11px] text-purple-300 font-medium">
                  {bulkSummaryModal.totalOpened} {bulkSummaryModal.totalOpened === 1 ? 'bilhete revelado' : 'bilhetes revelados'}
                </span>
              </div>

              {bulkSummaryModal.winningCount > 0 ? (
                <span className="text-[10px] font-black uppercase tracking-wider bg-amber-400 text-slate-950 px-2.5 py-0.5 rounded-full shadow-sm">
                  {bulkSummaryModal.winningCount} {bulkSummaryModal.winningCount === 1 ? 'premiado' : 'premiados'}
                </span>
              ) : (
                <span className="text-[10px] font-bold text-slate-400 bg-white/5 px-2 py-0.5 rounded-full">
                  Sem prêmios
                </span>
              )}
            </div>

            {bulkSummaryModal.walletCredited > 0 && (
              <div className="bg-emerald-500/15 border border-emerald-500/30 rounded-xl p-2.5 text-center">
                <span className="text-xs font-bold text-emerald-300">
                  + R$ {bulkSummaryModal.walletCredited.toFixed(2)} creditados em Saldo de Carteira
                </span>
              </div>
            )}

            {/* Lista Vertical de Bilhetes com Scroll */}
            <div className="max-h-[320px] overflow-y-auto space-y-2 pr-1 custom-scrollbar">
              {Array.isArray(bulkSummaryModal.tickets) && bulkSummaryModal.tickets.map((t) => {
                const prize = t.prize;
                const isWinner = isWinningScratchcard(t);
                const isService =
                  prize &&
                  (prize.type === 'montante' ||
                    prize.type === 'servico_montante' ||
                    prize.type === 'conta' ||
                    prize.type === 'montante_catalogo' ||
                    prize.type === 'produto_catalogo');
                const isWallet = prize && (prize.type === 'saldo_carteira' || prize.type === 'carteira');

                return (
                  <div
                    key={t.id}
                    className={`rounded-2xl p-3 border transition-all ${
                      isWinner
                        ? 'bg-gradient-to-r from-amber-950/40 via-purple-950/40 to-slate-900 border-amber-400/50 shadow-sm'
                        : 'bg-white/5 border-white/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            isWinner
                              ? 'bg-amber-400/20 text-amber-400 border border-amber-400/40'
                              : 'bg-white/10 text-slate-400'
                          }`}
                        >
                          {isWinner ? <Trophy className="w-3.5 h-3.5 text-amber-400" /> : <Ticket className="w-3.5 h-3.5" />}
                        </div>
                        <div className="min-w-0">
                          <span className="text-[10px] text-purple-300/80 font-mono block">
                            #{t.id.slice(-6).toUpperCase()}
                          </span>
                          <span
                            className={`text-xs font-bold truncate block ${
                              isWinner ? 'text-amber-300' : 'text-slate-300'
                            }`}
                          >
                            {isWinner ? prize?.title || 'Prêmio Ganho' : 'Sem prêmio'}
                          </span>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        {isWinner ? (
                          <span className="text-[10px] font-black uppercase tracking-wider bg-amber-400/20 text-amber-300 border border-amber-400/50 px-2 py-0.5 rounded-md inline-block">
                            Prêmio
                          </span>
                        ) : (
                          <span className="text-[10px] font-medium text-slate-400 px-1.5 py-0.5 rounded bg-white/5 inline-block">
                            Sem prêmio
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Botão de resgate individual se o prêmio requerer ação */}
                    {isWinner && !isWallet && (
                      <div className="mt-2 pt-2 border-t border-white/10 flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setBulkSummaryModal(null);
                            handleOpenRedeemModal(t);
                          }}
                          className="bg-purple-600 hover:bg-purple-500 text-white font-bold py-1 px-3 rounded-lg text-[10px] transition"
                        >
                          {isService ? 'Resgatar serviço' : 'Resgatar Pix'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setBulkSummaryModal(null)}
              className="w-full bg-white/10 hover:bg-white/15 text-white font-bold py-2.5 px-4 rounded-xl text-xs transition"
            >
              Fechar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
