import React, { useState, useEffect } from 'react';
import Header from './Header';
import BottomNav from './BottomNav';
import { getOffHoursNotice } from '../utils/operatingHours';
import { Moon, CalendarClock } from 'lucide-react';

export default function Layout({ children }) {
  const [offHoursNotice, setOffHoursNotice] = useState(() => getOffHoursNotice());

  useEffect(() => {
    const timer = setInterval(() => {
      setOffHoursNotice(getOffHoursNotice());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="min-h-screen bg-[#fcfaff] dark:bg-[#0c0a1a] text-slate-900 dark:text-purple-100 flex flex-col transition-colors">
      <Header />
      {offHoursNotice && (
        <aside
          aria-label={offHoursNotice.isHoliday ? 'Aviso de horário de Natal' : 'Aviso de atendimento noturno'}
          className={`w-full border-b text-[11px] sm:text-xs py-1.5 px-3 flex items-center justify-center gap-1.5 animate-in fade-in transition-colors text-center shadow-xs ${
            offHoursNotice.isHoliday
              ? 'bg-gradient-to-r from-rose-500/15 via-amber-500/10 to-emerald-500/15 border-amber-500/25 text-rose-950 dark:text-amber-100'
              : 'bg-gradient-to-r from-amber-500/15 via-purple-500/10 to-amber-500/15 border-amber-500/20 text-amber-900 dark:text-amber-200'
          }`}
        >
          {offHoursNotice.isHoliday ? (
            <CalendarClock className="w-3.5 h-3.5 text-rose-600 dark:text-amber-300 shrink-0" />
          ) : (
            <Moon className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          )}
          <span>{offHoursNotice.shortText}</span>
        </aside>
      )}
      <main className="flex-1 max-w-lg w-full mx-auto px-4 pt-3 pb-24 flex flex-col justify-between">
        <div className="flex-1">
          {children}
        </div>
        <footer className="mt-10 pt-4 pb-2 border-t border-purple-100/70 dark:border-purple-900/40 text-center space-y-1">
          <div className="flex items-center justify-center gap-2 text-[11px] font-bold text-slate-500 dark:text-purple-400">
            <span>Vendário</span>
            <span className="w-1 h-1 rounded-full bg-purple-400/60" />
            <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300">
              v6.6.0
            </span>
          </div>
          <p className="text-[10px] text-slate-400 dark:text-purple-500/60">
            Plataforma de Atendimento Digital · 2026
          </p>
        </footer>
      </main>
      <BottomNav />
    </div>
  );
}
