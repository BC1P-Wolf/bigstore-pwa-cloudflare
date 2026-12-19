import React, { useState, useEffect } from 'react';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { Sun, Moon, Sparkles, MessageCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ref as dbRef, onValue } from 'firebase/database';
import { rtdb } from '../services/firebase';
import SupportChatModal from './SupportChatModal';

export default function Header() {
  const { isDark, toggleTheme } = useTheme();
  const { currentUser, userProfile, userVip } = useAuth();
  const [isSupportOpen, setIsSupportOpen] = useState(false);
  const [hasUnreadSupport, setHasUnreadSupport] = useState(false);

  const displayName = userProfile?.displayName || currentUser?.displayName || 'Cliente';
  const initial = displayName.charAt(0).toUpperCase();

  // Escuta status de mensagens não lidas no RTDB (custa 0 no Free Tier via WebSocket)
  useEffect(() => {
    if (!currentUser?.uid) return;

    let unsub = null;
    let active = true;
    const threadRef = dbRef(rtdb, `support_threads/${currentUser.uid}/unreadByCustomer`);

    const connect = () => {
      if (unsub || !active) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        unsub = onValue(
          threadRef,
          (snapshot) => {
            if (!active) return;
            setHasUnreadSupport(snapshot.val() === true);
          },
          () => {}
        );
      } catch {}
    };

    const disconnect = () => {
      if (unsub) {
        try { unsub(); } catch {}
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

    document.addEventListener('visibilitychange', handleVisibility);

    const handleOpenSupport = () => {
      setIsSupportOpen(true);
    };
    window.addEventListener('vendario:open-support-chat', handleOpenSupport);

    return () => {
      active = false;
      if (disconnectTimer) clearTimeout(disconnectTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      disconnect();
      window.removeEventListener('vendario:open-support-chat', handleOpenSupport);
    };
  }, [currentUser?.uid]);

  return (
    <>
      <header className="sticky top-0 z-40 w-full backdrop-blur-md bg-white/85 dark:bg-[#070b14]/90 border-b border-slate-200/80 dark:border-slate-800/80 transition-colors">
        <div className="max-w-lg mx-auto px-4 h-16 flex items-center justify-between">
          {/* Brand Logo */}
          <Link to="/" className="flex items-center gap-2 group">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-sky-500 flex items-center justify-center shadow-md shadow-indigo-600/25 group-hover:scale-105 transition-transform">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div className="flex flex-col justify-center">
              <span className="font-extrabold text-lg tracking-tight bg-gradient-to-r from-indigo-600 to-violet-600 dark:from-indigo-400 dark:to-sky-400 bg-clip-text text-transparent leading-none">
                Vendário
              </span>
            </div>
          </Link>

          {/* Actions */}
          <div className="flex items-center gap-2">
            {/* Support Chat Button */}
            {currentUser && (
              <button
                onClick={() => setIsSupportOpen(true)}
                aria-label="Falar com o Suporte"
                title="Falar com o Suporte"
                className="relative w-9 h-9 rounded-xl flex items-center justify-center bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-200/50 dark:border-purple-800/40 transition active:scale-95"
              >
                <MessageCircle className="w-4 h-4 text-purple-600 dark:text-purple-300" />
                {hasUnreadSupport && (
                  <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-gradient-to-r from-pink-500 to-red-500 border-2 border-white dark:border-[#0c0a1a] animate-pulse" />
                )}
              </button>
            )}

            {/* Theme Toggle Button */}
            <button
              onClick={toggleTheme}
              aria-label="Alternar modo escuro"
              className="w-9 h-9 rounded-xl flex items-center justify-center bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-200/50 dark:border-purple-800/40 transition active:scale-95"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-purple-600" />}
            </button>

            {/* User Profile Mini Badge com Indicador VIP */}
            <Link
              to="/perfil"
              className={`relative w-9 h-9 rounded-xl flex items-center justify-center font-bold text-sm hover:scale-105 transition active:scale-95 border ${
                userVip?.isActive
                  ? userVip.level === 1
                    ? "bg-amber-500/15 dark:bg-amber-600/20 text-amber-800 dark:text-amber-300 border-amber-400/60 dark:border-amber-500/50 shadow-inner"
                    : "bg-slate-200/80 dark:bg-slate-300/20 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-300/50 shadow-inner"
                  : "bg-purple-600/10 dark:bg-purple-500/20 text-purple-700 dark:text-purple-200 border-purple-200 dark:border-purple-800/50"
              }`}
              title={userVip?.isActive ? `${displayName} (VIP ${userVip.tierName})` : displayName}
            >
              {initial}
              {userVip?.isActive && (
                <span
                  className={`absolute -top-1 -right-1 text-[8px] font-black px-1 py-0.2 rounded-full border shadow-sm ${
                    userVip.level === 1
                      ? "bg-amber-600 text-amber-100 border-amber-400"
                      : "bg-slate-700 text-slate-100 border-slate-300"
                  }`}
                >
                  VIP
                </span>
              )}
            </Link>
          </div>
        </div>
      </header>

      {/* Modal de Suporte Direto com Administradores */}
      <SupportChatModal
        isOpen={isSupportOpen}
        onClose={() => setIsSupportOpen(false)}
      />
    </>
  );
}
