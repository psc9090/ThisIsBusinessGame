import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, Landmark, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { api, newIdempotencyKey, type ReconciliationReport } from '../lib/api.ts';
import { formatMoney } from '../shared/money.ts';
import type { GameRecord } from '../shared/types.ts';
import { AnimatedNumber, Button, Card, Field, Input, Notice, SectionHeader, Select } from '../components/ui.tsx';

export function BankingView({
  game,
  reconciliation,
  onGameUpdated,
  onReconciled,
  onToast,
}: {
  game: GameRecord;
  reconciliation: ReconciliationReport | null;
  onGameUpdated: (g: GameRecord) => void;
  onReconciled: (r: ReconciliationReport) => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const activePlayers = useMemo(() => game.players.filter((p) => p.status === 'ACTIVE'), [game.players]);

  const [fundAmount, setFundAmount] = useState('');
  const [fundReason, setFundReason] = useState('');
  const [adjPlayer, setAdjPlayer] = useState(activePlayers[0]?.id ?? '');
  const [adjDir, setAdjDir] = useState<'ADD' | 'DEDUCT'>('ADD');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [fromPlayer, setFromPlayer] = useState(activePlayers[0]?.id ?? '');
  const [toPlayer, setToPlayer] = useState(activePlayers[1]?.id ?? activePlayers[0]?.id ?? '');
  const [trfAmount, setTrfAmount] = useState('');
  const [trfReason, setTrfReason] = useState('');
  const [busy, setBusy] = useState(false);

  const bankEntries = useMemo(
    () => game.ledgerEntries.filter((e) => e.accountType === 'BANK'),
    [game.ledgerEntries]
  );
  const bankInflow = useMemo(
    () => bankEntries.filter((e) => e.signedDeltaUnits > 0).reduce((s, e) => s + e.signedDeltaUnits, 0),
    [bankEntries]
  );
  const bankOutflow = useMemo(
    () => bankEntries.filter((e) => e.signedDeltaUnits < 0).reduce((s, e) => s + Math.abs(e.signedDeltaUnits), 0),
    [bankEntries]
  );
  const stockNetBank = useMemo(
    () =>
      game.stockHistory
        .filter((s) => s.status === 'COMMITTED')
        .reduce((s, x) => s + (x.investmentUnits - x.returnUnits), 0),
    [game.stockHistory]
  );

  const handleFund = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.fundBank(game.id, {
        amountRaw: fundAmount,
        reason: fundReason.trim(),
        idempotencyKey: newIdempotencyKey('bnk'),
      });
      onGameUpdated(res.game);
      onReconciled(res.reconciliation);
      setFundAmount('');
      setFundReason('');
      onToast('success', 'Bank reserve updated and recorded.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Bank funding failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.adjustMoney(game.id, {
        playerId: adjPlayer,
        direction: adjDir,
        amountRaw: adjAmount,
        reason: adjReason.trim(),
        idempotencyKey: newIdempotencyKey('adj'),
      });
      onGameUpdated(res.game);
      setAdjAmount('');
      setAdjReason('');
      onToast('success', 'Player balance adjusted.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Adjustment failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.transferMoney(game.id, {
        fromPlayerId: fromPlayer,
        toPlayerId: toPlayer,
        amountRaw: trfAmount,
        reason: trfReason.trim() || 'Player transfer',
        idempotencyKey: newIdempotencyKey('trf'),
      });
      onGameUpdated(res.game);
      setTrfAmount('');
      setTrfReason('');
      onToast('success', 'Player transfer completed.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Transfer failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReserve = async () => {
    setBusy(true);
    try {
      const res = await api.updateRules(game.id, {
        checklist: { bankReserveConfirmed: true },
        note: 'Bank reserve and reserve policy confirmed',
      });
      onGameUpdated(res.game);
      onToast('success', 'Bank reserve confirmed for game start.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReconcile = async () => {
    setBusy(true);
    try {
      const res = await api.reconcile(game.id);
      onReconciled(res.reconciliation);
      onToast(
        res.reconciliation.balanced ? 'success' : 'error',
        res.reconciliation.balanced ? 'All accounts reconcile to the ledger.' : 'Discrepancies found.'
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Reconciliation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Central Bank & Reserve"
        subtitle="One authoritative treasury per game. All transfers post balanced debit and credit entries."
        action={
          <>
            {!game.checklist.bankReserveConfirmed && (
              <Button variant="gold" size="sm" onClick={handleConfirmReserve} disabled={busy}>
                Confirm Reserve Policy
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={handleReconcile} disabled={busy}>
              <RefreshCw className="w-3.5 h-3.5" />
              Reconcile Ledger
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card tone="gold" interactive>
          <p className="text-xs font-medium text-amber-800 dark:text-[#E6C068]/90">Available Reserve</p>
          <p className="num text-2xl font-semibold text-slate-900 dark:text-white mt-1.5">
            <AnimatedNumber value={game.bankBalanceUnits} format={(v) => formatMoney(Math.round(v))} />
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Warning &lt; <span className="num">{formatMoney(game.bankRules.minReserveWarningUnits, { compact: true })}</span>
          </p>
        </Card>
        <Card tone="profit" interactive>
          <p className="text-xs font-medium text-emerald-800 dark:text-emerald-200/90">Total Inflow</p>
          <p className="num text-2xl font-semibold text-emerald-700 dark:text-emerald-300 mt-1.5">
            <AnimatedNumber value={bankInflow} format={(v) => formatMoney(Math.round(v), { compact: true })} />
          </p>
        </Card>
        <Card tone="loss" interactive>
          <p className="text-xs font-medium text-rose-800 dark:text-rose-200/90">Total Outflow</p>
          <p className="num text-2xl font-semibold text-rose-700 dark:text-rose-300 mt-1.5">
            <AnimatedNumber value={bankOutflow} format={(v) => formatMoney(Math.round(v), { compact: true })} />
          </p>
        </Card>
        <Card interactive>
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Stock Net (Bank View)</p>
          <p className={`num text-2xl font-semibold mt-1.5 ${stockNetBank >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>
            <AnimatedNumber
              value={stockNetBank}
              format={(v) => formatMoney(Math.round(v), { showSign: true, compact: true })}
            />
          </p>
        </Card>
      </div>

      {reconciliation && (
        <Notice
          tone={reconciliation.balanced ? 'success' : 'danger'}
          title={reconciliation.balanced ? 'Ledger Reconciled — Balances Verified' : 'Reconciliation Discrepancy'}
        >
          <div className="text-xs flex items-center gap-2">
            {reconciliation.balanced ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
            <span>
              Bank stored <span className="num">{formatMoney(reconciliation.bankActualUnits)}</span> vs ledger{' '}
              <span className="num">{formatMoney(reconciliation.bankExpectedUnits)}</span> ·{' '}
              <span className="num">{reconciliation.unbalancedTransactions.length}</span> unbalanced transactions
            </span>
          </div>
        </Notice>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
            <Landmark className="w-4 h-4 text-amber-700 dark:text-[#E6C068]" />
            Bank ↔ Player Adjustment
          </h3>
          <form onSubmit={handleAdjust} className="space-y-3">
            <Field label="Player">
              <Select value={adjPlayer} onChange={(e) => setAdjPlayer(e.target.value)} required>
                {activePlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatMoney(p.cashUnits, { compact: true })})
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Direction">
                <Select value={adjDir} onChange={(e) => setAdjDir(e.target.value as 'ADD' | 'DEDUCT')}>
                  <option value="ADD">Add (Bank → Player)</option>
                  <option value="DEDUCT">Deduct (Player → Bank)</option>
                </Select>
              </Field>
              <Field label="Amount (M USD)">
                <Input type="number" step="0.01" min="0.01" value={adjAmount} onChange={(e) => setAdjAmount(e.target.value)} className="num" required />
              </Field>
            </div>
            <Field label="Reason (required)">
              <Input value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="Passing Start, reward, fine..." required />
            </Field>
            <Button type="submit" variant="primary" className="w-full" disabled={busy || activePlayers.length === 0}>
              Commit Adjustment
            </Button>
          </form>
        </Card>

        <Card>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
            <ArrowRightLeft className="w-4 h-4 text-blue-600 dark:text-blue-300" />
            Player-to-Player Transfer
          </h3>
          <form onSubmit={handleTransfer} className="space-y-3">
            <Field label="From Player">
              <Select value={fromPlayer} onChange={(e) => setFromPlayer(e.target.value)} required>
                {activePlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatMoney(p.cashUnits, { compact: true })})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="To Player">
              <Select value={toPlayer} onChange={(e) => setToPlayer(e.target.value)} required>
                {activePlayers.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Amount (M USD)">
              <Input type="number" step="0.01" min="0.01" value={trfAmount} onChange={(e) => setTrfAmount(e.target.value)} className="num" required />
            </Field>
            <Field label="Reason">
              <Input value={trfReason} onChange={(e) => setTrfReason(e.target.value)} placeholder="Deal payment, settlement..." />
            </Field>
            <Button type="submit" variant="gold" className="w-full" disabled={busy || activePlayers.length < 2}>
              Transfer Funds
            </Button>
          </form>
        </Card>

        <Card>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-4">Adjust Bank Reserve</h3>
          <form onSubmit={handleFund} className="space-y-3">
            <Field label="Delta Amount (M USD)" hint="Positive to add treasury funds, negative to withdraw.">
              <Input type="number" step="0.01" value={fundAmount} onChange={(e) => setFundAmount(e.target.value)} placeholder="5000" className="num" required />
            </Field>
            <Field label="Reason (required)">
              <Input value={fundReason} onChange={(e) => setFundReason(e.target.value)} placeholder="Replenish reserve for Stock Exchange..." required />
            </Field>
            <Button type="submit" variant="secondary" className="w-full" disabled={busy}>
              Record Reserve Funding
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
