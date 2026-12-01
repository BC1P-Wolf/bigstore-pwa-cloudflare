/**
 * scratchcardService.js — Gerenciamento das Raspadinhas Digitais do Cliente
 *
 * Arquitetura de Baixa Latência e Otimização Extrema de Leituras/Banda Firebase:
 * - Armazenamento em Cache Local Persistente (localStorage) para bilhetes já revelados (imutáveis).
 * - Uma vez revelada, a raspadinha não consome novas leituras do Firebase e carrega instantaneamente.
 * - Sincronização em tempo real para bilhetes pendentes e atualização otimista na revelação.
 * - Desconexão segura e deduplicação de memória.
 */

import { ref, get, onValue, query as rtdbQuery, limitToLast, orderByChild, equalTo } from 'firebase/database';
import { rtdb } from './firebase';
import { fetchDashboardApi } from './apiConfig';

const SCRATCHCARDS_PENDING_CACHE_PREFIX = 'vendario_pwa_scratchcards_pending_';
const SCRATCHCARDS_REVEALED_CACHE_PREFIX = 'vendario_pwa_scratchcards_revealed_';

/**
 * Lê os bilhetes revelados armazenados permanentemente no cache local do dispositivo.
 */
export function getRevealedCache(userId) {
  if (!userId || typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`${SCRATCHCARDS_REVEALED_CACHE_PREFIX}${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Salva bilhetes revelados no cache persistente do dispositivo.
 */
export function saveRevealedCache(userId, revealedMap) {
  if (!userId || typeof window === 'undefined' || !revealedMap) return;
  try {
    localStorage.setItem(
      `${SCRATCHCARDS_REVEALED_CACHE_PREFIX}${userId}`,
      JSON.stringify(revealedMap)
    );
  } catch {}
}

/**
 * Mescla uma lista de bilhetes revelados ao cache persistente, evitando duplicidades.
 */
export function mergeRevealedToCache(userId, ticketsList) {
  if (!userId || !Array.isArray(ticketsList) || ticketsList.length === 0) return;
  const currentMap = getRevealedCache(userId);
  let changed = false;

  for (const t of ticketsList) {
    if (t && t.id && t.status === 'revealed') {
      const existing = currentMap[t.id];
      if (!existing || JSON.stringify(existing) !== JSON.stringify(t)) {
        currentMap[t.id] = existing ? { ...existing, ...t } : t;
        changed = true;
      }
    }
  }

  if (changed) {
    saveRevealedCache(userId, currentMap);
    try {
      const rawPending = localStorage.getItem(`${SCRATCHCARDS_PENDING_CACHE_PREFIX}${userId}`);
      if (rawPending) {
        const parsed = JSON.parse(rawPending);
        if (Array.isArray(parsed)) {
          const revealedIds = new Set(Object.keys(currentMap));
          const filteredPending = parsed.filter((item) => item && item.id && !revealedIds.has(item.id));
          setCachedPendingScratchcards(userId, filteredPending);
        }
      }
    } catch {}
  }
}

/**
 * Recupera todos os bilhetes consolidados em cache (pendentes + revelados, sem duplicar IDs)
 */
export function getCachedScratchcards(userId) {
  if (!userId || typeof window === 'undefined') return [];
  try {
    // 1. Bilhetes revelados do cache permanente
    const revealedMap = getRevealedCache(userId);
    const revealedList = Object.values(revealedMap);

    // 2. Bilhetes pendentes em cache transitório (exclui os que já foram revelados)
    const rawPending = localStorage.getItem(`${SCRATCHCARDS_PENDING_CACHE_PREFIX}${userId}`);
    let pendingList = [];
    if (rawPending) {
      const parsed = JSON.parse(rawPending);
      if (Array.isArray(parsed)) {
        pendingList = parsed.filter((item) => item && item.id && !revealedMap[item.id]);
      }
    }

    const consolidated = [...pendingList, ...revealedList];
    return consolidated.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  } catch {
    return [];
  }
}

/**
 * Salva bilhetes pendentes em cache transitório
 */
export function setCachedPendingScratchcards(userId, pendingTickets) {
  if (!userId || !Array.isArray(pendingTickets) || typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      `${SCRATCHCARDS_PENDING_CACHE_PREFIX}${userId}`,
      JSON.stringify(pendingTickets)
    );
  } catch {}
}

/**
 * Limpa integralmente o cache local persistente de raspadinhas do usuário
 */
export function clearUserScratchcardsCache(userId) {
  if (!userId || typeof window === 'undefined') return;
  try {
    localStorage.removeItem(`${SCRATCHCARDS_REVEALED_CACHE_PREFIX}${userId}`);
    localStorage.removeItem(`${SCRATCHCARDS_PENDING_CACHE_PREFIX}${userId}`);
  } catch {}
}

/**
 * Escuta em tempo real os bilhetes de raspadinha do cliente no RTDB,
 * sincronizando com o cache local para zero latência e total consistência.
 */
export function subscribeUserScratchcards(userId, onUpdate) {
  if (!userId || !rtdb || typeof onUpdate !== 'function') {
    return () => {};
  }

  // 1. Emite dados do cache local imediatamente para zero tempo de espera na interface
  const initialCached = getCachedScratchcards(userId);
  const initialPending = initialCached.filter((t) => t.status === 'pending');
  const initialRevealed = initialCached.filter((t) => t.status === 'revealed');
  onUpdate({ tickets: initialCached, pending: initialPending, revealed: initialRevealed });

  // 2. Assina em tempo real APENAS os bilhetes pendentes (indexado por status, até 100)
  // e carrega o histórico revelado via leitura pontual get() mesclando com o cache local.
  const pendingRef = rtdbQuery(
    ref(rtdb, `users/${userId}/scratchcards`),
    orderByChild('status'),
    equalTo('pending'),
    limitToLast(200)
  );
  const revealedRef = rtdbQuery(
    ref(rtdb, `users/${userId}/scratchcards`),
    orderByChild('status'),
    equalTo('revealed'),
    limitToLast(100)
  );
  let active = true;
  let unsubscribe = null;
  let disconnectTimer = null;
  let revealedFetchedOnce = false;
  let pendingSnapshotReceived = false;
  let currentPendingList = initialPending;

  const emitCombined = (pendingList, revealedMap) => {
    const mapById = new Map();
    for (const r of Object.values(revealedMap || {})) {
      if (r && r.id) mapById.set(r.id, r);
    }
    for (const p of pendingList || []) {
      if (p && p.id && !mapById.has(p.id)) {
        mapById.set(p.id, p);
      }
    }
    const all = Array.from(mapById.values()).sort(
      (a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)
    );
    const pendingSorted = all.filter((t) => t.status === 'pending');
    const revealedSorted = all.filter((t) => t.status === 'revealed');
    onUpdate({
      tickets: all,
      pending: pendingSorted,
      revealed: revealedSorted,
    });
  };

  const fetchRevealedHistory = async () => {
    try {
      const snap = await get(revealedRef);
      if (!active) return;
      const val = snap.val();
      if (!val || typeof val !== 'object') {
        if (pendingSnapshotReceived && currentPendingList.length === 0) {
          clearUserScratchcardsCache(userId);
          emitCombined([], {});
        }
        return;
      }
      const nextMap = { ...getRevealedCache(userId) };
      for (const [id, data] of Object.entries(val)) {
        if (data && typeof data === 'object') {
          nextMap[id] = { id, ...data };
        }
      }
      saveRevealedCache(userId, nextMap);
      emitCombined(currentPendingList, nextMap);
    } catch {}
  };

  const connect = () => {
    if (!active || unsubscribe) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    if (!revealedFetchedOnce) {
      revealedFetchedOnce = true;
      void fetchRevealedHistory();
    }

    unsubscribe = onValue(
      pendingRef,
      (snapshot) => {
        if (!active) return;
        pendingSnapshotReceived = true;
        const val = snapshot.val();
        const pending = val && typeof val === 'object'
          ? Object.entries(val).map(([id, data]) => ({
              id,
              ...(typeof data === 'object' && data !== null ? data : {}),
            }))
          : [];

        currentPendingList = pending;
        setCachedPendingScratchcards(userId, pending);
        emitCombined(pending, getRevealedCache(userId));
      },
      (error) => {
        console.warn('[scratchcardService] Aviso ao escutar raspadinhas:', error.message);
      }
    );
  };

  const disconnect = () => {
    if (unsubscribe) {
      try { unsubscribe(); } catch {}
      unsubscribe = null;
    }
  };

  connect();

  const handleVisibility = () => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      if (disconnectTimer) clearTimeout(disconnectTimer);
      disconnectTimer = setTimeout(() => {
        disconnect();
      }, 30_000);
    } else if (document.visibilityState === 'visible') {
      if (disconnectTimer) {
        clearTimeout(disconnectTimer);
        disconnectTimer = null;
      }
      connect();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  return () => {
    active = false;
    if (disconnectTimer) clearTimeout(disconnectTimer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
    disconnect();
  };
}

/**
 * Assina apenas os bilhetes pendentes (indexados por status) para contagem no perfil,
 * evitando baixar bilhetes já revelados e matrizes completas de prêmios.
 */
export function subscribePendingScratchcardsCount(userId, onCount) {
  if (!userId || !rtdb) {
    onCount(0);
    return () => {};
  }

  const cachedPending = getCachedScratchcards(userId).filter((t) => t.status === 'pending').length;
  onCount(cachedPending);

  const pendingQuery = rtdbQuery(
    ref(rtdb, `users/${userId}/scratchcards`),
    orderByChild('status'),
    equalTo('pending'),
    limitToLast(100)
  );
  let active = true;
  let unsubscribe = null;
  let disconnectTimer = null;

  const connect = () => {
    if (!active || unsubscribe) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    unsubscribe = onValue(
      pendingQuery,
      (snapshot) => {
        if (!active) return;
        const val = snapshot.val();
        if (!val || typeof val !== 'object') {
          setCachedPendingScratchcards(userId, []);
          onCount(0);
          return;
        }
        const pendingList = Object.entries(val).map(([id, data]) => ({
          id,
          ...(typeof data === 'object' && data !== null ? data : {}),
        }));
        setCachedPendingScratchcards(userId, pendingList);
        onCount(pendingList.length);
      },
      () => {}
    );
  };

  const disconnect = () => {
    if (unsubscribe) {
      try { unsubscribe(); } catch {}
      unsubscribe = null;
    }
  };

  connect();

  const handleVisibility = () => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      if (disconnectTimer) clearTimeout(disconnectTimer);
      disconnectTimer = setTimeout(() => {
        disconnect();
      }, 30_000);
    } else {
      if (disconnectTimer) {
        clearTimeout(disconnectTimer);
        disconnectTimer = null;
      }
      connect();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  return () => {
    active = false;
    if (disconnectTimer) clearTimeout(disconnectTimer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
    disconnect();
  };
}

export async function retryWalletScratchcardIssuance(idToken, signal) {
  const response = await fetchDashboardApi('/api/scratchcards/issuance', {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}` },
    signal,
  });
  if (!response.ok) throw new Error('Não foi possível verificar seus bilhetes agora.');
  return response.json();
}

export function isWinningScratchcard(ticket) {
  const prize = ticket?.prize;
  return Boolean(prize && prize.type !== 'sem_premio' &&
    (Number(prize.rewardValue) > 0 || Number(prize.pixAmount) > 0 || Number(prize.walletBalanceAmount) > 0));
}

/**
 * Envia comando de revelação para a API do backend
 */
export async function revealScratchcardsApi(ticketIds, idToken) {
  if (!Array.isArray(ticketIds) || ticketIds.length === 0) {
    throw new Error('Nenhum bilhete selecionado.');
  }

  const headers = {
    'Content-Type': 'application/json',
  };

  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }

  const response = await fetchDashboardApi('/api/scratchcards/reveal', {
    method: 'POST',
    headers,
    body: JSON.stringify({ ticketIds }),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || 'Não foi possível revelar a raspadinha.');
  }

  return data;
}

/**
 * Envia comando de resgate de prêmio para a API do backend
 */
export async function redeemScratchcardPrizeApi(payload, idToken) {
  if (!payload || !payload.ticketId) {
    throw new Error('Identificador do bilhete não informado.');
  }

  const headers = {
    'Content-Type': 'application/json',
  };

  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }

  const response = await fetchDashboardApi('/api/scratchcards/redeem', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || 'Não foi possível solicitar o resgate do prêmio.');
  }

  return data;
}
