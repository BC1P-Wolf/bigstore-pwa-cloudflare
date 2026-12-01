// Service Worker registration helper for PWA

const isLocalhost = Boolean(
  window.location.hostname === 'localhost' ||
    window.location.hostname === '[::1]' ||
    window.location.hostname.match(/^127(?:\.(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)){3}$/)
);

export function register(config) {
  if ('serviceWorker' in navigator) {
    const publicUrl = new URL(process.env.PUBLIC_URL || '', window.location.href);
    if (publicUrl.origin !== window.location.origin) {
      return;
    }

    window.addEventListener('load', () => {
      const swUrl = `${process.env.PUBLIC_URL}/service-worker.js`;

      if (isLocalhost) {
        // This is running on localhost. Let's check if a service worker still exists or not.
        checkValidServiceWorker(swUrl, config);
      } else {
        // Is not localhost. Just register service worker
        registerValidSW(swUrl, config);
      }
    });
  }
}

function triggerControlledReload() {
  if (typeof window === 'undefined') return;
  try {
    const lastReload = Number(sessionStorage.getItem('vendario_sw_reload_at') || 0);
    if (Date.now() - lastReload < 10_000) return;
    sessionStorage.setItem('vendario_sw_reload_at', String(Date.now()));
  } catch {}
  window.location.reload();
}

function registerValidSW(swUrl, config) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Recarrega apenas quando havia uma versão anterior ativa (evita reload na 1ª visita)
    if (!hadController || refreshing) return;
    refreshing = true;
    triggerControlledReload();
  });

  navigator.serviceWorker
    .register(swUrl)
    .then((registration) => {
      if (registration.waiting && navigator.serviceWorker.controller) {
        registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      }

      // Checagem econômica no Cloudflare (0 leituras no Firebase): verifica atualizações ao reabrir o app
      let lastCheckedAt = Date.now();
      const MIN_CHECK_INTERVAL_MS = 5 * 60 * 1000;

      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            if (registration.waiting && navigator.serviceWorker.controller) {
              registration.waiting.postMessage({ type: 'SKIP_WAITING' });
              return;
            }
            const now = Date.now();
            if (now - lastCheckedAt >= MIN_CHECK_INTERVAL_MS) {
              lastCheckedAt = now;
              registration.update().catch(() => {});
            }
          }
        });
      }

      registration.onupdatefound = () => {
        const installingWorker = registration.installing;
        if (installingWorker == null) {
          return;
        }
        installingWorker.onstatechange = () => {
          if (installingWorker.state === 'installed') {
            if (navigator.serviceWorker.controller) {
              // Força o novo service worker a pular a espera e assumir o controle na hora
              installingWorker.postMessage({ type: 'SKIP_WAITING' });
              if (config && config.onUpdate) {
                config.onUpdate(registration);
              }
            } else {
              if (config && config.onSuccess) {
                config.onSuccess(registration);
              }
            }
          }
        };
      };
    })
    .catch((error) => {
      console.error('Erro ao registrar o Service Worker:', error);
    });
}

function checkValidServiceWorker(swUrl, config) {
  fetch(swUrl, {
    headers: { 'Service-Worker': 'script' },
  })
    .then((response) => {
      const contentType = response.headers.get('content-type');
      if (
        response.status === 404 ||
        (contentType != null && contentType.indexOf('javascript') === -1)
      ) {
        navigator.serviceWorker.ready.then((registration) => {
          registration.unregister().then(() => {
            window.location.reload();
          });
        });
      } else {
        registerValidSW(swUrl, config);
      }
    })
    .catch(() => {
      console.log('Sem conexão com internet. O aplicativo está rodando em modo offline.');
    });
}

export function unregister() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then((registration) => {
        registration.unregister();
      })
      .catch((error) => {
        console.error(error.message);
      });
  }
}
