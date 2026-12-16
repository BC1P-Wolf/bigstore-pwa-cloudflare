/**
 * Order Service
 * Utilitários de cálculo de preços, regras de quantidade, montante por % e descontos promocionais.
 * A criação e gestão de pedidos é processada com segurança pelo backend (/api/payments/pix).
 */

function normalizeCategoryString(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

export function isMontanteApValidaProduct(productOrItem) {
  const norm = normalizeCategoryString(productOrItem?.category);
  if (norm === 'montante ap valida') return true;
  if (Number(productOrItem?.apValidaAmount) > 0) return true;
  return false;
}

export function isMontanteProduct(productOrItem) {
  if (isMontanteApValidaProduct(productOrItem)) return false;
  return normalizeCategoryString(productOrItem?.category) === 'montante';
}

export function isComboProduct(productOrItem) {
  return normalizeCategoryString(productOrItem?.category) === 'combo';
}

export function getAccountSubcategory(productOrItem) {
  const raw = String(productOrItem?.accountSubcategory || '').trim().toUpperCase();
  if (raw === 'II' || raw === '2') return 'II';
  return 'I';
}

export function getCanonicalCartCategory(productOrItem) {
  if (isMontanteApValidaProduct(productOrItem)) return 'montante_ap_valida';
  if (isMontanteProduct(productOrItem)) return 'montante';
  const cat = normalizeCategoryString(productOrItem?.category);
  if (cat === 'raspadinha') return 'raspadinha';
  if (cat === 'recargas' || cat === 'recarga' || productOrItem?.deliveryMode === 'proxy_impulse') {
    return 'recargas';
  }
  return 'contas';
}

export function isValidMontanteSelection(amount, minAmount = 10, maxAmount = 1000) {
  const num = Number(amount);
  const min = Number(minAmount) || 10;
  const max = Number(maxAmount) || 1000;
  return Number.isInteger(num) && num >= min && num <= max && num % 10 === 0;
}

export function resolveMontanteTier(montanteTiers = [], selectedAmount = 0) {
  if (!Array.isArray(montanteTiers) || montanteTiers.length === 0) return null;

  const valid = montanteTiers
    .filter((t) => t && Number.isFinite(Number(t.minAmount)))
    .map((t) => ({
      minAmount: Number(t.minAmount),
      ratePercent: Number(t.ratePercent),
      contas: Math.max(1, Number(t.contas) || 1),
    }))
    .sort((a, b) => b.minAmount - a.minAmount);

  if (valid.length === 0) return null;

  for (const tier of valid) {
    if (selectedAmount >= tier.minAmount) {
      return tier;
    }
  }

  return valid[valid.length - 1];
}

export function resolveMontanteRate(montanteTiers = [], selectedAmount = 0, fallbackRate = 15) {
  if (!Array.isArray(montanteTiers) || montanteTiers.length === 0) {
    return Number(fallbackRate) > 0 ? Number(fallbackRate) : 15;
  }

  const valid = montanteTiers
    .filter((t) => t && Number.isFinite(Number(t.minAmount)) && Number(t.ratePercent) > 0)
    .map((t) => ({
      minAmount: Number(t.minAmount),
      ratePercent: Number(t.ratePercent),
      contas: Math.max(1, Number(t.contas) || 1),
    }))
    .sort((a, b) => b.minAmount - a.minAmount);

  if (valid.length === 0) {
    return Number(fallbackRate) > 0 ? Number(fallbackRate) : 15;
  }

  for (const tier of valid) {
    if (selectedAmount >= tier.minAmount) {
      return tier.ratePercent;
    }
  }

  return valid[valid.length - 1].ratePercent;
}

export function formatMontanteTitle(nameOrAmount, ap) {
  const cleanAp = Number(ap) > 0 ? Number(ap) : 2;
  if (!nameOrAmount) return `Montante Ap de ${cleanAp}x`;
  const str = String(nameOrAmount).trim();
  if (/ap\s+v[aá]lida/i.test(str)) return str;
  if (/ap\s+de\s+\d+x/i.test(str)) return str;
  const apSuffix = ` Ap de ${cleanAp}x`;
  if (/^\d+$/.test(str)) return `Montante de ${str}${apSuffix}`;
  if (/^montante(?:\s+de)?\s+(\d+)$/i.test(str)) {
    const match = str.match(/^montante(?:\s+de)?\s+(\d+)$/i);
    const num = match ? match[1] : '100';
    return `Montante de ${num}${apSuffix}`;
  }
  return `${str}${apSuffix}`;
}

export function formatMontanteApValidaTitle(montanteAmount, apValidaAmount, fallbackName) {
  const m = Number(montanteAmount);
  const a = Number(apValidaAmount);
  if (Number.isFinite(m) && m > 0 && Number.isFinite(a) && a > 0) {
    return `Montante de ${Math.round(m)} · AP Válida ${Math.round(a)}`;
  }
  if (fallbackName && String(fallbackName).trim()) {
    return String(fallbackName).trim();
  }
  return 'Montante AP Válida';
}

export function resolveApValidaBounds(product) {
  const tiers = Array.isArray(product?.apValidaTiers) ? product.apValidaTiers : [];
  const tierMins = tiers.map((t) => Number(t?.minAmount)).filter((n) => Number.isFinite(n) && n >= 10);
  const min = Number(product?.apValidaMin) >= 10
    ? Number(product.apValidaMin)
    : tierMins.length > 0
    ? Math.min(...tierMins)
    : 200;
  const max = Number(product?.apValidaMax) >= min
    ? Number(product.apValidaMax)
    : Math.max(1000, min, ...tierMins);
  return { min, max };
}

export function resolveApValidaRate(apValidaTiers = [], selectedAmount = 0, fallbackRate = 10) {
  if (!Array.isArray(apValidaTiers) || apValidaTiers.length === 0) {
    return Number(fallbackRate) > 0 ? Number(fallbackRate) : 10;
  }
  const valid = apValidaTiers
    .filter((t) => t && Number.isFinite(Number(t.minAmount)) && Number(t.ratePercent) > 0)
    .map((t) => ({
      minAmount: Number(t.minAmount),
      ratePercent: Number(t.ratePercent),
    }))
    .sort((a, b) => b.minAmount - a.minAmount);
  if (valid.length === 0) {
    return Number(fallbackRate) > 0 ? Number(fallbackRate) : 10;
  }
  for (const tier of valid) {
    if (selectedAmount >= tier.minAmount) {
      return tier.ratePercent;
    }
  }
  return valid[valid.length - 1].ratePercent;
}

export function calculateMontanteApValidaItem(product, rawMontanteAmount, rawApValidaAmount) {
  const minM = Number(product?.montanteMin) || 200;
  const maxM = Math.max(minM, Number(product?.montanteMax) || 1000);
  const parsedM = Number(rawMontanteAmount);
  const safeMontante = Number.isFinite(parsedM) && parsedM > 0
    ? Math.min(maxM, Math.max(minM, Math.round(parsedM / 10) * 10))
    : minM;

  const { min: minAp, max: maxAp } = resolveApValidaBounds(product);
  const parsedAp = Number(rawApValidaAmount);
  const safeApValida = Number.isFinite(parsedAp) && parsedAp > 0
    ? Math.min(maxAp, Math.max(minAp, Math.round(parsedAp / 10) * 10))
    : minAp;

  const matchedMontanteTier = resolveMontanteTier(product?.montanteTiers, safeMontante);
  const maxContas = Math.max(1, Number(matchedMontanteTier?.contas) || 1);

  const montanteRatePercent = resolveMontanteRate(
    product?.montanteTiers,
    safeMontante,
    product?.baseRatePercent ?? 15
  );
  const montantePrice = Math.max(0.01, Number(((safeMontante * montanteRatePercent) / 100).toFixed(2)));

  const apValidaRatePercent = resolveApValidaRate(
    product?.apValidaTiers,
    safeApValida,
    product?.apValidaBaseRatePercent ?? 10
  );
  const apValidaPrice = Math.max(0.01, Number(((safeApValida * apValidaRatePercent) / 100).toFixed(2)));
  const total = Number((montantePrice + apValidaPrice).toFixed(2));

  return {
    montanteAmount: safeMontante,
    montanteRatePercent,
    ratePercent: montanteRatePercent,
    montantePrice,
    apValidaAmount: safeApValida,
    apValidaRatePercent,
    apValidaPrice,
    maxContas,
    unitPrice: total,
    subtotal: total,
    discountPercent: 0,
    total,
    displayName: formatMontanteApValidaTitle(safeMontante, safeApValida, product?.name),
  };
}

export function calculateMontanteItem(product, rawAmount) {
  const min = Number(product?.montanteMin) || 10;
  const max = Math.max(min, Number(product?.montanteMax) || 1000);
  const parsed = Number(rawAmount);
  const safeAmount = Number.isFinite(parsed) && parsed > 0
    ? Math.min(max, Math.max(min, Math.round(parsed / 10) * 10))
    : min;

  const matchedTier = resolveMontanteTier(product?.montanteTiers, safeAmount);
  const maxContas = Math.max(1, Number(matchedTier?.contas) || 1);

  const ratePercent = resolveMontanteRate(
    product?.montanteTiers,
    safeAmount,
    product?.baseRatePercent ?? 15
  );
  const total = Math.max(0.01, Number(((safeAmount * ratePercent) / 100).toFixed(2)));

  const apPart = product?.montanteAp ? ` Ap de ${product.montanteAp}x` : '';

  return {
    montanteAmount: safeAmount,
    ratePercent,
    maxContas,
    unitPrice: total,
    subtotal: total,
    discountPercent: 0,
    total,
    displayName: `Montante de ${safeAmount}${apPart}`,
  };
}

/**
 * Calcula o percentual de desconto aplicável de acordo com as faixas de quantityPromotions
 * @param {Array<{ quantity: number, discountPercent: number }>} quantityPromotions
 * @param {number} quantity
 * @returns {number} Percentual de desconto (ex: 10 para 10%)
 */
export function calculateDiscount(quantityPromotions = [], quantity = 1) {
  if (!quantityPromotions || !Array.isArray(quantityPromotions) || quantityPromotions.length === 0) {
    return 0;
  }

  // Ordena decrescente pela quantidade requerida
  const sortedPromos = [...quantityPromotions].sort((a, b) => b.quantity - a.quantity);
  
  for (const promo of sortedPromos) {
    if (quantity >= promo.quantity) {
      return Number(promo.discountPercent) || 0;
    }
  }

  return 0;
}

/**
 * Calcula o valor final considerando descontos promocionais
 * @param {number} unitPrice
 * @param {number} quantity
 * @param {Array} quantityPromotions
 * @returns {{ unitPrice: number, discountPercent: number, subtotal: number, total: number }}
 */
export function calculateItemTotal(unitPrice, quantity, quantityPromotions = []) {
  const discountPercent = calculateDiscount(quantityPromotions, quantity);
  const subtotal = unitPrice * quantity;
  const discountAmount = subtotal * (discountPercent / 100);
  const total = Math.max(0, subtotal - discountAmount);

  return {
    unitPrice,
    discountPercent,
    subtotal,
    total: Number(total.toFixed(2))
  };
}
