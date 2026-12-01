/**
 * Utilitários de Horário de Atendimento da Plataforma (Horário Oficial de Brasília / America/Sao_Paulo).
 * Atendimento dos operadores: 07:00 às 00:00 (diariamente).
 * Período da madrugada: 00:00 às 06:59:59.
 */

export function isNightShiftBrasilia() {
  try {
    const now = new Date();
    const brasiliaHourStr = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: 'numeric',
      hour12: false,
    }).format(now);
    const hour = parseInt(brasiliaHourStr, 10);
    return hour >= 0 && hour < 7;
  } catch {
    const now = new Date();
    const utcHours = now.getUTCHours();
    const brasiliaHour = (utcHours - 3 + 24) % 24;
    return brasiliaHour >= 0 && brasiliaHour < 7;
  }
}

export function getNightShiftNoticeText() {
  return "Nossa equipe de operadores atende diariamente das 07:00 às 00:00 (horário de Brasília). Caso realize um pedido na madrugada, pode acontecer dele ser realizado só a partir das 07h.";
}
