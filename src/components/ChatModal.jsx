import React, { useState, useEffect, useRef } from 'react';
import { X, Send, MessageSquare, MessageCircle, Clock, Image, Loader2, Copy, Check, AlertTriangle } from 'lucide-react';
import { ref as dbRef, onValue as rtdbOnValue, query as rtdbQuery, orderByChild, limitToLast } from 'firebase/database';
import { orderAttachmentPath } from "../services/orderAttachmentPath";
import { rtdb, ensureRtdbOnline } from '../services/firebase';
import { useAuth } from '../contexts/AuthContext';
import { usePlatform } from '../contexts/PlatformContext';
import { AntiFloodTracker } from '../utils/antiFlood';
import { nativeNotifications } from '../utils/nativeNotifications';
import { formatMontanteTitle } from '../services/orderService';
import { fetchDashboardApi } from '../services/apiConfig';
import { censorContactInfo } from '../utils/contactSanitizer';

// Comprime imagens no cliente via Canvas antes do upload com qualidade otimizada de 50%
async function compressImageFile(file, maxDimension = 1024, quality = 0.50) {
  return new Promise((resolve, reject) => {
    try {
      const img = new window.Image();
      const objectUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Não foi possível processar a imagem selecionada.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (webpBlob) => {
            if (webpBlob && webpBlob.type === 'image/webp') {
              resolve({ blob: webpBlob, dataUrl: null, ext: 'webp', contentType: 'image/webp' });
              return;
            }
            canvas.toBlob(
              (jpegBlob) => {
                if (!jpegBlob) {
                  reject(new Error('Não foi possível comprimir a imagem selecionada.'));
                  return;
                }
                resolve({ blob: jpegBlob, dataUrl: null, ext: 'jpg', contentType: 'image/jpeg' });
              },
              'image/jpeg',
              quality
            );
          },
          'image/webp',
          quality
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Arquivo de imagem inválido ou corrompido.'));
      };
      img.src = objectUrl;
    } catch {
      reject(new Error('Não foi possível ler a imagem selecionada.'));
    }
  });
}

function isWelcomeChatMessage(m) {
  if (m?.id === 'welcome_msg') return true;
  const t = typeof m?.text === 'string' ? m.text.trim() : '';
  return (t.includes('recebi o seu pedido') || t.includes('vou cuidar do seu pedido')) && t.includes('Olá');
}

function isDuplicateChatMessage(prev, msg) {
  if (!prev || !msg) return false;
  if (prev.id && msg.id && prev.id === msg.id) return true;

  if (isWelcomeChatMessage(prev) && isWelcomeChatMessage(msg)) {
    return true;
  }

  // Se algum tem imagem diferente ou um tem imagem e o outro não, nunca são duplicatas
  if (prev.imageUrl || msg.imageUrl) {
    if (prev.imageUrl !== msg.imageUrl) return false;
  }

  const prevText = typeof prev.text === 'string' ? prev.text.trim() : '';
  const msgText = typeof msg.text === 'string' ? msg.text.trim() : '';
  if (!prevText || !msgText) return false;

  // Proteção contra double-click/retry instantâneo de rede (< 3 segundos)
  if (prev.senderId === msg.senderId && prevText === msgText) {
    const timeDiff = Math.abs((prev.createdAtMillis || 0) - (msg.createdAtMillis || 0));
    if (timeDiff < 3_000) {
      return true;
    }
  }

  return false;
}

function formatChatDateBadge(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  const now = new Date();
  const dateMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const nowMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const oneDayMs = 24 * 60 * 60 * 1000;
  const diffDays = Math.round((nowMidnight - dateMidnight) / oneDayMs);

  if (diffDays === 0) return 'Hoje';
  if (diffDays === 1) return 'Ontem';

  const isSameYear = date.getFullYear() === now.getFullYear();
  if (isSameYear) {
    return date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
  }
  return date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
}

function isDifferentDay(d1, d2) {
  if (!d1 || !d2) return true;
  return (
    d1.getDate() !== d2.getDate() ||
    d1.getMonth() !== d2.getMonth() ||
    d1.getFullYear() !== d2.getFullYear()
  );
}

function OrderAttachmentImage({ orderId, value, user, onPreview }) {
  const [url, setUrl] = useState(null);
  const path = orderAttachmentPath(orderId, value);
  useEffect(() => {
    if (!path || !user) return;
    const controller = new AbortController();
    let objectUrl;
    async function load() {
      try {
        const token = await user.getIdToken();
        const response = await fetchDashboardApi(path, { headers: { Authorization: "Bearer " + token }, signal: controller.signal });
        if (!response.ok) return;
        const blob = await response.blob();
        if (!controller.signal.aborted) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }
      } catch {}
    }
    void load();
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [path, user]);
  const src = path ? url : value;
  if (!src) return null;
  return <button type="button" onClick={() => onPreview(src)} title="Ampliar imagem" className="block w-full cursor-zoom-in">
    <img src={src} alt="Anexo enviado na conversa" loading="lazy" className="rounded-xl max-h-80 max-w-full object-contain mx-auto block" />
  </button>;
}
export default function ChatModal({ order, isOpen, onClose }) {
  const { currentUser, userProfile } = useAuth();
  const { platformSettings } = usePlatform();
  const PAGE_SIZE = 15;
  const [messages, setMessages] = useState([]);
  const [displayLimit, setDisplayLimit] = useState(PAGE_SIZE);
  const [inputMessage, setInputMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [floodWarning, setFloodWarning] = useState('');
  const [copiedPix, setCopiedPix] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState(null);

  useEffect(() => {
    if (!previewImageUrl) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setPreviewImageUrl(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewImageUrl]);
  const messagesEndRef = useRef(null);
  const chatViewportRef = useRef(null);
  const fileInputRef = useRef(null);
  const antiFloodRef = useRef(new AntiFloodTracker());
  const shouldScrollToBottomRef = useRef(true);
  const preserveScrollHeightRef = useRef(null);
  const loadingEarlierRef = useRef(false);

  const hasMore = messages.length > displayLimit;
  const visibleMessages = messages.slice(-displayLimit);

  useEffect(() => {
    if (isOpen) {
      setDisplayLimit(PAGE_SIZE);
      shouldScrollToBottomRef.current = true;
      preserveScrollHeightRef.current = null;
      loadingEarlierRef.current = false;
    }
  }, [isOpen, order?.id]);

  const loadEarlierMessages = () => {
    if (!hasMore || loadingEarlierRef.current) return;
    loadingEarlierRef.current = true;
    const viewport = chatViewportRef.current;
    if (viewport) {
      preserveScrollHeightRef.current = viewport.scrollHeight;
    }
    setDisplayLimit((prev) => prev + PAGE_SIZE);
  };

  const handleChatScroll = () => {
    const viewport = chatViewportRef.current;
    if (!viewport) return;
    shouldScrollToBottomRef.current =
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 80;

    if (
      !isFirstLoadRef.current &&
      !loadingEarlierRef.current &&
      viewport.scrollHeight > viewport.clientHeight + 60 &&
      viewport.scrollTop < 40 &&
      hasMore
    ) {
      loadEarlierMessages();
    }
  };

  useEffect(() => {
    const viewport = chatViewportRef.current;
    if (!viewport) return;
    loadingEarlierRef.current = false;
    const previousHeight = preserveScrollHeightRef.current;
    if (previousHeight !== null) {
      viewport.scrollTop += viewport.scrollHeight - previousHeight;
      preserveScrollHeightRef.current = null;
    } else if (shouldScrollToBottomRef.current) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }, [messages.length, displayLimit]);

  const handleCopyPix = (key) => {
    if (!key) return;
    try {
      if (navigator?.clipboard?.writeText) {
        void navigator.clipboard.writeText(key);
      } else {
        const el = document.createElement('textarea');
        el.value = key;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedPix(true);
      setTimeout(() => setCopiedPix(false), 3000);
    } catch {}
  };

  const detectedPixKey = order?.operatorPixKey || (() => {
    for (const m of messages) {
      if (m && typeof m.text === 'string' && (m.isPixInstruction || m.text.includes('Chave Pix'))) {
        const match = m.text.match(/Chave Pix.*?: ([^\n\r]+)/i);
        if (match && match[1]) return match[1].trim();
      }
    }
    return null;
  })();

  const pixKeyType = order?.operatorPixKeyType;
  const pixTypeLabel = pixKeyType === 'email' ? 'E-mail' : pixKeyType === 'phone' ? 'Celular' : pixKeyType === 'random' ? 'Chave Aleatória' : 'Chave Pix';

  const triggerFloodWarning = (msg) => {
    setFloodWarning(msg);
    setTimeout(() => {
      setFloodWarning((prev) => (prev === msg ? '' : prev));
    }, 4000);
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const isFirstLoadRef = useRef(true);
  const lastNotifiedMsgIdRef = useRef(null);
  const prevMsgCountRef = useRef(0);

  useEffect(() => {
    if (!isOpen || !order?.id) return;

    ensureRtdbOnline();
    nativeNotifications.ensureUserGestureUnlock();
    isFirstLoadRef.current = true;
    lastNotifiedMsgIdRef.current = null;
    prevMsgCountRef.current = 0;

    let active = true;
    let unsubRtdb = null;

    const disconnect = () => {
      if (unsubRtdb) {
        try {
          unsubRtdb();
        } catch {}
        unsubRtdb = null;
      }
    };

    const connect = () => {
      disconnect();
      if (!active) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      try {
        // 1. Escuta em tempo real exclusivamente no Realtime Database via WebSocket
        const chatRtdbRef = dbRef(rtdb, `order_chats/${order.id}`);
        // ⚡ Otimização RTDB Downloads: reduz de 100 para 25 mensagens (reduz ~75% do tráfego a cada mensagem)
        const chatQuery = rtdbQuery(chatRtdbRef, orderByChild('createdAt'), limitToLast(25));
        unsubRtdb = rtdbOnValue(
          chatQuery,
          (snap) => {
            if (!active) return;
            if (snap.exists()) {
              const val = snap.val();
              const isStaff = userProfile?.role === 'owner';
              const officialAllowedNumbers = [
                platformSettings?.whatsappNumber,
                platformSettings?.toggles?.whatsappNumber,
                platformSettings?.company?.phone,
                platformSettings?.company?.email,
              ].filter(Boolean);

              // Ordena cronologicamente
              const sorted = Object.keys(val).map((k) => {
                const item = val[k];
                const rawText = item.text || '';
                const isOwnerMessage = item.senderRole === 'owner' || isStaff;
                const text = isOwnerMessage
                  ? rawText
                  : censorContactInfo(rawText, { allowedNumbers: officialAllowedNumbers, senderRole: item.senderRole }).censoredText;
                return {
                  id: k,
                  ...item,
                  text,
                  createdAtMillis:
                    typeof item.createdAt === 'number'
                      ? item.createdAt
                      : typeof item.createdAtMillis === 'number'
                      ? item.createdAtMillis
                      : typeof item.createdAtIso === 'string'
                      ? Date.parse(item.createdAtIso) || Date.now()
                      : Date.now(),
                };
              }).sort((a, b) => (a.createdAtMillis || 0) - (b.createdAtMillis || 0));

              // Desduplicação defensiva no frontend contra duplicatas históricas no RTDB
              const arr = [];
              for (const msg of sorted) {
                const isDup = arr.some((prev) => isDuplicateChatMessage(prev, msg));
                if (!isDup) {
                  arr.push(msg);
                }
              }

              // Dispara som nativo e notificação para novas mensagens recebidas do operador/suporte
              if (!isFirstLoadRef.current && arr.length > 0) {
                const latestMsg = arr[arr.length - 1];
                if (
                  latestMsg &&
                  latestMsg.id !== lastNotifiedMsgIdRef.current &&
                  latestMsg.senderRole !== 'customer' &&
                  latestMsg.senderId !== currentUser?.uid
                ) {
                  lastNotifiedMsgIdRef.current = latestMsg.id;
                  const title = latestMsg.senderName || 'Operador BigStore';
                  const body = latestMsg.text || (latestMsg.imageUrl ? 'Enviou uma foto ou comprovante.' : 'Nova mensagem recebida.');
                  void nativeNotifications.notifyMessage(title, body, `chat-${order.id}`);
                }
              }

              if (isFirstLoadRef.current) {
                isFirstLoadRef.current = false;
                if (arr.length > 0) {
                  lastNotifiedMsgIdRef.current = arr[arr.length - 1].id;
                }
              }
              prevMsgCountRef.current = arr.length;
              setMessages(arr);
            } else {
              isFirstLoadRef.current = false;
              prevMsgCountRef.current = 0;
              if (order?.chatHistory && typeof order.chatHistory === 'object' && Object.keys(order.chatHistory).length > 0) {
                const archivedArr = Object.entries(order.chatHistory).map(([id, m]) => ({
                  id,
                  ...m,
                  createdAtMillis:
                    typeof m.createdAt === 'number'
                      ? m.createdAt
                      : typeof m.createdAtMillis === 'number'
                      ? m.createdAtMillis
                      : typeof m.createdAtIso === 'string'
                      ? Date.parse(m.createdAtIso) || Date.now()
                      : Date.now(),
                })).sort((a, b) => (a.createdAtMillis || 0) - (b.createdAtMillis || 0));
                setMessages(archivedArr);
              } else {
                setMessages([]);
              }
            }
            if (shouldScrollToBottomRef.current) {
              setTimeout(scrollToBottom, 100);
            }
          },
          (error) => {
            console.warn('Aviso no listener RTDB do chat:', error);
          }
        );
      } catch (err) {
        console.warn('Erro ao conectar ao RTDB para chat:', err);
      }
    };

    connect();

    let hiddenDisconnectTimer = null;
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (hiddenDisconnectTimer) clearTimeout(hiddenDisconnectTimer);
        hiddenDisconnectTimer = setTimeout(() => {
          disconnect();
        }, 120_000);
      } else if (document.visibilityState === 'visible') {
        if (hiddenDisconnectTimer) {
          clearTimeout(hiddenDisconnectTimer);
          hiddenDisconnectTimer = null;
        }
        if (!unsubRtdb && active) {
          connect();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      if (hiddenDisconnectTimer) clearTimeout(hiddenDisconnectTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, order?.id, currentUser?.uid]);

  const handleSendMessage = async (e, imageUrl = null) => {
    if (e) e.preventDefault();
    if (!inputMessage.trim() && !imageUrl) return;
    if (sending) return;

    // 🛡️ Validação Anti-Flood para mensagens de texto
    if (!imageUrl) {
      const floodCheck = antiFloodRef.current.canSendMessage(inputMessage);
      if (!floodCheck.allowed) {
        triggerFloodWarning(floodCheck.reason);
        return;
      }
    }

    const isStaffSender = userProfile?.role === 'owner';
    const officialAllowedNumbers = [
      platformSettings?.whatsappNumber,
      platformSettings?.toggles?.whatsappNumber,
      platformSettings?.company?.phone,
      platformSettings?.company?.email,
    ].filter(Boolean);
    const rawTrimmed = inputMessage.trim().slice(0, 200);
    const textToSend = isStaffSender
      ? rawTrimmed
      : censorContactInfo(rawTrimmed, { allowedNumbers: officialAllowedNumbers, senderRole: userProfile?.role || 'customer' }).censoredText;
    setInputMessage('');
    setSending(true);
    ensureRtdbOnline();

    try {
      const idToken = await currentUser?.getIdToken();
      if (!idToken) throw new Error('Entre na sua conta para enviar a mensagem.');
      const response = await fetchDashboardApi(`/api/orders/${encodeURIComponent(order.id)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ text: textToSend, ...(imageUrl ? { imageUrl } : {}) }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Não foi possível enviar a mensagem.');
      }
      if (!imageUrl) antiFloodRef.current.recordMessageSent(textToSend);
    } catch (err) {
      if (rawTrimmed) setInputMessage((current) => current || rawTrimmed);
      triggerFloodWarning(err instanceof Error ? err.message : 'Não foi possível enviar a mensagem.');
    } finally {
      setSending(false);
      shouldScrollToBottomRef.current = true;
      setTimeout(scrollToBottom, 100);
    }
  };

  // Upload de anexos de imagem via Firebase Storage com compressão client-side e Cache-Control de 1 ano
  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // 🛡️ Validação de Segurança e Anti-Flood no envio de anexos
    const fileCheck = antiFloodRef.current.validateImageFile(file);
    if (!fileCheck.valid) {
      triggerFloodWarning(fileCheck.reason);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setUploadingImage(true);
    try {
      const compressed = await compressImageFile(file, 1024, 0.80);
      const token = await currentUser?.getIdToken();
      const response = await fetchDashboardApi("/api/orders/" + encodeURIComponent(order.id) + "/attachments", {
        method: "POST", body: compressed.blob,
        headers: { Authorization: "Bearer " + token, "Content-Type": compressed.contentType },
      });
      const payload = await response.json();
      if (!response.ok || !payload.imageUrl) throw new Error("Falha no envio do anexo.");
      const downloadUrl = payload.imageUrl;
      antiFloodRef.current.recordImageSent();
      await handleSendMessage(null, downloadUrl);
    } catch (err) {
      console.warn('Erro ao fazer upload no Firebase Storage:', err);
      triggerFloodWarning('Não foi possível enviar a imagem. Verifique sua conexão e tente novamente.');
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  if (!isOpen || !order) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Chat de suporte do pedido">
      <div 
        className="w-full max-w-lg bg-white dark:bg-[#15112b] rounded-3xl border border-purple-200 dark:border-purple-800/60 shadow-2xl overflow-hidden flex flex-col h-[560px] animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Chat Header */}
        <div className="p-4 bg-gradient-to-r from-purple-800 via-purple-700 to-indigo-700 text-white flex items-center justify-between shadow-md shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center text-purple-200 border border-white/20">
              <MessageCircle className="w-5 h-5 text-white animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm text-white truncate max-w-[220px]">
                  {((order?.category || '').toLowerCase() === 'montante' || Number(order?.montanteAmount || 0) > 0)
                    ? formatMontanteTitle(order?.productName || order?.montanteAmount)
                    : (order?.productName || order?.items?.[0]?.name || 'Atendimento do Pedido')}
                </h3>
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping shrink-0" />
              </div>
              <p className="text-[11px] text-purple-200">
                Atendimento com a Equipe
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Info Banner */}
        <div className="bg-purple-50 dark:bg-purple-950/40 px-4 py-2 border-b border-purple-100 dark:border-purple-900/40 flex items-center justify-between text-[11px] text-purple-700 dark:text-purple-300 shrink-0">
          <span className="flex items-center gap-1 font-medium">
            <Clock className="w-3.5 h-3.5" />
            Chat do Pedido
          </span>
          <span className="font-semibold text-amber-600 dark:text-amber-400">
            Status: Em Progresso
          </span>
        </div>

        {/* Pinned Pix Key Bar */}
        {detectedPixKey && (
          <div className="bg-purple-100/70 dark:bg-purple-950/60 border-b border-purple-200 dark:border-purple-850 px-4 py-2.5 flex items-center justify-between gap-3 shadow-inner shrink-0">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-purple-700 dark:text-purple-300">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>{pixTypeLabel}:</span>
              </div>
              <div className="font-mono text-xs font-bold text-slate-900 dark:text-white select-all truncate">
                {detectedPixKey}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleCopyPix(detectedPixKey)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shrink-0 active:scale-95 shadow-sm ${
                copiedPix
                  ? 'bg-emerald-600 text-white shadow-emerald-600/30'
                  : 'bg-purple-600 hover:bg-purple-700 text-white shadow-purple-600/20'
              }`}
            >
              {copiedPix ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Copiada!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar Pix</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Message Thread */}
        <div ref={chatViewportRef} onScroll={handleChatScroll} className="flex-1 min-h-0 p-4 overflow-y-auto space-y-3 bg-[#faf8ff] dark:bg-[#100d22]">
          {hasMore && (
            <div className="flex justify-center py-1">
              <button
                type="button"
                onClick={loadEarlierMessages}
                className="text-[11px] font-semibold text-purple-600 dark:text-purple-300 bg-purple-100/70 dark:bg-purple-900/40 hover:bg-purple-200/70 dark:hover:bg-purple-900/60 px-3.5 py-1 rounded-full border border-purple-200/80 dark:border-purple-800/60 transition shadow-xs"
              >
                Carregar mensagens anteriores
              </button>
            </div>
          )}
          {visibleMessages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400 dark:text-purple-400/60">
              <MessageSquare className="w-10 h-10 mb-2 opacity-50" />
              <p className="text-xs">Nenhuma mensagem ainda.</p>
              <p className="text-[11px] mt-0.5">Envie uma mensagem abaixo para falar com quem está cuidando do seu pedido.</p>
            </div>
          ) : (
            visibleMessages.map((msg, index) => {
              const isMe = msg.senderRole === 'customer';
              const msgDate = msg.createdAtMillis
                ? new Date(msg.createdAtMillis)
                : typeof msg.createdAt === 'number'
                ? new Date(msg.createdAt)
                : msg.createdAt?.toMillis
                ? new Date(msg.createdAt.toMillis())
                : null;
              const prevMsg = index > 0 ? visibleMessages[index - 1] : null;
              const prevDate = prevMsg
                ? (prevMsg.createdAtMillis
                    ? new Date(prevMsg.createdAtMillis)
                    : typeof prevMsg.createdAt === 'number'
                    ? new Date(prevMsg.createdAt)
                    : prevMsg.createdAt?.toMillis
                    ? new Date(prevMsg.createdAt.toMillis())
                    : null)
                : null;
              const showDate = msgDate && (!prevDate || isDifferentDay(msgDate, prevDate));

              const timeStr = msgDate
                ? msgDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                : '';

              return (
                <div key={msg.id || index} className="w-full">
                  {showDate && (
                    <div className="flex justify-center my-2.5 select-none pointer-events-none">
                      <span className="text-[10px] font-medium px-3 py-0.5 rounded-full bg-purple-100/70 dark:bg-purple-950/60 border border-purple-200/60 dark:border-purple-800/40 text-purple-700 dark:text-purple-300 shadow-xs">
                        {formatChatDateBadge(msgDate)}
                      </span>
                    </div>
                  )}
                  <div
                    className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-baseline gap-1.5 mb-1 px-1">
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-purple-400">
                        {isMe ? 'Você' : (typeof msg.senderName === 'string' && msg.senderName.trim() ? msg.senderName.trim().split(/\s+/)[0] : 'Atendimento')}
                      </span>
                      <span className="text-[10px] text-slate-400 dark:text-purple-500">
                        {timeStr}
                      </span>
                    </div>

                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow-sm space-y-1.5 ${
                        isMe
                          ? 'bg-gradient-to-r from-purple-700 to-indigo-600 text-white rounded-tr-none'
                          : 'bg-white dark:bg-[#20193d] border border-purple-100 dark:border-purple-800 text-slate-800 dark:text-purple-100 rounded-tl-none'
                      }`}
                    >
                      {msg.imageUrl && (
                        <div className="rounded-xl overflow-hidden bg-black/20 my-1 max-w-full">
                          <OrderAttachmentImage orderId={order.id} value={msg.imageUrl} user={currentUser} onPreview={setPreviewImageUrl} />
                        </div>
                      )}
                      {msg.text && (
                        <div className="space-y-1.5">
                          <div className="whitespace-pre-wrap break-words">{String(msg.text)}</div>
                          {(msg.isPixInstruction || (typeof msg.text === 'string' && msg.text.includes('Chave Pix'))) && detectedPixKey && (
                            <div className="mt-2 pt-2 border-t border-purple-200/50 dark:border-purple-800/60 flex items-center justify-between gap-2">
                              <span className="text-[10px] text-purple-600 dark:text-purple-300 font-semibold truncate">
                                Toque para copiar a chave:
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyPix(detectedPixKey)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition flex items-center gap-1 shrink-0 active:scale-95 ${
                                  copiedPix
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-purple-600 hover:bg-purple-700 text-white'
                                }`}
                              >
                                {copiedPix ? (
                                  <>
                                    <Check className="w-3 h-3" />
                                    <span>Copiada!</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Copiar Chave</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Alerta de Proteção Anti-Flood */}
        {floodWarning && (
          <div className="px-3.5 py-2 bg-amber-500/10 dark:bg-amber-500/15 border-t border-amber-500/30 text-amber-700 dark:text-amber-300 text-[11px] font-semibold flex items-center justify-between animate-in fade-in">
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{floodWarning}</span>
            </span>
            <button 
              type="button" 
              onClick={() => setFloodWarning('')}
              className="text-amber-700 dark:text-amber-300 hover:opacity-75 font-bold ml-2 px-1 text-sm leading-none"
            >
              ×
            </button>
          </div>
        )}

        {/* Input Bar com suporte a Upload no Firebase Storage */}
        <form 
          onSubmit={handleSendMessage}
          className="p-3 bg-white dark:bg-[#16122c] border-t border-purple-100 dark:border-purple-900/50 flex items-center gap-2 shrink-0"
        >
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileUpload}
            accept="image/*"
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploadingImage}
            title="Enviar anexo ou print"
            className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-300 border border-purple-200 dark:border-purple-800 flex items-center justify-center hover:bg-purple-100 transition active:scale-95"
          >
            {uploadingImage ? (
              <Loader2 className="w-4 h-4 animate-spin text-purple-600" />
            ) : (
              <Image className="w-4 h-4" />
            )}
          </button>

          <div className="relative flex-1">
            <input
              type="text"
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value.slice(0, 200))}
              maxLength={200}
              placeholder="Mensagem... (máx 200 caracteres)"
              aria-label="Mensagem para o suporte"
              className="w-full pl-3.5 pr-12 py-2.5 bg-purple-50/50 dark:bg-[#100c22] border border-purple-200 dark:border-purple-800 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-purple-400 focus:outline-none focus:ring-2 focus:ring-purple-600 transition"
            />
            <span className={`absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-semibold pointer-events-none ${inputMessage.length >= 190 ? 'text-red-500' : 'text-slate-400 dark:text-purple-400'}`}>
              {inputMessage.length}/200
            </span>
          </div>

          <button
            type="submit"
            disabled={(!inputMessage.trim() && !uploadingImage) || sending}
            className="w-10 h-10 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white flex items-center justify-center transition active:scale-95 shadow-md shadow-purple-600/30"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>

      {/* Modal Lightbox de Imagem Ampliada na Tela */}
      {previewImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewImageUrl(null)}
          className="fixed inset-0 z-[99999] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4 cursor-zoom-out animate-in fade-in duration-150"
        >
          <div
            className="relative max-w-[94vw] max-h-[94vh] flex items-center justify-center cursor-default"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewImageUrl(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 border border-white/40 text-white flex items-center justify-center text-sm font-bold shadow-lg transition"
              title="Fechar (Esc)"
            >
              ✕
            </button>
            <img
              src={previewImageUrl}
              alt="Visualização ampliada do anexo"
              className="max-w-[92vw] max-h-[92vh] w-auto h-auto rounded-xl object-contain shadow-2xl border border-white/20"
            />
          </div>
        </div>
      )}
    </div>
  );
}
