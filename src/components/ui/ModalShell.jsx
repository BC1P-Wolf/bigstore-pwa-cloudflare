import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

export default function ModalShell({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-md',
  closeDisabled = false,
  className = '',
}) {
  const dialogRef = useRef(null);
  const titleId = useId();
  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement;
    dialogRef.current?.focus();
    return () => {
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !closeDisabled) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, closeDisabled]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in"
      onClick={() => {
        if (!closeDisabled) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;
          const dialog = event.currentTarget;
          const focusable = Array.from(dialog.querySelectorAll('a[href], button, input, select, textarea, [tabindex]'))
            .filter((element) => !element.matches(':disabled') && element.tabIndex >= 0 && element.getClientRects().length > 0);
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (!first || (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) ||
            (!event.shiftKey && document.activeElement === last)) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
          }
        }}
        className={`relative w-full ${maxWidth} bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-3xl p-6 shadow-2xl overflow-hidden flex flex-col max-h-[92vh] ${className}`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          disabled={closeDisabled}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-slate-100 dark:bg-purple-950/60 text-slate-500 dark:text-purple-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition active:scale-90 disabled:opacity-40"
          aria-label="Fechar"
        >
          <X className="w-4 h-4" />
        </button>

        {(title || subtitle) && (
          <div className="pr-8 mb-4">
            {title && (
              <h3 id={titleId} className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                {title}
              </h3>
            )}
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-purple-300/75 mt-1">
                {subtitle}
              </p>
            )}
          </div>
        )}

        <div className="overflow-y-auto no-scrollbar">{children}</div>
      </div>
    </div>
  );
}
