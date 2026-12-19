import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, ChevronRight, Clock3, Gift, Target, Ticket, Trophy, Users } from 'lucide-react';
import useSWR from 'swr';
import { useAuth } from '../contexts/AuthContext';
import { fetchDashboardApi } from '../services/apiConfig';
import { fetchProxyAccountState } from '../services/proxyService';

const labels = {
  real_spend: 'Meta de compras',
  spend_rank: 'Ranking de compras',
  referral_goal: 'Meta de indicações',
  referral_rank: 'Ranking de indicações',
  spend_draw: 'Sorteio por compra',
  referral_draw: 'Sorteio por indicação',
};
const productCategories = { contas: 'Contas', montante: 'Montante', proxy: 'Proxy', raspadinha: 'Raspadinhas', combo: 'Combos' };
const panel = 'rounded-2xl border border-purple-100 bg-white p-4 shadow-sm dark:border-purple-900/50 dark:bg-[#161026]';
const primary = 'rounded-xl bg-purple-700 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-purple-800 disabled:opacity-50';
const input = 'w-full rounded-xl border border-purple-200 bg-transparent px-3 py-2 text-sm dark:border-purple-800';
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const day = (value) => (value || '').split('-').reverse().join('/');
const currency = (value) => money.format(Number(value) || 0);

async function campaignRequest(user, path, body) {
  const idToken = await user.getIdToken();
  const response = await fetchDashboardApi(path, {
    headers: { Authorization: `Bearer ${idToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { method: 'POST', body: JSON.stringify(body), cache: 'no-store' } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Não foi possível carregar a campanha.');
  return data;
}

function period(campaign) {
  const start = day(campaign.startDate);
  const end = day(campaign.endDate);
  return start === end ? start : `${start} a ${end}`;
}

function rewardText(reward) {
  if (reward.kind === 'wallet') return `${reward.walletAmountMasked} em cashback`;
  if (reward.kind === 'pix') return `${reward.pixAmountMasked || reward.walletAmountMasked || 'R$ 0,00'} via Pix`;
  if (reward.kind === 'vip') return `VIP ${reward.vipTierName || reward.vipLevel} por ${reward.vipDays} dias`;
  if (reward.montanteAmount) return `Montante de ${currency(reward.montanteAmount)} · ${reward.quantity} conta(s)`;
  return `${reward.quantity} × ${reward.productName || 'Produto'}`;
}

function CampaignBack({ past = false }) {
  return (
    <header className="flex items-center gap-2.5 border-b border-purple-100 pb-2 dark:border-purple-900/40">
      <Link to={past ? '/campanhas?aba=passadas' : '/campanhas'} aria-label="Voltar para campanhas"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-purple-200 bg-purple-50 text-purple-700 transition active:scale-95 dark:border-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      </Link>
      <h1 className="text-lg font-bold">Campanhas</h1>
    </header>
  );
}

function CampaignCountdown({ campaign, onEnd }) {
  const end = Date.parse(`${campaign.endDate}T${campaign.endTime || '23:59'}:59.999-03:00`);
  const [remaining, setRemaining] = useState(() => Math.max(0, Math.ceil((end - Date.now()) / 1000)));
  const notifiedEnd = useRef(null);
  useEffect(() => {
    if (!Number.isFinite(end)) return;
    let interval;
    const update = () => {
      const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setRemaining(seconds);
      if (seconds === 0) {
        window.clearInterval(interval);
        if (notifiedEnd.current !== end) {
          notifiedEnd.current = end;
          void onEnd().catch(() => {});
        }
      }
    };
    interval = window.setInterval(update, 1000);
    update();
    return () => window.clearInterval(interval);
  }, [end, onEnd]);

  if (!Number.isFinite(end)) return null;
  if (remaining === 0) return <p className="mt-5 rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold">Prazo encerrado</p>;
  const parts = [
    [Math.floor(remaining / 86400), 'Dias'],
    [Math.floor((remaining / 3600) % 24), 'Horas'],
    [Math.floor((remaining / 60) % 60), 'Min'],
    [remaining % 60, 'Seg'],
  ];
  return (
    <div className="mt-5">
      <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-purple-100">
        <Clock3 className="h-4 w-4" aria-hidden="true" /> Termina em
      </p>
      <div role="timer" className="grid grid-cols-4 gap-1.5 sm:gap-2">
        {parts.map(([value, label]) => (
          <div key={label} className="rounded-xl border border-white/15 bg-black/20 py-2 text-center">
            <div className="text-xl font-black tabular-nums leading-tight sm:text-2xl">{String(value).padStart(2, '0')}</div>
            <div className="mt-1 text-[11px] font-medium text-purple-100">{label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function CampaignCard({ campaign }) {
  const active = campaign.phase === 'active';
  const Symbol = campaign.category.endsWith('_draw') ? Ticket : campaign.category.endsWith('_rank') ? Trophy : Target;
  return (
    <li>
      <Link to={`/campanhas/${encodeURIComponent(campaign.id)}`} state={{ campaignTab: campaign.phase }}
        className="group flex min-w-0 items-center gap-3 rounded-2xl border border-purple-100 bg-white p-3.5 shadow-sm transition-colors hover:border-purple-300 focus-visible:outline-purple-500 dark:border-purple-900/50 dark:bg-[#161026] dark:hover:border-purple-600">
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${active ? 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-200' : 'bg-slate-100 text-slate-600 dark:bg-slate-800/80 dark:text-slate-300'}`}>
          <Symbol className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-purple-700 dark:text-purple-300">{labels[campaign.category]}</p>
          <h2 className="mt-0.5 break-words text-base font-extrabold leading-snug">{campaign.name}</h2>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600 dark:text-purple-200/75">
            <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {period(campaign)}
          </p>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-purple-500 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </Link>
    </li>
  );
}

function PrizeTable({ prizes, goals }) {
  if (prizes.length === 0) return null;
  const groups = new Map();
  for (const prize of prizes) {
    const position = goals ? prize.id : prize.position;
    const rewards = groups.get(position) || [];
    rewards.push(prize);
    groups.set(position, rewards);
  }
  return (
    <section className={`${panel} overflow-hidden !p-0`}>
      <h2 className="flex items-center gap-2 px-4 py-3.5 font-extrabold">
        <Gift className="h-4 w-4 text-purple-600 dark:text-purple-300" aria-hidden="true" /> Premiação
      </h2>
      <table className="w-full text-left text-sm" aria-label="Premiação da campanha">
        <thead className="bg-purple-50 text-xs text-purple-900 dark:bg-purple-950/60 dark:text-purple-200">
          <tr>
            {!goals && <th scope="col" className="w-24 px-4 py-2 font-semibold">Colocação</th>}
            <th scope="col" className="px-4 py-2 font-semibold">Prêmio</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-purple-100 dark:divide-purple-900/40">
          {Array.from(groups, ([position, rewards]) => (
            <tr key={position}>
              {!goals && <th scope="row" className="px-4 py-3">
                <span className={`inline-flex min-w-8 justify-center rounded-lg px-2 py-1 text-xs font-extrabold ${position === 1 ? 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200' : 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-200'}`}>
                  {position}º
                </span>
              </th>}
              <td className="break-words px-4 py-3 font-semibold">
                <ul className="space-y-1">
                  {rewards.map((prize) => <li key={prize.id}>{rewardText(prize.reward)}</li>)}
                </ul>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function PrivateRanking({ rows, customerName, referral, draw }) {
  const HeaderIcon = draw ? Ticket : Trophy;
  return (
    <section className={`${panel} overflow-hidden !p-0`}>
      <h2 className="flex items-center gap-2 px-4 py-3.5 font-extrabold">
        <HeaderIcon className="h-4 w-4 text-purple-600 dark:text-purple-300" aria-hidden="true" />{' '}
        {draw ? 'Ranking de Tickets' : 'Classificação'}
      </h2>
      {rows.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-slate-600 dark:text-purple-200">
          {draw ? 'Ainda não há participantes com tickets.' : 'Ainda não há participantes classificados.'}
        </p>
      ) : (
        <table className="w-full text-left text-sm" aria-label={draw ? 'Ranking de tickets do sorteio' : 'Classificação da campanha'}>
          <thead className="bg-purple-50 text-xs text-purple-900 dark:bg-purple-950/60 dark:text-purple-200">
            <tr>
              <th scope="col" className="w-16 px-3 py-2 font-semibold">Posição</th>
              <th scope="col" className="px-3 py-2 font-semibold">Participante</th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                {draw ? 'Tickets' : referral ? 'Indicações' : 'Total em Pix'}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-purple-100 dark:divide-purple-900/40">
            {rows.map((row) => {
              const val = Number(row.metricValue || 0);
              return (
                <tr key={row.position} className={row.isMe ? 'bg-purple-50/80 dark:bg-purple-950/55' : undefined}>
                  <th scope="row" className="whitespace-nowrap px-3 py-3 font-extrabold text-purple-800 dark:text-purple-200">{row.position}º</th>
                  <td className="break-words px-3 py-3">
                    {row.isMe ? <strong>{customerName}</strong> : <span className="font-medium text-slate-700 dark:text-purple-100">{row.displayName || 'Cliente'}</span>}
                    {row.isMe && customerName !== 'Você' && <span className="block text-xs font-medium text-purple-700 dark:text-purple-300">Você</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">
                    {draw
                      ? `${val.toLocaleString('pt-BR')} ${val === 1 ? 'ticket' : 'tickets'}`
                      : referral
                      ? val.toLocaleString('pt-BR')
                      : currency(val)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

function parseMaskedBrl(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const raw = String(value || '').trim();
  if (!raw) return 0;
  const normalized = raw.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const num = Number(normalized);
  return Number.isFinite(num) ? Math.max(0, num) : 0;
}

function RulesAndProgress({ campaign, progress }) {
  const referral = campaign.category.startsWith('referral_');
  const draw = campaign.category.endsWith('_draw');
  const rank = campaign.category.endsWith('_rank');
  const categoryRules = (campaign.eligibleCategories || []).map((category) => ({
    key: category,
    name: productCategories[category] || category,
    target: campaign.eligibleCategoryTargets?.[category],
    spent: progress.categorySpent?.[category],
  }));
  const productRules = (campaign.eligibleProducts || []).map((product) => ({
    key: product.productId, name: product.productName, target: product.minSpendMasked, spent: progress.productSpent?.[product.productId],
  }));
  const scope = campaign.eligibleScope === 'category' ? categoryRules : campaign.eligibleScope === 'product' ? productRules : [];
  const drawUnitSpend = parseMaskedBrl(campaign.drawTicketSpendMasked);
  const drawUnitRefs = Math.max(1, Math.floor(Number(campaign.drawTicketReferralsCount || 1)));
  const myTickets = draw
    ? typeof progress.tickets === 'number'
      ? progress.tickets
      : referral
      ? Math.floor(Math.max(0, Number(progress.referralsCount || 0)) / drawUnitRefs)
      : drawUnitSpend > 0
      ? Math.floor(Math.round(Number(progress.totalSpent || 0) * 100) / Math.round(drawUnitSpend * 100))
      : Number(progress.totalSpent || 0) > 0
      ? 1
      : 0
    : 0;
  const eligible = draw ? myTickets > 0 : (referral ? progress.referralsCount > 0 : progress.totalSpent > 0);

  let goalPercent = null;
  let goalBarLabel = '';
  let drawNextTicketHint = '';
  if (draw) {
    if (referral) {
      const curRefs = Math.max(0, Math.floor(Number(progress.referralsCount || 0)));
      const remainder = curRefs % drawUnitRefs;
      const missingRefs = drawUnitRefs - remainder;
      goalPercent = remainder > 0 ? Math.min(99, Math.max(1, Math.round((remainder / drawUnitRefs) * 100))) : 0;
      goalBarLabel = `${remainder} / ${drawUnitRefs} ${drawUnitRefs === 1 ? 'indicação' : 'indicações'} para +1 ticket`;
      drawNextTicketHint = `Faltam ${missingRefs} ${missingRefs === 1 ? 'indicação válida' : 'indicações válidas'} para o próximo ticket.`;
    } else if (drawUnitSpend > 0) {
      const unitCents = Math.round(drawUnitSpend * 100);
      const spentCents = Math.max(0, Math.round(Number(progress.totalSpent || 0) * 100));
      const remCents = spentCents % unitCents;
      const missingVal = Number(((unitCents - remCents) / 100).toFixed(2));
      goalPercent = remCents > 0 ? Math.min(99, Math.max(1, Math.round((remCents / unitCents) * 100))) : 0;
      goalBarLabel = `${currency(remCents / 100)} / ${currency(drawUnitSpend)} para +1 ticket`;
      drawNextTicketHint = `Falta ${currency(missingVal)} em Pix para ganhar mais 1 ticket.`;
    }
  } else if (!rank) {
    if (referral) {
      const targetRefs = Math.max(1, Number(campaign.targetReferralsCount || 1));
      const curRefs = Number(progress.referralsCount || 0);
      goalPercent = progress.goalAchieved ? 100 : curRefs > 0 ? Math.min(99, Math.max(1, Math.round((curRefs / targetRefs) * 100))) : 0;
      goalBarLabel = `${curRefs} / ${targetRefs} ${targetRefs === 1 ? 'indicação válida' : 'indicações válidas'}`;
    } else if (campaign.perProductGoalEnabled && scope.length > 0) {
      const totalTarget = scope.reduce((sum, rule) => sum + parseMaskedBrl(rule.target), 0);
      const totalCappedSpent = scope.reduce((sum, rule) => {
        const t = parseMaskedBrl(rule.target);
        const s = Number(rule.spent || 0);
        return sum + (t > 0 ? Math.min(s, t) : s);
      }, 0);
      if (totalTarget > 0) {
        goalPercent = progress.goalAchieved
          ? 100
          : totalCappedSpent > 0
          ? Math.min(99, Math.max(1, Math.round((totalCappedSpent / totalTarget) * 100)))
          : 0;
        goalBarLabel = `${currency(totalCappedSpent)} / ${currency(totalTarget)}`;
      }
    } else {
      const targetSpend = parseMaskedBrl(campaign.targetSpendMasked);
      const curSpend = Number(progress.totalSpent || 0);
      if (targetSpend > 0) {
        goalPercent = progress.goalAchieved ? 100 : curSpend > 0 ? Math.min(99, Math.max(1, Math.round((curSpend / targetSpend) * 100))) : 0;
        goalBarLabel = `${currency(curSpend)} / ${campaign.targetSpendMasked || currency(targetSpend)}`;
      }
    }
  }

  return (
    <>
      {!rank && <section className={panel}>
        <h2 className="flex items-center gap-2 font-extrabold">
          <Target className="h-4 w-4 text-purple-600 dark:text-purple-300" aria-hidden="true" /> Seu progresso
        </h2>
        <div className="mt-3 rounded-2xl border border-purple-200/70 bg-gradient-to-br from-purple-50 to-indigo-50/70 px-4 py-3.5 dark:border-purple-800/50 dark:from-purple-950/60 dark:to-indigo-950/40">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <p className="text-2xl font-black tracking-tight text-purple-900 dark:text-purple-100">
                {draw
                  ? `${myTickets.toLocaleString('pt-BR')} ${myTickets === 1 ? 'ticket' : 'tickets'}`
                  : referral
                  ? (progress.referralsCount || 0)
                  : currency(progress.totalSpent)}
              </p>
              <p className="text-xs font-semibold text-purple-700/90 dark:text-purple-300">
                {draw
                  ? referral
                    ? `Seus tickets · ${progress.referralsCount || 0} ${(progress.referralsCount || 0) === 1 ? 'indicação válida' : 'indicações válidas'}`
                    : `Seus tickets · ${currency(progress.totalSpent)} em compras válidas`
                  : referral
                  ? 'Indicações válidas'
                  : 'Compras válidas'}
              </p>
            </div>
            {goalPercent !== null && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold tabular-nums ${
                  progress.goalAchieved || goalPercent >= 100
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-purple-600/15 text-purple-800 dark:bg-purple-400/15 dark:text-purple-200'
                }`}
              >
                {goalPercent}%
              </span>
            )}
          </div>
          {goalPercent !== null && (
            <div className="mt-3">
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-purple-900/90 dark:text-purple-200">
                <span className="tabular-nums">{goalBarLabel}</span>
              </div>
              <div
                className="h-3 w-full overflow-hidden rounded-full bg-purple-200/90 dark:bg-purple-900/70"
                role="progressbar"
                aria-valuenow={goalPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    progress.goalAchieved || goalPercent >= 100
                      ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                      : 'bg-gradient-to-r from-purple-600 to-indigo-500 dark:from-purple-400 dark:to-indigo-400'
                  }`}
                  style={{ width: `${goalPercent}%` }}
                />
              </div>
            </div>
          )}
          {referral && progress.pendingReferralsCount > 0 && <p className="mt-2 text-xs font-medium text-purple-800 dark:text-purple-200">{progress.pendingReferralsCount} aguardando validação.</p>}
          {draw && (
            <p className="mt-2 text-xs font-semibold text-purple-800 dark:text-purple-200">
              {eligible
                ? `Você está concorrendo com ${myTickets.toLocaleString('pt-BR')} ${myTickets === 1 ? 'ticket' : 'tickets'}. ${drawNextTicketHint}`
                : drawNextTicketHint || 'Você ainda não possui tickets neste sorteio.'}
            </p>
          )}
          {!draw && progress.goalAchieved && <p className="mt-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">Meta atingida.</p>}
        </div>
        {campaign.perProductGoalEnabled && scope.length > 0 && (
          <div className="mt-3 space-y-2.5" aria-label="Progresso por produto ou categoria">
            {scope.map((rule) => {
              const targetVal = parseMaskedBrl(rule.target);
              const spentVal = Number(rule.spent || 0);
              const itemDone = targetVal > 0 && spentVal >= targetVal;
              const itemPercent = targetVal > 0
                ? (itemDone ? 100 : spentVal > 0 ? Math.min(99, Math.max(1, Math.round((spentVal / targetVal) * 100))) : 0)
                : 0;
              return (
                <div
                  key={rule.key}
                  className="rounded-xl border border-purple-100 bg-white/80 p-3 dark:border-purple-900/50 dark:bg-purple-950/30"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-xs font-bold text-slate-800 dark:text-purple-100">
                      {rule.name}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5 text-xs tabular-nums">
                      <span className="font-bold text-purple-800 dark:text-purple-200">
                        {currency(spentVal)}
                      </span>
                      {rule.target && (
                        <span className="text-slate-500 dark:text-purple-300/70">
                          / {rule.target}
                        </span>
                      )}
                      {targetVal > 0 && (
                        <span
                          className={`ml-1 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                            itemDone
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-purple-100 text-purple-800 dark:bg-purple-900/60 dark:text-purple-200'
                          }`}
                        >
                          {itemPercent}%
                        </span>
                      )}
                    </div>
                  </div>
                  {targetVal > 0 && (
                    <div
                      className="mt-2 h-2 w-full overflow-hidden rounded-full bg-purple-100 dark:bg-purple-900/60"
                      role="progressbar"
                      aria-valuenow={itemPercent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          itemDone
                            ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                            : 'bg-gradient-to-r from-purple-600 to-indigo-500 dark:from-purple-400 dark:to-indigo-400'
                        }`}
                        style={{ width: `${itemPercent}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>}
      <section className={panel}>
        <h2 className="font-extrabold">Como participar</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700 dark:text-purple-100/90">
          {referral ? (
            <>
              <li>Convide novos clientes com seu link de indicação.</li>
              {campaign.referralRequireSpend && <li>O indicado precisa pagar {campaign.referralMinSpendMasked} em Pix para validar o convite.</li>}
              {!draw && !rank && <li>A meta é de {campaign.targetReferralsCount} indicação(ões) válida(s).</li>}
            </>
          ) : (
            <>
              <li>Contam somente os valores pagos em Pix durante a campanha.</li>
              {!scope.length && <li>Todos os produtos elegíveis da loja contam.</li>}
              {!draw && !rank && !campaign.perProductGoalEnabled && <li>A meta é de {campaign.targetSpendMasked} em compras válidas.</li>}
              {!rank && campaign.perProductGoalEnabled && <li>Atinja a meta de cada item listado no seu progresso.</li>}
            </>
          )}
          {draw && (
            <li>
              {referral
                ? drawUnitRefs === 1
                  ? 'Cada indicação válida gera 1 ticket. Quanto mais tickets, maior sua chance no sorteio.'
                  : `A cada ${drawUnitRefs} indicações válidas você ganha 1 ticket. Quanto mais tickets, maior sua chance no sorteio.`
                : drawUnitSpend > 0
                ? `A cada ${currency(drawUnitSpend)} em compras válidas você ganha 1 ticket. Quanto mais tickets, maior sua chance no sorteio.`
                : 'Uma compra válida garante participação no sorteio após o encerramento.'}
            </li>
          )}
          {rank && <li>Os primeiros colocados ganham os prêmios indicados abaixo.</li>}
        </ul>
        {scope.length > 0 && (
          <div className="mt-3 border-t border-purple-100 pt-3 dark:border-purple-900/40">
            <h3 className="text-xs font-bold">{campaign.eligibleScope === 'product' ? 'Produtos participantes' : 'Categorias participantes'}</h3>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {scope.map(({ key, name }) => <li className="max-w-full break-words rounded-lg bg-purple-50 px-2.5 py-1 text-xs font-semibold text-purple-900 dark:bg-purple-950/60 dark:text-purple-200" key={key}>{name}</li>)}
            </ul>
          </div>
        )}
      </section>
    </>
  );
}

function ClaimPrize({ claim, user, onRedeemed, showCampaign = false }) {
  const isPix = claim.reward?.kind === 'pix';
  const knownProxy = !isPix && /^(proxy|recargas?)$/i.test(claim.productCategory || '');
  const [mode, setMode] = useState('');
  const [target, setTarget] = useState('');
  const [house, setHouse] = useState('');
  const [pixKeyType, setPixKeyType] = useState('cpf_cnpj');
  const [pixKey, setPixKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const { data: options, error: optionsError, mutate: refreshOptions } = useSWR(
    mode && !knownProxy && !isPix && claim.redemptionStatus === "pending_redemption" ? ["campaign-redemption", user.uid, claim.id] : null,
    () => campaignRequest(user, "/api/campaigns/redeem?claimId=" + encodeURIComponent(claim.id)),
    { revalidateOnFocus: false },
  );
  const isProxy = !isPix && (knownProxy || options?.redemptionType === "proxy");
  const houses = options?.houses || [];
  const selectedHouse = houses.includes(house) ? house : houses.length === 1 ? houses[0] : "";
  const { data, error: proxyError, isLoading } = useSWR(isProxy && mode === 'recharge' ? ['campaign-proxies', user.uid] : null, () => fetchProxyAccountState());
  const status = {
    delivery_pending: 'Entrega pendente',
    credited: 'Prêmio entregue',
    pix_requested: 'Chave Pix enviada · Aguardando pagamento',
    completed: isPix ? 'Pix pago' : 'Prêmio entregue',
    in_service: 'Resgate em andamento',
    failed: 'Entrega pendente. Fale com o suporte.',
    cancelled_refund: 'Prêmio cancelado',
  }[claim.redemptionStatus];

  async function redeem(event) {
    event.preventDefault();
    if (isPix) {
      if (!pixKey.trim()) return;
    } else if (!isProxy && !selectedHouse) {
      return;
    }
    setError('');
    setBusy(true);
    try {
      await campaignRequest(user, '/api/campaigns/redeem', {
        claimId: claim.id,
        ...(isPix
          ? { redemptionType: 'pix', pixKey: pixKey.trim(), pixKeyType }
          : isProxy
          ? { proxyAction: mode, proxyId: mode === 'recharge' ? target : undefined }
          : { customLink: target.trim(), house: selectedHouse }),
      });
      setDone(true);
      await onRedeemed();
    } catch (err) {
      setError(err.message);
      if (!isProxy && !isPix) void refreshOptions();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
      {showCampaign && <p className="mb-1 text-xs text-slate-600 dark:text-purple-200/75">{claim.campaignName}</p>}
      <p className="text-sm font-semibold">{rewardText(claim.reward)}</p>
      {claim.redemptionStatus === "credited" && /^raspadinha/i.test(claim.productCategory || "") && (
        <Link to="/draws" className="mt-1 inline-block text-sm font-semibold underline">Abrir raspadinhas</Link>
      )}
      {status || done ? (
        <div className="mt-1 space-y-1">
          <p className="text-sm">{status || (isPix ? 'Chave Pix enviada.' : 'Resgate solicitado.')}</p>
          {isPix && claim.pixKey && (
            <p className="break-all text-xs text-slate-600 dark:text-purple-200/80">
              Chave informada: <span className="font-mono font-semibold">{claim.pixKey}</span>
            </p>
          )}
        </div>
      ) : claim.redemptionStatus === 'pending_redemption' && (
        mode ? (
          isPix ? (
            <form onSubmit={redeem} className="mt-3 grid gap-2">
              <label className="grid gap-1 text-sm">
                Tipo da chave
                <select className={input} value={pixKeyType} onChange={(e) => setPixKeyType(e.target.value)}>
                  <option value="cpf_cnpj">CPF / CNPJ</option>
                  <option value="phone">Telefone</option>
                  <option value="email">E-mail</option>
                  <option value="random">Chave aleatória</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Chave Pix
                <input
                  className={input}
                  type="text"
                  required
                  placeholder="Digite sua chave Pix"
                  value={pixKey}
                  onChange={(e) => setPixKey(e.target.value)}
                />
              </label>
              {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
              <button className={primary} disabled={busy || !pixKey.trim()}>
                {busy ? 'Enviando…' : 'Enviar chave Pix'}
              </button>
            </form>
          ) : !isProxy && optionsError ? (
            <div className="mt-3 space-y-2">
              <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{optionsError.message}</p>
              <button type="button" className={primary} onClick={() => void refreshOptions()}>Tentar novamente</button>
            </div>
          ) : !isProxy && !options ? (
            <p className="mt-3 text-sm" role="status">Carregando casas disponíveis…</p>
          ) : <form onSubmit={redeem} className="mt-3 grid gap-2">
            {isProxy ? (
              <>
                <label className="grid gap-1 text-sm">
                  Entrega do proxy
                  <select className={input} value={mode} onChange={(e) => { setMode(e.target.value); setTarget(''); }}>
                    <option value="purchase">Criar novo proxy</option>
                    <option value="recharge">Recarregar meu proxy</option>
                  </select>
                </label>
                {mode === 'recharge' && <label className="grid gap-1 text-sm">
                  Selecione o proxy
                  <select className={input} value={target} required onChange={(e) => setTarget(e.target.value)}>
                    <option value="">{isLoading ? 'Carregando…' : proxyError ? 'Não foi possível carregar' : 'Escolha um proxy'}</option>
                    {(data?.proxies || []).map((proxy) => <option key={proxy.id} value={proxy.id}>{proxy.label || proxy.name || proxy.username || 'Proxy'}</option>)}
                  </select>
                </label>}
              </>
            ) : (
              <>
                <label className="grid gap-1 text-sm">
                  Casa
                  <select className={input} value={selectedHouse} onChange={(event) => setHouse(event.target.value)} required>
                    <option value="">Selecione a casa</option>
                    {houses.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-sm">
                  Link de destino
                  <input className={input} type="text" required value={target} onChange={(event) => setTarget(event.target.value)} />
                </label>
              </>
            )}
            {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
            <button className={primary} disabled={busy || (isProxy ? mode === 'recharge' && !target : !selectedHouse || !target.trim())}>
              {busy ? 'Enviando…' : 'Confirmar resgate'}
            </button>
          </form>
        ) : <button type="button" className={`mt-3 ${primary}`} onClick={() => setMode(isPix ? 'pix' : 'purchase')}>{isPix ? 'Informar chave Pix' : 'Resgatar prêmio'}</button>
      )}
    </div>
  );
}

export default function Campaigns() {
  const { campaignId } = useParams();
  const { currentUser, userProfile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const tab = searchParams.get('aba') === 'premios' ? 'prizes' : searchParams.get('aba') === 'passadas' ? 'past' : 'active';
  const [winnerLimit, setWinnerLimit] = useState(20);
  const path = campaignId ? `/api/campaigns/me?id=${encodeURIComponent(campaignId)}` : '/api/campaigns/me?view=' + (tab === 'prizes' ? 'prizes' : 'list');
  const { data, error, isLoading, mutate } = useSWR(currentUser?.uid ? ['customer-campaigns', currentUser.uid, path] : null,
    () => campaignRequest(currentUser, path), { revalidateOnFocus: false });
  const backFromPast = data?.phase === 'past' || location.state?.campaignTab === 'past';
  if (isLoading || error) return <div className="space-y-4">
    {campaignId ? <CampaignBack past={backFromPast} /> : <h1 className="text-lg font-bold">Campanhas</h1>}
    {error ? <div className={panel} role="alert">
      <p>{error.message}</p><button type="button" className={`mt-3 ${primary}`} onClick={() => void mutate()}>Tentar novamente</button>
    </div> : <p className={panel} role="status">Carregando campanhas…</p>}
  </div>;

  if (!campaignId) {
    const items = (data?.campaigns || []).filter((campaign) => campaign.phase === tab);
    return (
      <div className="space-y-4 animate-in fade-in duration-200">
        <header className="relative overflow-hidden rounded-3xl border border-purple-500/30 bg-gradient-to-tr from-purple-950 via-purple-800 to-indigo-800 p-5 text-white shadow-lg shadow-purple-900/15">
          <div className="pointer-events-none absolute -right-8 -top-12 h-44 w-44 rounded-full bg-fuchsia-400/25 blur-3xl" aria-hidden="true" />
          <div className="relative flex items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Campanhas</h1>
              <p className="mt-1 text-sm text-purple-100">Veja as campanhas abertas e os resultados.</p>
            </div>
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-white/20 bg-white/10 text-amber-200">
              <Trophy className="h-6 w-6" aria-hidden="true" />
            </span>
          </div>
        </header>
        <div className="grid grid-cols-3 gap-1 rounded-2xl border border-purple-100 bg-purple-50 p-1 dark:border-purple-900/50 dark:bg-purple-950/45" role="group" aria-label="Filtrar campanhas">
          {[['active', 'Ativas'], ['past', 'Encerradas'], ['prizes', 'Meus prêmios']].map(([value, label]) => (
            <button key={value} type="button" aria-pressed={tab === value}
              onClick={() => setSearchParams(value === 'prizes' ? { aba: 'premios' } : value === 'past' ? { aba: 'passadas' } : {}, { replace: true })}
              className={`min-h-10 rounded-xl px-2 text-sm font-bold transition-colors ${tab === value ? 'bg-purple-700 text-white shadow-sm' : 'text-purple-900 hover:bg-purple-100 dark:text-purple-200 dark:hover:bg-purple-900/60'}`}>{label}</button>
          ))}
        </div>
        {tab === 'prizes' ? (
          <section className={panel + " space-y-3"}>
            {data?.myPrizes?.length ? data.myPrizes.map((claim) => (
              <ClaimPrize key={claim.id} claim={claim} user={currentUser} onRedeemed={mutate} showCampaign />
            )) : <p className="py-4 text-center text-sm">Você ainda não ganhou prêmios.</p>}
          </section>
        ) : items.length === 0 ? (
          <div className={`${panel} py-7 text-center`}>
            <CalendarDays className="mx-auto mb-2 h-6 w-6 text-purple-500" aria-hidden="true" />
            <p className="text-sm font-semibold">{tab === 'active' ? 'Nenhuma campanha ativa agora.' : 'Ainda não há campanhas encerradas.'}</p>
          </div>
        ) : <ul className="space-y-2.5">{items.map((campaign) => <CampaignCard key={campaign.id} campaign={campaign} />)}</ul>}
      </div>
    );
  }

  if (!data) return null;
  const { campaign, phase, winners, resultsPending, myProgress, myPrizes, privateRanking } = data;
  const profileName = userProfile?.displayName || currentUser?.displayName;
  const customerName = typeof profileName === 'string' && !profileName.includes('@') ? profileName.trim() || 'Você' : 'Você';
  const goals = !campaign.category.endsWith('_rank') && !campaign.category.endsWith('_draw');
  const prizes = (goals ? campaign.autoRewards : campaign.rankRewards) || [];
  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      <CampaignBack past={backFromPast} />
      <header className={`relative overflow-hidden rounded-3xl border p-5 text-white shadow-lg ${phase === 'past'
        ? 'border-slate-600/50 bg-gradient-to-tr from-slate-950 via-slate-800 to-indigo-950'
        : 'border-purple-500/30 bg-gradient-to-tr from-purple-950 via-purple-800 to-indigo-800'}`}>
        <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-purple-400/30 blur-3xl" aria-hidden="true" />
        <div className="relative">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-purple-100">{labels[campaign.category]}</span>
            <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${phase === 'past' ? 'bg-white/15 text-white' : 'bg-emerald-200 text-emerald-950'}`}>
              {phase === 'past' ? 'Encerrada' : 'Ativa'}
            </span>
          </div>
          <h2 className="mt-2 break-words text-2xl font-black leading-tight sm:text-3xl">{campaign.name}</h2>
          {campaign.description && <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-purple-50">{campaign.description}</p>}
          {phase === 'active'
            ? <CampaignCountdown key={campaign.id} campaign={campaign} onEnd={mutate} />
            : <p className="mt-4 flex items-start gap-2 rounded-xl bg-white/10 px-3 py-2.5 text-sm font-semibold">
              <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-purple-200" aria-hidden="true" />
              <span>{day(campaign.endDate)} às {campaign.endTime || '23:59'} <span className="font-normal text-purple-200">(Brasília)</span></span>
            </p>}
        </div>
      </header>
      {Array.isArray(privateRanking) && (
        <PrivateRanking
          rows={privateRanking}
          customerName={customerName}
          referral={campaign.category.startsWith('referral_')}
          draw={campaign.category.endsWith('_draw')}
        />
      )}
      {phase === 'past' && <section className={panel}>
        <h2 className="flex items-center gap-2 font-extrabold"><Users className="h-4 w-4 text-purple-600 dark:text-purple-300" aria-hidden="true" /> Ganhadores</h2>
        {resultsPending ? <p className="mt-2 text-sm">O resultado ainda está em apuração. <button className="underline" onClick={() => void mutate()}>Atualizar</button></p>
          : winners.length ? <ol className="mt-3 divide-y divide-purple-100 overflow-hidden rounded-xl border border-purple-100 dark:divide-purple-900/40 dark:border-purple-900/40">
            {winners.slice(0, winnerLimit).map((winner, index) => <li className="flex min-w-0 items-start gap-2.5 px-3 py-2.5 text-sm" key={index}>
              {winner.position && <span className="rounded-lg bg-purple-100 px-2 py-1 text-xs font-extrabold text-purple-900 dark:bg-purple-950 dark:text-purple-100">{winner.position}º</span>}
              <div className="min-w-0 break-words">
                <strong>{winner.displayName}</strong>
                <p className="text-xs text-slate-600 dark:text-purple-200/75">{winner.prizes.join(' · ')}</p>
              </div>
            </li>)}
          </ol> : <p className="mt-2 text-sm">Esta campanha terminou sem ganhadores.</p>}
        {winners.length > winnerLimit && <button className="mt-2 text-sm font-semibold underline" onClick={() => setWinnerLimit((count) => count + 20)}>Ver mais ganhadores</button>}
      </section>}
      <PrizeTable prizes={prizes} goals={goals} />
      <RulesAndProgress campaign={campaign} progress={myProgress} />
      {myPrizes.length > 0 && <section className={`${panel} space-y-3`}>
        <h2 className="font-bold">Seus prêmios</h2>
        {myPrizes.map((claim) => <ClaimPrize key={claim.id} claim={claim} user={currentUser} onRedeemed={mutate} />)}
      </section>}
    </div>
  );
}
