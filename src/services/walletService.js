/**
 * walletService.js — Gerenciamento do Saldo de Indicações e Cashback do Cliente
 *
 * Otimizado para o Free Tier do Firebase:
 * - Lê preferencialmente do Realtime Database (RTDB) em `users/{userId}/wallet` (0 Firestore reads!).
 * - Mantém cache local em memória e localStorage para renderização instantânea (0ms).
 * - Suporta sincronização em tempo real via RTDB.
 */

import { ref, get, onValue } from 'firebase/database';
import { auth, rtdb } from './firebase';
import { fetchDashboardApi } from './apiConfig';

const WALLET_CACHE_PREFIX = 'vendario_pwa_wallet_';
const memoryWalletCache = new Map();

export function getCachedWallet(userId) {
  if (!userId) return null;
  if (memoryWalletCache.has(userId)) {
    return memoryWalletCache.get(userId);
  }
  try {
    if (typeof window !== 'undefined') {
      const raw = localStorage.getItem(`${WALLET_CACHE_PREFIX}${userId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        memoryWalletCache.set(userId, parsed);
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[walletService] Erro ao ler cache local do saldo:', err);
  }
  return null;
}

export function setCachedWallet(userId, data) {
  if (!userId || !data) return;
  memoryWalletCache.set(userId, data);
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(`${WALLET_CACHE_PREFIX}${userId}`, JSON.stringify(data));
    }
  } catch {}
}

/**
 * Busca saldo pontual da carteira (indicações + cashback de compras)
 */
export async function fetchUserWallet(userId) {
  if (!userId) return { referralBalance: 0, cashbackBalance: 0, totalBalance: 0 };

  // 1. Tenta leitura pontual e gratuita no Realtime Database
  try {
    if (rtdb) {
      const snap = await get(ref(rtdb, `users/${userId}/wallet`));
      if (snap.exists()) {
        const val = snap.val() || {};
        const refBal = Number(Number(val.referralBalance || 0).toFixed(2));
        const cashBal = Number(Number(val.cashbackBalance || 0).toFixed(2));
        const wallet = {
          referralBalance: refBal,
          cashbackBalance: cashBal,
          totalBalance: Number((refBal + cashBal).toFixed(2)),
          updatedAt: val.updatedAt || Date.now(),
        };
        setCachedWallet(userId, wallet);
        return wallet;
      }
    }
  } catch (err) {
    console.warn('[walletService] RTDB pontual indisponível, tentando API:', err);
  }

  // 2. Fallback: API do Dashboard
  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => null);
    const res = await fetchDashboardApi('/api/customer/wallet', {
      headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
    });
    if (res.ok) {
      const data = await res.json();
      if (data.wallet) {
        setCachedWallet(userId, data.wallet);
        return data.wallet;
      }
    }
  } catch {}

  // 3. Fallback de cache
  const cached = getCachedWallet(userId);
  if (cached) return cached;

  return { referralBalance: 0, cashbackBalance: 0, totalBalance: 0 };
}

/**
 * Assina atualizações em tempo real do saldo do cliente no RTDB
 */
export function subscribeUserWallet(userId, onUpdate) {
  if (!userId || !rtdb) return () => {};

  // Emite cache prévio imediatamente se houver
  const cached = getCachedWallet(userId);
  if (cached && typeof onUpdate === 'function') {
    onUpdate(cached);
  }

  let active = true;
  let unsub = null;
  const walletRef = ref(rtdb, `users/${userId}/wallet`);

  const connect = () => {
    if (unsub || !active) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    try {
      unsub = onValue(
        walletRef,
        (snap) => {
          if (!active) return;
          if (snap.exists()) {
            const val = snap.val() || {};
            const refBal = Number(Number(val.referralBalance || 0).toFixed(2));
            const cashBal = Number(Number(val.cashbackBalance || 0).toFixed(2));
            const wallet = {
              referralBalance: refBal,
              cashbackBalance: cashBal,
              totalBalance: Number((refBal + cashBal).toFixed(2)),
              updatedAt: val.updatedAt || Date.now(),
            };
            setCachedWallet(userId, wallet);
            if (typeof onUpdate === 'function') onUpdate(wallet);
          } else {
            // Se ainda não existe nó no RTDB, busca pela API e inicializa
            void fetchUserWallet(userId).then((w) => {
              if (active && w && typeof onUpdate === 'function') onUpdate(w);
            });
          }
        },
        (err) => {
          console.warn('[walletService] Erro no listener do wallet:', err);
        }
      );
    } catch {}
  };

  const disconnect = () => {
    if (unsub) {
      try {
        unsub();
      } catch {}
      unsub = null;
    }
  };

  connect();

  let disconnectTimer = null;
  const handleVisibility = () => {
    if (document.visibilityState === 'hidden') {
      if (disconnectTimer) clearTimeout(disconnectTimer);
      disconnectTimer = setTimeout(() => {
        disconnect();
      }, 120_000);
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
