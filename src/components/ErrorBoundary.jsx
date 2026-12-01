import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("ErrorBoundary capturou erro na interface:", error, errorInfo);
    const msg = String(error?.message || error || '');
    const isChunkErr =
      error?.name === 'ChunkLoadError' ||
      msg.includes('ChunkLoadError') ||
      msg.includes('Loading chunk') ||
      msg.includes('Loading CSS chunk') ||
      msg.includes('Failed to fetch dynamically imported module') ||
      msg.includes('error loading dynamically imported module');

    if (isChunkErr && typeof window !== 'undefined') {
      try {
        const lastReload = Number(sessionStorage.getItem('vendario_chunk_reload_at') || 0);
        if (Date.now() - lastReload > 15000) {
          sessionStorage.setItem('vendario_chunk_reload_at', String(Date.now()));
          window.location.reload();
        }
      } catch {}
    }
  }

  handleReload = async () => {
    this.setState({ hasError: false, error: null });
    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
      }
    } catch {}
    window.location.reload();
  };

  handleGoHome = () => {
    this.setState({ hasError: false, error: null });
    window.location.href = '/';
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#faf8ff] dark:bg-[#0c0919] flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-[#16122c] border border-purple-200 dark:border-purple-800/60 rounded-3xl p-6 shadow-2xl text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-300 flex items-center justify-center mx-auto text-2xl font-bold">
              ✦
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Algo inesperado aconteceu
              </h2>
              <p className="text-xs text-slate-500 dark:text-purple-300">
                O aplicativo encontrou uma falha temporária ao carregar este conteúdo.
              </p>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={this.handleReload}
                className="flex-1 py-2.5 px-4 bg-gradient-to-r from-purple-700 to-indigo-600 hover:from-purple-800 hover:to-indigo-700 text-white rounded-xl text-xs font-bold shadow-md transition active:scale-95"
              >
                Tentar novamente
              </button>
              <button
                type="button"
                onClick={this.handleGoHome}
                className="py-2.5 px-4 bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 rounded-xl text-xs font-bold transition active:scale-95"
              >
                Início
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
