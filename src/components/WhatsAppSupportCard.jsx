import React, { useState } from 'react';
import { ExternalLink, Copy, Check } from 'lucide-react';
import { usePlatform } from '../contexts/PlatformContext';
import { formatDisplayPhone } from '../utils/phoneUtils';

function WhatsAppIcon({ className = "w-5 h-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.031 2C6.516 2 2.031 6.484 2.031 12C2.031 13.766 2.49 15.422 3.328 16.891L2 21.75L7 20.453C8.422 21.234 10.047 21.672 12.031 21.672C17.547 21.672 22.031 17.188 22.031 11.672C22.031 6.156 17.547 2 12.031 2ZM16.625 15.828C16.422 16.391 15.484 16.922 15.016 16.984C14.594 17.047 14.047 17.078 13.484 16.891C13.125 16.781 12.672 16.625 12.078 16.375C9.641 15.313 8.047 12.859 7.922 12.703C7.797 12.531 6.922 11.375 6.922 10.172C6.922 8.969 7.547 8.375 7.766 8.141C7.984 7.906 8.25 7.844 8.422 7.844C8.578 7.844 8.75 7.844 8.891 7.859C9.047 7.859 9.25 7.797 9.453 8.281C9.656 8.781 10.141 9.984 10.203 10.109C10.266 10.234 10.313 10.375 10.234 10.531C10.156 10.688 10.109 10.781 9.984 10.922C9.859 11.063 9.719 11.234 9.609 11.344C9.484 11.469 9.359 11.609 9.5 11.844C9.641 12.078 10.125 12.875 10.844 13.516C11.766 14.344 12.531 14.594 12.766 14.719C13 14.844 13.141 14.828 13.281 14.656C13.422 14.5 13.891 13.938 14.047 13.703C14.203 13.484 14.359 13.516 14.578 13.594C14.797 13.672 15.984 14.266 16.234 14.391C16.484 14.516 16.656 14.578 16.719 14.688C16.781 14.797 16.781 15.266 16.625 15.828Z" />
    </svg>
  );
}

export default function WhatsAppSupportCard({ className = '' }) {
  const { platformSettings } = usePlatform();
  const [copied, setCopied] = useState(false);

  // Obtém o número configurado no dashboard (whatsappNumber, toggles.whatsappNumber ou fallback company.phone)
  const rawPhone =
    (typeof platformSettings?.whatsappNumber === 'string' && platformSettings.whatsappNumber.trim()) ||
    (typeof platformSettings?.toggles?.whatsappNumber === 'string' && platformSettings.toggles.whatsappNumber.trim()) ||
    (typeof platformSettings?.company?.phone === 'string' && platformSettings.company.phone.trim()) ||
    '+55 (11) 99999-8888';

  const displayPhone = formatDisplayPhone(rawPhone) || rawPhone;

  // Sanitiza para link wa.me universal
  const cleanDigits = String(rawPhone).replace(/\D/g, '');
  const fullNumber =
    cleanDigits.startsWith('55') && cleanDigits.length >= 12
      ? cleanDigits
      : cleanDigits.length === 10 || cleanDigits.length === 11
      ? `55${cleanDigits}`
      : cleanDigits || '5511999998888';

  const defaultGreeting = 'Olá! Estou no Vendário e tenho algumas dúvidas, pode me ajudar?';
  const whatsappUrl = `https://wa.me/${fullNumber}?text=${encodeURIComponent(defaultGreeting)}`;

  const handleCopyPhone = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (navigator.clipboard && displayPhone) {
      navigator.clipboard.writeText(displayPhone).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }).catch(() => {});
    }
  };

  const handleOpenChat = () => {
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      onClick={handleOpenChat}
      className={`group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0b2e26] via-[#0e423a] to-[#1e1b4b] text-white p-4 shadow-lg shadow-emerald-950/25 border border-emerald-400/25 transition-all duration-300 hover:border-emerald-300/50 hover:shadow-emerald-900/40 cursor-pointer active:scale-[0.99] flex flex-col justify-between ${className}`}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleOpenChat();
        }
      }}
      aria-label="Dúvidas? Converse comigo pelo WhatsApp"
    >
      {/* Luzes decorativas de fundo */}
      <div className="absolute -right-8 -bottom-8 w-32 h-32 bg-emerald-400/20 rounded-full blur-2xl pointer-events-none group-hover:bg-emerald-400/30 transition-all duration-500" />
      <div className="absolute -left-6 -top-6 w-24 h-24 bg-white/10 rounded-full blur-xl pointer-events-none" />
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-emerald-300/35 to-transparent pointer-events-none" />

      {/* Marca d'água WhatsApp no fundo */}
      <div className="absolute -right-2 -bottom-2 opacity-10 pointer-events-none group-hover:scale-110 group-hover:opacity-15 transition-all duration-500 text-white">
        <WhatsAppIcon className="w-24 h-24" />
      </div>

      <div className="flex items-start gap-3.5 relative z-10">
        {/* Ícone Estilizado WhatsApp em Destaque */}
        <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-emerald-400 to-green-500 flex items-center justify-center text-white shadow-md shadow-emerald-900/40 shrink-0 group-hover:scale-105 transition-transform duration-300 border border-white/25">
          <WhatsAppIcon className="w-6 h-6 text-white drop-shadow-sm" />
        </div>

        <div className="flex-1 min-w-0 pr-1">
          {/* Título Principal Convidativo */}
          <h3 className="text-sm sm:text-base font-extrabold text-white leading-snug tracking-tight">
            Dúvidas? Converse comigo pelo WhatsApp
          </h3>

          {/* Descrição Curta */}
          <p className="text-xs text-emerald-100/90 mt-0.5 line-clamp-2 font-normal leading-relaxed">
            Atendimento humanizado para tirar dúvidas sobre pedidos, recargas e produtos em tempo real.
          </p>

          {/* Rodapé do Card: Telefone Configurado + Botão de Ação */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
            {/* Chip com o Número de Telefone Formatado */}
            <div
              onClick={handleCopyPhone}
              title="Clique para copiar o número"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs text-emerald-100 font-mono font-semibold transition active:scale-95"
            >
              <span>{displayPhone}</span>
              {copied ? (
                <span className="inline-flex items-center text-[10px] text-emerald-300 font-sans font-bold gap-0.5">
                  <Check className="w-3 h-3 text-emerald-300" />
                  Copiado!
                </span>
              ) : (
                <Copy className="w-3 h-3 text-emerald-200/70 opacity-70 group-hover:opacity-100" />
              )}
            </div>

            {/* Botão de Ação Direta para WhatsApp */}
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-bold text-xs shadow-md shadow-emerald-950/20 transition active:scale-95"
            >
              <span>Falar no WhatsApp</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
