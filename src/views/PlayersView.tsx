import React, { useMemo, useState } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  BarChart,
  Bar,
} from 'recharts';
import { Plus, ArrowLeft, ArrowUpRight, ArrowDownLeft, Edit2, Archive } from 'lucide-react';
import { api, newIdempotencyKey } from '../lib/api.ts';
import type { GameRecord, Player } from '../shared/types.ts';
import { PLAYER_COLORS, FLAG_EMOJI } from '../shared/catalog.ts';
import { formatMoney, unitsToDisplayNumber } from '../shared/money.ts';
import { computePlayerMetrics, computePropertyCurrentRentUnits, getRentSourceLabel } from '../shared/rules.ts';
import {
  AnimatedNumber,
  Button,
  Card,
  Field,
  Input,
  Modal,
  SectionHeader,
  Select,
  useChartTheme,
  type AppTheme,
} from '../components/ui.tsx';

export function PlayersView({
  game,
  selectedPlayerId,
  theme = 'midnight',
  onSelectPlayer,
  onGameUpdated,
  onToast,
}: {
  game: GameRecord;
  selectedPlayerId: string | null;
  theme?: AppTheme;
  onSelectPlayer: (id: string | null) => void;
  onGameUpdated: (g: GameRecord) => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const chartTheme = useChartTheme(theme);
  const [sortBy, setSortBy] = useState<'NET_WORTH' | 'CASH' | 'NAME'>('NET_WORTH');
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newStart, setNewStart] = useState('300');
  const [newColor, setNewColor] = useState(PLAYER_COLORS[game.players.length % PLAYER_COLORS.length]);
  const [adjustTarget, setAdjustTarget] = useState<{ player: Player; dir: 'ADD' | 'DEDUCT' } | null>(null);
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [editTarget, setEditTarget] = useState<Player | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('');
  const [busy, setBusy] = useState(false);

  const selectedPlayer = selectedPlayerId ? game.players.find((p) => p.id === selectedPlayerId) ?? null : null;

  const sorted = useMemo(() => {
    const items = game.players.map((player) => ({ player, metrics: computePlayerMetrics(game, player) }));
    if (sortBy === 'CASH') return items.sort((a, b) => b.player.cashUnits - a.player.cashUnits);
    if (sortBy === 'NAME') return items.sort((a, b) => a.player.name.localeCompare(b.player.name));
    return items.sort((a, b) => b.metrics.netWorthUnits - a.metrics.netWorthUnits);
  }, [game, sortBy]);

  const handleAddPlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.addPlayer(game.id, {
        name: newName.trim(),
        startingBalanceRaw: newStart,
        color: newColor,
        reason: 'Added from Players view',
        idempotencyKey: newIdempotencyKey('plr'),
      });
      onGameUpdated(res.game);
      setShowAdd(false);
      setNewName('');
      onToast('success', `Added player ${newName.trim()}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to add player.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setBusy(true);
    try {
      const res = await api.adjustMoney(game.id, {
        playerId: adjustTarget.player.id,
        direction: adjustTarget.dir,
        amountRaw: adjustAmount,
        reason: adjustReason.trim(),
        idempotencyKey: newIdempotencyKey('adj'),
      });
      onGameUpdated(res.game);
      setAdjustTarget(null);
      setAdjustAmount('');
      setAdjustReason('');
      onToast('success', `Balance adjusted for ${adjustTarget.player.name}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Adjustment failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setBusy(true);
    try {
      const res = await api.updatePlayer(game.id, editTarget.id, { name: editName.trim(), color: editColor });
      onGameUpdated(res.game);
      setEditTarget(null);
      onToast('success', 'Player updated.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleArchive = async (p: Player) => {
    setBusy(true);
    try {
      const next = p.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
      const res = await api.updatePlayer(game.id, p.id, { status: next });
      onGameUpdated(res.game);
      onToast('success', `${p.name} marked ${next.toLowerCase()}. History preserved.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed.');
    } finally {
      setBusy(false);
    }
  };

  if (selectedPlayer) {
    const metrics = computePlayerMetrics(game, selectedPlayer);
    const rank = sorted.findIndex((x) => x.player.id === selectedPlayer.id) + 1;
    const pEntries = game.ledgerEntries.filter(
      (e) => e.accountType === 'PLAYER' && e.accountId === selectedPlayer.id
    );
    const balanceCurve = pEntries.map((e, i) => ({
      step: i + 1,
      balance: unitsToDisplayNumber(e.balanceAfterUnits),
      memo: e.memo,
    }));
    const breakdown = [
      { label: 'Income', value: unitsToDisplayNumber(metrics.totalIncomeUnits) },
      { label: 'Expenses', value: unitsToDisplayNumber(metrics.totalExpenseUnits) },
      { label: 'Stock Profit', value: unitsToDisplayNumber(metrics.stockProfitUnits) },
      { label: 'Stock Loss', value: unitsToDisplayNumber(metrics.stockLossUnits) },
    ];
    const pTx = [...game.transactions]
      .filter((t) => t.affectedPlayerIds.includes(selectedPlayer.id))
      .reverse();

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-blue-900/10 dark:border-blue-200/12">
          <div className="flex items-center gap-3">
            <Button variant="secondary" size="sm" onClick={() => onSelectPlayer(null)}>
              <ArrowLeft className="w-4 h-4" />
              All Players
            </Button>
            <span
              className="w-11 h-11 rounded-xl text-sm font-semibold text-white flex items-center justify-center shrink-0 ring-1 ring-white/30"
              style={{ backgroundColor: selectedPlayer.color }}
            >
              {selectedPlayer.avatarInitials}
            </span>
            <div>
              <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">{selectedPlayer.name}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Rank #{rank} · Space #{selectedPlayer.position} · Status: {selectedPlayer.status}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button variant="emerald" size="sm" onClick={() => setAdjustTarget({ player: selectedPlayer, dir: 'ADD' })}>
              <ArrowDownLeft className="w-3.5 h-3.5" />
              Add Cash
            </Button>
            <Button variant="danger" size="sm" onClick={() => setAdjustTarget({ player: selectedPlayer, dir: 'DEDUCT' })}>
              <ArrowUpRight className="w-3.5 h-3.5" />
              Deduct Cash
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <p className="text-xs text-slate-600 dark:text-slate-400">Available Cash</p>
            <p className="num text-2xl font-semibold text-slate-900 dark:text-white mt-1">
              <AnimatedNumber value={selectedPlayer.cashUnits} format={(v) => formatMoney(Math.round(v))} />
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Starting {formatMoney(selectedPlayer.startingBalanceUnits, { compact: true })}
            </p>
          </Card>
          <Card tone="gold">
            <p className="text-xs text-amber-800 dark:text-[#E6C068]/90">Net Worth</p>
            <p className="num text-2xl font-semibold text-amber-700 dark:text-[#E6C068] mt-1">
              <AnimatedNumber value={metrics.netWorthUnits} format={(v) => formatMoney(Math.round(v))} />
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Props {formatMoney(metrics.propertyPurchaseValueUnits, { compact: true })}
            </p>
          </Card>
          <Card tone={metrics.stockNetUnits > 0 ? 'profit' : metrics.stockNetUnits < 0 ? 'loss' : 'default'}>
            <p className="text-xs text-slate-700 dark:text-slate-300">Stock Net Result</p>
            <p
              className={`num text-2xl font-semibold mt-1 ${
                metrics.stockNetUnits >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'
              }`}
            >
              {formatMoney(metrics.stockNetUnits, { showSign: true, compact: true })}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              {metrics.stockCount} trades · Inv. {formatMoney(metrics.stockInvestedUnits, { compact: true })}
            </p>
          </Card>
          <Card>
            <p className="text-xs text-slate-600 dark:text-slate-400">Events · Taxes</p>
            <p className="num text-lg font-semibold text-emerald-700 dark:text-emerald-300 mt-1">
              +{formatMoney(metrics.eventRewardsUnits, { compact: true })}
            </p>
            <p className="num text-sm font-semibold text-rose-700 dark:text-rose-300">
              −{formatMoney(metrics.taxPaidUnits, { compact: true })}
            </p>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Card>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
              Cash Balance Over Time
            </h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={balanceCurve} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
                  <XAxis dataKey="step" tick={{ fontSize: 11, fill: chartTheme.axis }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: chartTheme.axis }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val: unknown) => [`${Number(val).toFixed(2)} M USD`, 'Balance']}
                    contentStyle={{
                      backgroundColor: chartTheme.tooltipBg,
                      borderColor: chartTheme.tooltipBorder,
                      borderRadius: 12,
                      color: chartTheme.tooltipText,
                      fontSize: 12,
                    }}
                    itemStyle={{ color: chartTheme.tooltipItem }}
                  />
                  <Line type="monotone" dataKey="balance" stroke={selectedPlayer.color} strokeWidth={2.5} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
              Income &amp; Expense Breakdown
            </h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={breakdown} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: chartTheme.axis }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: chartTheme.axis }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val: unknown) => [`${Number(val).toFixed(2)} M USD`, 'Amount']}
                    contentStyle={{
                      backgroundColor: chartTheme.tooltipBg,
                      borderColor: chartTheme.tooltipBorder,
                      borderRadius: 12,
                      color: chartTheme.tooltipText,
                      fontSize: 12,
                    }}
                    itemStyle={{ color: chartTheme.tooltipItem }}
                    cursor={{ fill: chartTheme.cursor }}
                  />
                  <Bar dataKey="value" fill={chartTheme.barAccent} radius={[8, 8, 0, 0]} maxBarSize={42} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>

        <Card padding="p-0" className="overflow-hidden">
          <div className="px-5 py-4 border-b border-blue-900/10 dark:border-blue-200/12">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Owned Properties ({metrics.ownedProperties.length})
            </h3>
          </div>
          {metrics.ownedProperties.length === 0 ? (
            <p className="px-5 py-6 text-sm text-slate-500 dark:text-slate-400">No properties owned yet.</p>
          ) : (
            <div className="divide-y divide-blue-900/8 dark:divide-blue-200/10">
              {metrics.ownedProperties.map((prop) => {
                const rCalc = computePropertyCurrentRentUnits(prop, game.rentRules);
                return (
                  <div key={prop.spaceNumber} className="px-5 py-3 flex items-center justify-between gap-4 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-white truncate">
                        {FLAG_EMOJI[prop.flagCode] || ''} #{prop.spaceNumber} {prop.companyName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {prop.country} · Lv {prop.upgradeLevel} · Price{' '}
                        <span className="num text-amber-700 dark:text-[#E6C068] font-medium">
                          {formatMoney(prop.purchasePriceUnits, { compact: true })}
                        </span>
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="num font-semibold text-emerald-700 dark:text-emerald-400">
                        Rent {formatMoney(rCalc.rentUnits, { compact: true })}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {rCalc.rentPercent}% · {getRentSourceLabel(rCalc.source, rCalc.rentPercent)}
                        {rCalc.multiplier !== 1 ? ` × ${rCalc.multiplier}x` : ''}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card padding="p-0" className="overflow-hidden">
          <div className="px-5 py-4 border-b border-blue-900/10 dark:border-blue-200/12">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Transaction History ({pTx.length})
            </h3>
          </div>
          <div className="divide-y divide-blue-900/8 dark:divide-blue-200/10 max-h-[380px] overflow-y-auto">
            {pTx.map((tx) => (
              <div key={tx.id} className="px-5 py-3 flex items-center justify-between gap-4 text-sm">
                <div className="min-w-0">
                  <p
                    className={
                      tx.status === 'REVERSED'
                        ? 'line-through text-slate-400 dark:text-slate-500'
                        : 'text-slate-900 dark:text-slate-100 font-medium'
                    }
                  >
                    {tx.summary}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tx.reason} · {new Date(tx.createdAt).toLocaleString()}
                  </p>
                </div>
                <span className="num text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                  {formatMoney(tx.amountUnits, { compact: true })}
                </span>
              </div>
            ))}
          </div>
        </Card>

        <Modal
          open={Boolean(adjustTarget)}
          onClose={() => setAdjustTarget(null)}
          title={adjustTarget?.dir === 'ADD' ? `Add Cash to ${adjustTarget.player.name}` : `Deduct Cash from ${adjustTarget?.player.name}`}
        >
          <form onSubmit={handleAdjust} className="space-y-4">
            <Field label="Amount (M USD)">
              <Input type="number" step="0.01" min="0.01" value={adjustAmount} onChange={(e) => setAdjustAmount(e.target.value)} className="num" required />
            </Field>
            <Field label="Reason (required for audit log)">
              <Input value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} placeholder="Bonus, correction, or penalty..." required minLength={2} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setAdjustTarget(null)}>Cancel</Button>
              <Button type="submit" variant={adjustTarget?.dir === 'ADD' ? 'emerald' : 'danger'} disabled={busy}>
                Confirm Adjustment
              </Button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Players"
        subtitle="Shared player wallets used across properties, rent, upgrades, stock exchange, events, and taxes."
        action={
          <>
            <Select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} className="w-auto">
              <option value="NET_WORTH">Sort by Net Worth</option>
              <option value="CASH">Sort by Cash</option>
              <option value="NAME">Sort by Name</option>
            </Select>
            <Button variant="primary" onClick={() => setShowAdd(true)}>
              <Plus className="w-4 h-4" />
              Add Player
            </Button>
          </>
        }
      />

      <Card padding="p-0" className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-600 dark:text-slate-400 border-b border-blue-900/10 dark:border-blue-200/12 glass-table-head">
                <th className="py-3 px-5 font-medium">Player</th>
                <th className="py-3 px-3 font-medium text-right">Cash</th>
                <th className="py-3 px-3 font-medium text-right">Props</th>
                <th className="py-3 px-3 font-medium text-right">Stock Net</th>
                <th className="py-3 px-3 font-medium text-right">Net Worth</th>
                <th className="py-3 px-5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map(({ player, metrics }) => (
                <tr
                  key={player.id}
                  className="border-b border-blue-900/8 dark:border-blue-200/10 last:border-0 hover:bg-blue-600/4 dark:hover:bg-blue-400/6 transition-colors"
                >
                  <td className="py-3 px-5">
                    <button
                      onClick={() => onSelectPlayer(player.id)}
                      className="flex items-center gap-2.5 text-left cursor-pointer group"
                    >
                      <span
                        className="w-9 h-9 rounded-lg text-xs font-semibold text-white flex items-center justify-center shrink-0 ring-1 ring-white/30"
                        style={{ backgroundColor: player.color }}
                      >
                        {player.avatarInitials}
                      </span>
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-300 transition-colors">
                          {player.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Space #{player.position} · {player.status}
                        </p>
                      </div>
                    </button>
                  </td>
                  <td className="py-3 px-3 text-right num font-medium text-slate-900 dark:text-slate-100">
                    {formatMoney(player.cashUnits)}
                  </td>
                  <td className="py-3 px-3 text-right num text-slate-700 dark:text-slate-300">{metrics.propertyCount}</td>
                  <td
                    className={`py-3 px-3 text-right num font-medium ${
                      metrics.stockNetUnits >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {formatMoney(metrics.stockNetUnits, { showSign: true, compact: true })}
                  </td>
                  <td className="py-3 px-3 text-right num font-semibold text-amber-700 dark:text-[#E6C068]">
                    {formatMoney(metrics.netWorthUnits, { compact: true })}
                  </td>
                  <td className="py-3 px-5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Button variant="emerald" size="sm" onClick={() => setAdjustTarget({ player, dir: 'ADD' })}>
                        +
                      </Button>
                      <Button variant="danger" size="sm" onClick={() => setAdjustTarget({ player, dir: 'DEDUCT' })}>
                        −
                      </Button>
                      <button
                        onClick={() => {
                          setEditTarget(player);
                          setEditName(player.name);
                          setEditColor(player.color);
                        }}
                        className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-300 hover:bg-blue-950/6 dark:hover:bg-white/8 cursor-pointer"
                        title="Edit player"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleToggleArchive(player)}
                        className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-blue-950/6 dark:hover:bg-white/8 cursor-pointer"
                        title="Archive / Restore player"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="Add Player">
        <form onSubmit={handleAddPlayer} className="space-y-4">
          <Field label="Player Name">
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} required />
          </Field>
          <Field label="Starting Cash (M USD)" hint="Default baseline is 300 M USD; individual balances allowed.">
            <Input type="number" step="0.01" min="0" value={newStart} onChange={(e) => setNewStart(e.target.value)} className="num" required />
          </Field>
          <Field label="Token Color">
            <div className="flex items-center gap-2.5 flex-wrap">
              {PLAYER_COLORS.map((c) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => setNewColor(c)}
                  className={`w-9 h-9 rounded-full cursor-pointer transition-transform ${
                    newColor === c ? 'ring-2 ring-offset-2 ring-offset-white dark:ring-offset-[#071330] ring-blue-500 scale-110' : ''
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>Add Player</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editTarget)} onClose={() => setEditTarget(null)} title="Edit Player">
        <form onSubmit={handleEdit} className="space-y-4">
          <Field label="Player Name">
            <Input value={editName} onChange={(e) => setEditName(e.target.value)} required />
          </Field>
          <Field label="Token Color">
            <div className="flex items-center gap-2.5 flex-wrap">
              {PLAYER_COLORS.map((c) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => setEditColor(c)}
                  className={`w-9 h-9 rounded-full cursor-pointer transition-transform ${
                    editColor === c ? 'ring-2 ring-offset-2 ring-offset-white dark:ring-offset-[#071330] ring-blue-500 scale-110' : ''
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditTarget(null)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>Save Changes</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        title={adjustTarget?.dir === 'ADD' ? `Add Cash to ${adjustTarget.player.name}` : `Deduct Cash from ${adjustTarget?.player.name}`}
      >
        <form onSubmit={handleAdjust} className="space-y-4">
          <Field label="Amount (M USD)">
            <Input type="number" step="0.01" min="0.01" value={adjustAmount} onChange={(e) => setAdjustAmount(e.target.value)} className="num" required />
          </Field>
          <Field label="Reason (required)">
            <Input value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} placeholder="Bonus, correction, fine..." required minLength={2} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAdjustTarget(null)}>Cancel</Button>
            <Button type="submit" variant={adjustTarget?.dir === 'ADD' ? 'emerald' : 'danger'} disabled={busy}>
              Confirm Adjustment
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
