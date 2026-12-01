// Sistema nativo de áudio (Web Audio API) e notificações nativas do sistema operacional / navegador para o PWA

class NativeNotificationService {
  constructor() {
    this.audioCtx = null;
    this.gestureUnlockRegistered = false;
  }

  ensureUserGestureUnlock() {
    if (typeof window === "undefined" || this.gestureUnlockRegistered) return;
    this.gestureUnlockRegistered = true;

    const handleFirstGesture = () => {
      try {
        const ctx = this.getAudioContext();
        if (ctx && ctx.state === "suspended") {
          void ctx.resume().catch(() => {});
        }
        if ("Notification" in window && Notification.permission === "default") {
          void this.requestPermission();
        }
      } catch {}
      window.removeEventListener("pointerdown", handleFirstGesture);
      window.removeEventListener("keydown", handleFirstGesture);
    };

    window.addEventListener("pointerdown", handleFirstGesture, { passive: true });
    window.addEventListener("keydown", handleFirstGesture, { passive: true });
  }

  getAudioContext() {
    if (typeof window === "undefined") return null;
    try {
      if (!this.audioCtx) {
        const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
        if (AudioCtxClass) {
          this.audioCtx = new AudioCtxClass();
        }
      }
      return this.audioCtx;
    } catch {
      return null;
    }
  }

  withRunningAudioContext(playFn) {
    const ctx = this.getAudioContext();
    if (!ctx) return;

    if (ctx.state === "running") {
      playFn(ctx);
      return;
    }

    if (ctx.state === "suspended") {
      const requestedAt = Date.now();
      ctx.resume()
        .then(() => {
          if (ctx.state === "running" && Date.now() - requestedAt < 500) {
            playFn(ctx);
          }
        })
        .catch(() => {});
    }
  }

  /**
   * Som nativo suave de conclusão de pedido (acorde harmônico suave de sucesso)
   */
  playOrderAlertSound() {
    this.withRunningAudioContext((ctx) => {
      try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = "sine";
        osc.frequency.setValueAtTime(523.25, now); // C5
        osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.12); // E5
        osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.28); // G5

        gain.gain.setValueAtTime(0.08, now); // Volume discreto e elegante
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now);
        osc.stop(now + 0.4);
      } catch {}
    });
  }

  /**
   * Som nativo de mensagem recebida no chat (tom suave e discreto)
   */
  playMessageAlertSound() {
    this.withRunningAudioContext((ctx) => {
      try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = "sine";
        osc.frequency.setValueAtTime(520, now); // Tom suave C5
        osc.frequency.exponentialRampToValueAtTime(780, now + 0.06);

        gain.gain.setValueAtTime(0.06, now); // Volume bem discreto e agradável
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now);
        osc.stop(now + 0.16);
      } catch {}
    });
  }

  /**
   * Solicita permissão nativa de notificação do sistema/navegador
   */
  async requestPermission() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      return "denied";
    }
    if (Notification.permission === "granted") {
      return "granted";
    }
    try {
      return await Notification.requestPermission();
    } catch {
      return Notification.permission;
    }
  }

  /**
   * Dispara notificação nativa do sistema operacional (suporta Notification API direta e ServiceWorker)
   */
  sendNotification(title, options = {}) {
    if (typeof window === "undefined" || !("Notification" in window)) return null;

    if (Notification.permission !== "granted") {
      if (Notification.permission === "default") {
        void this.requestPermission();
      }
      return null;
    }

    const defaultIcon = "/favicon.ico";
    const notificationOptions = {
      icon: defaultIcon,
      badge: defaultIcon,
      vibrate: [200, 100, 200],
      ...options,
    };

    try {
      // Se houver Service Worker ativo (PWA instalado ou em segundo plano)
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.ready
          .then((registration) => {
            registration.showNotification(title, notificationOptions);
          })
          .catch(() => {
            this.showDirectNotification(title, notificationOptions);
          });
        return true;
      }

      return this.showDirectNotification(title, notificationOptions);
    } catch {
      return null;
    }
  }

  showDirectNotification(title, options) {
    try {
      const n = new Notification(title, options);
      n.onclick = () => {
        window.focus();
        n.close();
      };
      setTimeout(() => {
        try {
          n.close();
        } catch {}
      }, 7000);
      return n;
    } catch {
      return null;
    }
  }

  /**
   * Notificação unificada de pedido (som nativo + OS notification)
   */
  notifyOrder(title, body, tag) {
    this.playOrderAlertSound();
    this.sendNotification(title, { body, tag });
  }

  /**
   * Notificação unificada de mensagem (som nativo + OS notification)
   */
  notifyMessage(senderName, text, tag) {
    this.playMessageAlertSound();
    const cleanText = text.length > 120 ? `${text.slice(0, 117)}...` : text;
    this.sendNotification(`💬 ${senderName}`, {
      body: cleanText,
      tag: tag || "chat-message",
    });
  }
}

export const nativeNotifications = new NativeNotificationService();
