/**
 * Mercado Pago Pix Integration Service
 * Integração robusta com a API do Mercado Pago usando a chave cadastrada em settings/financial.
 * Suporta modo de teste e criação de pedidos granulares no Realtime Database (RTDB).
 */

import { ref as dbRef, get, query as rtdbQuery, orderByChild, equalTo, limitToFirst } from "firebase/database";
import { auth, rtdb } from "./firebase";
import { fetchDashboardApi } from "./apiConfig";

const pixVerifications = new Map();

function generateAttemptUuid() {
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

function createFreshCheckoutId() {
  return `${Date.now()}_${generateAttemptUuid()}`;
}

/**
 * Cria cobrança Pix real conectada ao Mercado Pago e persiste pedidos no RTDB via servidor.
 */
export async function createPixPayment({ amount, cartItems = [], idToken: explicitToken, payerEmail, payerName, walletAmount = 0, turnstileToken }) {
  let idToken = explicitToken || "";
  if (!idToken && auth.currentUser) {
    try {
      idToken = await auth.currentUser.getIdToken();
    } catch {
      try {
        idToken = await auth.currentUser.getIdToken(true);
      } catch {}
    }
  }

  if (!auth.currentUser || !idToken) {
    throw new Error("Sessão expirada. Faça login novamente para finalizar o pedido.");
  }

  const customerId = auth.currentUser.uid;
  const customerEmail = payerEmail || auth.currentUser.email || "";
  const customerName = payerName || auth.currentUser.displayName || "Cliente";
  const customerPhone = auth.currentUser.phoneNumber || (typeof window !== "undefined" ? localStorage.getItem(`vendario_pwa_phone_${customerId}`) : "") || "";
  const whatsappNotificationsEnabled = typeof window !== "undefined"
    ? localStorage.getItem(`vendario_pwa_whatsapp_notif_${customerId}`) !== "false"
    : true;
  let checkoutId = createFreshCheckoutId();
  let res = null;
  let data = {};

  for (let tryIndex = 0; tryIndex < 2; tryIndex++) {
    res = await fetchDashboardApi("/api/payments/pix", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({
        customerId,
        customerEmail,
        customerName,
        customerPhone,
        whatsappNotificationsEnabled,
        cartItems,
        amount,
        walletAmount,
        turnstileToken,
        checkoutId,
      }),
    });

    data = await res.json().catch(() => ({}));
    if (res.ok) break;

    if (res.status === 409 && data.code === "CHECKOUT_EXPIRED" && tryIndex === 0) {
      checkoutId = createFreshCheckoutId();
      continue;
    }

    throw new Error(
      data.error ||
        "Não foi possível gerar a cobrança Pix no Mercado Pago. Verifique se a chave de produção (APP_USR-...) está configurada no painel."
    );
  }

  try {
    const prev = JSON.parse(localStorage.getItem('vendario_pwa_created_orders') || '[]');
    const next = Array.from(new Set([...prev, ...(data.orderIds || [])]));
    localStorage.setItem('vendario_pwa_created_orders', JSON.stringify(next));
  } catch {}

  if (data.fullyPaidWithWallet) {
    return {
      id: data.paymentId,
      status: "approved",
      fullyPaidWithWallet: true,
      amount: 0,
      totalAmount: data.totalAmount,
      paidWithWallet: data.paidWithWallet,
      vipDiscount: data.vipDiscount || 0,
      vipTierName: data.vipTierName || "",
      vipDiscountPercent: data.vipDiscountPercent || 0,
      orderIds: data.orderIds || [],
      cashbackEarned: data.cashbackEarned || 0,
    };
  }

  return {
    id: data.paymentId,
    status: data.status || (data.qr_code ? "Aguardando Pagamento" : "Aguardando Operador"),
    waitingOperator: Boolean(data.waitingOperator),
    fullyPaidWithWallet: false,
    qr_code: data.qr_code,
    qr_code_base64: data.qr_code_base64,
    expiration: data.expiration,
    amount: data.amount,
    totalAmount: data.totalAmount,
    paidWithWallet: data.paidWithWallet || 0,
    vipDiscount: data.vipDiscount || 0,
    vipTierName: data.vipTierName || "",
    vipDiscountPercent: data.vipDiscountPercent || 0,
    orderIds: data.orderIds || [],
    isTestMode: Boolean(data.isTestMode),
    isSplitPayment: Boolean(data.isSplitPayment),
    operatorAssigned: data.operatorAssigned || null,
    sellerNickname: data.sellerNickname || "",
  };
}

/**
 * Solicita ao servidor a verificação ativa do status do pagamento diretamente na API oficial do Mercado Pago.
 * Garante confirmação mesmo que o webhook oficial ainda esteja em trânsito.
 * Nota: Pagamentos simulados (sim_) só são aprovados quando o usuário clica expressamente no botão de simular.
 */
export async function verifyPixPaymentOnServer(paymentId) {
  if (!paymentId) return { approved: false };
  // Em pagamentos simulados ou locais, não auto-aprova em polling; aguarda clique manual no botão
  if (paymentId.startsWith("sim_")) {
    return { approved: false };
  }

  const user = auth.currentUser;
  const key = JSON.stringify([user?.uid || "", paymentId]);
  const ongoing = pixVerifications.get(key);
  if (ongoing) return ongoing;

  const verification = requestPixPaymentVerification(paymentId, user);
  pixVerifications.set(key, verification);
  try {
    return await verification;
  } finally {
    pixVerifications.delete(key);
  }
}

async function requestPixPaymentVerification(paymentId, user) {
  try {
    let idToken = "";
    try {
      if (user) {
        idToken = await user.getIdToken();
      }
    } catch {}
    const res = await fetchDashboardApi(`/api/webhooks/mercadopago?id=${encodeURIComponent(paymentId)}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({ data: { id: paymentId } }),
    });
    if (res.ok) {
      return await res.json();
    }
  } catch {}
  return { approved: false };
}

/**
 * Simula a aprovação imediata do Pix (Ambiente Local ou Sandbox do Mercado Pago com token TEST-).
 */
export async function simulatePixPaymentOnServer(paymentId) {
  if (!paymentId) return { approved: false };
  try {
    let idToken = "";
    try {
      if (auth.currentUser) {
        idToken = await auth.currentUser.getIdToken();
      }
    } catch {}
    const res = await fetchDashboardApi("/api/payments/simulate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({ paymentId }),
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (err) {
    console.warn("Aviso ao simular pagamento Pix:", err);
  }
  return { approved: false };
}

/**
 * Consulta status de pagamento
 */
export async function checkPixPaymentStatus(paymentId) {
  try {
    const ordersRef = dbRef(rtdb, "orders");
    const q = rtdbQuery(ordersRef, orderByChild("paymentId"), equalTo(paymentId), limitToFirst(10));
    const snap = await get(q);
    if (snap.exists()) {
      const orders = Object.values(snap.val());
      const approved = orders.some((o) => {
        const ps = String(o.paymentStatus || "").trim().toLowerCase();
        const st = String(o.status || "").trim().toLowerCase();
        return ps === "approved" || st === "na fila" || st === "pending" || st === "em progresso" || st === "in_progress";
      });
      return { status: approved ? "approved" : "pending", approved };
    }
  } catch {}
  return { status: "pending", approved: false };
}

export const INTERNAL_PIX_EXPIRATION_MS = 5 * 60 * 1000;

/**
 * Obtém o timestamp exato de expiração interna (5 minutos) para o pedido Pix.
 */
export function getMercadoPagoExpirationTime(order) {
  if (!order) return 0;
  const assignedAt = typeof order.operatorAssignedAtMs === "number" && order.operatorAssignedAtMs > 0
    ? order.operatorAssignedAtMs
    : 0;
  const createdAtMs = order.createdAt ? new Date(order.createdAt).getTime() : 0;
  const startMs = assignedAt > 0 ? assignedAt : (Number.isFinite(createdAtMs) && createdAtMs > 0 ? createdAtMs : 0);
  const internalLimit = startMs > 0 ? startMs + INTERNAL_PIX_EXPIRATION_MS : 0;

  let explicitExp = 0;
  if (order.expiresAt) {
    const t = new Date(order.expiresAt).getTime();
    if (!isNaN(t)) explicitExp = t;
  } else if (order.paymentExpiration) {
    const t = new Date(order.paymentExpiration).getTime();
    if (!isNaN(t)) explicitExp = t;
  } else if (order.date_of_expiration) {
    const t = new Date(order.date_of_expiration).getTime();
    if (!isNaN(t)) explicitExp = t;
  }

  if (internalLimit > 0 && explicitExp > 0) {
    return Math.min(explicitExp, internalLimit);
  }
  return explicitExp || internalLimit || 0;
}

export function getPixRemainingSeconds(order, nowMs = Date.now()) {
  const expMs = getMercadoPagoExpirationTime(order);
  if (!expMs) return 0;
  return Math.max(0, Math.ceil((expMs - nowMs) / 1000));
}

/**
 * Verifica se a cobrança Pix do pedido expirou no Mercado Pago ou internamente (5 minutos).
 * Apenas pedidos que estão com status pendente de pagamento são elegíveis para expiração.
 */
export function isOrderPaymentExpired(order) {
  if (!order) return false;
  const ps = String(order.paymentStatus || "").trim().toLowerCase();
  const st = String(order.status || "").trim().toLowerCase();

  // Se já foi aprovado ou já está na fila / em atendimento / concluído, NUNCA expira
  if (
    ps === "approved" ||
    st === "na fila" ||
    st === "pending" ||
    st === "em progresso" ||
    st === "in_progress" ||
    st === "concluído" ||
    st === "concluido" ||
    st === "completed"
  ) {
    return false;
  }

  const isPending =
    ps === "pending" ||
    st === "aguardando pagamento" ||
    st === "pending_payment";

  if (!isPending) return false;

  const now = Date.now();
  const assignedAt = typeof order.operatorAssignedAtMs === "number" && order.operatorAssignedAtMs > 0
    ? order.operatorAssignedAtMs
    : 0;
  const createdAtMs = order.createdAt ? new Date(order.createdAt).getTime() : 0;
  const startMs = assignedAt > 0 ? assignedAt : (Number.isFinite(createdAtMs) && createdAtMs > 0 ? createdAtMs : 0);

  // 1. Regra dos 5 minutos: Pix não pago após 5 minutos é considerado abandonado
  if (startMs > 0 && now - startMs >= INTERNAL_PIX_EXPIRATION_MS) {
    return true;
  }

  const expirationMs = getMercadoPagoExpirationTime(order);
  if (!expirationMs) return false;

  return now >= expirationMs;
}

/**
 * Cancela com segurança um pedido Pix não pago via API backend:
 * 1. Cancela efetivamente a cobrança na API do Mercado Pago (impedindo pagamento órfão após cancelamento).
 * 2. Protege o cliente caso o pagamento tenha acabado de ser aprovado no Mercado Pago.
 * 3. Estorna eventual saldo parcial da carteira e restaura a vez do operador na fila.
 */
export async function deleteOrderTotally(orderId, _orderData = null) {
  if (!orderId) return;

  const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => "") : "";
  const res = await fetchDashboardApi(`/api/orders/${encodeURIComponent(orderId)}`, {
    method: "DELETE",
    headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
  });

  const data = await res.json().catch(() => ({}));

  if (res.status === 409 || data?.alreadyApproved) {
    const err = new Error(
      data?.error || "Identificamos que seu pagamento Pix já foi aprovado! Seu pedido entrou em atendimento."
    );
    err.alreadyApproved = true;
    throw err;
  }

  if (!res.ok) {
    throw new Error(data?.error || "Não foi possível cancelar o pedido no momento. Tente novamente.");
  }

  const cancelledIds = new Set([
    orderId,
    ...(Array.isArray(data?.cancelledOrderIds) ? data.cancelledOrderIds : []),
  ]);

  // Limpa referências locais no dispositivo
  try {
    const prev = JSON.parse(localStorage.getItem("vendario_pwa_created_orders") || "[]");
    const next = prev.filter((id) => !cancelledIds.has(id));
    localStorage.setItem("vendario_pwa_created_orders", JSON.stringify(next));
  } catch {}

  // Limpa caches de pedidos no localStorage para evitar recarregamento fantasma
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && (key.startsWith("vendario_pwa_cached_orders_") || key.startsWith("vendario_pwa_orders_"))) {
        const cached = JSON.parse(localStorage.getItem(key) || "[]");
        if (Array.isArray(cached)) {
          const filtered = cached.filter((o) => !cancelledIds.has(o.id) && o.paymentId !== orderId);
          localStorage.setItem(key, JSON.stringify(filtered));
        }
      }
    }
  } catch {}
}

/**
 * Exclui totalmente todos os pedidos vinculados a um paymentId do Mercado Pago (somente se não aprovados).
 */
export async function deleteOrdersByPaymentId(paymentId) {
  if (!paymentId) return;
  try {
    const ordersRef = dbRef(rtdb, "orders");
    const q = rtdbQuery(ordersRef, orderByChild("paymentId"), equalTo(paymentId), limitToFirst(10));
    const snap = await get(q);
    if (snap.exists()) {
      const orders = snap.val();
      const entriesToDelete = Object.entries(orders)
        .filter(([, o]) => isOrderPaymentExpired(o) || String(o?.paymentStatus || "").toLowerCase() === "pending");
      await Promise.all(entriesToDelete.map(([k, o]) => deleteOrderTotally(k, o)));
    }
  } catch (err) {
    console.warn("[deleteOrdersByPaymentId] Erro ao buscar pedidos por paymentId:", err);
  }
}

/**
 * Varre a lista de pedidos, detecta os expirados pelo time do Mercado Pago e exclui todos totalmente.
 * Retorna apenas os pedidos válidos e não expirados.
 */
export async function purgeExpiredOrders(ordersList = []) {
  if (!Array.isArray(ordersList) || ordersList.length === 0) return [];

  const valid = [];
  const expired = [];

  for (const order of ordersList) {
    if (isOrderPaymentExpired(order)) {
      expired.push(order);
    } else {
      valid.push(order);
    }
  }

  if (expired.length > 0) {
    await Promise.all(expired.map((exp) => deleteOrderTotally(exp.id, exp)));
  }

  return valid;
}

