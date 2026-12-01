import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { CartProvider } from './contexts/CartContext';
import { PlatformProvider } from './contexts/PlatformContext';
import { ToastProvider } from './contexts/ToastContext';
import AuthGuard from './components/AuthGuard';
import MaintenanceGuard from './components/MaintenanceGuard';
import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';

// Páginas carregadas sob demanda (Code Splitting) para economizar a cota de 360 MB/dia do Firebase Hosting
function isChunkLoadError(err) {
  const msg = String(err?.message || err || '');
  return (
    err?.name === 'ChunkLoadError' ||
    msg.includes('ChunkLoadError') ||
    msg.includes('Loading chunk') ||
    msg.includes('Loading CSS chunk') ||
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('Importing a module script failed')
  );
}

function lazyWithRetry(importer) {
  return lazy(async () => {
    const delays = [400, 1000];
    let lastError;
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (attempt < delays.length) {
          await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
        }
      }
    }

    if (typeof window !== 'undefined' && isChunkLoadError(lastError)) {
      try {
        const lastReload = Number(sessionStorage.getItem('vendario_chunk_reload_at') || 0);
        if (Date.now() - lastReload > 15000) {
          sessionStorage.setItem('vendario_chunk_reload_at', String(Date.now()));
          window.location.reload();
          return new Promise(() => {});
        }
      } catch {}
    }

    throw lastError;
  });
}

const Login = lazyWithRetry(() => import('./pages/Login'));
const Register = lazyWithRetry(() => import('./pages/Register'));
const Home = lazyWithRetry(() => import('./pages/Home'));
const Cart = lazyWithRetry(() => import('./pages/Cart'));
const PixCheckout = lazyWithRetry(() => import('./pages/PixCheckout'));
const Orders = lazyWithRetry(() => import('./pages/Orders'));
const Profile = lazyWithRetry(() => import('./pages/Profile'));
const GroupAdminBalance = lazyWithRetry(() => import('./pages/GroupAdminBalance'));
const Referrals = lazyWithRetry(() => import('./pages/Referrals'));
const Settings = lazyWithRetry(() => import('./pages/Settings'));
const Raspadinhas = lazyWithRetry(() => import('./pages/Raspadinhas'));
const Campaigns = lazyWithRetry(() => import('./pages/Campaigns'));
const Proxy = lazyWithRetry(() => import('./pages/Proxy'));

function AppRoutes() {
  const location = useLocation();

  return (
    <ErrorBoundary key={location.pathname}>
      <Suspense fallback={<div style={{ minHeight: '100vh' }} />}>
        <Routes>
                    {/* Rotas Públicas de Acesso */}
                    <Route path="/login" element={<Login />} />
                    <Route path="/register" element={<Register />} />

                    {/* Rotas Protegidas Globais (Requer Auth + Role customer + Status active) */}
                    <Route
                      path="/"
                      element={
                        <AuthGuard>
                          <Layout>
                            <Home />
                          </Layout>
                        </AuthGuard>
                      }
                    />

                    <Route
                      path="/carrinho"
                      element={
                        <AuthGuard>
                          <Layout>
                            <Cart />
                          </Layout>
                        </AuthGuard>
                      }
                    />

                    <Route
                      path="/checkout/pix/:paymentId"
                      element={
                        <AuthGuard>
                          <Layout>
                            <PixCheckout />
                          </Layout>
                        </AuthGuard>
                      }
                    />

                    <Route
                      path="/pedidos"
                      element={
                        <AuthGuard>
                          <Layout>
                            <Orders />
                          </Layout>
                        </AuthGuard>
                      }
                    />

                    <Route
                      path="/saldo"
                      element={
                        <AuthGuard>
                          <Layout>
                            <GroupAdminBalance />
                          </Layout>
                        </AuthGuard>
                      }
                    />

                    <Route
                      path="/perfil"
                      element={
                        <AuthGuard>
                          <Layout>
                            <Profile />
                          </Layout>
                        </AuthGuard>
                      }
                    />

                    <Route
                      path="/perfil/indicacoes"
                      element={
                        <AuthGuard>
                          <Layout>
                            <Referrals />
                          </Layout>
                        </AuthGuard>
                      }
                    />

                    <Route
                      path="/perfil/configuracoes"
                      element={
                        <AuthGuard>
                          <Layout>
                            <Settings />
                          </Layout>
                        </AuthGuard>
                      }
                    />

                    <Route
                      path="/perfil/proxy"
                      element={
                        <AuthGuard>
                          <Layout>
                            <Proxy />
                          </Layout>
                        </AuthGuard>
                      }
                    />

                    <Route
                      path="/draws"
                      element={
                        <AuthGuard>
                          <Layout>
                            <Raspadinhas />
                          </Layout>
                        </AuthGuard>
                      }
                    />

                    <Route path="/campanhas/:campaignId?" element={<AuthGuard><Layout><Campaigns /></Layout></AuthGuard>} />

                    {/* Redirecionamentos para /draws */}
                    <Route path="/raspadinhas" element={<Navigate to="/draws" replace />} />
                    <Route path="/perfil/raspadinhas" element={<Navigate to="/draws" replace />} />

                    {/* Redirecionamento Padrão */}
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Suspense>
              </ErrorBoundary>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <PlatformProvider>
          <AuthProvider>
            <CartProvider>
              <MaintenanceGuard>
                <BrowserRouter>
                  <AppRoutes />
                </BrowserRouter>
              </MaintenanceGuard>
            </CartProvider>
          </AuthProvider>
        </PlatformProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
