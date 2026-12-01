import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * PixCheckout.jsx
 *
 * O fluxo de checkout agora gera a cobrança Pix com Split Payment atribuído diretamente ao operador da vez,
 * ou pagamento direto à plataforma para o Administrador Responsável.
 * O cliente é direcionado diretamente para a aba 'Aguardando Pagamento' em /pedidos.
 */
export default function PixCheckout() {
  const navigate = useNavigate();

  useEffect(() => {
    navigate('/pedidos', { replace: true, state: { initialTab: 'Aguardando Pagamento' } });
  }, [navigate]);

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center animate-in fade-in duration-150">
      <div className="w-10 h-10 border-3 border-purple-600 border-t-transparent rounded-full animate-spin mb-4" />
      <h2 className="text-base font-bold text-slate-900 dark:text-white">
        Redirecionando para seus pedidos...
      </h2>
      <p className="text-xs text-slate-500 dark:text-purple-300 mt-1 max-w-xs">
        Seu pedido foi registrado. Acompanhe o status e realize o pagamento Pix diretamente na tela de pedidos.
      </p>
    </div>
  );
}
