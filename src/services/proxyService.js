import { auth } from './firebase';
import { fetchDashboardApi } from './apiConfig';
import { calculateDiscount } from './orderService';

export function isRecargasProduct(product) {
  if (!product || typeof product !== 'object') return false;
  const cat = String(product.category || '').trim().toLowerCase();
  return cat === 'recargas' || cat === 'recarga' || product.deliveryMode === 'proxy_impulse';
}

export function isProxyImpulseProduct(product) {
  return Boolean(product && product.deliveryMode === 'proxy_impulse');
}

export function getEffectiveProxyStock(product, dynamicStockGb) {
  if (!product) return null;
  if (product.deliveryMode === 'proxy_impulse') {
    return typeof dynamicStockGb === 'number' && Number.isFinite(dynamicStockGb)
      ? Math.max(0, Math.floor(dynamicStockGb))
      : null;
  }
  return typeof product.stock === 'number' && Number.isFinite(product.stock)
    ? Math.max(0, Math.floor(product.stock))
    : null;
}

export function calculateProxyOrderTotals(product, rawGb) {
  const gb = Math.max(1, Math.floor(Number(rawGb) || 1));
  const unitPrice = Number(product?.price) || 0;
  const promotions = Array.isArray(product?.quantityPromotions) ? product.quantityPromotions : [];
  const discountPercent = Math.max(0, Math.min(100, calculateDiscount(promotions, gb)));
  const netUnitPrice = discountPercent > 0 ? unitPrice * (1 - discountPercent / 100) : unitPrice;
  const subtotal = Number((unitPrice * gb).toFixed(2));
  const total = Number((netUnitPrice * gb).toFixed(2));
  return {
    gb,
    unitPrice,
    discountPercent,
    netUnitPrice,
    subtotal,
    total,
  };
}

async function getBearerHeaders() {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Faça login novamente para continuar.');
  }
  const idToken = await currentUser.getIdToken();
  return {
    Authorization: `Bearer ${idToken}`,
    'Content-Type': 'application/json',
  };
}

export async function fetchProxyAccountState({ checkOrderId = '', refresh = false } = {}) {
  const headers = await getBearerHeaders();
  const params = new URLSearchParams();
  if (checkOrderId) params.set('checkOrderId', checkOrderId);
  if (refresh) params.set('refresh', '1');
  const query = params.toString();
  const res = await fetchDashboardApi(`/api/store/proxies${query ? `?${query}` : ''}`, {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json.error || 'Não foi possível carregar seu proxy.');
  }
  return json;
}

function generateProxyAttemptUuid() {
  if (typeof window !== "undefined" && typeof window.crypto?.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  if (typeof window !== "undefined" && typeof window.crypto?.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export async function createProxyOrder({ action, productId, proxyId, gb }) {
  const headers = await getBearerHeaders();
  let checkoutId = Date.now() + "_" + generateProxyAttemptUuid();

  for (let tryIndex = 0; tryIndex < 2; tryIndex++) {
    const res = await fetchDashboardApi('/api/store/proxies', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        checkoutId,
        action: action === 'recharge' ? 'recharge' : 'purchase',
        productId,
        ...(proxyId ? { proxyId } : {}),
        gb,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      return json;
    }
    if (res.status === 409 && json.code === "CHECKOUT_EXPIRED" && tryIndex === 0) {
      checkoutId = Date.now() + "_" + generateProxyAttemptUuid();
      continue;
    }
    throw new Error(json.error || 'Não foi possível iniciar o pagamento Pix.');
  }
}

export async function retryProxyOrderDelivery(orderId) {
  const headers = await getBearerHeaders();
  const res = await fetchDashboardApi('/api/store/proxies', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'retry_delivery',
      orderId,
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json.error || 'Não foi possível liberar o acesso.');
  }
  return json;
}

export async function simulateApproveProxyOrder(orderId) {
  const headers = await getBearerHeaders();
  const res = await fetchDashboardApi('/api/store/proxies', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'simulate_approve',
      orderId,
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json.error || 'Não foi possível concluir a simulação.');
  }
  return json;
}

export async function copyToClipboardSafe(text) {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  }
}
