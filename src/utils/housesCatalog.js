// Lista oficial de Casas sincronizada com MONTANTE_GAMES_CATALOG do dashboard
export const DEFAULT_HOUSE_NAMES = [
  '888',
  'ANJO',
  'CLUB',
  'DY',
  'EK',
  'EQUIPE',
  'OKOK',
  'W1',
  'WP',
  'XW',
];

const HOUSE_BY_UPPER = new Map(DEFAULT_HOUSE_NAMES.map((h) => [h.toUpperCase(), h]));

export function normalizeHouseName(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  return HOUSE_BY_UPPER.get(trimmed.toUpperCase()) || trimmed;
}

export function getProductHouses(product) {
  if (!product) return [];
  const normCat = String(product.category || '').trim().toLowerCase();
  if (normCat === 'raspadinha') return [];

  if (Array.isArray(product.houses) && product.houses.length > 0) {
    const cleaned = product.houses
      .map((h) => (typeof h === 'string' ? h.trim() : ''))
      .filter(Boolean);
    if (cleaned.length > 0) return cleaned;
  }

  return DEFAULT_HOUSE_NAMES;
}
