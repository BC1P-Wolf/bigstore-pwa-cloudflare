import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef(new Map());

  const dismiss = useCallback((id) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback((message, variant = 'success', durationMs) => {
    const clean = String(message || '').trim();
    if (!clean) return;

    const id = nextIdRef.current++;
    const timeout = durationMs ?? (variant === 'error' ? 4500 : 3200);

    setToasts((prev) => {
      const deduplicated = prev.filter((item) => item.message !== clean || item.variant !== variant);
      return [...deduplicated.slice(-2), { id, message: clean, variant }];
    });

    const timer = window.setTimeout(() => {
      timersRef.current.delete(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, timeout);
    timersRef.current.set(id, timer);
  }, []);

  const success = useCallback((message, durationMs) => showToast(message, 'success', durationMs), [showToast]);
  const error = useCallback((message, durationMs) => showToast(message, 'error', durationMs), [showToast]);
  const info = useCallback((message, durationMs) => showToast(message, 'info', durationMs), [showToast]);

  const value = useMemo(
    () => ({ showToast, success, error, info, dismiss }),
    [showToast, success, error, info, dismiss]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          aria-atomic="false"
          className="fixed bottom-20 left-4 right-4 sm:left-auto sm:right-6 sm:bottom-6 z-[9999] flex flex-col gap-2 sm:max-w-sm pointer-events-none"
        >
          {toasts.map((item) => {
            const isError = item.variant === 'error';
            const isInfo = item.variant === 'info';
            return (
              <div
                key={item.id}
                role={isError ? 'alert' : 'status'}
                className={`pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-2xl border shadow-xl backdrop-blur-md text-xs font-semibold transition-all ${
                  isError
                    ? 'bg-red-950/95 border-red-500/40 text-red-100'
                    : isInfo
                    ? 'bg-slate-900/95 border-sky-400/40 text-sky-100'
                    : 'bg-emerald-950/95 border-emerald-500/40 text-emerald-100'
                }`}
              >
                {isError ? (
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                ) : isInfo ? (
                  <Info className="w-4 h-4 text-sky-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <span className="flex-1 min-w-0 leading-snug">{item.message}</span>
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  className="p-0.5 rounded-lg opacity-70 hover:opacity-100 transition"
                  aria-label="Fechar notificação"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
