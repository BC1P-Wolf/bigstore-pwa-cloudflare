import React, { useEffect, useRef } from 'react';
import { usePlatform } from '../contexts/PlatformContext';

export default function TurnstileWidget({
  siteKey: propSiteKey,
  onVerify,
  onExpire,
  onError,
  theme = 'dark',
  resetKey = 0,
}) {
  const containerRef = useRef(null);
  const widgetIdRef = useRef(null);
  const { platformSettings } = usePlatform();

  // Guardar referências estáveis para callbacks: evita re-renderizações e loops no componente pai
  const onVerifyRef = useRef(onVerify);
  const onExpireRef = useRef(onExpire);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onVerifyRef.current = onVerify;
    onExpireRef.current = onExpire;
    onErrorRef.current = onError;
  });

  const isAntibotActive =
    platformSettings?.toggles?.antibot !== false &&
    platformSettings?.turnstileEnabled !== false &&
    platformSettings?.antibotEnabled !== false;

  const rawSiteKey =
    propSiteKey ||
    platformSettings?.turnstileSiteKey ||
    process.env.REACT_APP_TURNSTILE_SITE_KEY ||
    '';

  const siteKey = isAntibotActive ? String(rawSiteKey || '').trim() : '';

  useEffect(() => {
    if (!siteKey || !containerRef.current) return;

    let isMounted = true;

    const renderWidget = () => {
      if (!isMounted || !containerRef.current || !window.turnstile) return;
      if (widgetIdRef.current) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {}
        widgetIdRef.current = null;
      }

      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }

      try {
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme,
          size: 'flexible',
          execution: 'render',
          callback: (token) => {
            if (isMounted && typeof onVerifyRef.current === 'function') onVerifyRef.current(token);
          },
          'expired-callback': () => {
            if (isMounted) {
              if (typeof onVerifyRef.current === 'function') onVerifyRef.current('');
              if (typeof onExpireRef.current === 'function') onExpireRef.current();
            }
          },
          'error-callback': (code) => {
            const codeStr = String(code || 'unknown');
            console.warn('[turnstile] Cloudflare Turnstile error code:', codeStr);
            if (isMounted) {
              if (typeof onErrorRef.current === 'function') onErrorRef.current(codeStr);
              if (codeStr === '110200' || codeStr === '300030' || codeStr === '300010' || codeStr.startsWith('110')) {
                if (typeof onVerifyRef.current === 'function') onVerifyRef.current(`cf_domain_unauthorized:${codeStr}`);
              }
            }
          },
        });
      } catch (err) {
        console.warn('[turnstile] Erro ao renderizar widget:', err);
        if (isMounted && typeof onErrorRef.current === 'function') onErrorRef.current(err);
      }
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      const scriptId = 'cf-turnstile-script';
      let script = document.getElementById(scriptId);
      if (!script) {
        script = document.createElement('script');
        script.id = scriptId;
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.onerror = () => {
          if (isMounted) {
            console.warn('[turnstile] Falha ao carregar script Cloudflare (adblocker ou conexão).');
            if (typeof onErrorRef.current === 'function') onErrorRef.current('script_load_failed');
            if (typeof onVerifyRef.current === 'function') onVerifyRef.current('cf_client_error:script_blocked');
          }
        };
        document.head.appendChild(script);
      }

      let elapsedMs = 0;
      const checkInterval = window.setInterval(() => {
        if (!isMounted) {
          window.clearInterval(checkInterval);
          return;
        }
        elapsedMs += 100;
        if (window.turnstile) {
          window.clearInterval(checkInterval);
          renderWidget();
        } else if (elapsedMs >= 6000) {
          window.clearInterval(checkInterval);
          console.warn('[turnstile] Timeout de carregamento do script Turnstile.');
          if (typeof onErrorRef.current === 'function') onErrorRef.current('timeout');
        }
      }, 100);

      return () => {
        isMounted = false;
        window.clearInterval(checkInterval);
        if (widgetIdRef.current && window.turnstile) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {}
          widgetIdRef.current = null;
        }
      };
    }

    return () => {
      isMounted = false;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {}
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, theme]);

  // Reset automático do token de uso único quando ocorre erro na submissão do formulário
  useEffect(() => {
    if (!resetKey || !siteKey) return;
    if (widgetIdRef.current && window.turnstile) {
      try {
        if (typeof onVerifyRef.current === 'function') onVerifyRef.current('');
        window.turnstile.reset(widgetIdRef.current);
      } catch {}
    }
  }, [resetKey, siteKey]);

  if (!siteKey) return null;

  return (
    <div className="flex justify-center my-3 min-h-[65px] animate-in fade-in duration-200">
      <div ref={containerRef} />
    </div>
  );
}
