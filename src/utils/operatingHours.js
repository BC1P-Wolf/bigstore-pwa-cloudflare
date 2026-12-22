/**
 * Utilitários de Horário de Atendimento da Plataforma (Horário Oficial de Brasília / America/Sao_Paulo).
 * Atendimento dos operadores: 07:00 às 00:00 (diariamente).
 * Período da madrugada: 00:00 às 06:59:59.
 *
 * Horário de funcionamento feriado — Véspera e Natal 2026:
 * - Dia 24/12: 07h às 20h (fechado das 20:00 às 23:59:59).
 * - Dia 25/12: 07h às 10h, com volta às 20h (fechado das 00:00 às 06:59:59 e das 10:00 às 19:59:59).
 * - Retorno à normalidade: dia 25/12 às 20:00.
 */

export function getBrasiliaDateParts(date = new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    });
    const parts = formatter.formatToParts(date);
    const map = {};
    for (const part of parts) {
      if (part.type !== 'literal') {
        map[part.type] = parseInt(part.value, 10);
      }
    }
    return {
      year: map.year,
      month: map.month,
      day: map.day,
      hour: map.hour % 24,
      minute: map.minute,
    };
  } catch {
    const shifted = new Date(date.getTime() - 3 * 60 * 60 * 1000);
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
      hour: shifted.getUTCHours(),
      minute: shifted.getUTCMinutes(),
    };
  }
}

export function isNightShiftBrasilia(date = new Date()) {
  const { hour } = getBrasiliaDateParts(date);
  return hour >= 0 && hour < 7;
}

export function getNightShiftNoticeText() {
  return "Nossa equipe de operadores atende diariamente das 07:00 às 00:00 (horário de Brasília). Caso realize um pedido na madrugada, pode acontecer dele ser realizado só a partir das 07h.";
}

/**
 * Define se o anúncio temporário de funcionamento do feriado (24 e 25/12/2026) deve ser exibido.
 * Inicia automaticamente em 23/12/2026 às 00:00 e é removido em 25/12/2026 às 20:00 (Brasília).
 */
export function shouldShowHolidayNotice(date = new Date()) {
  const { year, month, day, hour } = getBrasiliaDateParts(date);
  return year === 2026 && month === 12 && day >= 23 && (day < 25 || (day === 25 && hour < 20));
}

function buildHolidayNotice(type, dayLabel, timeLabel) {
  const whenPhrase =
    dayLabel === 'Amanhã'
      ? `a partir de amanhã às ${timeLabel}`
      : `a partir das ${timeLabel}`;

  return {
    active: true,
    isHoliday: true,
    type,
    dayLabel,
    timeLabel,
    resumeLabel: `${dayLabel}, às ${timeLabel}`,
    badge: `Retorno às ${timeLabel}`,
    title: 'Horário de funcionamento feriado',
    shortText: `Fora do horário devido ao feriado. Seu pedido pode ser atendido ${whenPhrase}.`,
    detailMain: 'Estamos fora do horário de atendimento devido ao feriado.',
    detailSub: `Você pode concluir o pagamento normalmente, mas o atendimento pode acontecer somente ${whenPhrase}.`,
  };
}

/**
 * Detecta dinamicamente o próximo horário de retorno durante o feriado (24 e 25/12/2026).
 */
export function getHolidayOffHoursNotice(date = new Date()) {
  const { year, month, day, hour } = getBrasiliaDateParts(date);
  if (year !== 2026 || month !== 12) return null;

  if (day === 24 && hour >= 20) {
    return buildHolidayNotice('holiday_eve', 'Amanhã', '07h');
  }

  if (day === 25 && hour < 7) {
    return buildHolidayNotice('holiday_christmas_dawn', 'Hoje', '07h');
  }

  if (day === 25 && hour >= 10 && hour < 20) {
    return buildHolidayNotice('holiday_christmas_day', 'Hoje', '20h');
  }

  return null;
}

/**
 * Aviso unificado de horário sem atendimento (detecta automaticamente o horário de retorno).
 */
export function getOffHoursNotice(date = new Date()) {
  const holidayNotice = getHolidayOffHoursNotice(date);
  if (holidayNotice) return holidayNotice;

  if (isNightShiftBrasilia(date)) {
    return {
      active: true,
      isHoliday: false,
      type: 'night_shift',
      dayLabel: 'Hoje',
      timeLabel: '07h',
      resumeLabel: 'Hoje, às 07h',
      badge: 'Atendimento das 07:00 às 00:00',
      title: 'Aviso de Horário',
      shortText: 'Aviso de madrugada: caso realize um pedido, pode acontecer dele ser realizado só a partir das 07h.',
      detailMain: 'Nossos operadores trabalham diariamente das 07:00 às 00:00 (horário de Brasília).',
      detailSub: 'Como agora estamos no período da madrugada (00h às 07h), você pode gerar o pagamento normalmente, mas caso realize o pedido, pode acontecer dele ser realizado só a partir das 07h.',
    };
  }

  return null;
}
