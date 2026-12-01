import React, { useState, useMemo, useEffect } from 'react';
import { X, Calendar, ChevronLeft, ChevronRight, Check } from 'lucide-react';

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

const WEEKDAY_NAMES = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

function getDateString(item) {
  if (!item) return '';
  return typeof item === 'string' ? item : item.date;
}

function getOrdersCount(item) {
  if (!item) return 0;
  return typeof item === 'object' && item.totalOrders != null ? Number(item.totalOrders) : 0;
}

function formatMonthKeyFriendly(monthKey) {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return '';
  const [y, m] = monthKey.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} de ${y}`;
}

export default function ArchiveCalendarModal({
  isOpen,
  onClose,
  archiveDates = [],
  selectedDate,
  onSelectDate,
}) {
  // Mapa de datas arquivadas para busca O(1)
  const archiveMap = useMemo(() => {
    const map = new Map();
    for (const item of archiveDates) {
      const dStr = getDateString(item);
      if (dStr && /^\d{4}-\d{2}-\d{2}$/.test(dStr)) {
        map.set(dStr, {
          date: dStr,
          count: getOrdersCount(item),
        });
      }
    }
    return map;
  }, [archiveDates]);

  // Lista ordenada de meses (YYYY-MM) que contêm atendimentos
  const availableMonths = useMemo(() => {
    const monthSet = new Set();
    for (const item of archiveDates) {
      const dStr = getDateString(item);
      if (dStr && /^\d{4}-\d{2}-\d{2}$/.test(dStr)) {
        monthSet.add(dStr.slice(0, 7));
      }
    }
    return Array.from(monthSet).sort();
  }, [archiveDates]);

  // Mês atualmente em visualização na grade (formato Date do primeiro dia do mês)
  const [viewDate, setViewDate] = useState(() => {
    if (selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
      const [y, m] = selectedDate.split('-').map(Number);
      return new Date(y, m - 1, 1);
    }
    if (archiveDates.length > 0) {
      const dates = archiveDates
        .map(getDateString)
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort((a, b) => b.localeCompare(a));
      if (dates[0]) {
        const [y, m] = dates[0].split('-').map(Number);
        return new Date(y, m - 1, 1);
      }
    }
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  // Mantém o calendário sincronizado ao abrir no mês selecionado ou no mês mais recente com pedidos
  useEffect(() => {
    if (isOpen) {
      if (selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
        const [y, m] = selectedDate.split('-').map(Number);
        setViewDate(new Date(y, m - 1, 1));
      } else if (availableMonths.length > 0) {
        const latestMonth = availableMonths[availableMonths.length - 1];
        const [y, m] = latestMonth.split('-').map(Number);
        setViewDate(new Date(y, m - 1, 1));
      }
    }
  }, [isOpen, selectedDate, availableMonths]);

  if (!isOpen) return null;

  const currentYear = viewDate.getFullYear();
  const currentMonthIdx = viewDate.getMonth();
  const monthTitle = `${MONTH_NAMES[currentMonthIdx]} de ${currentYear}`;
  const currentMonthKey = `${currentYear}-${String(currentMonthIdx + 1).padStart(2, '0')}`;

  // Mês anterior com pedidos (o maior mês estritamente menor que currentMonthKey)
  const prevMonthKey = availableMonths
    .filter((m) => m < currentMonthKey)
    .pop() || null;

  // Próximo mês com pedidos (o menor mês estritamente maior que currentMonthKey)
  const nextMonthKey = availableMonths
    .find((m) => m > currentMonthKey) || null;

  const canGoPrev = Boolean(prevMonthKey);
  const canGoNext = Boolean(nextMonthKey);

  const handlePrevMonth = () => {
    if (!prevMonthKey) return;
    const [y, m] = prevMonthKey.split('-').map(Number);
    setViewDate(new Date(y, m - 1, 1));
  };

  const handleNextMonth = () => {
    if (!nextMonthKey) return;
    const [y, m] = nextMonthKey.split('-').map(Number);
    setViewDate(new Date(y, m - 1, 1));
  };

  // Construção da grade mensal (dias do mês anterior, dias do mês atual e dias do mês seguinte)
  const firstDayOfWeek = new Date(currentYear, currentMonthIdx, 1).getDay();
  const daysInMonth = new Date(currentYear, currentMonthIdx + 1, 0).getDate();
  const daysInPrevMonth = new Date(currentYear, currentMonthIdx, 0).getDate();

  const calendarDays = [];

  // Dias do mês anterior para completar a 1ª semana
  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    const d = daysInPrevMonth - i;
    const prevDate = new Date(currentYear, currentMonthIdx - 1, d);
    const dateStr = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    calendarDays.push({
      day: d,
      dateStr,
      isCurrentMonth: false,
      hasArchive: archiveMap.has(dateStr),
      archiveData: archiveMap.get(dateStr),
    });
  }

  // Dias do mês atual
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${currentYear}-${String(currentMonthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    calendarDays.push({
      day: d,
      dateStr,
      isCurrentMonth: true,
      hasArchive: archiveMap.has(dateStr),
      archiveData: archiveMap.get(dateStr),
    });
  }

  // Dias do próximo mês para fechar a última semana (múltiplo de 7)
  const remainder = calendarDays.length % 7;
  const trailingDays = remainder === 0 ? 0 : 7 - remainder;
  for (let d = 1; d <= trailingDays; d++) {
    const nextDate = new Date(currentYear, currentMonthIdx + 1, d);
    const dateStr = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    calendarDays.push({
      day: d,
      dateStr,
      isCurrentMonth: false,
      hasArchive: archiveMap.has(dateStr),
      archiveData: archiveMap.get(dateStr),
    });
  }

  // Atendimentos disponíveis no mês atualmente visualizado
  const monthArchiveEntries = Array.from(archiveMap.values())
    .filter((entry) => entry.date.startsWith(currentMonthKey))
    .sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#16122c] border border-purple-200 dark:border-purple-900/60 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl flex flex-col max-h-[90vh] animate-in slide-in-from-bottom duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho do Modal */}
        <div className="flex items-center justify-between pb-3.5 border-b border-purple-100 dark:border-purple-900/40">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-300 flex items-center justify-center shadow-xs">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Histórico de Atendimentos
              </h3>
              <p className="text-[11px] text-slate-400 dark:text-purple-400">
                Selecione o dia para consultar pedidos anteriores
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-purple-950/60 text-slate-500 dark:text-purple-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition active:scale-90"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navegação entre Meses */}
        <div className="flex items-center justify-between py-3">
          <button
            type="button"
            onClick={handlePrevMonth}
            disabled={!canGoPrev}
            className={`w-8 h-8 rounded-xl border flex items-center justify-center transition ${
              canGoPrev
                ? 'bg-slate-50 dark:bg-purple-950/40 border-slate-200 dark:border-purple-900/50 hover:bg-purple-50 dark:hover:bg-purple-900/40 text-slate-600 dark:text-purple-300 active:scale-95 cursor-pointer'
                : 'bg-slate-100/40 dark:bg-purple-950/20 border-slate-200/30 dark:border-purple-900/20 text-slate-300 dark:text-purple-900/30 cursor-not-allowed opacity-30'
            }`}
            aria-label="Mês anterior com pedidos"
            title={canGoPrev ? `Ir para ${formatMonthKeyFriendly(prevMonthKey)}` : 'Sem atendimentos em meses anteriores'}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="text-center">
            <span className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider block">
              {monthTitle}
            </span>
            <span className="text-[10px] text-purple-600 dark:text-purple-400 font-semibold block">
              {monthArchiveEntries.length} {monthArchiveEntries.length === 1 ? 'dia com pedido' : 'dias com pedidos'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleNextMonth}
            disabled={!canGoNext}
            className={`w-8 h-8 rounded-xl border flex items-center justify-center transition ${
              canGoNext
                ? 'bg-slate-50 dark:bg-purple-950/40 border-slate-200 dark:border-purple-900/50 hover:bg-purple-50 dark:hover:bg-purple-900/40 text-slate-600 dark:text-purple-300 active:scale-95 cursor-pointer'
                : 'bg-slate-100/40 dark:bg-purple-950/20 border-slate-200/30 dark:border-purple-900/20 text-slate-300 dark:text-purple-900/30 cursor-not-allowed opacity-30'
            }`}
            aria-label="Próximo mês com pedidos"
            title={canGoNext ? `Ir para ${formatMonthKeyFriendly(nextMonthKey)}` : 'Sem atendimentos em meses posteriores'}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Grade do Calendário Mensal */}
        <div className="bg-slate-50/70 dark:bg-[#1f1938]/60 p-3 rounded-2xl border border-purple-100/80 dark:border-purple-900/40">
          {/* Cabeçalho dos Dias da Semana */}
          <div className="grid grid-cols-7 gap-1 text-center mb-1.5">
            {WEEKDAY_NAMES.map((name, idx) => (
              <span
                key={idx}
                className={`text-[10px] font-bold ${
                  idx === 0 || idx === 6
                    ? 'text-purple-500/70 dark:text-purple-400/60'
                    : 'text-slate-400 dark:text-purple-300/60'
                }`}
              >
                {name}
              </span>
            ))}
          </div>

          {/* Células dos Dias */}
          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((cell, idx) => {
              const isSelected = selectedDate === cell.dateStr;
              const hasOrders = cell.hasArchive;

              if (!hasOrders) {
                return (
                  <div
                    key={idx}
                    className={`h-9 flex items-center justify-center rounded-xl text-xs font-medium select-none ${
                      cell.isCurrentMonth
                        ? 'text-slate-400/80 dark:text-purple-400/30'
                        : 'text-slate-300/40 dark:text-purple-950/40'
                    }`}
                  >
                    {cell.day}
                  </div>
                );
              }

              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    onSelectDate(cell.dateStr);
                    onClose();
                  }}
                  className={`h-9 relative rounded-xl text-xs font-black flex flex-col items-center justify-center transition transform active:scale-90 ${
                    isSelected
                      ? 'bg-purple-600 text-white shadow-md shadow-purple-600/40 ring-2 ring-purple-400'
                      : 'bg-white dark:bg-[#28204b] text-purple-700 dark:text-purple-200 border border-purple-300 dark:border-purple-700 hover:border-purple-500 shadow-xs'
                  }`}
                  title={`${cell.dateStr} (${cell.archiveData?.count || 1} pedido)`}
                >
                  <span>{cell.day}</span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isSelected ? 'bg-amber-300' : 'bg-purple-500'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Lista Rápida dos Dias do Mês Selecionado */}
        <div className="mt-3 overflow-y-auto flex-1 pr-0.5 space-y-1.5 max-h-40">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-purple-400 block px-0.5">
            Dias com Atendimentos em {MONTH_NAMES[currentMonthIdx]}:
          </span>

          {monthArchiveEntries.length === 0 ? (
            <p className="text-xs text-slate-400 dark:text-purple-400/60 py-2 text-center">
              Nenhum atendimento realizado neste mês.
            </p>
          ) : (
            monthArchiveEntries.map((entry) => {
              const [, , day] = entry.date.split('-');
              const isSelected = selectedDate === entry.date;
              return (
                <button
                  key={entry.date}
                  type="button"
                  onClick={() => {
                    onSelectDate(entry.date);
                    onClose();
                  }}
                  className={`w-full py-2 px-3 rounded-xl border text-left flex items-center justify-between text-xs transition active:scale-[0.99] ${
                    isSelected
                      ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                      : 'bg-white dark:bg-[#1f1938] border-purple-100 dark:border-purple-900/50 hover:border-purple-300 text-slate-800 dark:text-purple-200'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold">Dia {day}</span>
                    <span className={`text-[10px] ${isSelected ? 'text-white/80' : 'text-slate-400 dark:text-purple-400'}`}>
                      ({entry.date})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {entry.count > 0 && (
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : 'bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300'
                        }`}
                      >
                        {entry.count} {entry.count === 1 ? 'pedido' : 'pedidos'}
                      </span>
                    )}
                    {isSelected && <Check className="w-3.5 h-3.5" />}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
