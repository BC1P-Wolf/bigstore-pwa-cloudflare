/**
 * invitationsCache.js — Camada de Cache e Persistência Local Inteligente para Convites
 *
 * Otimizado rigorosamente para o Free Tier do Firebase:
 * 1. O app lê primeiro os dados persistidos no dispositivo (localStorage) para render instantâneo.
 * 2. Em seguida, verifica apenas a versão leve do usuário no Realtime Database:
 *      `users/{userId}/invitationsVersion` (Zero leituras no Firestore!).
 * 3. Se a versão local coincidir com a remota (ou offline):
 *      -> Serve diretamente do cache local do dispositivo.
 *      -> ZERO leituras na coleção invitationCodes e users do Firestore!
 * 4. Apenas quando a versão for alterada (novo convite atribuído ou amigo cadastrado):
 *      -> Busca os convites reais do Firestore, atualiza o cache local
 *         e armazena a nova versão registrada.
 */

import { 
  doc, 
  getDoc, 
  getDocFromServer, 
  collection, 
  query, 
  where, 
  limit, 
  getDocs 
} from 'firebase/firestore';
import { ref as rtdbRef, get as rtdbGet } from 'firebase/database';
import { db, rtdb } from './firebase';

const CACHE_KEY_PREFIX = 'vendario_pwa_invites_v4_';

// Memória RAM para evitar layout shift durante a navegação interna
const memoryCache = new Map();

/**
 * Retorna os dados em cache local síncrono imediatamente (0ms de latência)
 */
export function getCachedInvitations(userId) {
  if (!userId) return null;
  if (memoryCache.has(userId)) {
    const mem = memoryCache.get(userId);
    if (!mem?.stats?.activeCode && typeof window !== 'undefined') {
      const fallback = localStorage.getItem(`vendario_pwa_referral_code_${userId}`);
      if (fallback) {
        mem.stats = { ...(mem.stats || {}), activeCode: fallback };
      }
    }
    return mem;
  }
  try {
    if (typeof window !== 'undefined') {
      const raw = localStorage.getItem(`${CACHE_KEY_PREFIX}${userId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (!parsed.stats?.activeCode) {
          const fallback = localStorage.getItem(`vendario_pwa_referral_code_${userId}`);
          if (fallback) {
            parsed.stats = { ...(parsed.stats || {}), activeCode: fallback };
          }
        }
        memoryCache.set(userId, parsed);
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[invitationsCache] Erro ao ler cache local:', err);
  }
  return null;
}

/**
 * Salva os dados no cache local (localStorage e memória)
 */
export function setCachedInvitations(userId, data) {
  if (!userId || !data) return;
  if (data.stats?.activeCode && typeof window !== 'undefined') {
    try {
      localStorage.setItem(`vendario_pwa_referral_code_${userId}`, data.stats.activeCode);
    } catch {}
  }
  memoryCache.set(userId, data);
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(`${CACHE_KEY_PREFIX}${userId}`, JSON.stringify(data));
    }
  } catch (err) {
    console.warn('[invitationsCache] Erro ao salvar cache local:', err);
  }
}

const VERSION_CHECK_COOLDOWN_MS = 60_000; // Cooldown de 60s para evitar leituras repetidas no RTDB
const versionCheckCache = new Map();

/**
 * Obtém a versão remota mais recente dos convites do usuário.
 * Consulta exclusivamente o Realtime Database (RTDB) via leitura pontual (get)
 * para garantir ZERO leituras no Firestore e ZERO conexões WebSocket mantidas abertas.
 */
export async function fetchInvitationsVersion(userId, userProfile, forceRefresh = false) {
  if (!userId) return 0;

  const now = Date.now();
  const lastCheck = versionCheckCache.get(userId);
  if (!forceRefresh && lastCheck && now - lastCheck.at < VERSION_CHECK_COOLDOWN_MS && lastCheck.version >= 0) {
    return lastCheck.version;
  }

  try {
    if (rtdb) {
      const snap = await rtdbGet(rtdbRef(rtdb, `users/${userId}/invitationsVersion`));
      if (snap.exists()) {
        const val = snap.val();
        const parsed = typeof val === 'number' ? val : (Number(val) || 1);
        versionCheckCache.set(userId, { version: parsed, at: now });
        return parsed;
      }
      versionCheckCache.set(userId, { version: 0, at: now });
      return 0;
    }
  } catch (err) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn('[invitationsCache] RTDB version check indisponível:', err);
    }
  }

  if (userProfile?.referralCount !== undefined) {
    return userProfile.referralCount;
  }

  return 0; // Indicador de primeira consulta ou offline
}

/**
 * Mascara e-mail para exibição amigável e segura (ex: carlos***@gmail.com)
 */
export function maskEmail(email) {
  if (!email || typeof email !== 'string') return '';
  const parts = email.split('@');
  if (parts.length !== 2) return email;
  const name = parts[0];
  const domain = parts[1];
  if (name.length <= 2) return `${name}***@${domain}`;
  return `${name.slice(0, 3)}***@${domain}`;
}

/**
 * Busca a lista de pessoas convidadas e status do link de indicação
 * Otimizado com 0 leituras extras no Firestore: busca dados de convidados no RTDB!
 */
export async function fetchInvitationsFromFirestore(userId, userProfile) {
  if (!userId) {
    return { invitations: [], invitedPeople: [], stats: {} };
  }

  let userReferralEarnings = Number(userProfile?.referralEarnings || 0);
  let userReferralCount = Number(userProfile?.referralCount || 0);
  let userPermanentCode = null;

  // 1. Busca pontualmente em users/{userId} no Firestore (Fonte da Verdade Absoluta)
  try {
    let userDocSnap = await getDoc(doc(db, 'users', userId)).catch(() => null);
    if (!userDocSnap?.exists()) {
      try {
        userDocSnap = await getDocFromServer(doc(db, 'users', userId));
      } catch {}
    }

    if (userDocSnap && userDocSnap.exists()) {
      const uData = userDocSnap.data();
      if (uData.referralCode) userPermanentCode = String(uData.referralCode).trim().toUpperCase();
      if (typeof uData.referralEarnings === 'number') userReferralEarnings = uData.referralEarnings;
      if (typeof uData.referralCount === 'number') userReferralCount = uData.referralCount;
    }
  } catch (err) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn('[invitationsCache] Erro ao ler documento users:', err);
    }
  }

  // 2. Se o Firestore não retornou código em users, busca na coleção invitationCodes atribuído ao usuário
  if (!userPermanentCode) {
    try {
      const invCodesRef = collection(db, 'invitationCodes');
      const qAssigned = query(
        invCodesRef,
        where('assignedTo', '==', userId),
        where('active', '==', true),
        limit(5)
      );
      const snapAssigned = await getDocs(qAssigned);
      if (!snapAssigned.empty) {
        const cData = snapAssigned.docs[0].data();
        if (cData.code) {
          userPermanentCode = String(cData.code).trim().toUpperCase();
        }
      }
    } catch (err) {
      if (process.env.NODE_ENV !== 'production') {
        console.warn('[invitationsCache] Erro ao ler fallback em invitationCodes:', err);
      }
    }
  }

  // 3. Fallback de contingência caso esteja offline sem acesso ao banco
  if (!userPermanentCode) {
    userPermanentCode = userProfile?.referralCode || (typeof window !== 'undefined' ? localStorage.getItem(`vendario_pwa_referral_code_${userId}`) : null) || null;
  }

  // 4. Busca a lista de convidados consolidados no RTDB (custa 0 no Firestore e reflete novos amigos)
  const invitedMap = new Map();
  if (rtdb) {
    try {
      const snap = await rtdbGet(rtdbRef(rtdb, `users/${userId}/invitedPeople`));
      if (snap.exists()) {
        const val = snap.val() || {};
        Object.entries(val).forEach(([id, p]) => {
          invitedMap.set(id, {
            id,
            name: p.name || 'Cliente',
            email: maskEmail(p.email),
            codeUsed: p.codeUsed || userPermanentCode || '',
            joinedAt: p.joinedAt || new Date().toISOString(),
            status: p.status || 'Ativo',
          });
        });
      }
    } catch (err) {
      if (process.env.NODE_ENV !== 'production') {
        console.warn('[invitationsCache] Erro ao ler RTDB invitedPeople:', err);
      }
    }
  }

  // Salva no armazenamento local síncrono para render instantâneo subsequente
  if (userPermanentCode && typeof window !== 'undefined') {
    try {
      localStorage.setItem(`vendario_pwa_referral_code_${userId}`, userPermanentCode);
      const cachedProfileRaw = localStorage.getItem(`vendario_pwa_profile_${userId}`);
      if (cachedProfileRaw) {
        const cachedProfile = JSON.parse(cachedProfileRaw);
        if (cachedProfile.referralCode !== userPermanentCode) {
          cachedProfile.referralCode = userPermanentCode;
          localStorage.setItem(`vendario_pwa_profile_${userId}`, JSON.stringify(cachedProfile));
        }
      }
    } catch {}
  }

  const consolidatedInvitedPeople = Array.from(invitedMap.values())
    .sort((a, b) => (b.joinedAt || '').localeCompare(a.joinedAt || ''))
    .slice(0, 10);

  const rawInvitations = userPermanentCode ? [{
    id: `perm_${userPermanentCode}`,
    code: userPermanentCode,
    status: 'available',
    isUnlimited: true,
    createdAt: new Date().toISOString(),
    expiresAt: null,
  }] : [];

  return {
    invitations: rawInvitations,
    invitedPeople: consolidatedInvitedPeople,
    stats: {
      totalInvites: 1,
      availableCount: 999999,
      usedCount: Math.max(consolidatedInvitedPeople.length, userReferralCount),
      referralEarnings: userReferralEarnings,
      activeCode: userPermanentCode,
      isUnlimited: true,
    },
  };
}

/**
 * Função principal: carrega convites usando cache inteligente com versão.
 * 
 * Fluxo:
 * 1. Retorna cache local imediatamente se existir.
 * 2. Em segundo plano, verifica a versão remota.
 * 3. Se a versão remota for idêntica à versão local -> NÃO FAZ NENHUMA LEITURA NO FIRESTORE!
 * 4. Se a versão mudou ou se o cache não possui código ativo -> busca dados reais no Firestore e atualiza o cache local.
 */
export async function loadUserInvitations(userId, userProfile, onUpdate = null, forceRefresh = false) {
  if (!userId) return null;

  const cached = getCachedInvitations(userId);
  if (cached && onUpdate && !forceRefresh) {
    onUpdate(cached);
  }

  try {
    const remoteVersion = await fetchInvitationsVersion(userId, userProfile, forceRefresh);

    const hasValidCodeInCache = Boolean(
      cached?.stats?.activeCode ||
      cached?.invitations?.some((i) => i.status === 'available' && i.code)
    );

    // Se temos cache local com código válido e a versão é a mesma (ou ainda não houve convites), reutiliza por até 6h com ZERO leituras no Firestore
    const isFreshWithoutRemoteVersion =
      remoteVersion === 0 &&
      Boolean(cached?.cachedAt && Date.now() - cached.cachedAt < 6 * 60 * 60 * 1000);

    if (
      !forceRefresh &&
      cached &&
      hasValidCodeInCache &&
      ((cached.version && cached.version === remoteVersion && remoteVersion > 0) || isFreshWithoutRemoteVersion)
    ) {
      return cached;
    }

    // Se não há cache, se a versão mudou ou se o cache estava incompleto (sem código), busca dados atualizados
    const freshData = await fetchInvitationsFromFirestore(userId, userProfile);
    const newVersion = remoteVersion || Date.now();

    const payload = {
      ...freshData,
      version: newVersion,
      cachedAt: Date.now(),
    };

    setCachedInvitations(userId, payload);
    if (onUpdate) {
      onUpdate(payload);
    }

    return payload;
  } catch (err) {
    console.warn('[invitationsCache] Falha ao sincronizar com servidor, servindo cache:', err);
    return cached;
  }
}
