/**
 * vipService.js — Gerenciamento do Programa de Níveis VIP do Cliente
 *
 * Otimizado para o Free Tier do Firebase:
 * - Lê preferencialmente do Realtime Database (RTDB) em `users/{userId}/vip` (0 Firestore reads).
 * - Mantém cache local em memória e localStorage para renderização instantânea (0ms).
 * - Suporta sincronização em tempo real via RTDB e recálculo dinâmico de metas.
 */

import { ref, get, onValue } from 'firebase/database';
import { rtdb } from './firebase';

const VIP_CACHE_PREFIX = 'vendario_pwa_vip_';
const memoryVipCache = new Map();

export const DEFAULT_VIP_TIERS = {
  "1": {
    level: 1,
    key: "bronze",
    name: "Bronze",
    badgeColor: "bronze",
    discountPercent: 0.5,
    minSpentMonthly: 3000,
    accumulationDays: 30,
    defaultValidityDays: 15,
    active: true,
  },
  "2": {
    level: 2,
    key: "silver",
    name: "Prata",
    badgeColor: "silver",
    discountPercent: 1.0,
    minSpentMonthly: 5000,
    accumulationDays: 30,
    defaultValidityDays: 15,
    active: true,
  },
};

/**
 * Retorna a chave do mês corrente no Horário Oficial de Brasília (ex: "2026-11").
 */
export function getCurrentBrasiliaMonthKey(date = new Date()) {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
    });
    return fmt.format(date).slice(0, 7);
  } catch {
    const d = new Date(date);
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${d.getFullYear()}-${month}`;
  }
}

/**
 * Formata o registro do VIP garantindo tipos e cálculos derivados.
 */
export function formatVipRecord(val) {
  if (!val || typeof val !== 'object') {
    return {
      level: 0,
      tierId: '0',
      tierName: '',
      discountPercent: 0,
      expiresAt: 0,
      source: 'monthly_spending',
      sourceRef: null,
      grantedAt: 0,
      monthKey: getCurrentBrasiliaMonthKey(),
      monthSpent: 0,
      cycleStartedAt: 0,
      cycleExpiresAt: 0,
      cycleSpent: 0,
      updatedAt: Date.now(),
      isActive: false,
      daysRemaining: 0,
      cycleDaysRemaining: 0,
      hasActiveCycle: false,
    };
  }

  const now = Date.now();
  const level = Number(val.level || 0);
  const expiresAt = Number(val.expiresAt || 0);
  const isActive = Boolean(level > 0 && expiresAt > now);
  const daysRemaining = isActive ? Math.max(1, Math.ceil((expiresAt - now) / (24 * 60 * 60 * 1000))) : 0;

  const cycleStartedAt = Number(val.cycleStartedAt || 0);
  const cycleExpiresAt = Number(val.cycleExpiresAt || 0);
  const hasActiveCycle = Boolean(cycleStartedAt > 0 && cycleExpiresAt > now);
  const cycleDaysRemaining = hasActiveCycle
    ? Math.max(1, Math.ceil((cycleExpiresAt - now) / (24 * 60 * 60 * 1000)))
    : 0;

  const cycleSpent = hasActiveCycle
    ? (typeof val.cycleSpent === 'number' ? val.cycleSpent : Number(val.monthSpent || 0))
    : (val.monthKey === getCurrentBrasiliaMonthKey() ? Number(val.monthSpent || 0) : 0);

  return {
    level,
    tierId: String(val.tierId || level || '0'),
    tierName: val.tierName || (level === 1 ? 'Bronze' : level === 2 ? 'Prata' : ''),
    discountPercent: Number(val.discountPercent || (level === 1 ? 0.5 : level === 2 ? 1.0 : 0)),
    expiresAt,
    source: val.source || 'monthly_spending',
    sourceRef: val.sourceRef || null,
    grantedAt: Number(val.grantedAt || 0),
    monthKey: val.monthKey || getCurrentBrasiliaMonthKey(),
    monthSpent: cycleSpent,
    cycleStartedAt,
    cycleExpiresAt,
    cycleSpent,
    cycleDaysRemaining,
    hasActiveCycle,
    updatedAt: Number(val.updatedAt || now),
    isActive,
    daysRemaining,
  };
}

export function getCachedVip(userId) {
  if (!userId) return null;
  if (memoryVipCache.has(userId)) {
    return memoryVipCache.get(userId);
  }
  try {
    if (typeof window !== 'undefined') {
      const raw = localStorage.getItem(`${VIP_CACHE_PREFIX}${userId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        const formatted = formatVipRecord(parsed);
        memoryVipCache.set(userId, formatted);
        return formatted;
      }
    }
  } catch (err) {
    console.warn('[vipService] Erro ao ler cache local de VIP:', err);
  }
  return null;
}

export function setCachedVip(userId, data) {
  if (!userId || !data) return;
  const formatted = formatVipRecord(data);
  memoryVipCache.set(userId, formatted);
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(`${VIP_CACHE_PREFIX}${userId}`, JSON.stringify(formatted));
    }
  } catch {}
}

/**
 * Busca VIP pontual do cliente no Realtime Database (0 Firestore reads)
 */
export async function fetchUserVip(userId) {
  if (!userId) return formatVipRecord(null);

  try {
    if (rtdb) {
      const snap = await get(ref(rtdb, `users/${userId}/vip`));
      if (snap.exists()) {
        const formatted = formatVipRecord(snap.val());
        setCachedVip(userId, formatted);
        return formatted;
      }
    }
  } catch (err) {
    console.warn('[vipService] RTDB pontual indisponível para VIP:', err);
  }

  const cached = getCachedVip(userId);
  if (cached) return cached;

  return formatVipRecord(null);
}

/**
 * Assina atualizações em tempo real dos dados VIP do cliente no RTDB
 */
export function subscribeUserVip(userId, onUpdate) {
  if (!userId || !rtdb) return () => {};

  const cached = getCachedVip(userId);
  if (cached && typeof onUpdate === 'function') {
    onUpdate(cached);
  }

  let active = true;
  let unsub = null;
  const vipRef = ref(rtdb, `users/${userId}/vip`);

  const connect = () => {
    if (unsub || !active) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    try {
      unsub = onValue(
        vipRef,
        (snap) => {
          if (!active) return;
          if (snap.exists()) {
            const formatted = formatVipRecord(snap.val());
            setCachedVip(userId, formatted);
            if (typeof onUpdate === 'function') onUpdate(formatted);
          } else {
            const emptyVip = formatVipRecord(null);
            setCachedVip(userId, emptyVip);
            if (typeof onUpdate === 'function') onUpdate(emptyVip);
          }
        },
        (err) => {
          console.warn('[vipService] Erro no listener de VIP:', err);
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

/**
 * Normaliza e sanitiza o mapa/lista de tiers VIP vindos do RTDB ou de cache local.
 * Protege contra serialização em array do Firebase (onde index 0 é null) e valores nulos/inválidos.
 */
export function normalizeVipTiers(rawTiers) {
  const result = { ...DEFAULT_VIP_TIERS };
  if (!rawTiers) return result;

  const rawList = Array.isArray(rawTiers)
    ? rawTiers.filter(Boolean)
    : Object.values(rawTiers).filter(Boolean);

  for (const tier of rawList) {
    if (!tier || typeof tier !== 'object') continue;
    const level = Number(tier.level || 0);
    if (level > 0) {
      result[String(level)] = {
        level,
        key: tier.key || (level === 1 ? 'bronze' : level === 2 ? 'silver' : `tier_${level}`),
        name: tier.name || (level === 1 ? 'Bronze' : level === 2 ? 'Prata' : `VIP ${level}`),
        badgeColor: tier.badgeColor || (level === 1 ? 'bronze' : level === 2 ? 'silver' : 'gold'),
        discountPercent: Number(tier.discountPercent ?? (level === 1 ? 0.5 : level === 2 ? 1.0 : 0)),
        minSpentMonthly: Number(tier.minSpentMonthly || (level === 1 ? 3000 : level === 2 ? 5000 : 10000)),
        accumulationDays: Number(tier.accumulationDays || 30),
        defaultValidityDays: Number(tier.defaultValidityDays || 15),
        active: tier.active !== false,
      };
    }
  }

  return result;
}

/**
 * Calcula a progressão do cliente para o próximo nível com base nas configurações vigentes.
 */
export function calculateVipProgress(userVip, vipConfig) {
  const tiersMap = normalizeVipTiers(vipConfig?.tiers);

  const currentMonthKey = getCurrentBrasiliaMonthKey();
  const currentLevel = userVip?.isActive ? Number(userVip?.level || 0) : 0;
  const hasActiveCycle = Boolean(userVip?.hasActiveCycle);
  const rawCycleSpent = hasActiveCycle
    ? (userVip?.cycleSpent ?? userVip?.monthSpent ?? 0)
    : (userVip?.monthKey === currentMonthKey ? (userVip?.monthSpent || 0) : 0);
  const cycleSpent = Number.isFinite(Number(rawCycleSpent)) ? Math.max(0, Number(rawCycleSpent)) : 0;
  const cycleDaysRemaining = hasActiveCycle
    ? Math.max(0, Number(userVip?.cycleDaysRemaining || 0))
    : 0;

  // Lista de tiers ativos ordenados por meta de gasto crescente (blindado contra nulls)
  const activeTiers = Object.values(tiersMap)
    .filter((t) => t && typeof t === 'object' && t.active !== false && Number(t.minSpentMonthly) > 0)
    .sort((a, b) => Number(a.minSpentMonthly) - Number(b.minSpentMonthly));

  // Encontra o próximo nível a ser alcançado
  const nextTier = activeTiers.find((t) => Number(t.level) > currentLevel) || null;
  const currentTier = activeTiers.find((t) => Number(t.level) === currentLevel) || null;

  if (!nextTier) {
    const targetMinSpent = Number(currentTier?.minSpentMonthly) || 5000;
    return {
      hasMaxTier: true,
      currentTier,
      nextTier: null,
      monthSpent: cycleSpent,
      cycleSpent,
      hasActiveCycle,
      cycleDaysRemaining,
      targetMinSpent,
      missingAmount: 0,
      progressPercent: 100,
      monthKey: currentMonthKey,
    };
  }

  const targetMinSpent = Number(nextTier.minSpentMonthly) || 3000;
  const baseSpent = currentTier ? (Number(currentTier.minSpentMonthly) || 0) : 0;
  const missingAmount = Math.max(0, targetMinSpent - cycleSpent);

  // Progresso relativo ao degrau ou absoluto sobre a meta
  let progressPercent = 0;
  if (targetMinSpent > baseSpent) {
    const range = targetMinSpent - baseSpent;
    const progressInRange = Math.max(0, cycleSpent - baseSpent);
    progressPercent = Math.min(100, Math.max(0, Math.round((progressInRange / range) * 100)));
  } else {
    progressPercent = Math.min(100, Math.max(0, Math.round((cycleSpent / targetMinSpent) * 100)));
  }

  if (!Number.isFinite(progressPercent)) progressPercent = 0;

  return {
    hasMaxTier: false,
    currentTier,
    nextTier,
    monthSpent: cycleSpent,
    cycleSpent,
    hasActiveCycle,
    cycleDaysRemaining: hasActiveCycle ? cycleDaysRemaining : (Number(nextTier.accumulationDays) || 30),
    targetMinSpent,
    missingAmount,
    progressPercent,
    monthKey: currentMonthKey,
  };
}
