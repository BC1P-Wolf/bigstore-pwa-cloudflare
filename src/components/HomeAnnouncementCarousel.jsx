import React, { useState, useEffect, useRef, useCallback } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight } from 'lucide-react';
import WhatsAppSupportCard from './WhatsAppSupportCard';
import { shouldShowHolidayNotice } from '../utils/operatingHours';

const AUTO_ADVANCE_MS = 8500;

function HolidayScheduleCard() {
  return (
    <div
      className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#240d21] via-[#4a162a] to-[#0f2c27] text-white p-4 shadow-lg shadow-rose-950/30 border border-amber-300/30 h-full flex flex-col justify-center gap-2 select-none"
      aria-label="Horário de funcionamento feriado: 24/12 das 07h às 20h, 25/12 das 07h às 10h com volta às 20h"
    >
      {/* Brilhos sutis de fundo */}
      <div className="absolute -right-10 -top-10 w-36 h-36 bg-amber-400/15 rounded-full blur-2xl pointer-events-none" />
      <div className="absolute -left-10 -bottom-10 w-36 h-36 bg-emerald-400/15 rounded-full blur-2xl pointer-events-none" />
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-200/40 to-transparent pointer-events-none" />

      {/* Cabeçalho */}
      <div className="flex items-center gap-3 relative z-10">
        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-300/25 via-rose-400/20 to-amber-500/15 flex items-center justify-center text-amber-200 shadow-md shadow-black/25 shrink-0 border border-amber-200/30">
          <CalendarClock className="w-5 h-5 text-amber-200" />
        </div>

        <div className="min-w-0 flex-1">
          <span className="inline-flex items-center text-[10px] font-bold uppercase tracking-wider text-amber-200/95 bg-amber-400/15 border border-amber-300/25 px-2 py-0.5 rounded-full">
            24 e 25 de dezembro
          </span>
          <h3 className="text-sm sm:text-[15px] font-extrabold text-white leading-tight tracking-tight mt-1">
            Horário de funcionamento feriado
          </h3>
        </div>
      </div>

      {/* Grade limpa dos horários */}
      <div className="grid grid-cols-2 gap-2.5 relative z-10">
        <div className="rounded-xl bg-white/[0.08] backdrop-blur-sm border border-amber-200/20 px-3 py-2 flex flex-col justify-between">
          <div>
            <span className="block text-xs font-extrabold text-amber-300 tabular-nums leading-tight">24/12</span>
            <span className="block text-[10px] font-medium text-white/70 leading-tight mt-0.5">Véspera de Natal</span>
          </div>
          <div className="mt-1.5">
            <p className="text-sm font-extrabold text-white leading-none tabular-nums">
              07h às 20h
            </p>
            <p className="text-[10px] font-medium text-amber-100/75 mt-1">
              Encerra às 20h
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-white/[0.08] backdrop-blur-sm border border-emerald-200/20 px-3 py-2 flex flex-col justify-between">
          <div>
            <span className="block text-xs font-extrabold text-emerald-300 tabular-nums leading-tight">25/12</span>
            <span className="block text-[10px] font-medium text-white/70 leading-tight mt-0.5">Natal</span>
          </div>
          <div className="mt-1.5">
            <p className="text-sm font-extrabold text-white leading-none tabular-nums">
              07h às 10h
            </p>
            <p className="text-[10px] font-semibold text-emerald-200 mt-1">
              Volta às 20h
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function HomeAnnouncementCarousel() {
  const [showHoliday, setShowHoliday] = useState(() => shouldShowHolidayNotice());
  const [activeIndex, setActiveIndex] = useState(0);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const containerRef = useRef(null);
  const dragRef = useRef({
    active: false,
    pointerType: null,
    startX: 0,
    startY: 0,
    currentDeltaX: 0,
    axisLocked: null,
    moved: false,
  });
  const suppressClickRef = useRef(false);

  // Revalida periodicamente para encerrar o anúncio automaticamente em 25/12 às 20h (Brasília)
  useEffect(() => {
    const interval = setInterval(() => {
      setShowHoliday(shouldShowHolidayNotice());
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const totalSlides = showHoliday ? 2 : 1;

  useEffect(() => {
    if (activeIndex >= totalSlides) {
      setActiveIndex(0);
    }
  }, [activeIndex, totalSlides]);

  const goToSlide = useCallback(
    (index) => {
      const clamped = Math.max(0, Math.min(totalSlides - 1, index));
      setActiveIndex(clamped);
    },
    [totalSlides]
  );

  // Rotação automática suave (pausa durante hover ou arraste)
  useEffect(() => {
    if (totalSlides <= 1 || isDragging || isHovered) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % totalSlides);
    }, AUTO_ADVANCE_MS);

    return () => clearInterval(timer);
  }, [totalSlides, isDragging, isHovered, activeIndex]);

  const finishDrag = useCallback(() => {
    const state = dragRef.current;
    if (!state.active) return;

    const deltaX = state.currentDeltaX;
    const width = containerRef.current?.offsetWidth || 320;
    const threshold = Math.min(60, width * 0.18);
    const shouldSuppressClick = state.moved;

    state.active = false;
    state.pointerType = null;
    state.axisLocked = null;
    state.currentDeltaX = 0;
    state.moved = false;

    setIsDragging(false);
    setDragOffsetPx(0);

    if (shouldSuppressClick) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 80);
    }

    if (deltaX <= -threshold) {
      setActiveIndex((prev) => Math.min(totalSlides - 1, prev + 1));
    } else if (deltaX >= threshold) {
      setActiveIndex((prev) => Math.max(0, prev - 1));
    }
  }, [totalSlides]);

  const applyHorizontalDelta = useCallback(
    (dx) => {
      const atStart = activeIndex === 0 && dx > 0;
      const atEnd = activeIndex === totalSlides - 1 && dx < 0;
      const damped = atStart || atEnd ? dx * 0.25 : dx;
      dragRef.current.currentDeltaX = dx;
      setDragOffsetPx(damped);
    },
    [activeIndex, totalSlides]
  );

  // Arraste com mouse no PC
  useEffect(() => {
    if (!isDragging || dragRef.current.pointerType !== 'mouse') return;

    const handleMouseMove = (e) => {
      const state = dragRef.current;
      if (!state.active) return;
      const dx = e.clientX - state.startX;
      if (Math.abs(dx) > 6) {
        state.moved = true;
      }
      if (state.moved) {
        e.preventDefault();
        applyHorizontalDelta(dx);
      }
    };

    const handleMouseUp = () => {
      finishDrag();
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('blur', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('blur', handleMouseUp);
    };
  }, [isDragging, applyHorizontalDelta, finishDrag]);

  const handleMouseDown = (e) => {
    if (totalSlides <= 1 || e.button !== 0) return;
    dragRef.current = {
      active: true,
      pointerType: 'mouse',
      startX: e.clientX,
      startY: e.clientY,
      currentDeltaX: 0,
      axisLocked: 'x',
      moved: false,
    };
    setIsDragging(true);
  };

  const handleTouchStart = (e) => {
    if (totalSlides <= 1 || e.touches.length !== 1) return;
    const touch = e.touches[0];
    dragRef.current = {
      active: true,
      pointerType: 'touch',
      startX: touch.clientX,
      startY: touch.clientY,
      currentDeltaX: 0,
      axisLocked: null,
      moved: false,
    };
    setIsDragging(true);
  };

  const handleTouchMove = (e) => {
    const state = dragRef.current;
    if (!state.active || state.pointerType !== 'touch' || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;

    if (!state.axisLocked) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      state.axisLocked = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }

    if (state.axisLocked === 'x') {
      state.moved = true;
      applyHorizontalDelta(dx);
    }
  };

  const handleTouchEnd = () => {
    finishDrag();
  };

  const handleClickCapture = (e) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const handleKeyDown = (e) => {
    if (totalSlides <= 1) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goToSlide(activeIndex + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goToSlide(activeIndex - 1);
    }
  };

  if (!showHoliday) {
    return <WhatsAppSupportCard />;
  }

  return (
    <section
      aria-label="Avisos e atendimento"
      aria-roledescription="carrossel"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className="space-y-2 focus:outline-none group/carousel"
    >
      <div
        ref={containerRef}
        onMouseDown={handleMouseDown}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onClickCapture={handleClickCapture}
        onDragStart={(e) => e.preventDefault()}
        className="relative overflow-hidden rounded-2xl cursor-grab active:cursor-grabbing touch-pan-y select-none"
      >
        <div
          className={`flex items-stretch ${
            isDragging ? '' : 'transition-transform duration-300 ease-out'
          }`}
          style={{
            transform: `translateX(calc(-${activeIndex * 100}% + ${dragOffsetPx}px))`,
          }}
        >
          <div
            className="w-full shrink-0"
            role="group"
            aria-roledescription="slide"
            aria-label="Anúncio 1 de 2"
          >
            <HolidayScheduleCard />
          </div>

          <div
            className="w-full shrink-0"
            role="group"
            aria-roledescription="slide"
            aria-label="Anúncio 2 de 2"
          >
            <WhatsAppSupportCard className="h-full" />
          </div>
        </div>

        {/* Setas sutis no desktop ao passar o mouse */}
        {activeIndex > 0 && (
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              goToSlide(activeIndex - 1);
            }}
            aria-label="Anúncio anterior"
            className="hidden sm:flex items-center justify-center absolute left-2 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-slate-950/45 hover:bg-slate-950/70 text-white border border-white/15 backdrop-blur-sm opacity-0 group-hover/carousel:opacity-100 transition active:scale-95"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}

        {activeIndex < totalSlides - 1 && (
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              goToSlide(activeIndex + 1);
            }}
            aria-label="Próximo anúncio"
            className="hidden sm:flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-slate-950/45 hover:bg-slate-950/70 text-white border border-white/15 backdrop-blur-sm opacity-0 group-hover/carousel:opacity-100 transition active:scale-95"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Indicadores de paginação (1 / 2) */}
      <div className="flex items-center justify-center gap-2">
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Selecionar anúncio">
          {[0, 1].map((idx) => {
            const isActive = activeIndex === idx;
            return (
              <button
                key={idx}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={`Ver anúncio ${idx + 1} de ${totalSlides}`}
                onClick={() => goToSlide(idx)}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  isActive
                    ? 'w-5 bg-purple-600 dark:bg-purple-400'
                    : 'w-1.5 bg-slate-300 dark:bg-purple-800/80 hover:bg-purple-400/70'
                }`}
              />
            );
          })}
        </div>
        <span className="text-[10px] font-semibold text-slate-400 dark:text-purple-400/70 tabular-nums">
          {activeIndex + 1}/{totalSlides}
        </span>
      </div>
    </section>
  );
}
