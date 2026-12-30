import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Dices, ShieldCheck, TrendingUp, TrendingDown, Download, CheckCircle2 } from 'lucide-react';
import { api, newIdempotencyKey } from '../lib/api.ts';
import { STOCK_FIXED_RULES } from '../shared/catalog.ts';
import { formatMoney, multiplyUnitsByPercent, parseMoneyToUnits } from '../shared/money.ts';
import type { GameRecord, StockInvestmentRecord } from '../shared/types.ts';
import { AnimatedNumber, Button, Card, Field, Input, Modal, Notice, SectionHeader, Select, downloadCsv } from '../components/ui.tsx';

export function StockView({
  game,
  initialSpace,
  onGameUpdated,
  onToast,
}: {
  game: GameRecord;
  initialSpace?: number | null;
  onGameUpdated: (g: GameRecord) => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const activePlayers = useMemo(() => game.players.filter((p) => p.status === 'ACTIVE'), [game.players]);

  const [playerId, setPlayerId] = useState(activePlayers[0]?.id ?? '');
  const [amountRaw, setAmountRaw] = useState('');
  const [die1Raw, setDie1Raw] = useState('');
  const [die2Raw, setDie2Raw] = useState('');
  const [boardSpace, setBoardSpace] = useState<string>(
    initialSpace && [24, 47, 48].includes(initialSpace) ? String(initialSpace) : '24'
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resultRecord, setResultRecord] = useState<StockInvestmentRecord | null>(null);

  const [filterPlayer, setFilterPlayer] = useState('ALL');
  const [filterCategory, setFilterCategory] = useState<'ALL' | 'PROFIT' | 'LOSS'>('ALL');
  const [filterDice, setFilterDice] = useState('');

  const player = activePlayers.find((p) => p.id === playerId) ?? null;

  const parsedAmount = amountRaw.trim() ? parseMoneyToUnits(amountRaw, { allowZero: false, maxDecimals: 2 }) : null;
  const die1 = die1Raw !== '' ? Number(die1Raw) : NaN;
  const die2 = die2Raw !== '' ? Number(die2Raw) : NaN;
  const die1Ok = Number.isInteger(die1) && die1 >= 1 && die1 <= 6;
  const die2Ok = Number.isInteger(die2) && die2 >= 1 && die2 <= 6;
  const diceTotal = die1Ok && die2Ok ? die1 + die2 : null;

  const amountUnits = parsedAmount?.ok ? parsedAmount.units : 0;
  const maxPossibleProfitUnits = amountUnits > 0 ? multiplyUnitsByPercent(amountUnits, 300) : 0;
  const insufficientPlayerCash = Boolean(player && amountUnits > player.cashUnits);
  const insufficientBankReserve =
    game.bankRules.blockStockIfInsufficientReserve &&
    !game.bankRules.allowNegativeBank &&
    amountUnits > 0 &&
    game.bankBalanceUnits < maxPossibleProfitUnits;

  const canConfirm = Boolean(
    player && parsedAmount?.ok && die1Ok && die2Ok && !insufficientPlayerCash && !insufficientBankReserve
  );

  const openConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirm) return;
    setPendingKey(newIdempotencyKey('stk'));
    setConfirmOpen(true);
  };

  const handleCommit = async () => {
    if (!player || !parsedAmount?.ok || !die1Ok || !die2Ok || !pendingKey) return;
    setSubmitting(true);
    try {
      const res = await api.investStock(game.id, {
        playerId: player.id,
        amountRaw: amountRaw.trim(),
        die1,
        die2,
        boardSpace: Number(boardSpace) || 24,
        idempotencyKey: pendingKey,
      });
      onGameUpdated(res.game);
      setResultRecord(res.record);
      setConfirmOpen(false);
      setPendingKey(null);
      setAmountRaw('');
      setDie1Raw('');
      setDie2Raw('');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Stock investment rejected.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcknowledgeRules = async () => {
    try {
      const res = await api.updateRules(game.id, {
        checklist: { stockFixedRulesAcknowledged: true },
        note: 'Fixed Stock Market simulator rules acknowledged',
      });
      onGameUpdated(res.game);
      onToast('success', 'Fixed Stock rules acknowledged.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed.');
    }
  };

  const filteredHistory = useMemo(() => {
    return game.stockHistory.filter((s) => {
      if (filterPlayer !== 'ALL' && s.playerId !== filterPlayer) return false;
      if (filterCategory !== 'ALL' && s.category !== filterCategory) return false;
      if (filterDice !== '' && String(s.diceTotal) !== filterDice) return false;
      return true;
    });
  }, [game.stockHistory, filterPlayer, filterCategory, filterDice]);

  const exportHistory = () => {
    downloadCsv(
      `stock-history-${game.id}.csv`,
      ['TX ID', 'Player', 'Space', 'Investment (M)', 'Die 1', 'Die 2', 'Total', 'Category', 'Percent', 'Delta (M)', 'Return (M)', 'Status', 'Timestamp'],
      filteredHistory.map((s) => [
        s.transactionId,
        s.playerName,
        s.boardSpace ?? '',
        (s.investmentUnits / 10_000).toFixed(4),
        s.die1,
        s.die2,
        s.diceTotal,
        s.category,
        s.percentage,
        (s.deltaUnits / 10_000).toFixed(4),
        (s.returnUnits / 10_000).toFixed(4),
        s.status,
        s.createdAt,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Stock Market Simulator"
        subtitle="Fictional dice-assisted investment mini-game. Uses the shared main-game wallet — no separate stock wallet."
        action={
          !game.checklist.stockFixedRulesAcknowledged ? (
            <Button variant="gold" size="sm" onClick={handleAcknowledgeRules}>
              <CheckCircle2 className="w-4 h-4" />
              Acknowledge Fixed Rules
            </Button>
          ) : undefined
        }
      />

      {/* Fixed rules summary bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <Card padding="p-4" tone="profit">
          <p className="text-emerald-800 dark:text-emerald-200/80">Profit Probability (Fixed)</p>
          <p className="num text-lg font-semibold text-emerald-700 dark:text-emerald-300 mt-1">
            {STOCK_FIXED_RULES.profitProbabilityPercent}% · +20% to +300%
          </p>
          <p className="text-slate-600 dark:text-slate-400 mt-0.5">281 uniform integer outcomes</p>
        </Card>
        <Card padding="p-4" tone="loss">
          <p className="text-rose-800 dark:text-rose-200/80">Loss Probability (Fixed)</p>
          <p className="num text-lg font-semibold text-rose-700 dark:text-rose-300 mt-1">
            {STOCK_FIXED_RULES.lossProbabilityPercent}% · −20% to −100%
          </p>
          <p className="text-slate-600 dark:text-slate-400 mt-0.5">81 uniform integer outcomes</p>
        </Card>
        <Card padding="p-4">
          <p className="text-slate-600 dark:text-slate-400">Dice Rule</p>
          <p className="text-sm font-semibold text-slate-900 dark:text-white mt-1.5">Recorded Only</p>
          <p className="text-slate-600 dark:text-slate-400 mt-0.5">Never affects RNG outcome</p>
        </Card>
        <Card padding="p-4" tone="gold">
          <p className="text-amber-800 dark:text-[#E6C068]/90">Bank Reserve Available</p>
          <p className="num text-lg font-semibold text-slate-900 dark:text-white mt-1">
            {formatMoney(game.bankBalanceUnits, { compact: true })}
          </p>
          <p className="text-slate-600 dark:text-slate-400 mt-0.5">Covers max +300% payout check</p>
        </Card>
      </div>

      {/* Main Simulator Form + Result Terminal */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <Card className="lg:col-span-5">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
            <Dices className="w-4 h-4 text-amber-700 dark:text-[#E6C068]" />
            New Investment Entry
          </h3>
          <form onSubmit={openConfirm} className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Field label="Player" className="col-span-2">
                <Select value={playerId} onChange={(e) => setPlayerId(e.target.value)} required>
                  {activePlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatMoney(p.cashUnits, { compact: true })})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Space #">
                <Select value={boardSpace} onChange={(e) => setBoardSpace(e.target.value)}>
                  <option value="24">#24</option>
                  <option value="47">#47</option>
                  <option value="48">#48</option>
                </Select>
              </Field>
            </div>

            <Field
              label="Investment Amount (M USD)"
              hint={
                player
                  ? `Available: ${formatMoney(player.cashUnits)} (max 2 decimals input; exact 4 decimals kept)`
                  : 'Baseline reference: 300 M USD'
              }
              error={
                amountRaw && parsedAmount && !parsedAmount.ok
                  ? parsedAmount.error
                  : insufficientPlayerCash
                  ? 'Amount exceeds available player cash.'
                  : insufficientBankReserve
                  ? `Bank reserve (${formatMoney(game.bankBalanceUnits)}) cannot cover max +300% profit (${formatMoney(maxPossibleProfitUnits)}).`
                  : undefined
              }
            >
              <Input
                type="text"
                inputMode="decimal"
                value={amountRaw}
                onChange={(e) => setAmountRaw(e.target.value)}
                placeholder="e.g. 50 or 12.35"
                className="num text-base font-semibold"
                required
              />
            </Field>

            <div className="grid grid-cols-3 gap-3 items-end">
              <Field label="Die 1 (1–6)" error={die1Raw !== '' && !die1Ok ? 'Must be 1–6' : undefined}>
                <Input
                  type="number"
                  min="1"
                  max="6"
                  step="1"
                  value={die1Raw}
                  onChange={(e) => setDie1Raw(e.target.value)}
                  className="num text-center text-base font-semibold"
                  placeholder="1–6"
                  required
                />
              </Field>
              <Field label="Die 2 (1–6)" error={die2Raw !== '' && !die2Ok ? 'Must be 1–6' : undefined}>
                <Input
                  type="number"
                  min="1"
                  max="6"
                  step="1"
                  value={die2Raw}
                  onChange={(e) => setDie2Raw(e.target.value)}
                  className="num text-center text-base font-semibold"
                  placeholder="1–6"
                  required
                />
              </Field>
              <motion.div
                key={diceTotal ?? 'empty'}
                initial={diceTotal ? { scale: 0.9 } : false}
                animate={{ scale: 1 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="glass-subtle rounded-xl py-2 px-3 text-center min-h-[44px] flex flex-col justify-center"
              >
                <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">Dice Total</p>
                <p className="num text-base font-bold text-amber-700 dark:text-[#E6C068]">{diceTotal ?? '—'}</p>
              </motion.div>
            </div>

            {amountUnits > 0 && !insufficientPlayerCash && !insufficientBankReserve && (
              <div className="text-xs glass-subtle rounded-xl p-3 space-y-1.5 text-slate-700 dark:text-slate-300">
                <div className="flex justify-between">
                  <span>Worst-case return (−100%)</span>
                  <span className="num font-semibold text-rose-700 dark:text-rose-300">0.00 M USD</span>
                </div>
                <div className="flex justify-between">
                  <span>Best-case return (+300%)</span>
                  <span className="num font-semibold text-emerald-700 dark:text-emerald-300">
                    {formatMoney(amountUnits + maxPossibleProfitUnits)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Reserve coverage needed</span>
                  <span className="num font-semibold text-amber-700 dark:text-[#E6C068]">{formatMoney(maxPossibleProfitUnits)}</span>
                </div>
              </div>
            )}

            <Button type="submit" variant="gold" size="lg" className="w-full" disabled={!canConfirm}>
              Review &amp; Confirm Investment
            </Button>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-start gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 mt-0.5 text-blue-600 dark:text-blue-400 shrink-0" />
              Outcomes are generated once on the server using cryptographically secure unbiased randomness (never Math.random).
            </p>
          </form>
        </Card>

        {/* Glass Live Result Display Panel */}
        <div className="lg:col-span-7 flex flex-col">
          <AnimatePresence mode="wait">
            {resultRecord ? (
              <motion.div
                key={resultRecord.id}
                initial={{ opacity: 0, scale: 0.94, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                className={`rounded-2xl p-6 sm:p-8 flex-1 flex flex-col justify-between ${
                  resultRecord.category === 'PROFIT'
                    ? 'glass-profit text-emerald-950 dark:text-emerald-50'
                    : 'glass-loss text-rose-950 dark:text-rose-50'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium opacity-80">
                      Committed Result · {resultRecord.playerName} · Dice {resultRecord.die1}+{resultRecord.die2}={resultRecord.diceTotal}
                    </p>
                    <h3 className="font-display text-3xl sm:text-4xl font-bold mt-2 flex items-center gap-2.5 flex-wrap">
                      {resultRecord.category === 'PROFIT' ? (
                        <TrendingUp className="w-8 h-8 text-emerald-600 dark:text-emerald-300" />
                      ) : (
                        <TrendingDown className="w-8 h-8 text-rose-600 dark:text-rose-300" />
                      )}
                      <span>{resultRecord.category}</span>
                      <span
                        className={`num ${
                          resultRecord.category === 'PROFIT'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        <AnimatedNumber
                          value={resultRecord.percentage}
                          format={(v) => {
                            const r = Math.round(v);
                            return r > 0 ? `+${r}%` : `−${Math.abs(r)}%`;
                          }}
                          durationMs={520}
                        />
                      </span>
                    </h3>
                  </div>
                  <button
                    onClick={() => setResultRecord(null)}
                    className="text-xs font-medium underline opacity-75 hover:opacity-100 cursor-pointer shrink-0"
                  >
                    Dismiss
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 my-6 py-5 border-y border-black/10 dark:border-white/12">
                  <div>
                    <p className="text-xs text-slate-600 dark:text-slate-300/80">Invested</p>
                    <p className="num text-lg font-semibold mt-0.5">{formatMoney(resultRecord.investmentUnits)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-600 dark:text-slate-300/80">{resultRecord.category === 'PROFIT' ? 'Profit' : 'Loss'}</p>
                    <p
                      className={`num text-lg font-semibold mt-0.5 ${
                        resultRecord.category === 'PROFIT'
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      <AnimatedNumber
                        value={resultRecord.deltaUnits}
                        format={(v) => formatMoney(Math.round(v), { showSign: true })}
                        durationMs={520}
                      />
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-600 dark:text-slate-300/80">Final Return</p>
                    <p className="num text-lg font-bold mt-0.5 text-slate-900 dark:text-white">
                      <AnimatedNumber
                        value={resultRecord.returnUnits}
                        format={(v) => formatMoney(Math.round(v))}
                        durationMs={520}
                      />
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-600 dark:text-slate-300/80">Updated Cash</p>
                    <p className="num text-lg font-bold mt-0.5 text-amber-800 dark:text-[#E6C068]">
                      <AnimatedNumber
                        value={resultRecord.playerBalanceAfterUnits}
                        format={(v) => formatMoney(Math.round(v))}
                        durationMs={520}
                      />
                    </p>
                  </div>
                </div>

                <div className="text-xs text-slate-600 dark:text-slate-300/80 flex flex-wrap justify-between gap-2">
                  <span>
                    Previous balance:{' '}
                    <span className="num font-medium text-slate-900 dark:text-white">
                      {formatMoney(resultRecord.playerBalanceBeforeUnits)}
                    </span>
                  </span>
                  <span>
                    TX: <span className="num">{resultRecord.transactionId}</span> · Hash:{' '}
                    <span className="num">{resultRecord.rngAuditHash.slice(0, 12)}</span>
                  </span>
                </div>
              </motion.div>
            ) : (
              <Card className="flex-1 flex flex-col justify-center items-center text-center py-12">
                <div className="w-14 h-14 rounded-2xl bg-amber-500/12 border border-amber-500/30 flex items-center justify-center mb-4">
                  <Dices className="w-7 h-7 text-amber-700 dark:text-[#E6C068]" />
                </div>
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">Ready for Investment</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 max-w-md">
                  Select a player, enter any amount up to their available cash, and record physical dice 1 &amp; 2.
                  No outcome is generated until explicit banker confirmation.
                </p>
                {game.stockHistory.length > 0 && (
                  <Button
                    variant="cyan"
                    size="sm"
                    className="mt-5"
                    onClick={() => setResultRecord(game.stockHistory[0])}
                  >
                    View Latest Result ({game.stockHistory[0].playerName})
                  </Button>
                )}
              </Card>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Confirmation Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Confirm Stock Investment"
        subtitle="Random result is generated strictly AFTER you press Generate Random Result."
      >
        <div className="space-y-4">
          <div className="glass-subtle rounded-xl p-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-600 dark:text-slate-400">Player</span>
              <span className="font-semibold text-slate-900 dark:text-white">{player?.name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600 dark:text-slate-400">Investment Amount</span>
              <span className="num font-semibold text-amber-700 dark:text-[#E6C068]">{formatMoney(amountUnits)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600 dark:text-slate-400">Physical Dice (Recorded Only)</span>
              <span className="num font-semibold text-slate-900 dark:text-white">
                Die 1: {die1} · Die 2: {die2} (Total {diceTotal})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600 dark:text-slate-400">Board Space</span>
              <span className="num font-semibold text-blue-700 dark:text-blue-300">#{boardSpace}</span>
            </div>
          </div>

          <Notice tone="info" title="One-shot idempotent submission">
            Idempotency key <span className="num text-blue-700 dark:text-blue-200">{pendingKey}</span> protects against double-clicks and network retries.
          </Notice>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="gold" onClick={handleCommit} disabled={submitting}>
              {submitting ? 'Generating...' : 'Generate Random Result'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Stock Transaction History */}
      <Card padding="p-0" className="overflow-hidden">
        <div className="px-5 py-4 border-b border-blue-900/10 dark:border-blue-200/12 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Investment History ({filteredHistory.length})
          </h3>
          <div className="flex items-center gap-2 flex-wrap">
            <Select value={filterPlayer} onChange={(e) => setFilterPlayer(e.target.value)} className="w-auto text-xs">
              <option value="ALL">All Players</option>
              {game.players.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
            <Select value={filterCategory} onChange={(e) => setFilterCategory(e.target.value as typeof filterCategory)} className="w-auto text-xs">
              <option value="ALL">All Outcomes</option>
              <option value="PROFIT">Profit Only</option>
              <option value="LOSS">Loss Only</option>
            </Select>
            <Input
              type="number"
              min="2"
              max="12"
              placeholder="Dice total"
              value={filterDice}
              onChange={(e) => setFilterDice(e.target.value)}
              className="w-28 num text-xs"
            />
            <Button variant="secondary" size="sm" onClick={exportHistory}>
              <Download className="w-3.5 h-3.5" />
              CSV
            </Button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-600 dark:text-slate-400 border-b border-blue-900/10 dark:border-blue-200/12 glass-table-head">
                <th className="py-2.5 px-4 font-medium">Player</th>
                <th className="py-2.5 px-3 font-medium text-right">Invested</th>
                <th className="py-2.5 px-3 font-medium text-center">Dice</th>
                <th className="py-2.5 px-3 font-medium">Outcome</th>
                <th className="py-2.5 px-3 font-medium text-right">Profit / Loss</th>
                <th className="py-2.5 px-3 font-medium text-right">Return</th>
                <th className="py-2.5 px-4 font-medium text-right">New Balance</th>
              </tr>
            </thead>
            <tbody>
              {filteredHistory.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    No stock investments match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredHistory.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => setResultRecord(s)}
                    className={`border-b border-blue-900/8 dark:border-blue-200/10 last:border-0 hover:bg-blue-600/4 dark:hover:bg-blue-400/6 cursor-pointer transition-colors ${
                      s.status === 'REVERSED' ? 'opacity-45 line-through' : ''
                    }`}
                  >
                    <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-white">
                      {s.playerName}
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 font-normal">
                        {new Date(s.createdAt).toLocaleString()} {s.status === 'REVERSED' ? '· Reversed' : ''}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-right num text-slate-800 dark:text-slate-200">
                      {formatMoney(s.investmentUnits, { compact: true })}
                    </td>
                    <td className="py-2.5 px-3 text-center num text-slate-500 dark:text-slate-400">
                      {s.die1}+{s.die2}={s.diceTotal}
                    </td>
                    <td
                      className={`py-2.5 px-3 font-semibold num ${
                        s.category === 'PROFIT' ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {s.category} {s.percentage > 0 ? `+${s.percentage}%` : `−${Math.abs(s.percentage)}%`}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right num font-semibold ${
                        s.deltaUnits >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {formatMoney(s.deltaUnits, { showSign: true })}
                    </td>
                    <td className="py-2.5 px-3 text-right num font-semibold text-slate-900 dark:text-white">
                      {formatMoney(s.returnUnits)}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-amber-700 dark:text-[#E6C068]">
                      {formatMoney(s.playerBalanceAfterUnits)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
