import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { fetchDashboardApi } from '../services/apiConfig';
import { 
  DollarSign, 
  ArrowUpRight, 
  ArrowDownLeft, 
  Clock, 
  AlertCircle, 
  KeyRound, 
  ChevronRight, 
  RefreshCw, 
  Loader2, 
  X
} from 'lucide-react';

export default function GroupAdminBalance() {
  const { currentUser, userProfile } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [balanceData, setBalanceData] = useState({
    balance: 0,
    pixKey: '',
    pixKeyType: '',
    groupCommissionPercent: 3,
    ledger: [],
    pendingWithdrawal: null,
  });
  const [error, setError] = useState('');

  // Modal de saque
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [submittingWithdraw, setSubmittingWithdraw] = useState(false);
  const [withdrawError, setWithdrawError] = useState('');

  // Redireciona se não for Administrador do Grupo
  useEffect(() => {
    if (userProfile && userProfile.role && userProfile.role !== 'group_admin') {
      navigate('/', { replace: true });
    }
  }, [userProfile, navigate]);

  const fetchBalance = async () => {
    if (!currentUser) return;
    setError('');
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetchDashboardApi('/api/group-admin/balance', {
        headers: {
          'Authorization': `Bearer ${idToken}`,
        },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao carregar saldo.');
      setBalanceData({
        balance: data.balance || 0,
        pixKey: data.pixKey || userProfile?.pixKey || '',
        pixKeyType: data.pixKeyType || userProfile?.pixKeyType || '',
        groupCommissionPercent: data.groupCommissionPercent || userProfile?.groupCommissionPercent || 3,
        ledger: data.ledger || [],
        pendingWithdrawal: data.pendingWithdrawal || null,
      });
    } catch (err) {
      setError(err.message || 'Não foi possível carregar o saldo.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchBalance();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser]);

  const handleOpenWithdrawModal = () => {
    setWithdrawError('');
    setWithdrawAmount('');
    setShowWithdrawModal(true);
  };

  const handleWithdrawSubmit = async (e) => {
    e.preventDefault();
    setWithdrawError('');
    const num = parseFloat(withdrawAmount.replace(',', '.'));
    if (isNaN(num) || num <= 0) {
      setWithdrawError('Informe um valor válido e positivo.');
      return;
    }
    if (num > balanceData.balance) {
      setWithdrawError('O valor não pode ser superior ao saldo disponível.');
      return;
    }
    if (!balanceData.pixKey) {
      setWithdrawError('Cadastre sua chave Pix no perfil antes de solicitar o saque.');
      return;
    }

    setSubmittingWithdraw(true);
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetchDashboardApi('/api/group-admin/balance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`,
        },
        body: JSON.stringify({ amount: num }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao solicitar saque.');

      toast.success(data.message || 'Solicitação de saque enviada com sucesso!');
      setShowWithdrawModal(false);
      await fetchBalance();
    } catch (err) {
      setWithdrawError(err.message || 'Não foi possível solicitar o saque.');
    } finally {
      setSubmittingWithdraw(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <Loader2 className="w-8 h-8 text-purple-600 animate-spin" />
        <p className="text-sm text-purple-600 dark:text-purple-300 font-medium">Carregando saldo e comissões...</p>
      </div>
    );
  }

  const isWithdrawDisabled = balanceData.balance <= 0 || Boolean(balanceData.pendingWithdrawal);

  return (
    <div className="space-y-5 animate-in fade-in duration-200 pb-10">
      {/* Top Header Card */}
      <div className="bg-gradient-to-r from-purple-800 via-purple-700 to-indigo-700 text-white rounded-3xl p-6 shadow-xl relative overflow-hidden">
        <div className="absolute -top-10 -right-10 w-32 h-32 bg-white/10 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-purple-200">
              Administrador do Grupo
            </span>
            <span className="text-[10px] font-extrabold bg-emerald-400/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-full">
              {balanceData.groupCommissionPercent}% de Comissão
            </span>
          </div>

          <div className="flex items-baseline gap-2 mb-1">
            <span className="text-3xl font-black text-white tracking-tight">
              R$ {balanceData.balance.toFixed(2)}
            </span>
            <span className="text-xs text-purple-200">saldo disponível</span>
          </div>

          <p className="text-[11px] text-purple-200/80 mt-1">
            ✦ Receba {balanceData.groupCommissionPercent}% de comissão em todas as compras aprovadas feitas por sua conta.
          </p>

          {/* Botão de Solicitar Saque */}
          <div className="mt-5 pt-4 border-t border-white/15 flex items-center justify-between gap-3">
            <button
              onClick={handleOpenWithdrawModal}
              disabled={isWithdrawDisabled}
              className={`flex-1 py-3 px-4 rounded-2xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition active:scale-95 shadow-md ${
                isWithdrawDisabled
                  ? 'bg-white/10 text-white/40 border border-white/10 cursor-not-allowed'
                  : 'bg-white text-purple-900 hover:bg-purple-50 shadow-purple-900/20'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>Solicitar Saque</span>
            </button>

            <button
              onClick={() => void fetchBalance()}
              className="p-3 bg-white/10 hover:bg-white/20 active:scale-95 rounded-2xl text-white transition border border-white/15"
              title="Atualizar saldo"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Alerta de Saque Pendente */}
      {balanceData.pendingWithdrawal && (
        <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-2xl flex items-start gap-3">
          <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 animate-pulse" />
          <div className="text-xs text-amber-800 dark:text-amber-200 space-y-1">
            <div className="font-bold flex items-center gap-2">
              <span>Saque de R$ {Number(balanceData.pendingWithdrawal.amount).toFixed(2)} em análise</span>
              <span className="text-[9px] bg-amber-200/80 dark:bg-amber-900 px-1.5 py-0.5 rounded text-amber-900 dark:text-amber-100 font-bold uppercase">
                Pendente
              </span>
            </div>
            <p className="text-[11px] text-amber-700 dark:text-amber-300">
              Sua solicitação foi registrada e será transferida para sua chave Pix cadastrada ({balanceData.pendingWithdrawal.pixKey}). Assim que o suporte processar, você receberá a confirmação.
            </p>
          </div>
        </div>
      )}

      {/* Erro Notice */}
      {error && (
        <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-2xl text-xs text-red-800 dark:text-red-300 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError('')} className="text-red-600 hover:text-red-800 dark:hover:text-red-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Card da Chave Pix Cadastrada */}
      <div className="p-4 bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl shadow-sm flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 flex items-center justify-center">
            <KeyRound className="w-5 h-5 text-purple-600 dark:text-purple-300" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-slate-900 dark:text-white">Chave Pix para Saques</span>
              {balanceData.pixKeyType && (
                <span className="text-[9px] font-extrabold uppercase bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300 px-1.5 py-0.5 rounded">
                  {balanceData.pixKeyType}
                </span>
              )}
            </div>
            {balanceData.pixKey ? (
              <p className="text-xs text-slate-600 dark:text-purple-300 font-mono mt-0.5">
                {balanceData.pixKey}
              </p>
            ) : (
              <p className="text-xs text-amber-600 dark:text-amber-400 font-medium mt-0.5 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Nenhuma chave Pix cadastrada</span>
              </p>
            )}
          </div>
        </div>

        <Link
          to="/perfil/configuracoes"
          className="text-xs font-bold text-purple-600 dark:text-purple-400 hover:underline flex items-center gap-0.5"
        >
          <span>{balanceData.pixKey ? 'Alterar' : 'Cadastrar'}</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* Extrato / Histórico */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-bold text-slate-500 dark:text-purple-300 uppercase tracking-wider">
            Extrato de Movimentações
          </h3>
          <span className="text-[11px] text-slate-400 dark:text-purple-400">
            {balanceData.ledger.length} registros
          </span>
        </div>

        {balanceData.ledger.length === 0 ? (
          <div className="p-8 text-center bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl text-xs text-slate-500 dark:text-purple-400">
            Nenhuma movimentação de comissão ou saque registrada ainda.
          </div>
        ) : (
          <div className="space-y-2">
            {balanceData.ledger.map((item) => {
              const isCredit = item.type === 'credit_commission' || item.type === 'withdrawal_refunded';
              const isWithdrawRequest = item.type === 'withdrawal_requested';

              return (
                <div
                  key={item.id}
                  className="p-3.5 bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-2xl flex items-center justify-between shadow-sm"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isCredit
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                          : isWithdrawRequest
                          ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                          : 'bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400'
                      }`}
                    >
                      {isCredit ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
                        {item.description || (isCredit ? 'Comissão creditada' : 'Saque')}
                      </p>
                      <p className="text-[10px] text-slate-400 dark:text-purple-400 mt-0.5">
                        {item.createdAt ? new Date(item.createdAt).toLocaleString('pt-BR') : 'Data não informada'}
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <span
                      className={`text-xs font-black block ${
                        isCredit
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {isCredit ? '+' : ''} R$ {Math.abs(item.amount || 0).toFixed(2)}
                    </span>
                    {typeof item.balanceAfter === 'number' && (
                      <span className="text-[10px] text-slate-400 dark:text-purple-400 block">
                        saldo: R$ {item.balanceAfter.toFixed(2)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal de Solicitação de Saque */}
      {showWithdrawModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#16122c] w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl border border-purple-100 dark:border-purple-900/60 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-purple-900/40">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300 flex items-center justify-center font-bold">
                  <DollarSign className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-slate-900 dark:text-white text-base">Solicitar Saque</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowWithdrawModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleWithdrawSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-purple-300 uppercase tracking-wider mb-1">
                  Valor a Sacar (R$)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-purple-400 text-sm font-bold">
                    R$
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    max={balanceData.balance}
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    placeholder="0,00"
                    className="w-full pl-10 pr-24 py-3 bg-slate-50 dark:bg-[#0c0a1a] border border-slate-200 dark:border-purple-900/60 rounded-xl text-base font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-600"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setWithdrawAmount(balanceData.balance.toFixed(2))}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300 px-2 py-1 rounded-md"
                  >
                    Sacar tudo
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-purple-400 mt-1">
                  Saldo disponível: <strong>R$ {balanceData.balance.toFixed(2)}</strong>
                </p>
              </div>

              {/* Chave Pix Destino */}
              <div className="p-3 bg-purple-50 dark:bg-purple-950/40 border border-purple-100 dark:border-purple-900/60 rounded-xl text-xs space-y-1">
                <span className="text-[11px] font-bold text-purple-900 dark:text-purple-200 uppercase tracking-wider block">
                  Chave Pix Destino
                </span>
                <p className="font-mono text-purple-800 dark:text-purple-300 font-semibold">
                  {balanceData.pixKey || 'Nenhuma chave cadastrada'}
                </p>
                <p className="text-[10px] text-purple-700/80 dark:text-purple-400">
                  O valor será transferido para esta chave após aprovação da equipe.
                </p>
              </div>

              {withdrawError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 rounded-xl text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{withdrawError}</span>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowWithdrawModal(false)}
                  disabled={submittingWithdraw}
                  className="flex-1 py-3 px-4 bg-slate-100 dark:bg-[#1f193d] hover:bg-slate-200 dark:hover:bg-[#28214f] text-slate-700 dark:text-purple-300 rounded-xl text-xs font-bold uppercase tracking-wider transition"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingWithdraw || !balanceData.pixKey}
                  className="flex-1 py-3 px-4 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                >
                  {submittingWithdraw ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <span>Confirmar Saque</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
