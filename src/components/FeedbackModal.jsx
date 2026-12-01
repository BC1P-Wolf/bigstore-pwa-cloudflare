import React, { useState } from 'react';
import { Star, CheckCircle, Loader2, Sparkles, AlertCircle } from 'lucide-react';
import ModalShell from './ui/ModalShell';
import { fetchDashboardApi } from '../services/apiConfig';
import { useAuth } from '../contexts/AuthContext';
import { capitalizeProductName } from '../utils/textUtils';
import { formatMontanteTitle } from '../services/orderService';

const RATING_LABELS = {
  1: 'Poderia ser melhor',
  2: 'Regular',
  3: 'Bom atendimento',
  4: 'Muito bom!',
  5: 'Excelente! Perfeito',
};

export default function FeedbackModal({ order, isOpen, onClose, onSuccess }) {
  const { currentUser } = useAuth();
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successData, setSuccessData] = useState(null);

  if (!isOpen || !order) return null;

  const isMontante = (order.category || '').toLowerCase() === 'montante' || Number(order.montanteAmount || 0) > 0;
  const orderTitle = isMontante
    ? (order.productName ? formatMontanteTitle(order.productName, order.montanteAp) : `Montante de ${order.montanteAmount}`)
    : capitalizeProductName(order.productName || 'Atendimento');

  const handleSubmitFeedback = async () => {
    if (rating < 1 || rating > 5 || submitting) return;
    setSubmitting(true);
    setErrorMessage('');

    try {
      let idToken = '';
      if (currentUser) {
        idToken = await currentUser.getIdToken().catch(() => '');
      }

      const res = await fetchDashboardApi(`/api/orders/${encodeURIComponent(order.id)}/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          rating,
          comment,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || 'Não foi possível registrar a avaliação. Tente novamente.');
      }

      setSuccessData(data);
      if (typeof onSuccess === 'function') {
        onSuccess({ orderId: order.id, rating });
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Erro ao enviar avaliação.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    if (submitting) return;
    setSuccessData(null);
    setErrorMessage('');
    onClose();
  };

  return (
    <ModalShell isOpen={isOpen && Boolean(order)} onClose={handleClose} closeDisabled={submitting}>
        {successData ? (
          /* TELA DE SUCESSO APÓS AVALIAR */
          <div className="py-6 text-center space-y-4 animate-scale-up">
            <div className="w-16 h-16 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/20">
              <CheckCircle className="w-10 h-10" />
            </div>

            <div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                Avaliação Concluída!
              </h3>
              <p className="text-xs text-slate-500 dark:text-purple-300/80 mt-1">
                Muito obrigado por nos ajudar a melhorar nossos atendimentos.
              </p>
            </div>

            <button
              type="button"
              onClick={handleClose}
              className="w-full py-3 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition active:scale-95 shadow-lg shadow-purple-600/30"
            >
              OK, Entendido
            </button>
          </div>
        ) : (
          /* FORMULÁRIO DE AVALIAÇÃO */
          <div className="space-y-4 overflow-y-auto pr-1">
            <div className="text-center pt-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 text-[11px] font-extrabold uppercase tracking-wider border border-purple-200 dark:border-purple-800">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Avaliação do Atendimento</span>
              </div>
              <h2 className="text-lg font-black text-slate-900 dark:text-white mt-2">
                Como foi seu pedido?
              </h2>
              <p className="text-xs text-slate-500 dark:text-purple-300/80 truncate max-w-xs mx-auto">
                {orderTitle}
              </p>
            </div>

            {/* Estrelas Interativas */}
            <div className="py-2 text-center space-y-1">
              <div className="flex items-center justify-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => {
                  const active = (hoverRating || rating) >= star;
                  return (
                    <button
                      key={star}
                      type="button"
                      onMouseEnter={() => setHoverRating(star)}
                      onMouseLeave={() => setHoverRating(0)}
                      onClick={() => setRating(star)}
                      className="p-1.5 transition transform hover:scale-125 active:scale-95 focus:outline-none"
                      aria-label={`${star} estrelas`}
                    >
                      <Star
                        className={`w-9 h-9 transition-colors ${
                          active
                            ? 'fill-amber-400 text-amber-400 drop-shadow-[0_2px_8px_rgba(251,191,36,0.4)]'
                            : 'text-slate-300 dark:text-purple-900/60'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>

              <div className="h-5">
                <span className="text-xs font-extrabold text-amber-500 tracking-wide transition-all">
                  {RATING_LABELS[hoverRating || rating]}
                </span>
              </div>
            </div>

            {/* Campo de Comentário Opcional com limite de 120 caracteres */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[11px] font-bold text-slate-600 dark:text-purple-300">
                  Comentário (opcional)
                </span>
                <span
                  className={`text-[11px] font-bold tabular-nums transition-colors ${
                    comment.length >= 120
                      ? 'text-amber-500 dark:text-amber-400'
                      : 'text-slate-400 dark:text-purple-400/70'
                  }`}
                >
                  {comment.length}/120
                </span>
              </div>
              <textarea
                value={comment}
                maxLength={120}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.length <= 120) {
                    setComment(val);
                  }
                }}
                placeholder="Conte brevemente sobre o seu atendimento..."
                rows={3}
                className="w-full text-xs p-3 rounded-xl bg-slate-50 dark:bg-[#1f1938] border border-slate-200 dark:border-purple-900/60 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-purple-400/60 focus:outline-none focus:border-purple-500 resize-none transition"
              />
            </div>

            {errorMessage && (
              <div className="p-2.5 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center gap-2 text-xs text-red-600 dark:text-red-400">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Botão de Envio */}
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmitFeedback}
              className="w-full py-3 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition active:scale-95 shadow-lg shadow-purple-600/30"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Enviando avaliação...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Enviar Avaliação</span>
                </>
              )}
            </button>
          </div>
        )}
    </ModalShell>
  );
}
