import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { ref, get, onValue } from 'firebase/database';
import { rtdb } from '../services/firebase';
import { DEFAULT_VIP_TIERS } from '../services/vipService';

const PlatformContext = createContext();

const PLATFORM_CACHE_KEY = 'vendario_pwa_platform_settings';
const LAST_FETCH_KEY = 'vendario_pwa_platform_last_fetch';

const DEFAULT_SETTINGS = {
  maxWalletPaymentPercent: 10,
  toggles: {
    platform: true,
    maintenance: false,
    email: true,
    newClients: true,
    receipt: true,
    transfer: true,
    warning: false,
    paymentDelayAlert: false,
    walletPayment: true,
    vipSystem: true,
  },
  vipConfig: {
    enabled: true,
    tiers: DEFAULT_VIP_TIERS,
  },
  company: {
    platformName: "Vendário",
    email: "suporte@vendario.com.br",
    phone: "+55 (11) 99999-8888",
    address: "Av. Paulista, 1000 - São Paulo, SP",
  },
  whatsappNumber: "+55 (11) 99999-8888",
};

export function PlatformProvider({ children }) {
  const [platformSettings, setPlatformSettings] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem(PLATFORM_CACHE_KEY);
        if (cached) return JSON.parse(cached);
      } catch (e) {
        console.warn('Erro ao ler cache de platformSettings:', e);
      }
    }
    return DEFAULT_SETTINGS;
  });

  const [loading, setLoading] = useState(() => {
    // Se há cache local, renderiza imediatamente sem travar
    if (typeof window !== 'undefined') {
      return !localStorage.getItem(PLATFORM_CACHE_KEY);
    }
    return true;
  });

  const isFetchingRef = useRef(false);

  // Consulta pontual e rápida com get() (Zero conexões presas)
  const fetchSettings = useCallback(async () => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;

    try {
      const settingsRef = ref(rtdb, 'settings/platform');
      const snapshot = await get(settingsRef);
      if (snapshot.exists()) {
        const data = snapshot.val();
        setPlatformSettings(data);
        try {
          localStorage.setItem(PLATFORM_CACHE_KEY, JSON.stringify(data));
          localStorage.setItem(LAST_FETCH_KEY, String(Date.now()));
        } catch {}
      }
    } catch (err) {
      console.warn('Aviso: settings/platform offline ou servido do cache local:', err);
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe = null;
    const settingsRef = ref(rtdb, 'settings/platform');

    // Escuta em tempo real enquanto a aba está visível (garante reação imediata de manutenção/toggles),
    // desconectando 30s após ir para segundo plano para poupar banda e conexões no RTDB.
    const connect = () => {
      if (unsubscribe || !active) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      try {
        unsubscribe = onValue(
          settingsRef,
          (snapshot) => {
            if (!active) return;
            if (snapshot.exists()) {
              const data = snapshot.val();
              setPlatformSettings(data);
              try {
                localStorage.setItem(PLATFORM_CACHE_KEY, JSON.stringify(data));
                localStorage.setItem(LAST_FETCH_KEY, String(Date.now()));
              } catch {}
            }
            setLoading(false);
          },
          () => {
            setLoading(false);
          }
        );
      } catch {}
    };

    const disconnect = () => {
      if (unsubscribe) {
        try { unsubscribe(); } catch {}
        unsubscribe = null;
      }
    };

    connect();

    let disconnectTimer = null;
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (disconnectTimer) clearTimeout(disconnectTimer);
        disconnectTimer = setTimeout(() => {
          disconnect();
        }, 30_000);
      } else {
        if (disconnectTimer) {
          clearTimeout(disconnectTimer);
          disconnectTimer = null;
        }
        connect();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);

    // Safety timeout para nunca travar a tela em carregamento
    const timeout = setTimeout(() => {
      setLoading(false);
    }, 1500);

    return () => {
      active = false;
      if (disconnectTimer) clearTimeout(disconnectTimer);
      clearTimeout(timeout);
      disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchSettings]);

  return (
    <PlatformContext.Provider value={{ platformSettings, loading, recheckPlatformSettings: fetchSettings }}>
      {children}
    </PlatformContext.Provider>
  );
}

export function usePlatform() {
  const context = useContext(PlatformContext);
  if (!context) {
    throw new Error('usePlatform deve ser usado dentro de PlatformProvider');
  }
  return context;
}
