import React, { useState } from 'react';
import { Wrench, PowerOff, Clock, RefreshCw } from 'lucide-react';

export default function Maintenance({ platformSettings, isPlatformDisabled, onRecheck }) {
  const company = platformSettings?.company || {};
  const [checking, setChecking] = useState(false);

  const handleCheck = async () => {
    setChecking(true);
    try {
      if (onRecheck) {
        await onRecheck();
      } else {
        window.location.reload();
      }
    } catch {}
    setTimeout(() => setChecking(false), 800);
  };

  return (
    <div className="min-h-screen bg-slate-900 text-purple-100 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-slate-800/80 backdrop-blur-md rounded-2xl border border-purple-500/30 p-8 text-center shadow-2xl relative overflow-hidden">
        {/* Glow de fundo */}
        <div className="absolute -top-24 -left-24 w-48 h-48 bg-purple-600/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -right-24 w-48 h-48 bg-purple-500/20 rounded-full blur-3xl pointer-events-none" />

        <div className="w-20 h-20 mx-auto mb-6 rounded-2xl bg-gradient-to-tr from-purple-700 to-indigo-600 flex items-center justify-center shadow-lg shadow-purple-900/50">
          {isPlatformDisabled ? (
            <PowerOff className="w-10 h-10 text-white animate-pulse" />
          ) : (
            <Wrench className="w-10 h-10 text-white animate-pulse" />
          )}
        </div>

        <h1 className="text-2xl font-bold text-white mb-2">
          {company.platformName || "Vendário"}{" "}
          {isPlatformDisabled ? "Temporariamente Indisponível" : "em Manutenção"}
        </h1>
        
        <p className="text-purple-300 text-sm mb-6 leading-relaxed">
          {isPlatformDisabled
            ? "A plataforma está temporariamente indisponível. Por favor, volte mais tarde."
            : "Estamos realizando melhorias em nosso sistema para oferecer a melhor experiência a você. Retornaremos em instantes!"}
        </p>

        <div className="bg-slate-900/60 rounded-xl p-4 border border-purple-500/20 mb-5 flex items-center gap-3 text-left">
          <Clock className="w-5 h-5 text-purple-400 shrink-0" />
          <div className="text-xs text-purple-200">
            <span className="font-semibold block text-white">Status da Plataforma</span>
            {isPlatformDisabled
              ? "Serviço pausado. Retornaremos em breve."
              : "Nossos servidores estão sendo atualizados com novos recursos."}
          </div>
        </div>

        <button
          type="button"
          onClick={handleCheck}
          disabled={checking}
          className="w-full py-2.5 px-4 rounded-xl bg-purple-600/30 hover:bg-purple-600/50 border border-purple-500/40 text-purple-200 text-xs font-semibold flex items-center justify-center gap-2 transition mb-4 active:scale-95 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${checking ? "animate-spin" : ""}`} />
          <span>{checking ? "Verificando status..." : "Verificar se a loja já voltou"}</span>
        </button>

        {company.email && (
          <div className="text-xs text-purple-400 border-t border-purple-500/20 pt-4">
            Dúvidas urgentes? Contate-nos: <span className="text-purple-200 font-medium">{company.email}</span>
          </div>
        )}
      </div>
    </div>
  );
}
