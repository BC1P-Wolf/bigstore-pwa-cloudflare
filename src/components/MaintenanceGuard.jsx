import React, { useEffect, useMemo, useState } from 'react';
import { usePlatform } from '../contexts/PlatformContext';
import Maintenance from '../pages/Maintenance';
import { AlertTriangle } from 'lucide-react';

const DEFAULT_MAINTENANCE_TITLE = 'Acesso temporariamente pausado';
const DEFAULT_SCHEDULED_TITLE = 'Manutenção programada';
const DEFAULT_MAINTENANCE_MESSAGE =
  'Estamos em manutenção no momento para melhorias no sistema. Voltaremos em breve.';

function resolveActiveMaintenance(platformSettings, nowMs) {
  if (!platformSettings || typeof platformSettings !== 'object') {
    return {
      active: false,
      source: null,
      title: DEFAULT_MAINTENANCE_TITLE,
      message: DEFAULT_MAINTENANCE_MESSAGE,
      endAt: null,
    };
  }

  const toggles = platformSettings.toggles || {};
  const pwaState = platformSettings.pwaMaintenance || {};
  const schedulesRaw = platformSettings.pwaMaintenanceSchedules || {};

  // 1. Manutenção manual do PWA (ou toggle legado toggles.platform === false)
  if (pwaState.active === true || toggles.platform === false) {
    const customTitle =
      typeof pwaState.title === 'string' && pwaState.title.trim()
        ? pwaState.title.trim()
        : DEFAULT_MAINTENANCE_TITLE;
    const customMsg =
      typeof pwaState.message === 'string' && pwaState.message.trim()
        ? pwaState.message.trim()
        : DEFAULT_MAINTENANCE_MESSAGE;
    return {
      active: true,
      source: 'manual',
      title: customTitle,
      message: customMsg,
      startAt: typeof pwaState.startedAt === 'string' ? pwaState.startedAt : null,
      endAt: null,
    };
  }

  // 2. Manutenção global do sistema
  if (toggles.maintenance === true) {
    return {
      active: true,
      source: 'system',
      title: DEFAULT_MAINTENANCE_TITLE,
      message: DEFAULT_MAINTENANCE_MESSAGE,
      startAt: null,
      endAt: null,
    };
  }

  // 3. Agendamento de manutenção ativo no instante atual (horário de Brasília / UTC epoch)
  for (const item of Object.values(schedulesRaw)) {
    if (!item || typeof item !== 'object') continue;
    if (item.reopenedAt) continue;
    const startAtMs = Number(item.startAtMs || (item.startAt ? Date.parse(String(item.startAt)) : 0));
    const endAtMs = item.endAtMs || item.endAt ? Number(item.endAtMs || Date.parse(String(item.endAt))) : 0;
    const hasEnd = Number.isFinite(endAtMs) && endAtMs > startAtMs;
    if (Number.isFinite(startAtMs) && startAtMs > 0) {
      if (nowMs >= startAtMs && (!hasEnd || nowMs < endAtMs)) {
        const customTitle =
          typeof item.title === 'string' && item.title.trim()
            ? item.title.trim()
            : DEFAULT_SCHEDULED_TITLE;
        const customMsg =
          typeof item.message === 'string' && item.message.trim()
            ? item.message.trim()
            : DEFAULT_MAINTENANCE_MESSAGE;
        return {
          active: true,
          source: 'scheduled',
          title: customTitle,
          message: customMsg,
          startAt: typeof item.startAt === 'string' ? item.startAt : new Date(startAtMs).toISOString(),
          endAt: hasEnd ? (typeof item.endAt === 'string' ? item.endAt : new Date(endAtMs).toISOString()) : null,
        };
      }
    }
  }

  return {
    active: false,
    source: null,
    title: DEFAULT_MAINTENANCE_TITLE,
    message: DEFAULT_MAINTENANCE_MESSAGE,
    startAt: null,
    endAt: null,
  };
}

export default function MaintenanceGuard({ children }) {
  const { platformSettings, loading, recheckPlatformSettings } = usePlatform();
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Atualiza relógio local a cada 15s para entrar e sair de agendamentos automaticamente
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => clearInterval(timer);
  }, []);

  const maintenanceState = useMemo(
    () => resolveActiveMaintenance(platformSettings, nowMs),
    [platformSettings, nowMs]
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0c0a1a] flex flex-col items-center justify-center gap-3">
        <div className="w-10 h-10 border-4 border-purple-500 border-t-transparent rounded-full animate-spin shadow-lg shadow-purple-500/20" />
        <span className="text-purple-300 text-xs font-semibold animate-pulse">Carregando Vendário...</span>
      </div>
    );
  }

  if (maintenanceState.active) {
    return (
      <Maintenance
        platformSettings={platformSettings}
        customTitle={maintenanceState.title}
        customMessage={maintenanceState.message}
        expectedReturnAt={maintenanceState.endAt}
        isScheduled={maintenanceState.source === 'scheduled'}
        onRecheck={async () => {
          setNowMs(Date.now());
          if (recheckPlatformSettings) {
            await recheckPlatformSettings();
          }
        }}
      />
    );
  }

  return (
    <>
      {/* Aviso global caso toggle 'warning' esteja ativo */}
      {platformSettings?.toggles?.warning && (
        <div className="bg-amber-500 text-slate-950 px-4 py-2 text-xs font-bold flex items-center justify-center gap-2 text-center sticky top-0 z-50 shadow-md">
          <AlertTriangle className="w-4 h-4 shrink-0 text-slate-950" />
          <span>Aviso da Plataforma: Processamento de pedidos operando com alta demanda no momento.</span>
        </div>
      )}
      {children}
    </>
  );
}
