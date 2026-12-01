import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { 
  Gift, 
  Copy, 
  Check, 
  Share2, 
  Users, 
  Wallet, 
  ArrowLeft,
  Sparkles,
  MessageCircle,
  UserCheck
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { 
  loadUserInvitations, 
  getCachedInvitations 
} from '../services/invitationsCache';
import { getPwaPublicOrigin } from '../services/apiConfig';
import { formatPersonName } from '../utils/textUtils';

export default function Referrals() {
  const { currentUser, userProfile, userWallet } = useAuth();
  const navigate = useNavigate();
  const [copiedCode, setCopiedCode] = useState(null);

  // Administrador de Grupo não participa do programa de indicação; redireciona para a tela exclusiva de saldo
  useEffect(() => {
    if (userProfile?.role === 'group_admin') {
      navigate('/saldo', { replace: true });
    }
  }, [userProfile, navigate]);

  // Estado sincronizado com Custom Claims do usuário e cache local persistente
  const verifiedReferralCode = userProfile?.referralCode || (typeof window !== 'undefined' && currentUser?.uid ? localStorage.getItem(`vendario_pwa_referral_code_${currentUser.uid}`) : null);
  const initialCache = currentUser?.uid ? getCachedInvitations(currentUser.uid) : null;
  if (initialCache && !initialCache.stats?.activeCode && verifiedReferralCode) {
    initialCache.stats = { ...(initialCache.stats || {}), activeCode: verifiedReferralCode };
  }
  const [data, setData] = useState(() => initialCache || {
    invitations: [],
    invitedPeople: [],
    stats: {
      totalInvites: 0,
      availableCount: 0,
      usedCount: userProfile?.referralCount || 0,
      referralEarnings: Number(userProfile?.referralEarnings || 0),
      activeCode: verifiedReferralCode || null
    }
  });

  const userProfileRef = useRef(userProfile);
  userProfileRef.current = userProfile;

  useEffect(() => {
    if (!currentUser?.uid) return;

    let mounted = true;

    const syncInvitations = () => {
      void loadUserInvitations(currentUser.uid, userProfileRef.current, (updated) => {
        if (mounted && updated) {
          setData(updated);
        }
      });
    };

    // 1. Carga inicial com verificação pontual de versão no RTDB (serve cache local se idêntico, sem manter WebSocket aberto)
    syncInvitations();

    // 2. Revalida versão pontualmente apenas quando o usuário retorna à aba
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncInvitations();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [currentUser?.uid, userProfile?.referralCode, userProfile?.referralCount]);

  const invitationsList = data.invitations || [];
  // Restringe a exibição de convites e pessoas convidadas a no máximo 10
  const displayedInvitations = invitationsList.slice(0, 10);
  const displayedInvitedPeople = (data.invitedPeople || []).slice(0, 10);

  // Convite real ativo disponível gerado pelo dashboard (usando domínio oficial https://mobile.vendario.net)
  const pwaPublicOrigin = getPwaPublicOrigin();
  const activeCode = data.stats?.activeCode || userProfile?.referralCode || verifiedReferralCode || displayedInvitations.find((i) => i.status === 'available')?.code || null;
  const referralLink = activeCode ? `${pwaPublicOrigin}/register?invite=${encodeURIComponent(activeCode)}` : '';

  const handleCopy = async (text, id = 'primary') => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(id);
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      const input = document.createElement('textarea');
      input.value = text;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopiedCode(id);
      setTimeout(() => setCopiedCode(null), 2000);
    }
  };

  const handleShareWhatsApp = (codeToShare = activeCode) => {
    if (!codeToShare) return;
    const link = `${pwaPublicOrigin}/register?invite=${encodeURIComponent(codeToShare)}`;
    const text = `Olá! Acesse o Vendário pelo meu link de convite:\n👉 ${link}\n\nOu use o código *${codeToShare}* ao criar sua conta.`;
    const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  const handleShareNative = () => {
    if (!activeCode || !referralLink) return;
    if (navigator.share) {
      navigator.share({
        title: 'Convite para o Vendário',
        text: `Cadastre-se no Vendário com meu código ${activeCode} e confira as novidades!`,
        url: referralLink,
      }).catch(() => {});
    } else {
      handleCopy(referralLink, 'link');
    }
  };

  if (userProfile?.role === 'group_admin') {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] p-6 text-center">
        <div className="w-10 h-10 border-3 border-purple-600 border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-sm font-semibold text-slate-700 dark:text-purple-300">
          Redirecionando para seu saldo de comissões...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* Top Header */}
      <div className="flex items-center gap-2 pb-1 border-b border-purple-100 dark:border-purple-900/40">
        <Link
          to="/perfil"
          className="w-9 h-9 rounded-xl bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300 flex items-center justify-center transition active:scale-95"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            Indique e Ganhe
          </h1>
          <p className="text-xs text-slate-500 dark:text-purple-400">
            Acompanhe seus amigos convidados e seus ganhos em comissões
          </p>
        </div>
      </div>

      {/* Banner Principal com a Regra de 2% */}
      <div className="bg-gradient-to-tr from-purple-900 via-purple-800 to-indigo-800 text-white rounded-3xl p-5 shadow-xl relative overflow-hidden border border-purple-500/30">
        <div className="absolute top-0 right-0 w-40 h-40 bg-purple-400/10 rounded-full blur-3xl pointer-events-none" />
        
        <div className="flex items-center justify-between mb-2">
          <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center">
            <Gift className="w-5 h-5 text-purple-200" />
          </div>
          <span className="text-[10px] font-bold uppercase tracking-wider bg-white/20 px-2.5 py-0.5 rounded-full text-purple-100">
            2% de comissão
          </span>
        </div>

        <h2 className="text-lg font-black leading-snug">
          Ganhe <span className="text-amber-300 text-xl font-extrabold">2%</span> em dinheiro em cada compra dos seus amigos!
        </h2>

        <p className="text-xs text-purple-200/90 mt-1 leading-relaxed">
          Sempre que alguém comprar usando o seu convite, 2% do valor cai direto no seu saldo para você usar como quiser.
        </p>
      </div>

      {/* ─── Card de Código Real da Dashboard ─── */}
      <div className="bg-white dark:bg-[#16122c] border border-purple-200 dark:border-purple-900/60 rounded-3xl p-4 sm:p-5 shadow-sm space-y-3.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-700 dark:text-purple-300 uppercase tracking-wider flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>Seu link e código de convite</span>
          </span>
          <span
            className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
              activeCode
                ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                : 'text-amber-600 dark:text-amber-400 bg-amber-500/10'
            }`}
          >
            {activeCode ? 'Convite Ilimitado' : 'Carregando Convite...'}
          </span>
        </div>

        {/* Voucher / Bloco de Código */}
        <div className="p-3 bg-purple-50/70 dark:bg-[#100c22] border-2 border-dashed border-purple-300 dark:border-purple-800 rounded-2xl flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[10px] uppercase font-bold text-slate-400 dark:text-purple-400 block">
              Código
            </span>
            <span
              className={`font-mono text-xl sm:text-2xl font-black tracking-wider ${
                activeCode
                  ? 'text-purple-700 dark:text-purple-300'
                  : 'text-slate-400 dark:text-slate-500 text-base'
              }`}
            >
              {activeCode || 'Carregando...'}
            </span>
          </div>

          <button
            disabled={!activeCode}
            onClick={() => handleCopy(activeCode, 'primary')}
            className={`py-2 px-3.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 active:scale-95 shadow-sm shrink-0 ${
              !activeCode
                ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed shadow-none'
                : copiedCode === 'primary'
                ? 'bg-emerald-600 text-white'
                : 'bg-purple-600 hover:bg-purple-700 text-white shadow-purple-600/30'
            }`}
          >
            {copiedCode === 'primary' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedCode === 'primary' ? 'Copiado!' : 'Copiar'}</span>
          </button>
        </div>

        {/* Botões de Ação Direta (WhatsApp e Compartilhar) */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            disabled={!activeCode}
            onClick={() => handleShareWhatsApp(activeCode)}
            className={`py-2.5 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-md active:scale-95 ${
              activeCode
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed shadow-none'
            }`}
          >
            <MessageCircle className="w-4 h-4" />
            <span>Enviar WhatsApp</span>
          </button>

          <button
            type="button"
            disabled={!activeCode}
            onClick={handleShareNative}
            className={`py-2.5 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 active:scale-95 ${
              activeCode
                ? 'bg-purple-100 hover:bg-purple-200 dark:bg-purple-900/50 dark:hover:bg-purple-900/70 text-purple-700 dark:text-purple-200'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
            }`}
          >
            <Share2 className="w-4 h-4" />
            <span>{copiedCode === 'link' ? 'Link Copiado!' : 'Compartilhar'}</span>
          </button>
        </div>
      </div>

      {/* Estatísticas Rápidas (2 Cards) */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl p-3.5 shadow-sm">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="w-7 h-7 rounded-xl bg-purple-100 dark:bg-purple-900/50 flex items-center justify-center text-purple-600 dark:text-purple-300">
              <Users className="w-3.5 h-3.5" />
            </div>
            <span className="text-xs font-semibold text-slate-500 dark:text-purple-400">Amigos Cadastrados</span>
          </div>
          <span className="text-xl font-black text-slate-900 dark:text-white">
            {data.stats?.usedCount ?? displayedInvitedPeople.length}
          </span>
        </div>

        <div className="bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl p-3.5 shadow-sm">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="w-7 h-7 rounded-xl bg-purple-100 dark:bg-purple-900/50 flex items-center justify-center text-purple-600 dark:text-purple-300">
              <Wallet className="w-3.5 h-3.5" />
            </div>
            <span className="text-xs font-semibold text-slate-500 dark:text-purple-400">Saldo de Comissões</span>
          </div>
          <span className="text-xl font-black text-purple-700 dark:text-purple-300 truncate block">
            R$ {Number(userWallet?.referralBalance ?? data.stats?.referralEarnings ?? 0).toFixed(2)}
          </span>
        </div>
      </div>

      {/* ─── Lista de Amigos Convidados (Exibição Direta sem abas desnecessárias) ─── */}
      <div className="space-y-3 pt-1">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-bold text-slate-800 dark:text-purple-200 uppercase tracking-wider flex items-center gap-1.5">
            <UserCheck className="w-4 h-4 text-purple-600 dark:text-purple-400" />
            <span>Amigos Convidados</span>
          </h3>
          {displayedInvitedPeople.length > 0 && (
            <span className="text-[11px] text-slate-400 dark:text-purple-400">
              {displayedInvitedPeople.length} {displayedInvitedPeople.length === 1 ? 'amigo' : 'amigos'}
            </span>
          )}
        </div>

        {displayedInvitedPeople.length === 0 ? (
          <div className="py-8 text-center bg-white dark:bg-[#16122c] rounded-3xl border border-purple-100 dark:border-purple-900/50 p-6 space-y-2">
            <div className="w-12 h-12 bg-purple-50 dark:bg-purple-950/50 rounded-2xl flex items-center justify-center mx-auto text-purple-600 dark:text-purple-400">
              <Users className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              Nenhum amigo convidado ainda
            </h4>
            <p className="text-xs text-slate-500 dark:text-purple-300/80 max-w-xs mx-auto">
              Compartilhe seu link pelo WhatsApp ou copie o código acima para convidar seus amigos e receber 2% de comissão em dinheiro!
            </p>
            {activeCode && (
              <button
                type="button"
                onClick={() => handleShareWhatsApp(activeCode)}
                className="mt-2 inline-flex items-center gap-1.5 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md shadow-emerald-600/20 transition active:scale-95"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Enviar Convite no WhatsApp</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {displayedInvitedPeople.map((person) => {
              const initials = person.name
                ? person.name.split(' ').slice(0, 2).map((n) => n[0]).join('').toUpperCase()
                : 'C';
              const dateStr = person.joinedAt
                ? new Date(person.joinedAt).toLocaleDateString('pt-BR')
                : 'Recentemente';

              return (
                <div
                  key={person.id}
                  className="p-3 bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl shadow-sm flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300 font-bold text-xs flex items-center justify-center shrink-0">
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {formatPersonName(person.name)}
                      </h4>
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-400 dark:text-purple-400">
                        {person.email && <span className="truncate">{person.email}</span>}
                        {person.email && <span>•</span>}
                        <span>Entrou em {dateStr}</span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full inline-block">
                      Ativo
                    </span>
                    {person.codeUsed && (
                      <span className="text-[9px] font-mono text-slate-400 dark:text-purple-400 block mt-0.5">
                        via {person.codeUsed}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
