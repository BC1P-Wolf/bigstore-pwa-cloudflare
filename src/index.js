import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import * as serviceWorkerRegistration from './serviceWorkerRegistration';
import reportWebVitals from './reportWebVitals';

export const CURRENT_APP_VERSION = '6.3.0';

// Registra a versão atual no armazenamento local para rastreabilidade
if (typeof window !== 'undefined') {
  try {
    localStorage.setItem('vendario_app_version', CURRENT_APP_VERSION);
  } catch {}
}

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Ativação do Service Worker com auto-atualização imediata (SKIP_WAITING)
serviceWorkerRegistration.register({
  onUpdate: (registration) => {
    if (registration && registration.waiting) {
      registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
  },
});

reportWebVitals();
