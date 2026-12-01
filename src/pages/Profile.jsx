import React, { useState, useRef, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { usePlatform } from '../contexts/PlatformContext';
import { 
  Gift, 
  Settings as SettingsIcon, 
  LogOut, 
  ChevronRight, 
  ShieldCheck, 
  ShoppingBag,
  Camera,
  Loader2,
  MessageCircle,
  Wallet,
  Sparkles,
  DollarSign,
  Award,
  X,
  Ticket,
  Globe
} from 'lucide-react';
import { calculateVipProgress, normalizeVipTiers } from '../services/vipService';
import { subscribePendingScratchcardsCount, getCachedScratchcards } from '../services/scratchcardService';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { updateProfile } from 'firebase/auth';
import { storage } from '../services/firebase';

export default function Profile() {
  const { currentUser, userProfile, userWallet, userVip, logout } = useAuth();
  const { platformSettings } = usePlatform();
  const navigate = useNavigate();

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [showVipModal, setShowVipModal] = useState(false);
  const [pendingScratchcardsCount, setPendingScratchcardsCount] = useState(() => {
    const cached = getCachedScratchcards(currentUser?.uid);
    return cached.filter((t) => t.status === 'pending').length;
  });
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!currentUser?.uid) return;
    const unsub = subscribePendingScratchcardsCount(currentUser.uid, (count) => {
      setPendingScratchcardsCount(count);
    });
    return () => unsub();
  }, [currentUser?.uid]);

  const isVipSystemEnabled = platformSettings?.toggles?.vipSystem !== false && platformSettings?.vipConfig?.enabled !== false;
  const vipProgress = calculateVipProgress(userVip, platformSettings?.vipConfig);

  const tiersMap = normalizeVipTiers(platformSettings?.vipConfig?.tiers);
  const activeVipTiers = Object.values(tiersMap)
    .filter((t) => t && typeof t === 'object' && t.active !== false && Number(t.minSpentMonthly) > 0)
    .sort((a, b) => Number(a.minSpentMonthly) - Number(b.minSpentMonthly));

  const displayName = userProfile?.displayName || currentUser?.displayName || 'Cliente';
  const email = userProfile?.email || currentUser?.email || '';
  const photoURL = userProfile?.photoURL || currentUser?.photoURL;
  const initial = displayName.charAt(0).toUpperCase();

  const referralBalance = Number(userWallet?.referralBalance ?? userProfile?.referralEarnings ?? 0);
  const cashbackBalance = Number(userWallet?.cashbackBalance ?? 0);
  const totalBalance = Number(userWallet?.totalBalance ?? (referralBalance + cashbackBalance));

  const isGroupAdmin = userProfile?.role === 'group_admin';
  const groupCommissionPercent = Number(userProfile?.groupCommissionPercent) || 3;

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !currentUser?.uid) return;

    setUploadingAvatar(true);
    try {
      // Comprime o avatar no cliente (máx 256x256px, ~10-20KB) para economizar Storage e franquia de download
      const compressed = await new Promise((resolve) => {
        try {
          const img = new window.Image();
          const objectUrl = URL.createObjectURL(file);
          img.onload = () => {
            URL.revokeObjectURL(objectUrl);
            const maxDim = 256;
            let { width, height } = img;
            if (width > maxDim || height > maxDim) {
              const ratio = Math.min(maxDim / width, maxDim / height);
              width = Math.max(1, Math.round(width * ratio));
              height = Math.max(1, Math.round(height * ratio));
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve({ blob: file, ext: 'jpg', contentType: file.type || 'image/jpeg' });
              return;
            }
            ctx.drawImage(img, 0, 0, width, height);
            const testWebp = canvas.toDataURL('image/webp', 0.8);
            const isWebp = testWebp.startsWith('data:image/webp');
            const contentType = isWebp ? 'image/webp' : 'image/jpeg';
            const ext = isWebp ? 'webp' : 'jpg';
            canvas.toBlob(
              (blob) => resolve({ blob: blob || file, ext, contentType }),
              contentType,
              0.8
            );
          };
          img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            resolve({ blob: file, ext: 'jpg', contentType: file.type || 'image/jpeg' });
          };
          img.src = objectUrl;
        } catch {
          resolve({ blob: file, ext: 'jpg', contentType: file.type || 'image/jpeg' });
        }
      });

      const fileRef = storageRef(storage, `users/${currentUser.uid}/avatar.${compressed.ext}`);

      await uploadBytes(fileRef, compressed.blob, {
        contentType: compressed.contentType,
        cacheControl: 'public, max-age=31536000',
      });
      const downloadUrl = await getDownloadURL(fileRef);

      // Atualiza diretamente no Firebase Auth Client SDK (zero leituras/escritas no Firestore e zero Cloud Functions)
      await updateProfile(currentUser, { photoURL: downloadUrl });

      // Atualiza localmente no estado e cache
      if (userProfile) {
        userProfile.photoURL = downloadUrl;
        localStorage.setItem(`vendario_pwa_profile_${currentUser.uid}`, JSON.stringify(userProfile));
      }
    } catch (err) {
      console.warn('Erro ao atualizar foto via Firebase Storage:', err);
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Top Header Card */}
      <div className="bg-gradient-to-r from-purple-800 via-purple-700 to-indigo-700 text-white rounded-3xl p-6 shadow-xl relative overflow-hidden">
        <div className="absolute -top-10 -right-10 w-32 h-32 bg-white/10 rounded-full blur-2xl pointer-events-none" />
        
        <div className="flex items-center gap-4 relative z-10">
          {/* Avatar com upload pelo Firebase Storage */}
          <div className="relative group">
            <div className="w-16 h-16 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center font-black text-2xl border border-white/30 text-white shadow-inner overflow-hidden">
              {photoURL ? (
                <img src={photoURL} alt={displayName} className="w-full h-full object-cover" />
              ) : (
                <span>{initial}</span>
              )}
            </div>

            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingAvatar}
              className="absolute -bottom-1 -right-1 w-6 h-6 rounded-lg bg-purple-600 hover:bg-purple-700 text-white flex items-center justify-center border border-white/40 shadow-md transition active:scale-95"
              aria-label="Trocar foto de perfil"
              title="Trocar foto de perfil"
            >
              {uploadingAvatar ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Camera className="w-3 h-3" />
              )}
            </button>

            <input
              type="file"
              ref={fileInputRef}
              onChange={handleAvatarChange}
              accept="image/*"
              className="hidden"
            />
          </div>

          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-lg font-bold text-white">{displayName}</h2>
              <span className={`text-[10px] border px-2 py-0.5 rounded-full font-bold ${
                isGroupAdmin
                  ? "bg-amber-400/20 text-amber-200 border-amber-400/30"
                  : "bg-emerald-400/20 text-emerald-200 border-emerald-400/30"
              }`}>
                {isGroupAdmin ? 'Administrador de Grupo' : 'Ativo'}
              </span>
            </div>
            <p className="text-xs text-purple-200 mt-0.5">{email}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center gap-1 text-[11px] font-semibold bg-white/15 px-2.5 py-1 rounded-lg">
                <ShieldCheck className="w-3.5 h-3.5 text-purple-300" />
                <span>{isGroupAdmin ? 'Conta de Grupo Credenciada' : 'Conta Verificada'}</span>
              </div>
              {!isGroupAdmin && userVip?.isActive && (
                <div className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg border shadow-sm ${
                  userVip.level === 1
                    ? "bg-amber-400/20 text-amber-200 border-amber-400/30"
                    : userVip.level === 2
                    ? "bg-slate-200/20 text-slate-100 border-slate-300/40"
                    : "bg-yellow-400/20 text-yellow-100 border-yellow-300/40"
                }`}>
                  <Award className="w-3.5 h-3.5" />
                  <span>VIP {userVip.tierName || (userVip.level === 1 ? "Bronze" : "Prata")}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Card de Saldo para Compras (Clientes Normais) ou Comissões Pix (Administrador de Grupo) */}
        {isGroupAdmin ? (
          <div className="mt-5 pt-4 border-t border-white/15 relative z-10">
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-1.5 text-xs text-emerald-200 font-semibold">
                <DollarSign className="w-4 h-4 text-emerald-300" />
                <span>Comissão de Administrador do Grupo</span>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider bg-emerald-400/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-full">
                Exclusivo Saque Pix
              </span>
            </div>

            <div className="flex items-baseline justify-between mb-3">
              <div>
                <span className="text-2xl font-black text-white tracking-tight">
                  {groupCommissionPercent}%
                </span>
                <span className="text-[11px] text-purple-200/80 ml-1.5">
                  de comissão sobre suas compras
                </span>
              </div>
            </div>

            <Link
              to="/saldo"
              className="w-full bg-emerald-500 hover:bg-emerald-400 active:scale-95 transition text-slate-950 font-bold rounded-xl py-2.5 px-3 flex items-center justify-center gap-2 text-xs shadow-md"
            >
              <Wallet className="w-4 h-4" />
              <span>Ver Extrato e Solicitar Saque Pix</span>
              <ChevronRight className="w-4 h-4 ml-auto" />
            </Link>
          </div>
        ) : (
          <div className="mt-5 pt-4 border-t border-white/15 relative z-10">
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-1.5 text-xs text-purple-200 font-semibold">
                <Wallet className="w-4 h-4 text-purple-300" />
                <span>Saldo Disponível para Compras</span>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider bg-emerald-400/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-full">
                Válido na loja
              </span>
            </div>

            <div className="flex items-baseline gap-2 mb-3">
              <span className="text-2xl font-black text-white tracking-tight">
                R$ {totalBalance.toFixed(2)}
              </span>
              <span className="text-[11px] text-purple-200/80">
                total acumulado
              </span>
            </div>

            {/* Divisão: Saldo por Indicações e Novo Cashback */}
            <div className="grid grid-cols-2 gap-2">
              <Link
                to="/perfil/indicacoes"
                className="bg-white/10 hover:bg-white/15 active:scale-95 transition backdrop-blur-md rounded-xl p-2.5 border border-white/15 block"
              >
                <div className="flex items-center gap-1.5 text-[11px] text-purple-200 mb-0.5">
                  <Gift className="w-3.5 h-3.5 text-pink-300" />
                  <span className="font-semibold">Indicações</span>
                </div>
                <span className="text-sm font-extrabold text-white block">
                  R$ {referralBalance.toFixed(2)}
                </span>
              </Link>

              <div className="bg-white/10 backdrop-blur-md rounded-xl p-2.5 border border-white/15">
                <div className="flex items-center gap-1.5 text-[11px] text-purple-200 mb-0.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  <span className="font-semibold">Cashback</span>
                </div>
                <span className="text-sm font-extrabold text-white block">
                  R$ {cashbackBalance.toFixed(2)}
                </span>
              </div>
            </div>

            <p className="text-[10px] text-purple-200/80 mt-2.5 text-center">
              ✦ O limite de abatimento com saldo varia de acordo com cada produto no checkout.
            </p>
          </div>
        )}

        {/* Barra de Progresso VIP Simplificada (Abaixo de Saldo / Cashback / Indicação) */}
        {!isGroupAdmin && isVipSystemEnabled && (
          <div className="mt-4 pt-3.5 border-t border-white/15 relative z-10 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Award className="w-4 h-4 text-amber-300" />
                <span className="font-bold text-xs text-white">VIP</span>
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <span className="font-medium text-purple-200">
                  R$ {(Number(vipProgress?.monthSpent) || 0).toFixed(2)} / R$ {(Number(vipProgress?.targetMinSpent) || 0).toFixed(2)}
                </span>
                <span className="font-extrabold px-2 py-0.5 rounded-full text-[10px] bg-white/20 text-white border border-white/25">
                  {Math.round(Number(vipProgress?.progressPercent) || 0)}%
                </span>
              </div>
            </div>

            {/* Barra de progresso */}
            <div className="w-full bg-black/30 rounded-full h-2 overflow-hidden p-0.5 border border-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-400 via-pink-400 to-emerald-400 transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(0, Number(vipProgress?.progressPercent) || 0))}%` }}
              />
            </div>

            {/* Botão Ver Benefícios */}
            <button
              type="button"
              onClick={() => setShowVipModal(true)}
              className="w-full py-1.5 px-3 text-[11px] font-semibold text-white/90 hover:text-white bg-white/10 hover:bg-white/15 border border-white/15 rounded-xl transition flex items-center justify-center gap-1 active:scale-[0.99]"
            >
              <span>Ver benefícios</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Submenus e Atalhos */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-bold text-slate-500 dark:text-purple-300 uppercase tracking-wider px-1">
          Sua Conta
        </h3>

        {/* Atalho: Raspadinhas */}
        <Link
          to="/draws"
          className="flex items-center justify-between p-4 bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl shadow-sm hover:border-purple-300 dark:hover:border-purple-700 transition active:scale-[0.99]"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 flex items-center justify-center">
              <Ticket className="w-5 h-5 text-purple-600 dark:text-purple-300" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm text-slate-900 dark:text-white">Prêmios</span>
                {pendingScratchcardsCount > 0 && (
                  <span className="text-[10px] font-bold bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30 px-2 py-0.5 rounded-full">
                    {pendingScratchcardsCount} {pendingScratchcardsCount === 1 ? 'pendente' : 'pendentes'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-purple-400 mt-0.5">
                Raspe seus bilhetes e confira seus prêmios
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-400 dark:text-purple-400" />
        </Link>

        {/* Atalho: Proxy */}
        <Link
          to="/perfil/proxy"
          className="flex items-center justify-between p-4 bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl shadow-sm hover:border-purple-300 dark:hover:border-purple-700 transition active:scale-[0.99]"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 flex items-center justify-center">
              <Globe className="w-5 h-5 text-sky-600 dark:text-sky-300" />
            </div>
            <div>
              <span className="font-bold text-sm text-slate-900 dark:text-white">Proxy</span>
              <p className="text-xs text-slate-500 dark:text-purple-400 mt-0.5">
                URL de conexão, GB disponíveis e recargas
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-400 dark:text-purple-400" />
        </Link>

        {/* Submenu 1: Saldo de Grupo (para group_admin) ou Indicações (para clientes normais) */}
        {isGroupAdmin ? (
          <Link
            to="/saldo"
            className="flex items-center justify-between p-4 bg-white dark:bg-[#16122c] border border-emerald-200 dark:border-emerald-900/60 rounded-2xl shadow-sm hover:border-emerald-300 dark:hover:border-emerald-700 transition active:scale-[0.99]"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                <DollarSign className="w-5 h-5 text-emerald-600 dark:text-emerald-300" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-sm text-slate-900 dark:text-white">Saldo de Comissões</span>
                  <span className="text-[9px] font-extrabold bg-gradient-to-r from-emerald-500 to-teal-600 text-white px-1.5 py-0.5 rounded">
                    {groupCommissionPercent}% de Comissão
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-purple-400 mt-0.5">
                  Histórico de comissões de suas compras e solicitação de saques Pix
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 dark:text-purple-400" />
          </Link>
        ) : (
          <Link
            to="/perfil/indicacoes"
            className="flex items-center justify-between p-4 bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl shadow-sm hover:border-purple-300 dark:hover:border-purple-700 transition active:scale-[0.99]"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 flex items-center justify-center">
                <Gift className="w-5 h-5 text-purple-600 dark:text-purple-300" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-sm text-slate-900 dark:text-white">Indique e Ganhe</span>
                  <span className="text-[9px] font-extrabold bg-gradient-to-r from-pink-500 to-purple-600 text-white px-1.5 py-0.5 rounded">
                    2% de Comissão
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-purple-400 mt-0.5">
                  Seu código de convite e saldo de comissões
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 dark:text-purple-400" />
          </Link>
        )}

        {/* Submenu 2: Configurações */}
        <Link
          to="/perfil/configuracoes"
          className="flex items-center justify-between p-4 bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl shadow-sm hover:border-purple-300 dark:hover:border-purple-700 transition active:scale-[0.99]"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 flex items-center justify-center">
              <SettingsIcon className="w-5 h-5 text-purple-600 dark:text-purple-300" />
            </div>
            <div>
              <span className="font-bold text-sm text-slate-900 dark:text-white">Configurações</span>
              <p className="text-xs text-slate-500 dark:text-purple-400 mt-0.5">
                Alterar senha, telefone e preferências
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-400 dark:text-purple-400" />
        </Link>

        {/* Atalho: Meus Pedidos */}
        <Link
          to="/pedidos"
          className="flex items-center justify-between p-4 bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl shadow-sm hover:border-purple-300 dark:hover:border-purple-700 transition active:scale-[0.99]"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 flex items-center justify-center">
              <ShoppingBag className="w-5 h-5 text-purple-600 dark:text-purple-300" />
            </div>
            <div>
              <span className="font-bold text-sm text-slate-900 dark:text-white">Meus Pedidos</span>
              <p className="text-xs text-slate-500 dark:text-purple-400 mt-0.5">
                Acompanhar status e conversar no chat
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-400 dark:text-purple-400" />
        </Link>


        {/* Atendimento & Suporte com Administradores */}
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('vendario:open-support-chat'))}
          className="w-full flex items-center justify-between p-4 bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl shadow-sm hover:border-purple-300 dark:hover:border-purple-700 transition active:scale-[0.99] text-left"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 flex items-center justify-center">
              <MessageCircle className="w-5 h-5 text-purple-600 dark:text-purple-300" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm text-slate-900 dark:text-white">Falar com o Suporte</span>
                <span className="text-[9px] font-extrabold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 px-1.5 py-0.5 rounded">
                  Suporte Direto
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-purple-400 mt-0.5">
                Tire dúvidas ou peça ajuda para nossa equipe
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-400 dark:text-purple-400" />
        </button>
      </div>

      {/* Botão Sair */}
      <div className="pt-2">
        <button
          onClick={handleLogout}
          className="w-full py-3.5 px-4 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/20 rounded-2xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition active:scale-95"
        >
          <LogOut className="w-4 h-4" />
          <span>Sair da Conta</span>
        </button>
      </div>

      {/* Modal de Benefícios VIP */}
      {showVipModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in"
          onClick={() => setShowVipModal(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#16122c] border-t sm:border border-slate-200 dark:border-purple-900/50 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabeçalho */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">Benefícios VIP</h3>
                  <p className="text-[11px] text-slate-500 dark:text-purple-300">Benefícios automáticos em suas compras</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowVipModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-300 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-white/20 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Texto Simplificado */}
            <p className="text-xs text-slate-600 dark:text-purple-200/90 text-center leading-relaxed">
              Ao acumular compras durante 30 dias você recebe benefícios exclusivos.
            </p>

            {/* Tabela de Níveis VIP */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10 shadow-sm">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-100 dark:bg-white/5 border-b border-slate-200 dark:border-white/10 text-slate-600 dark:text-purple-300 font-bold">
                    <th className="py-2.5 px-3.5">Nível</th>
                    <th className="py-2.5 px-3 text-center">Benefícios</th>
                    <th className="py-2.5 px-3.5 text-right">Meta em Compras</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {activeVipTiers.map((tier) => {
                    if (!tier) return null;
                    const isCurrent = Boolean(userVip?.isActive && userVip.level === tier.level);
                    const formattedPercent = (Number(tier.discountPercent) || 0).toString().replace('.', ',');
                    return (
                      <tr
                        key={tier.level}
                        className={isCurrent ? "bg-amber-500/10 dark:bg-amber-400/10" : "hover:bg-slate-50/50 dark:hover:bg-white/[0.02]"}
                      >
                        <td className="py-3 px-3.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-slate-900 dark:text-white">VIP {tier.name}</span>
                            {isCurrent && (
                              <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                                Atual
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span className="inline-block px-2.5 py-1 rounded-full text-xs font-semibold bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-200">
                            Desconto de {formattedPercent}%
                          </span>
                        </td>
                        <td className="py-3 px-3.5 text-right font-medium text-slate-600 dark:text-purple-200">
                          R$ {Number(tier.minSpentMonthly || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Botão Fechar */}
            <button
              type="button"
              onClick={() => setShowVipModal(false)}
              className="w-full py-2.5 px-4 bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs rounded-xl shadow-md transition"
            >
              Fechar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
