import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Megaphone,
  Wrench,
  AlertTriangle,
  Sparkles,
  ExternalLink,
  ArrowRight,
} from 'lucide-react';
import WhatsAppSupportCard from './WhatsAppSupportCard';
import { usePlatform } from '../contexts/PlatformContext';
import { shouldShowHolidayNotice } from '../utils/operatingHours';

const AUTO_ADVANCE_MS = 8500;

const THEME_STYLES = {
  purple: {
    container:
      'from-[#1d1035] via-[#3b1c6d] to-[#1e1b4b] border-purple-400/30 shadow-purple-950/35',
    badge: 'bg-purple-400/15 border-purple-300/30 text-purple-200',
    iconBg: 'bg-purple-400/20 border-purple-300/30 text-purple-200',
    link: 'text-purple-200',
    glowTop: 'bg-purple-400/15',
    glowBottom: 'bg-indigo-400/15',
    Icon: Megaphone,
  },
  holiday: {
    container:
      'from-[#240d21] via-[#4a162a] to-[#0f2c27] border-amber-300/30 shadow-rose-950/30',
    badge: 'bg-amber-400/15 border-amber-300/25 text-amber-200',
    iconBg: 'bg-amber-300/20 border-amber-200/30 text-amber-200',
    link: 'text-amber-200',
    glowTop: 'bg-amber-400/15',
    glowBottom: 'bg-emerald-400/15',
    Icon: CalendarClock,
  },
  amber: {
    container:
      'from-[#291c06] via-[#452c09] to-[#1e1609] border-amber-400/35 shadow-amber-950/30',
    badge: 'bg-amber-400/15 border-amber-300/30 text-amber-200',
    iconBg: 'bg-amber-400/20 border-amber-300/30 text-amber-200',
    link: 'text-amber-200',
    glowTop: 'bg-amber-400/15',
    glowBottom: 'bg-orange-400/15',
    Icon: Wrench,
  },
  red: {
    container:
      'from-[#2b0d14] via-[#4d1322] to-[#1c0f1a] border-rose-400/35 shadow-rose-950/35',
    badge: 'bg-rose-400/15 border-rose-300/30 text-rose-200',
    iconBg: 'bg-rose-400/20 border-rose-300/30 text-rose-200',
    link: 'text-rose-200',
    glowTop: 'bg-rose-400/15',
    glowBottom: 'bg-red-500/15',
    Icon: AlertTriangle,
  },
  emerald: {
    container:
      'from-[#07261e] via-[#0d4537] to-[#13253b] border-emerald-400/30 shadow-emerald-950/30',
    badge: 'bg-emerald-400/15 border-emerald-300/30 text-emerald-200',
    iconBg: 'bg-emerald-400/20 border-emerald-300/30 text-emerald-200',
    link: 'text-emerald-200',
    glowTop: 'bg-emerald-400/15',
    glowBottom: 'bg-cyan-400/15',
    Icon: Sparkles,
  },
};

function isAnnouncementVisibleNow(item, nowMs) {
  if (!item || typeof item !== 'object') return false;
  if (item.active === false) return false;
  const startMs = Number(item.startAtMs || (item.startAt ? Date.parse(String(item.startAt)) : 0)) || 0;
  const endMs = Number(item.endAtMs || (item.endAt ? Date.parse(String(item.endAt)) : 0)) || 0;
  if (startMs > 0 && nowMs < startMs) return false;
  if (endMs > 0 && nowMs >= endMs) return false;
  if (item.mode === 'image') return Boolean(item.imageUrl);
  return Boolean(item.title);
}

function DynamicAnnouncementCard({ item, onOpenLink }) {
  const isImage = item.mode === 'image' && Boolean(item.imageUrl);
  const style = THEME_STYLES[item.theme] || THEME_STYLES.purple;
  const hasSchedule = Array.isArray(item.scheduleItems) && item.scheduleItems.length > 0;
  const Icon = hasSchedule ? CalendarClock : style.Icon;
  const hasLink = Boolean(item.linkUrl);
  const isExternal = hasLink && /^https?:\/\//i.test(item.linkUrl);

  const handleClick = () => {
    if (hasLink && onOpenLink) {
      onOpenLink(item.linkUrl);
    }
  };

  if (isImage) {
    return (
      <div
        onClick={hasLink ? handleClick : undefined}
        role={hasLink ? 'button' : undefined}
        tabIndex={hasLink ? 0 : undefined}
        onKeyDown={
          hasLink
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleClick();
                }
              }
            : undefined
        }
        className={`relative overflow-hidden rounded-2xl border border-purple-400/25 shadow-lg h-full min-h-[132px] bg-slate-900 select-none ${
          hasLink ? 'cursor-pointer active:scale-[0.99] transition' : ''
        }`}
        aria-label={item.title || 'Anúncio'}
      >
        <img
          src={item.imageUrl}
          alt={item.title || 'Anúncio'}
          draggable={false}
          className="w-full h-full object-cover aspect-[1200/440] sm:aspect-auto sm:min-h-[136px]"
        />
        {hasLink && item.linkLabel && (
          <span className="absolute right-3 bottom-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-950/75 backdrop-blur-sm border border-white/20 text-white text-[11px] font-semibold">
            {item.linkLabel}
            {isExternal ? (
              <ExternalLink className="w-3 h-3" />
            ) : (
              <ArrowRight className="w-3 h-3" />
            )}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      onClick={hasLink ? handleClick : undefined}
      role={hasLink ? 'button' : undefined}
      tabIndex={hasLink ? 0 : undefined}
      onKeyDown={
        hasLink
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleClick();
              }
            }
          : undefined
      }
      className={`relative overflow-hidden rounded-2xl bg-gradient-to-br text-white p-4 shadow-lg border h-full min-h-[132px] flex flex-col justify-center gap-2 select-none ${
        style.container
      } ${hasLink ? 'cursor-pointer active:scale-[0.99] transition hover:brightness-105' : ''}`}
      aria-label={item.title || 'Anúncio'}
    >
      <div className={`absolute -right-10 -top-10 w-36 h-36 ${style.glowTop} rounded-full blur-2xl pointer-events-none`} />
      <div className={`absolute -left-10 -bottom-10 w-36 h-36 ${style.glowBottom} rounded-full blur-2xl pointer-events-none`} />
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent pointer-events-none" />

      <div className="flex items-center gap-3 relative z-10">
        <div
          className={`w-11 h-11 rounded-2xl flex items-center justify-center shadow-md shadow-black/25 shrink-0 border ${style.iconBg}`}
        >
          <Icon className="w-5 h-5" />
        </div>

        <div className="min-w-0 flex-1">
          {item.badge && (
            <span
              className={`inline-flex items-center text-[10px] font-bold uppercase tracking-wider border px-2 py-0.5 rounded-full ${style.badge}`}
            >
              {item.badge}
            </span>
          )}
          <h3 className="text-sm sm:text-[15px] font-extrabold text-white leading-tight tracking-tight mt-0.5">
            {item.title}
          </h3>
          {item.message && (!Array.isArray(item.scheduleItems) || item.scheduleItems.length === 0) && (
            <p className="text-xs text-white/80 leading-relaxed line-clamp-2 mt-0.5">
              {item.message}
            </p>
          )}
        </div>
      </div>

      {Array.isArray(item.scheduleItems) && item.scheduleItems.length > 0 && (
        <div
          className={`grid gap-2 relative z-10 ${
            item.scheduleItems.length === 1
              ? 'grid-cols-1'
              : item.scheduleItems.length === 2
              ? 'grid-cols-2'
              : 'grid-cols-3'
          }`}
        >
          {item.scheduleItems.map((slot, idx) => (
            <div
              key={`${slot.date || idx}-${idx}`}
              className="rounded-xl bg-white/[0.08] backdrop-blur-sm border border-white/15 px-2.5 py-2 flex flex-col justify-between min-w-0"
            >
              <div>
                {slot.date && (
                  <span className={`block text-[11px] font-extrabold tabular-nums leading-tight ${style.link}`}>
                    {slot.date}
                  </span>
                )}
                {slot.label && (
                  <span className="block text-[10px] font-medium text-white/70 leading-tight mt-0.5 truncate">
                    {slot.label}
                  </span>
                )}
              </div>
              <div className="mt-1.5">
                {slot.value && (
                  <p className="text-xs sm:text-[13px] font-extrabold text-white leading-none tabular-nums">
                    {slot.value}
                  </p>
                )}
                {slot.note && (
                  <p className="text-[10px] font-medium text-white/75 mt-1 truncate">
                    {slot.note}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {Array.isArray(item.scheduleItems) && item.scheduleItems.length > 0 && item.message && (
        <p className="text-[11px] text-white/80 leading-snug relative z-10 line-clamp-2">
          {item.message}
        </p>
      )}

      {hasLink && (
        <span className={`inline-flex items-center gap-1 text-[11px] font-bold relative z-10 ${style.link}`}>
          {item.linkLabel || 'Acessar'}
          {isExternal ? (
            <ExternalLink className="w-3 h-3" />
          ) : (
            <ArrowRight className="w-3 h-3" />
          )}
        </span>
      )}
    </div>
  );
}

function HolidayScheduleCard() {
  return (
    <div
      className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#240d21] via-[#4a162a] to-[#0f2c27] text-white p-4 shadow-lg shadow-rose-950/30 border border-amber-300/30 h-full flex flex-col justify-center gap-2 select-none"
      aria-label="Horário de funcionamento feriado: 24/12 das 07h às 20h, 25/12 das 07h às 10h com volta às 20h"
    >
      <div className="absolute -right-10 -top-10 w-36 h-36 bg-amber-400/15 rounded-full blur-2xl pointer-events-none" />
      <div className="absolute -left-10 -bottom-10 w-36 h-36 bg-emerald-400/15 rounded-full blur-2xl pointer-events-none" />
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-200/40 to-transparent pointer-events-none" />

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

      <div className="grid grid-cols-2 gap-2.5 relative z-10">
        <div className="rounded-xl bg-white/[0.08] backdrop-blur-sm border border-amber-200/20 px-3 py-2 flex flex-col justify-between">
          <div>
            <span className="block text-xs font-extrabold text-amber-300 tabular-nums leading-tight">24/12</span>
            <span className="block text-[10px] font-medium text-white/70 leading-tight mt-0.5">Véspera de Natal</span>
          </div>
          <div className="mt-1.5">
            <p className="text-sm font-extrabold text-white leading-none tabular-nums">07h às 20h</p>
            <p className="text-[10px] font-medium text-amber-100/75 mt-1">Encerra às 20h</p>
          </div>
        </div>

        <div className="rounded-xl bg-white/[0.08] backdrop-blur-sm border border-emerald-200/20 px-3 py-2 flex flex-col justify-between">
          <div>
            <span className="block text-xs font-extrabold text-emerald-300 tabular-nums leading-tight">25/12</span>
            <span className="block text-[10px] font-medium text-white/70 leading-tight mt-0.5">Natal</span>
          </div>
          <div className="mt-1.5">
            <p className="text-sm font-extrabold text-white leading-none tabular-nums">07h às 10h</p>
            <p className="text-[10px] font-semibold text-emerald-200 mt-1">Volta às 20h</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function HomeAnnouncementCarousel() {
  const navigate = useNavigate();
  const { platformSettings } = usePlatform();
  const [nowMs, setNowMs] = useState(() => Date.now());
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

  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now());
      setShowHoliday(shouldShowHolidayNotice());
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const dynamicAnnouncements = useMemo(() => {
    const raw = platformSettings?.homeAnnouncements;
    if (!raw || typeof raw !== 'object') return [];
    return Object.entries(raw)
      .map(([key, val]) => ({ id: key, ...(val || {}) }))
      .filter((item) => isAnnouncementVisibleNow(item, nowMs))
      .sort((a, b) => {
        const orderDiff = (Number(a.order) || 0) - (Number(b.order) || 0);
        if (orderDiff !== 0) return orderDiff;
        return (Number(b.createdAtMs) || 0) - (Number(a.createdAtMs) || 0);
      })
      .slice(0, 5);
  }, [platformSettings?.homeAnnouncements, nowMs]);

  const handleOpenLink = useCallback(
    (url) => {
      if (!url) return;
      if (url.startsWith('/') && !url.startsWith('//')) {
        navigate(url);
      } else if (/^https?:\/\//i.test(url)) {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    },
    [navigate]
  );

  const slides = useMemo(() => {
    const list = [];
    for (const item of dynamicAnnouncements) {
      list.push({
        key: item.id,
        node: <DynamicAnnouncementCard item={item} onOpenLink={handleOpenLink} />,
      });
    }
    if (showHoliday) {
      list.push({
        key: 'legacy_holiday',
        node: <HolidayScheduleCard />,
      });
    }
    list.push({
      key: 'whatsapp_support',
      node: <WhatsAppSupportCard className="h-full" />,
    });
    return list;
  }, [dynamicAnnouncements, showHoliday, handleOpenLink]);

  const totalSlides = slides.length;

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

  useEffect(() => {
    if (!isDragging || dragRef.current.pointerType !== 'mouse') return;

    const handleMouseMove = (e) => {
      const state = dragRef.current;
      if (!state.active) return;
      const dx = e.clientX - state.startX;
      if (Math.abs(dx) > 6) state.moved = true;
      if (state.moved) {
        e.preventDefault();
        applyHorizontalDelta(dx);
      }
    };

    const handleMouseUp = () => finishDrag();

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

  const handleTouchEnd = () => finishDrag();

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

  if (totalSlides <= 1) {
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
          {slides.map((slide, idx) => (
            <div
              key={slide.key}
              className="w-full shrink-0"
              role="group"
              aria-roledescription="slide"
              aria-label={`Anúncio ${idx + 1} de ${totalSlides}`}
            >
              {slide.node}
            </div>
          ))}
        </div>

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

      <div className="flex items-center justify-center gap-2">
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Selecionar anúncio">
          {slides.map((slide, idx) => {
            const isActive = activeIndex === idx;
            return (
              <button
                key={slide.key}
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
