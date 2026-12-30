import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Cell,
} from 'recharts';
import {
  CheckSquare,
  Square,
  ArrowRight,
  Landmark,
  TrendingUp,
  Building2,
  Sparkles,
  Receipt,
  Undo2,
} from 'lucide-react';
import { api, newIdempotencyKey, type ReconciliationReport } from '../lib/api.ts';
import type { GameRecord } from '../shared/types.ts';
import { formatMoney, unitsToDisplayNumber } from '../shared/money.ts';
import { canStartGame, computePlayerMetrics } from '../shared/rules.ts';
import {
  AnimatedNumber,
  Button,
  Card,
  Notice,
  SectionHeader,
  useChartTheme,
  type AppTheme,
} from '../components/ui.tsx';

export function Dashboard({
  game,
  reconciliation,
  theme = 'midnight',
  onNavigate,
  onGameUpdated,
  onToast,
}: {
  game: GameRecord;
  reconciliation: ReconciliationReport | null;
  theme?: AppTheme;
  onNavigate: (view: string) => void;
  onGameUpdated: (g: GameRecord) => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const chartTheme = useChartTheme(theme);
  const [busy, setBusy] = useState(false);

  const activePlayers = useMemo(() => game.players.filter((p) => p.status === 'ACTIVE'), [game.players]);

  const metricsList = useMemo(
    () =>
      activePlayers.map((p) => ({
        player: p,
        metrics: computePlayerMetrics(game, p),
      })),
    [game, activePlayers]
  );

  const totalPlayerCash = activePlayers.reduce((s, p) => s + p.cashUnits, 0);
  const ownedProps = game.properties.filter((p) => p.ownerPlayerId !== null);
  const totalPropertyValue = ownedProps.reduce((s, p) => s + p.purchasePriceUnits, 0);
  const committedStocks = game.stockHistory.filter((s) => s.status === 'COMMITTED');
  const totalStockInvested = committedStocks.reduce((s, x) => s + x.investmentUnits, 0);
  const totalStockNet = committedStocks.reduce((s, x) => s + x.deltaUnits, 0);

  const lowReserve = game.bankBalanceUnits < game.bankRules.minReserveWarningUnits;
  const startCheck = canStartGame(game);
  const currentTurnPlayer =
    activePlayers.length > 0 ? activePlayers[game.currentTurnPlayerIndex % activePlayers.length] : null;

  const chartData = useMemo(
    () =>
      metricsList.map((m) => ({
        name: m.player.name,
        cash: unitsToDisplayNumber(m.player.cashUnits),
        netWorth: unitsToDisplayNumber(m.metrics.netWorthUnits),
        color: m.player.color,
      })),
    [metricsList]
  );

  const recentTx = useMemo(() => [...game.transactions].reverse().slice(0, 8), [game.transactions]);

  const sortedStandings = useMemo(
    () => [...metricsList].sort((a, b) => b.metrics.netWorthUnits - a.metrics.netWorthUnits),
    [metricsList]
  );

  const toggleCheck = async (key: keyof GameRecord['checklist'], label: string) => {
    setBusy(true);
    try {
      const res = await api.updateRules(game.id, {
        checklist: { [key]: !game.checklist[key] },
        note: `Setup checklist toggled: ${label}`,
      });
      onGameUpdated(res.game);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update checklist.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartGame = async () => {
    setBusy(true);
    try {
      const res = await api.startGame(game.id, newIdempotencyKey('start'));
      onGameUpdated(res.game);
      onToast('success', 'Game started and decks shuffled securely on the server.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Cannot start game.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={game.name}
        subtitle={`Status: ${game.status} · Rule version v${game.ruleVersion}${
          game.turnTrackingEnabled && currentTurnPlayer
            ? ` · Round ${game.currentRound} · Current turn: ${currentTurnPlayer.name}`
            : ''
        }`}
        action={
          <>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('board')}>
              Open Board
            </Button>
            <Button variant="gold" size="sm" onClick={() => onNavigate('stock')}>
              Stock Simulator
            </Button>
            <Button variant="primary" size="sm" onClick={() => onNavigate('events')}>
              Event / Tax Draw
            </Button>
          </>
        }
      />

      {lowReserve && (
        <Notice
          tone="warning"
          title="Low bank reserve warning"
          action={
            <Button variant="secondary" size="sm" onClick={() => onNavigate('banking')}>
              Fund Bank
            </Button>
          }
        >
          Current reserve is <span className="num font-semibold text-amber-800 dark:text-amber-200">{formatMoney(game.bankBalanceUnits)}</span>, below your warning
          threshold of <span className="num">{formatMoney(game.bankRules.minReserveWarningUnits)}</span>.
        </Notice>
      )}

      {reconciliation && !reconciliation.balanced && (
        <Notice tone="danger" title="Ledger discrepancy detected">
          {reconciliation.discrepancies.slice(0, 2).join(' ')}
        </Notice>
      )}

      {(() => {
        const customPctCount = Object.keys(game.rentRules.propertyPercentOverrides ?? {}).length;
        const customFixedCount = Object.keys(game.rentRules.propertyOverrides ?? {}).length;
        const totalCustom = customPctCount + customFixedCount;
        const isDefaultGlobal = Math.abs(game.rentRules.baseRentPercent - 10) < 1e-9;
        return (
          <Notice
            tone="info"
            title={`Active Rent Policy: ${isDefaultGlobal ? 'Default 10%' : `Global ${game.rentRules.baseRentPercent}%`}${
              totalCustom > 0 ? ` · ${totalCustom} custom override${totalCustom === 1 ? '' : 's'}` : ''
            }`}
            action={
              <Button variant="cyan" size="sm" onClick={() => onNavigate('rent')}>
                Rent Settings
              </Button>
            }
          >
            All 37 company properties automatically calculate rent (paid to{' '}
            {game.rentRules.payOwnerDirectly ? 'the property owner' : 'the Central Bank'}). Edit global or per-property rates anytime.
          </Notice>
        );
      })()}

      {/* Pre-game Setup Checklist Gate */}
      {game.status === 'SETUP' && (
        <Card tone="gold">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-amber-700/20 dark:border-[#E6C068]/20">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Pre-Game Setup Checklist
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Confirm all rules and proposed defaults before starting. Critical settings lock once play begins.
              </p>
            </div>
            <Button variant="gold" disabled={!startCheck.ready || busy} onClick={handleStartGame}>
              Start Game
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mt-4">
            {[
              { key: 'playersReady' as const, label: 'Players & starting balances ready', link: 'players' },
              { key: 'bankReserveConfirmed' as const, label: 'Bank reserve & policy confirmed', link: 'banking' },
              { key: 'rentRulesConfirmed' as const, label: 'Custom rent rules confirmed', link: 'rent' },
              { key: 'upgradeRulesConfirmed' as const, label: 'Upgrade rules reviewed (proposed)', link: 'upgrades' },
              { key: 'eventDeckConfirmed' as const, label: '50 Business Event cards reviewed', link: 'events' },
              { key: 'taxDeckConfirmed' as const, label: '40 Tax/Penalty cards reviewed', link: 'events' },
              { key: 'stockFixedRulesAcknowledged' as const, label: 'Fixed 60/40 Stock rules acknowledged', link: 'stock' },
            ].map((item) => {
              const checked = game.checklist[item.key];
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-2 glass-subtle rounded-xl px-3 py-2.5 min-h-[44px]"
                >
                  <button
                    onClick={() => toggleCheck(item.key, item.label)}
                    disabled={busy}
                    className="flex items-center gap-2 text-left text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer"
                  >
                    {checked ? (
                      <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                    )}
                    <span>{item.label}</span>
                  </button>
                  <button
                    onClick={() => onNavigate(item.link)}
                    className="text-xs font-medium text-amber-700 dark:text-[#E6C068] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Review
                  </button>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Animated KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card tone="gold" interactive>
          <p className="text-xs font-medium text-amber-800 dark:text-[#E6C068]/90">Central Bank Reserve</p>
          <p className={`num text-2xl font-semibold mt-1.5 ${lowReserve ? 'text-amber-700 dark:text-amber-300' : 'text-slate-900 dark:text-white'}`}>
            <AnimatedNumber
              value={game.bankBalanceUnits}
              format={(v) => formatMoney(Math.round(v), { compact: true })}
            />
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Opening <span className="num text-slate-800 dark:text-slate-300">{formatMoney(game.bankOpeningReserveUnits, { compact: true })}</span>
          </p>
        </Card>
        <Card interactive>
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Total Player Cash</p>
          <p className="num text-2xl font-semibold text-slate-900 dark:text-white mt-1.5">
            <AnimatedNumber
              value={totalPlayerCash}
              format={(v) => formatMoney(Math.round(v), { compact: true })}
            />
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            <span className="num font-medium text-blue-700 dark:text-blue-300">{activePlayers.length}</span> active players
          </p>
        </Card>
        <Card interactive>
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Properties Owned</p>
          <p className="num text-2xl font-semibold text-slate-900 dark:text-white mt-1.5">
            <AnimatedNumber value={ownedProps.length} format={(v) => `${Math.round(v)} / 37`} />
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Purchase value <span className="num text-slate-800 dark:text-slate-200">{formatMoney(totalPropertyValue, { compact: true })}</span>
          </p>
        </Card>
        <Card tone={totalStockNet > 0 ? 'profit' : totalStockNet < 0 ? 'loss' : 'default'} interactive>
          <p className="text-xs font-medium text-slate-700 dark:text-slate-300">Stock Simulator Net</p>
          <p
            className={`num text-2xl font-semibold mt-1.5 ${
              totalStockNet > 0
                ? 'text-emerald-700 dark:text-emerald-300'
                : totalStockNet < 0
                ? 'text-rose-700 dark:text-rose-300'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            <AnimatedNumber
              value={totalStockNet}
              format={(v) => formatMoney(Math.round(v), { showSign: true, compact: true })}
            />
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Invested <span className="num text-slate-800 dark:text-slate-200">{formatMoney(totalStockInvested, { compact: true })}</span> ·{' '}
            <span className="num text-slate-800 dark:text-slate-200">{committedStocks.length}</span> trades
          </p>
        </Card>
      </div>

      {/* Main Split: Standings & Cash Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <Card className="lg:col-span-7 overflow-hidden" padding="p-0">
          <div className="px-5 py-4 border-b border-blue-900/10 dark:border-blue-200/12 flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">Player Standings</h3>
            <button
              onClick={() => onNavigate('leaderboard')}
              className="text-xs font-medium text-blue-700 dark:text-blue-300 hover:underline cursor-pointer"
            >
              Full Leaderboard
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-600 dark:text-slate-400 border-b border-blue-900/10 dark:border-blue-200/12 glass-table-head">
                  <th className="py-2.5 px-5 font-medium">Player</th>
                  <th className="py-2.5 px-3 font-medium text-right">Cash</th>
                  <th className="py-2.5 px-3 font-medium text-right">Props</th>
                  <th className="py-2.5 px-3 font-medium text-right">Stock Net</th>
                  <th className="py-2.5 px-5 font-medium text-right">Net Worth</th>
                </tr>
              </thead>
              <tbody>
                {sortedStandings.map(({ player, metrics }) => (
                  <tr
                    key={player.id}
                    onClick={() => onNavigate(`players:${player.id}`)}
                    className="border-b border-blue-900/8 dark:border-blue-200/10 last:border-0 hover:bg-blue-600/5 dark:hover:bg-blue-400/8 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-8 h-8 rounded-lg text-[11px] font-semibold text-white flex items-center justify-center shrink-0 ring-1 ring-white/30"
                          style={{ backgroundColor: player.color }}
                        >
                          {player.avatarInitials}
                        </span>
                        <div>
                          <p className="font-medium text-slate-900 dark:text-white">{player.name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">Space #{player.position}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right num text-slate-800 dark:text-slate-200 font-medium">
                      {formatMoney(player.cashUnits, { compact: true })}
                    </td>
                    <td className="py-3 px-3 text-right num text-slate-700 dark:text-slate-300">{metrics.propertyCount}</td>
                    <td
                      className={`py-3 px-3 text-right num font-medium ${
                        metrics.stockNetUnits > 0
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : metrics.stockNetUnits < 0
                          ? 'text-rose-700 dark:text-rose-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {formatMoney(metrics.stockNetUnits, { showSign: true, compact: true })}
                    </td>
                    <td className="py-3 px-5 text-right num font-semibold text-amber-700 dark:text-[#E6C068]">
                      {formatMoney(metrics.netWorthUnits, { compact: true })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="lg:col-span-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Net Worth Distribution (M USD)
            </h3>
          </div>
          <div className="flex-1 min-h-[240px]">
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: chartTheme.axis }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: chartTheme.axis }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val: unknown) => [`${Number(val).toFixed(2)} M USD`, 'Net Worth']}
                    contentStyle={{
                      backgroundColor: chartTheme.tooltipBg,
                      borderRadius: 12,
                      borderColor: chartTheme.tooltipBorder,
                      color: chartTheme.tooltipText,
                      fontSize: 12,
                    }}
                    itemStyle={{ color: chartTheme.tooltipItem }}
                    cursor={{ fill: chartTheme.cursor }}
                  />
                  <Bar dataKey="netWorth" name="Net Worth" radius={[8, 8, 0, 0]} maxBarSize={44}>
                    {chartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} fillOpacity={0.92} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[240px] flex items-center justify-center text-sm text-slate-500">
                Add players to view distribution
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Bank & Transfer', view: 'banking', icon: Landmark, accent: 'text-amber-700 dark:text-[#E6C068]' },
          { label: 'Properties', view: 'properties', icon: Building2, accent: 'text-blue-600 dark:text-blue-300' },
          { label: 'Stock Trade', view: 'stock', icon: TrendingUp, accent: 'text-emerald-600 dark:text-emerald-300' },
          { label: 'Business Event', view: 'events', icon: Sparkles, accent: 'text-indigo-600 dark:text-indigo-300' },
          { label: 'Tax / Penalty', view: 'events:tax', icon: Receipt, accent: 'text-rose-600 dark:text-rose-300' },
          { label: 'Undo Centre', view: 'undo', icon: Undo2, accent: 'text-slate-600 dark:text-slate-300' },
        ].map((q) => {
          const Icon = q.icon;
          return (
            <button
              key={q.label}
              onClick={() => onNavigate(q.view)}
              className="group glass-panel glass-panel-hover flex flex-col items-start gap-2.5 p-4 min-h-[76px] rounded-2xl cursor-pointer text-left active:scale-[0.98]"
            >
              <Icon className={`w-4 h-4 ${q.accent} transition-transform duration-150 group-hover:scale-110`} />
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{q.label}</span>
            </button>
          );
        })}
      </div>

      {/* Recent Activity */}
      <Card padding="p-0" className="overflow-hidden">
        <div className="px-5 py-4 border-b border-blue-900/10 dark:border-blue-200/12 flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">Recent Transactions</h3>
          <button
            onClick={() => onNavigate('ledger')}
            className="text-xs font-medium text-blue-700 dark:text-blue-300 hover:underline cursor-pointer"
          >
            View Full Ledger
          </button>
        </div>
        <div className="divide-y divide-blue-900/8 dark:divide-blue-200/10">
          {recentTx.length === 0 ? (
            <p className="px-5 py-8 text-sm text-slate-500 dark:text-slate-400 text-center">No transactions recorded yet.</p>
          ) : (
            recentTx.map((tx) => (
              <div
                key={tx.id}
                className="px-5 py-3 flex items-center justify-between gap-4 text-sm hover:bg-blue-600/4 dark:hover:bg-white/4 transition-colors"
              >
                <div className="min-w-0">
                  <p
                    className={`font-medium truncate ${
                      tx.status === 'REVERSED'
                        ? 'line-through text-slate-400 dark:text-slate-500'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {tx.summary}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    #{tx.seq} · {tx.type.replace(/_/g, ' ')} · {new Date(tx.createdAt).toLocaleTimeString()}
                    {tx.status === 'REVERSED' ? ' · Reversed' : ''}
                  </p>
                </div>
                <span className="num text-xs font-semibold text-amber-700 dark:text-[#E6C068] whitespace-nowrap shrink-0">
                  {formatMoney(tx.amountUnits, { compact: true })}
                </span>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
