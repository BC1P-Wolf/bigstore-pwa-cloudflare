import React, { useState } from 'react';
import { Wrench, Clock, RefreshCw } from 'lucide-react';

const DEFAULT_TITLE = 'Acesso temporariamente pausado';
const DEFAULT_SCHEDULED_TITLE = 'Manutenção programada';
const DEFAULT_MESSAGE =
  'Estamos em manutenção no momento para melhorias no sistema. Voltaremos em breve.';

function formatReturnTime(isoString) {
  if (!isoString) return null;
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return null;
  }
}

export default function Maintenance({
  platformSettings,
  customTitle,
  customMessage,
  expectedReturnAt,
  isScheduled,
  onRecheck,
}) {
  const company = platformSettings?.company || {};
  const [checking, setChecking] = useState(false);

  const displayTitle =
    typeof customTitle === 'string' && customTitle.trim()
      ? customTitle.trim()
      : isScheduled
        ? DEFAULT_SCHEDULED_TITLE
        : DEFAULT_TITLE;

  const displayMessage =
    typeof customMessage === 'string' && customMessage.trim()
      ? customMessage.trim()
      : DEFAULT_MESSAGE;

  const formattedReturn = formatReturnTime(expectedReturnAt);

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
    <div className="min-h-screen bg-[#0c0a1a] text-purple-100 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-[#16122c]/95 backdrop-blur-md rounded-2xl border border-purple-500/25 p-8 text-center shadow-2xl relative overflow-hidden">
        <div className="absolute -top-24 -left-24 w-48 h-48 bg-purple-600/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -right-24 w-48 h-48 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />

        <div className="w-16 h-16 mx-auto mb-5 rounded-2xl bg-purple-600/20 border border-purple-500/30 flex items-center justify-center">
          <Wrench className="w-8 h-8 text-purple-300" />
        </div>

        <h1 className="text-xl font-bold text-white mb-5">
          {company.platformName || 'Vendário'} em manutenção
        </h1>

        <div className="bg-slate-950/50 rounded-xl p-4 border border-purple-500/20 mb-5 flex items-start gap-3 text-left">
          <Clock className="w-5 h-5 text-purple-400 shrink-0 mt-0.5" />
          <div className="text-xs text-purple-200 leading-relaxed space-y-1">
            <span className="font-semibold block text-white text-[13px]">
              {displayTitle}
            </span>
            <p className="whitespace-pre-line text-purple-200/90 m-0">
              {displayMessage}
            </p>
            {formattedReturn && (
              <span className="block text-[11px] text-purple-300/80 pt-1">
                Previsão de retorno: {formattedReturn} (horário de Brasília)
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={handleCheck}
          disabled={checking}
          className="w-full py-2.5 px-4 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition mb-4 active:scale-95 disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
          <span>{checking ? 'Verificando...' : 'Verificar se a loja já voltou'}</span>
        </button>

        {company.email && (
          <div className="text-xs text-purple-300/70 border-t border-purple-500/15 pt-4">
            Suporte: <span className="text-purple-200 font-medium">{company.email}</span>
          </div>
        )}
      </div>
    </div>
  );
}
