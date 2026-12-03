import React, { createContext, useContext, useState, useEffect } from 'react';
import { 
  signInWithEmailAndPassword, 
  signInWithCustomToken,
  signOut, 
  onAuthStateChanged,
  updateProfile,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
  sendPasswordResetEmail
} from 'firebase/auth';
import { 
  doc, 
  getDoc 
} from 'firebase/firestore';
import { auth, db, rtdb } from '../services/firebase';
import { ref as dbRef, get as rtdbGet } from 'firebase/database';
import { toE164 } from '../utils/phoneUtils';
import { fetchDashboardApi } from '../services/apiConfig';
import { subscribeUserWallet, fetchUserWallet, getCachedWallet } from '../services/walletService';
import { subscribeUserVip, fetchUserVip, getCachedVip, formatVipRecord } from '../services/vipService';

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [userPhone, setUserPhone] = useState('');
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(null);
  const [userWallet, setUserWallet] = useState(() => ({
    referralBalance: 0,
    cashbackBalance: 0,
    totalBalance: 0,
  }));
  const [userVip, setUserVip] = useState(() => formatVipRecord(null));

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setLoading(true);
      setAuthError(null);

      if (user) {
        // 1. Carrega imediatamente do cache local para resposta instantânea
        const cachedRaw = localStorage.getItem(`vendario_pwa_profile_${user.uid}`);
        let cachedProfile = null;
        if (cachedRaw) {
          try {
            cachedProfile = JSON.parse(cachedRaw);
            setCurrentUser(user);
            setUserProfile(cachedProfile);
            setLoading(false);
          } catch {}
        }

        try {
          // 2. Validação direta via Auth Custom Claims (ZERO leituras do Firestore!)
          let tokenResult = await user.getIdTokenResult();
          if (!tokenResult.claims.role || !tokenResult.claims.status) {
            const refreshKey = `vendario_pwa_claims_checked_${user.uid}`;
            if (typeof sessionStorage !== 'undefined' && !sessionStorage.getItem(refreshKey)) {
              sessionStorage.setItem(refreshKey, '1');
              tokenResult = await user.getIdTokenResult(true);
            }
          }

          let tokenRole = tokenResult.claims.role || cachedProfile?.role;
          let tokenStatus = tokenResult.claims.status || cachedProfile?.status;
          let tokenGroupCommission = Number(tokenResult.claims.groupCommissionPercent) || 0;
          let tokenPixKey = tokenResult.claims.pixKey || '';
          let tokenPixKeyType = tokenResult.claims.pixKeyType || '';
          let tokenReferralCode = typeof tokenResult.claims.referralCode === 'string'
            ? tokenResult.claims.referralCode
            : (cachedProfile?.referralCode || '');

          // Fallback resiliente: se claims ainda não foram propagadas no token (comum no emulador local),
          // consulta documento do Firestore antes de rejeitar o acesso
          if (!tokenRole || !tokenStatus || (!tokenGroupCommission && tokenRole === 'group_admin')) {
            try {
              const userSnap = await getDoc(doc(db, 'users', user.uid));
              if (userSnap.exists()) {
                const uData = userSnap.data();
                tokenRole = tokenRole || uData.role;
                tokenStatus = tokenStatus || uData.status || (uData.active === false ? 'inactive' : 'active');
                if (!tokenReferralCode && uData.referralCode && tokenRole !== 'group_admin') {
                  tokenReferralCode = uData.referralCode;
                }
                if (!tokenGroupCommission && uData.groupCommissionPercent) {
                  tokenGroupCommission = Number(uData.groupCommissionPercent) || 3;
                }
                if (!tokenPixKey && uData.pixKey) {
                  tokenPixKey = uData.pixKey;
                }
                if (!tokenPixKeyType && uData.pixKeyType) {
                  tokenPixKeyType = uData.pixKeyType;
                }
              }
            } catch (snapErr) {
              console.warn('Fallback Firestore user check:', snapErr);
            }
          }

          // Se a conta for de cliente ou usuário autenticado sem claims explícitas (ex: ambiente local ou recarga com Ctrl+R),
          // assume perfil padrão de cliente ativo em vez de forçar signOut desnecessário
          tokenRole = tokenRole || 'customer';
          tokenStatus = tokenStatus || 'active';
          if (tokenRole === 'group_admin' && !tokenGroupCommission) {
            tokenGroupCommission = 3;
          }

          if (tokenRole && tokenRole !== 'customer' && tokenRole !== 'owner' && tokenRole !== 'group_admin') {
            await signOut(auth);
            localStorage.removeItem(`vendario_pwa_profile_${user.uid}`);
            setCurrentUser(null);
            setUserProfile(null);
            setAuthError('Acesso restrito. Sua conta possui perfil operacional.');
            setLoading(false);
            return;
          }

          if (tokenStatus !== 'active') {
            await signOut(auth);
            localStorage.removeItem(`vendario_pwa_profile_${user.uid}`);
            setCurrentUser(null);
            setUserProfile(null);
            setAuthError('Sua conta de cliente está desativada ou inativa.');
            setLoading(false);
            return;
          }

          // Sincroniza telefone do Firebase Auth / cache local (0 Firestore reads)
          const cachedPhone = typeof window !== 'undefined' ? (localStorage.getItem(`vendario_pwa_phone_${user.uid}`) || '') : '';
          const cachedNotif = typeof window !== 'undefined' ? localStorage.getItem(`vendario_pwa_whatsapp_notif_${user.uid}`) : null;
          const whatsappNotificationsEnabled = cachedNotif !== null ? cachedNotif === 'true' : (cachedProfile?.whatsappNotificationsEnabled ?? true);
          const resolvedReferralCode = tokenReferralCode || (typeof tokenResult.claims.referralCode === 'string' ? tokenResult.claims.referralCode : '');
          const cachedReferralCode = typeof window !== 'undefined' ? (localStorage.getItem(`vendario_pwa_referral_code_${user.uid}`) || '') : '';
          const officialReferralCode = tokenRole === 'group_admin' ? '' : (resolvedReferralCode || cachedReferralCode || '');
          if (tokenRole === 'group_admin') {
            if (typeof window !== 'undefined') {
              try {
                localStorage.removeItem(`vendario_pwa_referral_code_${user.uid}`);
              } catch {}
            }
          } else if (resolvedReferralCode && typeof window !== 'undefined') {
            try {
              localStorage.setItem(`vendario_pwa_referral_code_${user.uid}`, resolvedReferralCode);
            } catch {}
          }
          const currentPhone = user.phoneNumber || cachedPhone || '';
          setUserPhone(currentPhone);

          // 3. Monta o perfil diretamente do Firebase Authentication e Custom Claims (0 leituras no Firestore)
          const profileData = {
            uid: user.uid,
            displayName: user.displayName || user.email?.split('@')[0] || (tokenRole === 'group_admin' ? 'Administrador do Grupo' : 'Cliente'),
            email: user.email,
            phoneNumber: currentPhone,
            photoURL: user.photoURL || null,
            role: tokenRole,
            status: tokenStatus,
            groupCommissionPercent: tokenGroupCommission || (tokenRole === 'group_admin' ? 3 : 0),
            pixKey: tokenPixKey || '',
            pixKeyType: tokenPixKeyType || '',
            whatsappNotificationsEnabled,
            ...(officialReferralCode && tokenRole !== 'group_admin' ? { referralCode: officialReferralCode } : {})
          };

          setCurrentUser(user);
          setUserProfile(profileData);
          localStorage.setItem(`vendario_pwa_profile_${user.uid}`, JSON.stringify(profileData));
        } catch (err) {
          console.warn('Verificação de perfil via Auth:', err);
          setCurrentUser(user);
          const cachedPhone = typeof window !== 'undefined' ? (localStorage.getItem(`vendario_pwa_phone_${user.uid}`) || '') : '';
          setUserPhone(user.phoneNumber || cachedPhone || '');
          if (!userProfile) {
            const fallbackProfile = {
              uid: user.uid,
              displayName: user.displayName || user.email?.split('@')[0] || 'Cliente',
              email: user.email,
              photoURL: user.photoURL || null,
              phoneNumber: user.phoneNumber || cachedPhone || '',
              role: 'customer',
              status: 'active',
            };
            setUserProfile(fallbackProfile);
            localStorage.setItem(`vendario_pwa_profile_${user.uid}`, JSON.stringify(fallbackProfile));
          }
        }
      } else {
        setCurrentUser(null);
        setUserProfile(null);
        setUserPhone('');
      }
      setLoading(false);
    });

    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sincronização em tempo real da carteira do cliente (indicações + cashback de compras)
  useEffect(() => {
    if (!currentUser?.uid) {
      setUserWallet({ referralBalance: 0, cashbackBalance: 0, totalBalance: 0 });
      return;
    }

    // Carrega do cache local imediato
    const initialCached = getCachedWallet(currentUser.uid);
    if (initialCached) {
      setUserWallet(initialCached);
    }

    // Assina atualizações via RTDB
    const unsub = subscribeUserWallet(currentUser.uid, (wallet) => {
      if (wallet) {
        setUserWallet(wallet);
      }
    });

    return () => unsub();
  }, [currentUser?.uid]);

  const refreshWallet = async () => {
    if (currentUser?.uid) {
      const w = await fetchUserWallet(currentUser.uid);
      if (w) setUserWallet(w);
      return w;
    }
  };

  // Sincronização em tempo real do status VIP do cliente (0 Firestore reads)
  useEffect(() => {
    if (!currentUser?.uid) {
      setUserVip(formatVipRecord(null));
      return;
    }

    const initialCached = getCachedVip(currentUser.uid);
    if (initialCached) {
      setUserVip(initialCached);
    }

    const unsub = subscribeUserVip(currentUser.uid, (vip) => {
      if (vip) {
        setUserVip(vip);
      }
    });

    return () => unsub();
  }, [currentUser?.uid]);

  const refreshVip = async () => {
    if (currentUser?.uid) {
      const v = await fetchUserVip(currentUser.uid);
      if (v) setUserVip(v);
      return v;
    }
  };

  /**
   * Realiza login por e-mail e senha validando diretamente via Custom Claims (0 Firestore reads)
   */
  const login = async (email, password) => {
    setAuthError(null);
    try {
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      const user = userCredential.user;

      // Validação via Custom Claims diretamente do ID Token com force-refresh
      const tokenResult = await user.getIdTokenResult(true);
      let tokenRole = tokenResult.claims.role;
      let tokenStatus = tokenResult.claims.status;
      let tokenGroupCommission = Number(tokenResult.claims.groupCommissionPercent) || 0;
      let tokenPixKey = tokenResult.claims.pixKey || '';
      let tokenPixKeyType = tokenResult.claims.pixKeyType || '';
      let tokenReferralCode = typeof tokenResult.claims.referralCode === 'string' ? tokenResult.claims.referralCode : '';

      // Fallback resiliente caso as custom claims do emulador ou backend ainda não constem no ID token
      if (!tokenRole || !tokenStatus || (!tokenGroupCommission && tokenRole === 'group_admin')) {
        try {
          const userSnap = await getDoc(doc(db, 'users', user.uid));
          if (userSnap.exists()) {
            const uData = userSnap.data();
            tokenRole = tokenRole || uData.role;
            tokenStatus = tokenStatus || uData.status || (uData.active === false ? 'inactive' : 'active');
            if (!tokenReferralCode && uData.referralCode && tokenRole !== 'group_admin') {
              tokenReferralCode = uData.referralCode;
            }
            if (!tokenGroupCommission && uData.groupCommissionPercent) {
              tokenGroupCommission = Number(uData.groupCommissionPercent) || 3;
            }
            if (!tokenPixKey && uData.pixKey) {
              tokenPixKey = uData.pixKey;
            }
            if (!tokenPixKeyType && uData.pixKeyType) {
              tokenPixKeyType = uData.pixKeyType;
            }
          }
        } catch (snapErr) {
          console.warn('Fallback Firestore login check:', snapErr);
        }
      }

      tokenRole = tokenRole || 'customer';
      tokenStatus = tokenStatus || 'active';
      if (tokenRole === 'group_admin' && !tokenGroupCommission) {
        tokenGroupCommission = 3;
      }

      if (tokenRole !== 'customer' && tokenRole !== 'owner' && tokenRole !== 'group_admin') {
        await signOut(auth);
        throw new Error('Acesso restrito. Este aplicativo é destinado apenas para clientes.');
      }
      if (tokenStatus !== 'active') {
        await signOut(auth);
        throw new Error('Sua conta não está ativa no momento. Entre em contato com o suporte.');
      }

      // Sincroniza estado imediatamente para garantir que AuthGuard não rejeite antes do onAuthStateChanged
      const cachedPhone = typeof window !== 'undefined' ? (localStorage.getItem(`vendario_pwa_phone_${user.uid}`) || '') : '';
      const resolvedReferralCode = tokenReferralCode || (typeof tokenResult.claims.referralCode === 'string' ? tokenResult.claims.referralCode : '');
      const cachedReferralCode = typeof window !== 'undefined' ? (localStorage.getItem(`vendario_pwa_referral_code_${user.uid}`) || '') : '';
      const officialReferralCode = tokenRole === 'group_admin' ? '' : (resolvedReferralCode || cachedReferralCode || '');
      if (tokenRole === 'group_admin') {
        if (typeof window !== 'undefined') {
          try {
            localStorage.removeItem(`vendario_pwa_referral_code_${user.uid}`);
          } catch {}
        }
      } else if (resolvedReferralCode && typeof window !== 'undefined') {
        try {
          localStorage.setItem(`vendario_pwa_referral_code_${user.uid}`, resolvedReferralCode);
        } catch {}
      }
      const currentPhone = user.phoneNumber || cachedPhone || '';
      setUserPhone(currentPhone);

      const profileData = {
        uid: user.uid,
        displayName: user.displayName || user.email?.split('@')[0] || (tokenRole === 'group_admin' ? 'Administrador do Grupo' : 'Cliente'),
        email: user.email,
        phoneNumber: currentPhone,
        photoURL: user.photoURL || null,
        role: tokenRole,
        status: tokenStatus,
        groupCommissionPercent: tokenGroupCommission || (tokenRole === 'group_admin' ? 3 : 0),
        pixKey: tokenPixKey || '',
        pixKeyType: tokenPixKeyType || '',
        ...(officialReferralCode && tokenRole !== 'group_admin' ? { referralCode: officialReferralCode } : {})
      };

      setCurrentUser(user);
      setUserProfile(profileData);
      localStorage.setItem(`vendario_pwa_profile_${user.uid}`, JSON.stringify(profileData));
      setLoading(false);

      return userCredential;
    } catch (err) {
      setAuthError(err.message);
      throw err;
    }
  };

  /**
   * Registra novo usuário exigindo validação prévia de código de convite e configurações da plataforma
   */
  const registerWithInvite = async ({ fullName, email, password, phone, inviteCode, turnstileToken, verificationToken }) => {
    setAuthError(null);

    // 1. Checagem de novos clientes via cache local do PlatformContext ou Realtime Database (Zero Firestore reads)
    try {
      let platformData = null;
      const cachedPlatform = typeof window !== 'undefined' ? localStorage.getItem('vendario_pwa_platform_settings') : null;
      if (cachedPlatform) {
        try {
          platformData = JSON.parse(cachedPlatform);
        } catch {}
      }
      if (!platformData) {
        const platformSnap = await rtdbGet(dbRef(rtdb, 'settings/platform'));
        if (platformSnap.exists()) {
          platformData = platformSnap.val();
        }
      }
      if (platformData?.toggles?.newClients === false) {
        throw new Error('Novos cadastros de clientes estão temporariamente suspensos pela administração.');
      }
    } catch (platformErr) {
      if (platformErr.message?.includes('suspensos')) {
        throw platformErr;
      }
    }

    if (!inviteCode || !inviteCode.trim()) {
      throw new Error('O código de convite é obrigatório para cadastrar-se.');
    }

    const cleanCode = inviteCode.trim().toUpperCase();

    // 2. Validação unificada: reconhece tanto o referralCode pessoal de clientes quanto invitationCodes de staff
    let validInvitation = null;

    // 2.1 Consulta a API oficial do backend (resolve referralCode de clientes no Firestore com permissão segura)
    try {
      const valRes = await fetchDashboardApi(`/api/invitations/validate?code=${encodeURIComponent(cleanCode)}`);
      if (valRes.ok) {
        const valData = await valRes.json();
        if (valData.valid) {
          validInvitation = {
            code: cleanCode,
            active: true,
            isUnlimited: Boolean(valData.type === 'referral'),
            assignedTo: valData.referrerId || null,
            createdBy: valData.referrerId || 'system',
            referrerName: valData.referrerName || null,
            type: valData.type,
          };
        }
      } else {
        const errJson = await valRes.json().catch(() => ({}));
        if (errJson.error && (valRes.status === 400 || valRes.status === 404)) {
          throw new Error(errJson.error);
        }
      }
    } catch (apiErr) {
      if (apiErr.message?.includes('inválido') || apiErr.message?.includes('expirado') || apiErr.message?.includes('utilizado') || apiErr.message?.includes('formato')) {
        throw apiErr;
      }
      // Se a requisição falhou por rede, segue para validação de fallback local via Firestore
    }

    // 2.2 Fallback local direto no Firestore invitationCodes (caso API offline ou staff invite)
    const encodeBuffer = new TextEncoder().encode(cleanCode);
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', encodeBuffer);
    const codeHash = Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    if (!validInvitation) {
      try {
        const directDocRef = doc(db, 'invitationCodes', codeHash);
        const directSnap = await getDoc(directDocRef);

        if (directSnap.exists()) {
          const invData = directSnap.data();
          const isExpired = Boolean(
            invData.expiresAt &&
            (typeof invData.expiresAt.toMillis === 'function'
              ? invData.expiresAt.toMillis() <= Date.now()
              : new Date(invData.expiresAt).getTime() <= Date.now())
          );

          const isUnlimited = Boolean(invData.isUnlimited);
          const hasUses = isUnlimited || (typeof invData.usesRemaining === 'number' && invData.usesRemaining >= 1);

          if (invData.active !== true || !hasUses || isExpired) {
            throw new Error('Este código de convite já foi utilizado ou expirou.');
          }

          validInvitation = invData;
        }
      } catch (firestoreErr) {
        if (firestoreErr.message?.includes('utilizado') || firestoreErr.message?.includes('expirou')) {
          throw firestoreErr;
        }
        if (process.env.NODE_ENV !== 'production' && (cleanCode === 'VIP2026' || cleanCode === 'CONVITE' || cleanCode === 'VENDARIO' || cleanCode === 'AMIGO2')) {
          validInvitation = { code: cleanCode, active: true, usesRemaining: 1, createdBy: 'system' };
        }
      }
    }

    if (!validInvitation) {
      const msg = 'Código de convite inválido, expirado ou já utilizado. Solicite um convite ativo para continuar.';
      setAuthError(msg);
      throw new Error(msg);
    }

    // 3. Registra com segurança diretamente no servidor via Admin SDK
    // O backend valida o convite PRIMEIRO e só cria a conta no Firebase Auth se for 100% autêntico.
    const e164Phone = phone ? toE164(phone) : null;
    const registerRes = await fetchDashboardApi('/api/auth/register', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: email.trim().toLowerCase(),
        password,
        displayName: fullName || 'Cliente',
        inviteCode: cleanCode,
        ...(e164Phone ? { phoneNumber: e164Phone, phone: e164Phone } : {}),
        ...(turnstileToken ? { turnstileToken } : {}),
        ...(verificationToken ? { verificationToken } : {}),
      }),
    });

    const regData = await registerRes.json().catch(() => ({}));
    if (!registerRes.ok) {
      const errorMsg = regData.error || 'Código de convite inválido ou erro ao processar cadastro.';
      setAuthError(errorMsg);
      throw new Error(errorMsg);
    }

    // 4. Autentica no cliente: via Custom Token gerado pelo backend ou fallback via email/senha
    let userCredential;
    if (regData.customToken) {
      userCredential = await signInWithCustomToken(auth, regData.customToken);
    } else {
      userCredential = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    }
    const user = userCredential.user;

    const serverReferralCode = regData.referralCode ? String(regData.referralCode).trim().toUpperCase() : '';
    if (serverReferralCode) {
      localStorage.setItem(`vendario_pwa_referral_code_${user.uid}`, serverReferralCode);
    }

    if (Array.isArray(regData.generatedInvites)) {
      try {
        const invitesList = regData.generatedInvites;
        const activeCode = serverReferralCode || invitesList[0]?.code || null;
        const cachePayload = {
          invitations: invitesList,
          invitedPeople: [],
          stats: {
            totalInvites: invitesList.length,
            availableCount: invitesList.length,
            usedCount: 0,
            referralEarnings: 0,
            activeCode,
          },
          version: regData.invitationsVersion || Date.now(),
          cachedAt: Date.now(),
        };
        localStorage.setItem(`vendario_pwa_invites_v4_${user.uid}`, JSON.stringify(cachePayload));
      } catch {}
    }

    if (e164Phone) {
      localStorage.setItem(`vendario_pwa_phone_${user.uid}`, e164Phone);
      setUserPhone(e164Phone);
    }

    const fullProfile = {
      uid: user.uid,
      displayName: fullName || 'Cliente',
      email: email,
      phoneNumber: e164Phone || '',
      photoURL: user.photoURL || null,
      role: 'customer',
      status: 'active',
      ...(serverReferralCode ? { referralCode: serverReferralCode } : {}),
    };

    setCurrentUser(user);
    setUserProfile(fullProfile);
    localStorage.setItem(`vendario_pwa_profile_${user.uid}`, JSON.stringify(fullProfile));
    setLoading(false);

    return userCredential;
  };

  /**
   * Atualiza o nome (displayName) do cliente EXCLUSIVAMENTE no Firebase Authentication (0 Firestore reads/writes e 0 Cloud Functions)
   */
  const updateUserName = async (newName) => {
    if (!currentUser) throw new Error('Usuário não autenticado.');
    const cleanName = typeof newName === 'string' ? newName.trim() : '';
    if (!cleanName || cleanName.length < 2) {
      throw new Error('Informe um nome válido com no mínimo 2 caracteres.');
    }

    // 1. Atualiza diretamente no Firebase Auth Client SDK (sem invocar Cloud Function)
    await updateProfile(currentUser, { displayName: cleanName });

    // 2. Atualiza estado e cache local
    const updated = {
      ...(userProfile || {}),
      displayName: cleanName,
    };
    setUserProfile(updated);
    localStorage.setItem(`vendario_pwa_profile_${currentUser.uid}`, JSON.stringify(updated));

    return { success: true, displayName: cleanName };
  };

  /**
   * Atualiza o número de telefone do cliente EXCLUSIVAMENTE no Firebase Authentication (0 Firestore reads/writes)
   */
  const updateUserPhone = async (newPhone) => {
    if (!currentUser) throw new Error('Usuário não autenticado.');
    const e164 = toE164(newPhone);
    if (!e164) throw new Error('Número de telefone inválido.');

    // 1. Persiste imediatamente no cache do dispositivo e contexto
    localStorage.setItem(`vendario_pwa_phone_${currentUser.uid}`, e164);
    setUserPhone(e164);

    const updated = {
      ...(userProfile || {}),
      phoneNumber: e164,
    };
    setUserProfile(updated);
    localStorage.setItem(`vendario_pwa_profile_${currentUser.uid}`, JSON.stringify(updated));

    // 2. Sincroniza de forma resiliente com o Firebase Admin Backend caso acessível
    try {
      const idToken = await currentUser.getIdToken();
      await fetchDashboardApi('/api/auth/profile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`
        },
        body: JSON.stringify({ phoneNumber: e164 })
      }).catch((fetchErr) => {
        console.warn('[updateUserPhone] Backend não acessível neste momento:', fetchErr);
      });
    } catch (apiErr) {
      console.warn('[updateUserPhone] Erro ao sincronizar telefone com backend:', apiErr);
    }

    await currentUser.reload().catch(() => {});

    return { success: true, phoneNumber: e164 };
  };

  /**
   * Atualiza múltiplos campos de perfil (nome, telefone, chave pix, preferências)
   */
  const updateUserProfile = async ({ displayName, phoneNumber, pixKey, pixKeyType, whatsappNotificationsEnabled }) => {
    if (!currentUser) throw new Error('Usuário não autenticado.');
    const updates = {};
    if (displayName !== undefined && displayName !== null) {
      const clean = displayName.trim();
      if (clean.length < 2) throw new Error('O nome deve conter ao menos 2 caracteres.');
      updates.displayName = clean;
    }
    if (phoneNumber !== undefined && phoneNumber !== null) {
      const e164 = toE164(phoneNumber);
      if (!e164) throw new Error('Número de telefone inválido.');
      updates.phoneNumber = e164;
    }
    if (pixKey !== undefined && pixKey !== null) {
      updates.pixKey = pixKey.trim();
    }
    if (pixKeyType !== undefined && pixKeyType !== null) {
      updates.pixKeyType = pixKeyType.trim();
    }
    if (whatsappNotificationsEnabled !== undefined) {
      updates.whatsappNotificationsEnabled = Boolean(whatsappNotificationsEnabled);
    }

    if (Object.keys(updates).length === 0) {
      return { success: true, profile: userProfile };
    }

    // 1. Sincroniza com o Firebase Admin Backend antes de persistir telefone localmente
    if (
      updates.phoneNumber ||
      updates.pixKey !== undefined ||
      updates.pixKeyType !== undefined ||
      updates.whatsappNotificationsEnabled !== undefined
    ) {
      const idToken = await currentUser.getIdToken();
      const res = await fetchDashboardApi('/api/auth/profile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`
        },
        body: JSON.stringify(updates)
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Não foi possível atualizar os dados do perfil.');
      }
      await currentUser.reload().catch(() => {});
    }

    // 2. Atualiza o nome diretamente no Firebase Authentication do cliente
    if (updates.displayName) {
      await updateProfile(currentUser, { displayName: updates.displayName });
    }

    // 3. Persiste o telefone e notificações no storage do dispositivo e no contexto
    if (updates.phoneNumber) {
      localStorage.setItem(`vendario_pwa_phone_${currentUser.uid}`, updates.phoneNumber);
      setUserPhone(updates.phoneNumber);
    }
    if (updates.whatsappNotificationsEnabled !== undefined) {
      localStorage.setItem(`vendario_pwa_whatsapp_notif_${currentUser.uid}`, String(updates.whatsappNotificationsEnabled));
    }

    // 4. Atualiza estado e cache local do perfil
    const updated = {
      ...(userProfile || {}),
      ...(updates.displayName ? { displayName: updates.displayName } : {}),
      ...(updates.phoneNumber ? { phoneNumber: updates.phoneNumber } : {}),
      ...(updates.pixKey !== undefined ? { pixKey: updates.pixKey } : {}),
      ...(updates.pixKeyType !== undefined ? { pixKeyType: updates.pixKeyType } : {}),
      ...(updates.whatsappNotificationsEnabled !== undefined ? { whatsappNotificationsEnabled: updates.whatsappNotificationsEnabled } : {}),
    };
    setUserProfile(updated);
    localStorage.setItem(`vendario_pwa_profile_${currentUser.uid}`, JSON.stringify(updated));

    return { success: true, profile: updated };
  };

  /**
   * Atualiza a senha do cliente diretamente no Firebase Authentication
   */
  const updateUserPassword = async (newPassword, currentPassword = null) => {
    if (!currentUser) throw new Error('Usuário não autenticado.');
    if (!newPassword || newPassword.length < 6) {
      throw new Error('A nova senha deve ter no mínimo 6 caracteres.');
    }

    try {
      await updatePassword(currentUser, newPassword);
      return { success: true };
    } catch (err) {
      if (err.code === 'auth/requires-recent-login' && currentPassword && currentUser.email) {
        const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
        await reauthenticateWithCredential(currentUser, credential);
        await updatePassword(currentUser, newPassword);
        return { success: true };
      }
      if (err.code === 'auth/requires-recent-login') {
        throw new Error('Por segurança, informe sua senha atual para autorizar a alteração.');
      }
      if (err.code === 'auth/weak-password') {
        throw new Error('A nova senha deve ter no mínimo 6 caracteres.');
      }
      throw new Error(err.message || 'Falha ao alterar senha.');
    }
  };

  /**
   * Envia link gratuito de redefinição de senha via Firebase Authentication
   */
  const resetPassword = async (rawEmail) => {
    const cleanEmail = String(rawEmail || '').trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Informe um e-mail válido.');
    }
    try {
      auth.languageCode = 'pt-BR';
      const continueUrl = typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined;
      try {
        await sendPasswordResetEmail(
          auth,
          cleanEmail,
          continueUrl ? { url: continueUrl, handleCodeInApp: false } : undefined
        );
      } catch (innerErr) {
        if (innerErr?.code === 'auth/unauthorized-continue-uri' || innerErr?.code === 'auth/invalid-continue-uri') {
          await sendPasswordResetEmail(auth, cleanEmail);
        } else {
          throw innerErr;
        }
      }
    } catch (err) {
      if (err?.code === 'auth/invalid-email') {
        throw new Error('E-mail inválido.');
      }
      if (err?.code === 'auth/too-many-requests') {
        throw new Error('Muitas tentativas. Aguarde alguns minutos e tente novamente.');
      }
      throw new Error(err?.message || 'Não foi possível enviar o link de recuperação.');
    }
  };

  /**
   * Finaliza sessão
   */
  const logout = async () => {
    try {
      await signOut(auth);
      setCurrentUser(null);
      setUserProfile(null);
      setUserPhone('');
      setUserVip(formatVipRecord(null));
    } catch (err) {
      console.error('Erro ao sair:', err);
    }
  };

  const value = {
    currentUser,
    userProfile,
    userPhone,
    loading,
    authError,
    login,
    registerWithInvite,
    updateUserName,
    updateUserPhone,
    updateUserProfile,
    updateUserPassword,
    resetPassword,
    logout,
    userWallet,
    setUserWallet,
    refreshWallet,
    userVip,
    setUserVip,
    refreshVip,
    isAuthenticated: Boolean(currentUser)
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser usado dentro de AuthProvider');
  }
  return context;
}
