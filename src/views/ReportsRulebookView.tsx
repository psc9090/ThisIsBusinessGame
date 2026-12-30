import React, { useMemo, useState } from 'react';
import { Trophy, Printer, Download } from 'lucide-react';
import { formatMoney } from '../shared/money.ts';
import { computePlayerMetrics } from '../shared/rules.ts';
import type { GameRecord } from '../shared/types.ts';
import { AnimatedNumber, Button, Card, SectionHeader, downloadCsv } from '../components/ui.tsx';

export function LeaderboardReportsView({ game }: { game: GameRecord }) {
  const [rankBy, setRankBy] = useState<'NET_WORTH' | 'CASH'>('NET_WORTH');

  const rows = useMemo(() => {
    const list = game.players
      .filter((p) => p.status === 'ACTIVE')
      .map((player) => ({ player, m: computePlayerMetrics(game, player) }));
    return rankBy === 'CASH'
      ? list.sort((a, b) => b.player.cashUnits - a.player.cashUnits)
      : list.sort((a, b) => b.m.netWorthUnits - a.m.netWorthUnits);
  }, [game, rankBy]);

  const winner = rows[0] ?? null;

  const exportReportCsv = () => {
    downloadCsv(
      `report-${game.id}.csv`,
      ['Rank', 'Player', 'Cash (M)', 'Props Owned', 'Prop Value (M)', 'Upgrade Value (M)', 'Stock Net (M)', 'Events (M)', 'Taxes (M)', 'Net Worth (M)'],
      rows.map((r, i) => [
        i + 1,
        r.player.name,
        (r.player.cashUnits / 10_000).toFixed(4),
        r.m.propertyCount,
        (r.m.propertyPurchaseValueUnits / 10_000).toFixed(4),
        (r.m.upgradeValueUnits / 10_000).toFixed(4),
        (r.m.stockNetUnits / 10_000).toFixed(4),
        (r.m.eventRewardsUnits / 10_000).toFixed(4),
        (r.m.taxPaidUnits / 10_000).toFixed(4),
        (r.m.netWorthUnits / 10_000).toFixed(4),
      ])
    );
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={game.status === 'ENDED' ? 'End-Game Final Report' : 'Leaderboard & Financial Reports'}
        subtitle={`Net worth formula: Cash + Property Purchase Value${
          game.upgradeRules.includeInNetWorth && game.netWorthIncludesUpgrades ? ' + Upgrade Costs' : ''
        }. Stock returns are already reflected in cash (never double-counted).`}
        action={
          <div className="flex items-center gap-2 no-print">
            <Button variant="secondary" size="sm" onClick={exportReportCsv}>
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </Button>
            <Button variant="primary" size="sm" onClick={() => window.print()}>
              <Printer className="w-3.5 h-3.5" />
              Print Summary
            </Button>
          </div>
        }
      />

      {winner && (
        <Card tone="gold" className="relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-amber-500/15 dark:bg-[#E6C068]/20 border border-amber-500/35 dark:border-[#E6C068]/40 text-amber-700 dark:text-[#E6C068] flex items-center justify-center shrink-0 shadow-[0_0_24px_-6px_rgba(230,192,104,0.55)]">
                <Trophy className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs text-amber-700 dark:text-[#E6C068] font-medium tracking-wide uppercase">
                  {game.status === 'ENDED' ? 'Game Winner' : 'Current Leader'} · {rankBy === 'CASH' ? 'Cash' : 'Net Worth'}
                </p>
                <h3 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-0.5">
                  {winner.player.name}
                </h3>
              </div>
            </div>
            <div className="sm:text-right">
              <p className="text-xs text-slate-600 dark:text-slate-400">Net Worth</p>
              <p className="num text-3xl font-bold text-amber-700 dark:text-[#F3D88E]">
                <AnimatedNumber value={winner.m.netWorthUnits} format={(v) => formatMoney(Math.round(v))} />
              </p>
            </div>
          </div>
        </Card>
      )}

      <div className="flex items-center gap-1 p-1 glass-subtle rounded-xl w-fit no-print">
        <button
          onClick={() => setRankBy('NET_WORTH')}
          className={`px-3.5 py-2 min-h-[38px] text-xs font-medium rounded-lg transition-all cursor-pointer border ${
            rankBy === 'NET_WORTH'
              ? 'bg-blue-600/14 dark:bg-blue-500/22 text-blue-700 dark:text-sky-100 border-blue-500/35 dark:border-blue-400/45 shadow-[0_0_14px_-4px_rgba(59,130,246,0.35)]'
              : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-white hover:bg-blue-950/5 dark:hover:bg-white/6'
          }`}
        >
          Rank by Net Worth
        </button>
        <button
          onClick={() => setRankBy('CASH')}
          className={`px-3.5 py-2 min-h-[38px] text-xs font-medium rounded-lg transition-all cursor-pointer border ${
            rankBy === 'CASH'
              ? 'bg-blue-600/14 dark:bg-blue-500/22 text-blue-700 dark:text-sky-100 border-blue-500/35 dark:border-blue-400/45 shadow-[0_0_14px_-4px_rgba(59,130,246,0.35)]'
              : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-white hover:bg-blue-950/5 dark:hover:bg-white/6'
          }`}
        >
          Rank by Cash
        </button>
      </div>

      <Card padding="p-0" className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="glass-table-head border-b border-blue-900/10 dark:border-blue-200/14">
              <tr className="text-left text-xs text-slate-600 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Rank</th>
                <th className="py-3 px-3 font-medium">Player</th>
                <th className="py-3 px-3 font-medium text-right">Cash</th>
                <th className="py-3 px-3 font-medium text-right">Properties</th>
                <th className="py-3 px-3 font-medium text-right">Upgrades</th>
                <th className="py-3 px-3 font-medium text-right">Stock Net</th>
                <th className="py-3 px-3 font-medium text-right">Events</th>
                <th className="py-3 px-3 font-medium text-right">Taxes</th>
                <th className="py-3 px-4 font-medium text-right">Net Worth</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr
                  key={r.player.id}
                  className="border-b border-blue-900/8 dark:border-blue-200/10 last:border-0 hover:bg-blue-500/6 dark:hover:bg-blue-400/8 transition-colors"
                >
                  <td
                    className={`py-3 px-4 num font-semibold whitespace-nowrap ${
                      i === 0 ? 'text-amber-700 dark:text-[#E6C068]' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    #{i + 1}
                  </td>
                  <td className="py-3 px-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: r.player.color, boxShadow: `0 0 8px ${r.player.color}` }}
                      />
                      {r.player.name}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right num text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {formatMoney(r.player.cashUnits, { compact: true })}
                  </td>
                  <td className="py-3 px-3 text-right num text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {r.m.propertyCount} ({formatMoney(r.m.propertyPurchaseValueUnits, { compact: true })})
                  </td>
                  <td className="py-3 px-3 text-right num text-blue-700 dark:text-sky-300 whitespace-nowrap">
                    {formatMoney(r.m.upgradeValueUnits, { compact: true })}
                  </td>
                  <td
                    className={`py-3 px-3 text-right num font-medium whitespace-nowrap ${
                      r.m.stockNetUnits >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatMoney(r.m.stockNetUnits, { showSign: true, compact: true })}
                  </td>
                  <td className="py-3 px-3 text-right num text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                    +{formatMoney(r.m.eventRewardsUnits, { compact: true })}
                  </td>
                  <td className="py-3 px-3 text-right num text-rose-600 dark:text-rose-400 whitespace-nowrap">
                    −{formatMoney(r.m.taxPaidUnits, { compact: true })}
                  </td>
                  <td className="py-3 px-4 text-right num font-bold text-amber-700 dark:text-[#E6C068] whitespace-nowrap">
                    {formatMoney(r.m.netWorthUnits)}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                    Add active players to populate the leaderboard.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

export function RulebookView({ game }: { game: GameRecord }) {
  const sections = [
    {
      title: '1. Board Layout & Spaces (Fixed Source)',
      body: 'Exactly 48 clockwise spaces: 1 Start (space 1), 37 company properties, 4 Business Events (14, 25, 36, 37), 3 Tax spaces (22, 23, 38), and 3 Stock Exchanges (24, 47, 48). All purchase prices are fixed in M USD.',
    },
    {
      title: '2. Shared Wallet & No Negative Cash (Fixed Owner)',
      body: 'Players share one single cash balance across properties, rent, upgrades, stock exchange, events, and taxes. Negative player balances are strictly blocked by server validation.',
    },
    {
      title: '3. Stock Market Simulator (Fixed Rules)',
      body: 'Every investment is an independent CSPRNG event. Exact probabilities: 60% Profit (+20% to +300%, 281 integer outcomes) and 40% Loss (−20% to −100%, 81 integer outcomes). Physical dice 1 & 2 are recorded for history only and never affect the outcome. Calculations preserve 4 decimal places (e.g., 12.35 × 237% = profit 29.2695, return 41.6195).',
    },
    {
      title: '4. Business Events & Tax Decks (Fixed Structure · Proposed Amounts)',
      body: 'Shared 50-card Business Event deck and 40-card Tax/Penalty deck with mixed fixed and random-range values. Decks reshuffle only after exhaustion. All initial card wording and amounts are labeled Proposed and editable by the banker.',
    },
    {
      title: '5. Rent Rules (Default 10% + Banker Overrides)',
      body: `Every company property automatically charges ${game.rentRules.baseRentPercent}% base rent of its purchase price (default 10%), multiplied by upgrade level (${game.rentRules.ruleName}, v${game.rentRules.version}). Priority: Property Custom % → Property Fixed Override → Global % → Default 10%.`,
    },
    {
      title: '6. Property Upgrades (Proposed Defaults — Editable)',
      body: `Current configuration: ${game.upgradeRules.costMode} (${game.upgradeRules.costPercentPerLevel}% of purchase price), maximum Level ${game.upgradeRules.maxLevel} (v${game.upgradeRules.version}).`,
    },
    {
      title: '7. Universal Undo / Redo & Auditability',
      body: 'Every financial movement is append-only and balanced. Banker undo requires confirmation and a written reason, preserves the original record, and posts exact compensating entries without rerolling any random outcome.',
    },
  ];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Rules & Rulebook"
        subtitle={`Active Rule Version: v${game.ruleVersion}. All historical transactions retain the rule version in effect when committed.`}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {sections.map((s) => (
          <Card key={s.title} interactive>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">{s.title}</h3>
            <p className="text-sm text-slate-700 dark:text-slate-300 mt-2 leading-relaxed">{s.body}</p>
          </Card>
        ))}
      </div>

      <Card padding="p-0" className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-blue-900/10 dark:border-blue-200/14 glass-table-head">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Rule Version History</h3>
        </div>
        <div className="divide-y divide-blue-900/8 dark:divide-blue-200/10">
          {game.ruleHistory.map((rv) => (
            <div
              key={rv.version}
              className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-blue-500/5 dark:hover:bg-white/4 transition-colors"
            >
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  <span className="num text-blue-700 dark:text-sky-300">v{rv.version}</span> — {rv.note}
                </p>
                <p className="text-slate-600 dark:text-slate-400 mt-0.5">By {rv.changedBy}</p>
              </div>
              <span className="text-slate-500 dark:text-slate-500 num whitespace-nowrap">
                {new Date(rv.changedAt).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
