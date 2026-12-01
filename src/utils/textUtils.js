/**
 * textUtils.js
 * Utilitários de texto e ordenação para o PWA
 */

const PREPOSITIONS = new Set(["de", "da", "do", "dos", "das", "e"]);

export function capitalizeWord(word) {
  if (!word) return "";
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

export function capitalizeWords(str) {
  if (!str || typeof str !== "string") return "";
  const trimmed = str.trim();
  if (!trimmed) return "";

  return trimmed
    .split(/\s+/)
    .filter(Boolean)
    .map((w, index) => {
      const lower = w.toLowerCase();
      if (index > 0 && PREPOSITIONS.has(lower)) {
        return lower;
      }
      return capitalizeWord(w);
    })
    .join(" ");
}

/**
 * Formata nomes de pessoas para exibição usando apenas Nome e Sobrenome capitalizados.
 * Exemplo: "cleideson da silva barbosa" -> "Cleideson Barbosa"
 */
export function formatPersonName(rawName) {
  if (!rawName || typeof rawName !== "string") return "Usuário";
  let clean = rawName.trim();
  if (!clean) return "Usuário";

  if (clean.includes("@")) {
    clean = clean.split("@")[0].replace(/[._-]+/g, " ");
  }

  const parts = clean
    .split(/\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 0) return "Usuário";
  if (parts.length === 1) return capitalizeWord(parts[0]);

  const firstName = capitalizeWord(parts[0]);
  let lastIndex = parts.length - 1;
  while (lastIndex > 0 && PREPOSITIONS.has(parts[lastIndex].toLowerCase())) {
    lastIndex--;
  }
  const lastName = capitalizeWord(parts[lastIndex] || parts[parts.length - 1]);

  return `${firstName} ${lastName}`;
}

/**
 * Retorna o primeiro nome capitalizado para cumprimentos amigáveis.
 */
export function getFirstName(rawName, fallback = "Cliente") {
  if (!rawName || typeof rawName !== "string") return fallback;
  const clean = rawName.includes("@") ? rawName.split("@")[0].replace(/[._-]+/g, " ") : rawName;
  const first = clean.trim().split(/\s+/)[0];
  if (!first) return fallback;
  return capitalizeWord(first);
}

/**
 * Formata o nome do produto com Capitalize (primeira letra maiúscula).
 */
export function capitalizeProductName(name) {
  return capitalizeWords(name);
}

/**
 * Ordena a lista de produtos por ordem de menor preço (crescente).
 * Em caso de empate no preço, desempata em ordem alfabética pelo nome.
 */
export function sortProductsByLowestPrice(products) {
  if (!Array.isArray(products)) return [];
  return [...products].sort((a, b) => {
    const priceA = typeof a?.price === 'number' ? a.price : parseFloat(a?.price) || 0;
    const priceB = typeof b?.price === 'number' ? b.price : parseFloat(b?.price) || 0;
    if (priceA !== priceB) return priceA - priceB;
    return String(a?.name || '').localeCompare(String(b?.name || ''), 'pt-BR');
  });
}
