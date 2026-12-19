import React, { useRef, useEffect, useState, useCallback } from 'react';
import {
  Wallet,
  Trophy,
  Coins,
  Key,
  DollarSign,
  Ticket,
  X,
} from 'lucide-react';
import { isWinningScratchcard } from '../services/scratchcardService';

/**
 * Toca um som suave, baixo e discreto ao ganhar
 */
function playDiscreetWinSound() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const notes = [523.25, 659.25, 783.99, 1046.5];
    const startTime = ctx.currentTime;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, startTime + idx * 0.08);

      gain.gain.setValueAtTime(0.0001, startTime + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.035, startTime + idx * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + idx * 0.08 + 0.3);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(startTime + idx * 0.08);
      osc.stop(startTime + idx * 0.08 + 0.31);
    });
  } catch {
    // Silencioso em caso de bloqueio de áudio
  }
}

/**
 * Ícone temático simples de loteria
 */
function SpotIcon({ icon, className = 'w-4 h-4' }) {
  switch (icon) {
    case 'pix':
      return <DollarSign className={className} />;
    case 'montante':
      return <Coins className={className} />;
    case 'conta':
      return <Key className={className} />;
    case 'wallet':
      return <Wallet className={className} />;
    case 'loss':
    default:
      return <X className={className} />;
  }
}

/**
 * Estilização impressa de papel moeda para as 4 células HORIZONTAIS do bilhete
 */
function getSpotCardStyle(spot, isWinner) {
  if (spot.icon === 'pix') {
    return {
      bg: 'bg-gradient-to-b from-[#07261d] via-[#051c15] to-[#03120d]',
      border: isWinner ? 'border-amber-400 ring-1 ring-amber-400/70' : 'border-emerald-500/45',
      textColor: 'text-emerald-300',
      iconBg: 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300',
      badgeColor: 'text-emerald-200 bg-emerald-500/25 border border-emerald-400/30',
    };
  }
  if (spot.icon === 'montante') {
    return {
      bg: 'bg-gradient-to-b from-[#07222b] via-[#051820] to-[#031015]',
      border: isWinner ? 'border-amber-400 ring-1 ring-amber-400/70' : 'border-cyan-500/45',
      textColor: 'text-cyan-200',
      iconBg: 'bg-cyan-500/15 border-cyan-400/35 text-cyan-300',
      badgeColor: 'text-cyan-200 bg-cyan-500/25 border border-cyan-400/30',
    };
  }
  if (spot.icon === 'conta') {
    return {
      bg: 'bg-gradient-to-b from-[#20113a] via-[#160b29] to-[#0e071c]',
      border: isWinner ? 'border-amber-400 ring-1 ring-amber-400/70' : 'border-purple-400/45',
      textColor: 'text-purple-200',
      iconBg: 'bg-purple-500/15 border-purple-400/35 text-purple-300',
      badgeColor: 'text-purple-200 bg-purple-500/25 border border-purple-400/30',
    };
  }
  if (spot.icon === 'wallet') {
    return {
      bg: 'bg-gradient-to-b from-[#281236] via-[#1c0c27] to-[#12071a]',
      border: isWinner ? 'border-amber-400 ring-1 ring-amber-400/70' : 'border-amber-400/45',
      textColor: 'text-amber-200',
      iconBg: 'bg-amber-400/15 border-amber-400/40 text-amber-300',
      badgeColor: 'text-amber-200 bg-amber-500/25 border border-amber-400/35',
    };
  }
  return {
    bg: 'bg-gradient-to-b from-[#151221] via-[#0f0c19] to-[#090710]',
    border: 'border-white/10',
    textColor: 'text-slate-400',
    iconBg: 'bg-white/5 border-white/10 text-slate-500',
    badgeColor: 'text-slate-400 bg-white/5 border border-white/10',
  };
}

/**
 * Código de barras vetorial realista para o rodapé do bilhete
 */
function TicketBarcodeSvg() {
  const bars = [2, 1, 3, 1, 2, 1, 1, 3, 2, 1, 1, 2, 3, 1, 2, 1, 2, 2, 1, 3, 1, 2];
  let currentX = 0;
  return (
    <svg width="88" height="12" viewBox="0 0 88 12" className="opacity-70">
      {bars.map((w, i) => {
        const x = currentX;
        currentX += w + (i % 2 === 0 ? 1.5 : 2);
        return (
          <rect
            key={i}
            x={x}
            y="1"
            width={w}
            height="10"
            fill="currentColor"
          />
        );
      })}
    </svg>
  );
}

export default function ScratchcardTicketView({
  ticket,
  onReveal,
  isRevealing = false,
  fallbackAvailablePrizes = [],
}) {
  const canvasRef = useRef(null);
  const containerRef = useRef(null);

  const [isScratchedLocal, setIsScratchedLocal] = useState(ticket.status === 'revealed');
  const [scratchProgress, setScratchProgress] = useState(ticket.status === 'revealed' ? 100 : 0);
  const [showPrizesModal, setShowPrizesModal] = useState(false);

  const isDrawingRef = useRef(false);
  const lastPointRef = useRef(null);
  const scratchedPercentRef = useRef(0);
  const hasPlayedSoundRef = useRef(false);

  const isRevealed = ticket.status === 'revealed' || isScratchedLocal;
  const isWinner = isWinningScratchcard(ticket);

  // Preço unitário exibido (sempre o valor de 1 bilhete)
  const unitPriceFormatted = Number(ticket.unitPrice ?? ticket.ticketPrice ?? 5).toFixed(2);

  // Inicializa o canvas da película metálica raspável 24K HORIZONTAL
  const initCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    const width = rect.width;
    const height = rect.height;

    // 1. Base metálica de ouro escovado com reflexo especular realista
    const grad = ctx.createLinearGradient(0, 0, width, height * 0.9);
    grad.addColorStop(0, '#6e521f');
    grad.addColorStop(0.14, '#b89040');
    grad.addColorStop(0.28, '#f5e29c');
    grad.addColorStop(0.42, '#c89d44');
    grad.addColorStop(0.55, '#fff4c8');
    grad.addColorStop(0.7, '#d1a84b');
    grad.addColorStop(0.86, '#967128');
    grad.addColorStop(1, '#594014');

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // 2. Micro-linhas horizontais de metal escovado (efeito látex metálico real)
    ctx.save();
    for (let y = 0; y < height; y += 2) {
      ctx.fillStyle = y % 4 === 0 ? 'rgba(255, 252, 230, 0.08)' : 'rgba(60, 40, 10, 0.07)';
      ctx.fillRect(0, y, width, 1);
    }
    ctx.restore();

    // 3. Trama diagonal cruzada de segurança (guilloche de loteria impressa)
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 248, 210, 0.11)';
    ctx.lineWidth = 0.8;
    for (let x = -height; x < width + height; x += 12) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + height, height);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x + height, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    ctx.restore();

    // 4. Granulação metálica de glitter de raspadinha física
    for (let i = 0; i < 95; i++) {
      const rx = (Math.sin(i * 131.7) * 0.5 + 0.5) * width;
      const ry = (Math.cos(i * 79.3) * 0.5 + 0.5) * height;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 245, 0.24)' : 'rgba(85, 60, 15, 0.18)';
      ctx.beginPath();
      ctx.arc(rx, ry, (i % 2) + 0.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. 4 ÁREAS HORIZONTAIS LADO A LADO COM CHANFRO METÁLICO (SEM NUMERAÇÃO)
    const pad = 4;
    const gap = 6;
    const boxW = (width - pad * 2 - gap * 3) / 4;
    const boxH = height - pad * 2;

    for (let col = 0; col < 4; col++) {
      const x = pad + col * (boxW + gap);
      const y = pad;

      ctx.save();
      // Sombra e bisel da célula impressa no látex
      ctx.strokeStyle = 'rgba(70, 46, 10, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x, y, boxW, boxH);

      ctx.strokeStyle = 'rgba(255, 248, 215, 0.45)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(x + 1.5, y + 1.5, boxW - 3, boxH - 3);

      // Pequenas estrelas de segurança no topo e base da célula
      ctx.fillStyle = 'rgba(75, 50, 12, 0.55)';
      ctx.font = '9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✦', x + boxW / 2, y + 12);
      ctx.fillText('✦', x + boxW / 2, y + boxH - 12);
      ctx.restore();
    }

    // 6. FAIXA CENTRAL EM ALTO-RELEVO COM UMA ÚNICA FRASE CENTRALIZADA "★ RASPE AQUI ★"
    ctx.save();
    const bannerH = 26;
    const bannerY = height / 2 - bannerH / 2;

    const bannerGrad = ctx.createLinearGradient(0, bannerY, 0, bannerY + bannerH);
    bannerGrad.addColorStop(0, 'rgba(42, 27, 6, 0.88)');
    bannerGrad.addColorStop(0.5, 'rgba(26, 16, 3, 0.94)');
    bannerGrad.addColorStop(1, 'rgba(42, 27, 6, 0.88)');

    ctx.fillStyle = bannerGrad;
    ctx.fillRect(pad + 6, bannerY, width - (pad + 6) * 2, bannerH);

    ctx.strokeStyle = 'rgba(245, 212, 122, 0.75)';
    ctx.lineWidth = 1;
    ctx.strokeRect(pad + 6, bannerY, width - (pad + 6) * 2, bannerH);

    ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
    ctx.shadowBlur = 3;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 1;
    ctx.fillStyle = '#fde68a';
    ctx.font = '900 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★  R A S P E   A Q U I  ★', width / 2, height / 2 + 0.5);
    ctx.restore();
  }, []);

  useEffect(() => {
    if (ticket.status === 'revealed') {
      setIsScratchedLocal(true);
      setScratchProgress(100);
      hasPlayedSoundRef.current = true;
    } else {
      setIsScratchedLocal(false);
      setScratchProgress(0);
      scratchedPercentRef.current = 0;
      hasPlayedSoundRef.current = false;
      initCanvas();
    }
  }, [ticket.id, ticket.status, initCanvas]);

  // Raspagem com textura realista de borda de moeda sobre látex
  const scratchAt = (clientX, clientY) => {
    const canvas = canvasRef.current;
    if (!canvas || isRevealed) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    // O contexto já possui ctx.scale(dpr, dpr) aplicado no initCanvas, portanto as coordenadas devem ser em CSS pixels
    const currentX = clientX - rect.left;
    const currentY = clientY - rect.top;
    const brushRadius = 15;

    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = brushRadius * 2;

    if (lastPointRef.current) {
      ctx.beginPath();
      ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
      ctx.lineTo(currentX, currentY);
      ctx.stroke();

      // Micro-cerdas laterais simulando raspagem física de moeda
      for (let i = 0; i < 3; i++) {
        const offsetX = (i - 1) * 3;
        const offsetY = (i % 2 === 0 ? 1 : -1) * 2.5;
        ctx.beginPath();
        ctx.arc(currentX + offsetX, currentY + offsetY, brushRadius * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.beginPath();
      ctx.arc(currentX, currentY, brushRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
    lastPointRef.current = { x: currentX, y: currentY };
  };

  const checkScratchpercentage = () => {
    const canvas = canvasRef.current;
    if (!canvas || isRevealed) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const step = 14;
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    let transparentCount = 0;
    let totalSamples = 0;

    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const index = (y * w + x) * 4;
        const alpha = data[index + 3];
        if (alpha < 128) {
          transparentCount++;
        }
        totalSamples++;
      }
    }

    const percent = Math.min(100, Math.round((transparentCount / totalSamples) * 100));
    scratchedPercentRef.current = percent;
    setScratchProgress(percent);

    if (percent >= 55) {
      completeReveal();
    }
  };

  const completeReveal = async () => {
    if (isRevealed) return;
    setIsScratchedLocal(true);
    setScratchProgress(100);

    if (onReveal) {
      const ok = await onReveal(ticket.id);
      if (ok === false) {
        setIsScratchedLocal(false);
        setScratchProgress(0);
        scratchedPercentRef.current = 0;
        hasPlayedSoundRef.current = false;
        window.requestAnimationFrame(() => initCanvas());
        return;
      }
    }

    if (isWinner && !hasPlayedSoundRef.current) {
      hasPlayedSoundRef.current = true;
      playDiscreetWinSound();
    }
  };

  const handlePointerDown = (e) => {
    if (isRevealed) return;
    isDrawingRef.current = true;
    lastPointRef.current = null;
    scratchAt(e.clientX, e.clientY);
  };

  const handlePointerMove = (e) => {
    if (!isDrawingRef.current || isRevealed) return;
    scratchAt(e.clientX, e.clientY);
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current || isRevealed) return;
    isDrawingRef.current = false;
    lastPointRef.current = null;
    checkScratchpercentage();
  };

  const spots =
    Array.isArray(ticket.spots) && ticket.spots.length === 4
      ? ticket.spots
      : [
          { id: '1', label: 'MONTANTE 100', badge: '2x AP', icon: 'montante', subtext: '2x de aposta' },
          { id: '2', label: 'MONTANTE 100', badge: '2x AP', icon: 'montante', subtext: '2x de aposta' },
          { id: '3', label: 'MONTANTE 100', badge: '2x AP', icon: 'montante', subtext: '2x de aposta' },
          { id: '4', label: 'R$ 15 PIX', badge: 'Pix', icon: 'pix', subtext: 'Transferência Pix' },
        ];

  const availablePrizes =
    Array.isArray(ticket.availablePrizes) && ticket.availablePrizes.length > 0
      ? ticket.availablePrizes
      : Array.isArray(fallbackAvailablePrizes)
      ? fallbackAvailablePrizes.map((p) => ({
          id: p.id,
          title: p.title || 'Prêmio',
          type: p.type,
          probabilityPercent: Number(p.probabilityPercent ?? 0),
          rewardValue:
            p.type === 'saldo_carteira' || p.type === 'carteira'
              ? Number(p.walletBalanceAmount ?? p.rewardValue ?? 0)
              : p.type === 'pix'
              ? Number(p.pixAmount ?? p.rewardValue ?? 0)
              : Number(p.rewardValue ?? 0),
        }))
      : [];

  return (
    <div className="w-full max-w-md mx-auto space-y-2.5">
      {/* BILHETE HORIZONTAL FÍSICO COM TEXTURA DE PAPEL MOEDA E FILIGRANA DOURADA */}
      <div
        className={`relative overflow-hidden rounded-xl border transition-all duration-300 shadow-2xl ${
          isRevealed && isWinner
            ? 'border-amber-400/90 shadow-[0_12px_35px_-8px_rgba(245,158,11,0.35)]'
            : 'border-amber-500/40 shadow-[0_14px_34px_-10px_rgba(0,0,0,0.75)]'
        }`}
        style={{
          backgroundImage: "url('/ticket-bg.jpg')",
          backgroundSize: '100% 100%',
          backgroundPosition: 'center',
          backgroundColor: '#130b24',
        }}
      >
        {/* Velo sutil de contraste para preservar a filigrana dourada das bordas e destacar o miolo */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse at center, rgba(14, 8, 28, 0.55) 35%, rgba(10, 5, 22, 0.18) 100%)',
          }}
        />

        {/* Picotes laterais autênticos de bilhete destacável */}
        <div className="absolute top-1/2 -left-2.5 -translate-y-1/2 w-5 h-5 rounded-full bg-[#090612] border-r border-amber-400/50 z-20 pointer-events-none shadow-inner" />
        <div className="absolute top-1/2 -right-2.5 -translate-y-1/2 w-5 h-5 rounded-full bg-[#090612] border-l border-amber-400/50 z-20 pointer-events-none shadow-inner" />

        {/* Brilho dourado sutil quando premiado */}
        {isRevealed && isWinner && (
          <div className="absolute -top-12 -right-12 w-44 h-44 bg-amber-400/20 rounded-full blur-2xl pointer-events-none animate-pulse" />
        )}

        {/* CONTEÚDO INTERNO ENQUADRADO PELA MOLDURA DE FILIGRANA DOURADA */}
        <div className="relative z-10 px-6 pt-5 pb-4 space-y-2.5">
          {/* CABEÇALHO DO BILHETE */}
          <div className="pb-2 border-b border-amber-400/25 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-md bg-gradient-to-br from-amber-400/25 via-amber-500/15 to-purple-900/40 border border-amber-400/50 text-amber-300 flex items-center justify-center shrink-0 shadow-sm">
                <Ticket className="w-3.5 h-3.5 text-amber-300" />
              </div>
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-amber-300/90 block leading-tight font-sans">
                  Raspadinha
                </span>
                <strong className="text-sm font-black text-white block truncate max-w-[190px] tracking-wide font-sans drop-shadow-sm">
                  Tente sua Sorte
                </strong>
                <span className="text-[9px] font-bold text-amber-200/70 block tracking-wider font-sans mt-0.5">
                  Acerte 4 iguais para ganhar
                </span>
              </div>
            </div>

            {/* Indicativo de preço discreto e sem caixa de fundo pesada */}
            <div className="text-right shrink-0 select-none">
              <span className="text-[9px] text-amber-200/75 font-bold uppercase tracking-[0.16em] block leading-none font-sans">
                Valor
              </span>
              <span className="text-xs font-black text-amber-100 tracking-tight mt-0.5 block font-mono">
                R$ {unitPriceFormatted}
              </span>
            </div>
          </div>

          {/* JANELA HORIZONTAL DE RASPAGEM: 4 CÉLULAS LADO A LADO COM MOLDURA CHANFRADA */}
          <div
            ref={containerRef}
            className="relative p-1.5 bg-[#080511]/90 rounded-none border border-amber-400/45 shadow-[inset_0_2px_10px_rgba(0,0,0,0.9)] select-none touch-none overflow-hidden min-h-[100px]"
          >
            {/* 4 Colunas HORIZONTAIS com Cantos Retos e Sem Numeração Artificial */}
            <div className="grid grid-cols-4 gap-1.5 relative z-0">
              {spots.map((spot, idx) => {
                const style = getSpotCardStyle(spot, isRevealed && isWinner);
                return (
                  <div
                    key={spot.id || idx}
                    className={`h-[94px] rounded-none border ${style.border} ${style.bg} flex flex-col justify-between p-1.5 text-center relative transition-transform duration-200 shadow-inner overflow-hidden select-none ${
                      isRevealed && isWinner ? 'scale-[1.01]' : ''
                    }`}
                  >
                    {/* Micro-trama de papel moeda no fundo da célula revelada */}
                    <div
                      className="absolute inset-0 opacity-15 pointer-events-none"
                      style={{
                        backgroundImage:
                          'radial-gradient(rgba(255, 215, 128, 0.35) 0.75px, transparent 0.75px)',
                        backgroundSize: '6px 6px',
                      }}
                    />

                    {/* Topo da Célula: Etiqueta da categoria */}
                    <div className="relative z-10 min-h-[14px] flex items-center justify-center">
                      {spot.badge ? (
                        <span
                          className={`text-[8px] font-bold uppercase px-1.5 py-0.2 rounded-none tracking-wider ${style.badgeColor}`}
                        >
                          {spot.badge}
                        </span>
                      ) : (
                        <span className="w-1 h-1 rounded-full bg-amber-300/20" />
                      )}
                    </div>

                    {/* Centro da Célula: Medalhão do Ícone + Prêmio em tipografia text-[11px] font-bold */}
                    <div className="relative z-10 flex flex-col items-center justify-center my-auto px-0.5">
                      <div
                        className={`w-5 h-5 rounded-full border flex items-center justify-center mb-1 ${style.iconBg}`}
                      >
                        <SpotIcon icon={spot.icon} className="w-3 h-3" />
                      </div>
                      <span
                        className={`text-[11px] font-bold leading-tight tracking-normal line-clamp-2 ${style.textColor}`}
                      >
                        {spot.label}
                      </span>
                    </div>

                    {/* Rodapé da Célula */}
                    <div className="relative z-10 min-h-[12px] flex items-center justify-center">
                      {spot.subtext ? (
                        <span className="text-[8px] text-slate-300/80 font-medium truncate max-w-full">
                          {spot.subtext}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Camada Superior: Película Metálica 24K Raspável HORIZONTAL */}
            {!isRevealed && (
              <canvas
                ref={canvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
                onPointerCancel={handlePointerUp}
                style={{ touchAction: 'none' }}
                className="absolute inset-0 w-full h-full z-10 cursor-pointer rounded-none transition-opacity duration-300 touch-none select-none"
              />
            )}
          </div>

          {/* AÇÃO DE RASPAGEM OU RESULTADO DO BILHETE */}
          <div>
            {!isRevealed ? (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={completeReveal}
                  disabled={isRevealing}
                  className="flex-1 bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-black py-2 px-3 rounded-lg text-xs transition shadow-md active:scale-95 disabled:opacity-50 uppercase tracking-wider"
                >
                  {isRevealing ? 'Revelando...' : 'Raspar tudo'}
                </button>
                <span className="text-[10px] text-amber-200/80 font-mono shrink-0 min-w-[30px] text-right">
                  {scratchProgress}%
                </span>
              </div>
            ) : (
              <div
                role="status"
                className={`py-1.5 px-3 rounded-lg border text-center ${
                  isWinner
                    ? 'bg-amber-400/15 border-amber-400/50 text-amber-200'
                    : 'bg-black/45 border-white/10 text-purple-200'
                }`}
              >
                <div className="flex items-center justify-center gap-1.5">
                  {isWinner ? (
                    <>
                      <Trophy className="w-3.5 h-3.5 text-amber-400" />
                      <span className="font-bold text-xs text-amber-300">
                        Você ganhou {ticket.prize?.title || 'um prêmio'}!
                      </span>
                    </>
                  ) : (
                    <span className="text-xs text-purple-200/90 font-medium">
                      Sem prêmio neste bilhete.
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* LINHA DE SEGURANÇA, CÓDIGO DE BARRAS VETORIAL E NÚMERO DE SÉRIE */}
          <div className="pt-1.5 border-t border-amber-400/20 flex items-center justify-between text-amber-200/60 text-[9px] font-mono select-none">
            <div className="flex items-center gap-2">
              <TicketBarcodeSvg />
              <span className="tracking-widest uppercase text-[8px] text-amber-200/50 hidden sm:inline">
                SÉRIE OFICIAL
              </span>
            </div>
            <span className="tracking-wider text-amber-200/75 font-semibold">
              #{ticket.id.slice(-8).toUpperCase()}
            </span>
          </div>
        </div>
      </div>

      {/* BOTÃO "VER PRÊMIOS E PROBABILIDADES" LIMPO (SEM ÍCONES DECORATIVOS) */}
      {availablePrizes.length > 0 && (
        <div className="text-center pt-0.5">
          <button
            type="button"
            onClick={() => setShowPrizesModal(true)}
            className="inline-flex items-center justify-center text-xs font-semibold text-purple-200 hover:text-white bg-purple-950/50 hover:bg-purple-900/50 border border-purple-700/40 px-4 py-1.5 rounded-lg transition"
          >
            Ver prêmios
          </button>
        </div>
      )}

      {/* MODAL DE PRÊMIOS EM TABELA COMPACTA SEM SCROLL */}
      {showPrizesModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-[#140e26] border border-purple-500/30 rounded-2xl p-4 max-w-sm w-full space-y-3 shadow-2xl">
            <div className="flex items-center justify-between border-b border-purple-900/40 pb-2.5">
              <div className="flex items-center gap-2">
                <Ticket className="w-4 h-4 text-purple-400" />
                <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                  Tabela de Prêmios
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPrizesModal(false)}
                className="px-2.5 py-1 rounded-md bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white flex items-center justify-center text-xs transition shrink-0"
              >
                Fechar
              </button>
            </div>

            {/* TABELA DE PRÊMIOS SEM SCROLL */}
            <div className="overflow-hidden">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-purple-800/40 text-purple-300/80 font-bold text-[10px] uppercase">
                    <th className="py-1 px-1.5">Prêmio</th>
                    <th className="py-1 px-1.5 text-right">Chance</th>
                    <th className="py-1 px-1.5 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {availablePrizes.map((p) => {
                    const isZero = (p.rewardValue || 0) <= 0 || p.type === 'sem_premio';
                    const valText = isZero ? '—' : `R$ ${Number(p.rewardValue).toFixed(2)}`;
                    const probNum = Number(p.probabilityPercent || 0);
                    const probText = probNum > 0
                      ? `${probNum >= 1 ? probNum.toFixed(1).replace(/\.0$/, '') : probNum.toFixed(2)}%`
                      : '—';

                    return (
                      <tr
                        key={p.id}
                        className="border-b border-white/5 hover:bg-white/5 transition-colors"
                      >
                        <td className="py-1.5 px-1.5 text-slate-200 font-medium truncate max-w-[155px]">
                          {p.title}
                        </td>
                        <td className="py-1.5 px-1.5 text-right text-slate-400 tabular-nums">
                          {probText}
                        </td>
                        <td
                          className={`py-1.5 px-1.5 text-right font-bold ${
                            isZero ? 'text-slate-500' : 'text-emerald-400'
                          }`}
                        >
                          {valText}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <button
              type="button"
              onClick={() => setShowPrizesModal(false)}
              className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-1.5 px-3 rounded-lg text-xs transition"
            >
              Fechar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
