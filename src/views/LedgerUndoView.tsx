import React, { useEffect, useMemo, useState } from 'react';
import { Undo2, Redo2, Download, Search, AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react';
import { api, newIdempotencyKey, type ReconciliationReport } from '../lib/api.ts';
import { formatMoney } from '../shared/money.ts';
import { getRentSourceLabel } from '../shared/rules.ts';
import type { GameRecord, RentSource, TransactionRecord } from '../shared/types.ts';
import {
  Button,
  Card,
  Field,
  Input,
  Modal,
  Notice,
  SectionHeader,
  Select,
  downloadCsv,
  useDebouncedValue,
} from '../components/ui.tsx';

const PAGE_SIZE = 50;

export function LedgerUndoView({
  game,
  initialTab = 'LEDGER',
  onGameUpdated,
  onReconciled,
  onToast,
}: {
  game: GameRecord;
  initialTab?: 'LEDGER' | 'UNDO' | 'AUDIT';
  onGameUpdated: (g: GameRecord) => void;
  onReconciled: (r: ReconciliationReport) => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [tab, setTab] = useState<'LEDGER' | 'UNDO' | 'AUDIT'>(initialTab);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 150);
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'COMMITTED' | 'REVERSED'>('ALL');
  const [txPage, setTxPage] = useState(1);
  const [ledgerPage, setLedgerPage] = useState(1);

  // Undo modal state
  const [undoTarget, setUndoTarget] = useState<TransactionRecord | null>(null);
  const [undoDeps, setUndoDeps] = useState<TransactionRecord[]>([]);
  const [undoReason, setUndoReason] = useState('');
  const [busy, setBusy] = useState(false);

  // Redo modal state
  const [redoTarget, setRedoTarget] = useState<TransactionRecord | null>(null);
  const [redoReason, setRedoReason] = useState('');

  useEffect(() => {
    setTxPage(1);
  }, [debouncedSearch, typeFilter, statusFilter]);

  const txTypes = useMemo(() => {
    const s = new Set(game.transactions.map((t) => t.type));
    return ['ALL', ...Array.from(s).sort()];
  }, [game.transactions]);

  const filteredTx = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return [...game.transactions]
      .reverse()
      .filter((t) => {
        if (typeFilter !== 'ALL' && t.type !== typeFilter) return false;
        if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
        if (q && !t.summary.toLowerCase().includes(q) && !t.reason.toLowerCase().includes(q) && !t.id.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      });
  }, [game.transactions, debouncedSearch, typeFilter, statusFilter]);

  const totalTxPages = Math.max(1, Math.ceil(filteredTx.length / PAGE_SIZE));
  const safeTxPage = Math.min(txPage, totalTxPages);
  const pagedTx = useMemo(
    () => filteredTx.slice((safeTxPage - 1) * PAGE_SIZE, safeTxPage * PAGE_SIZE),
    [filteredTx, safeTxPage]
  );

  const reversedLedger = useMemo(() => [...game.ledgerEntries].reverse(), [game.ledgerEntries]);
  const totalLedgerPages = Math.max(1, Math.ceil(reversedLedger.length / PAGE_SIZE));
  const safeLedgerPage = Math.min(ledgerPage, totalLedgerPages);
  const pagedLedger = useMemo(
    () => reversedLedger.slice((safeLedgerPage - 1) * PAGE_SIZE, safeLedgerPage * PAGE_SIZE),
    [reversedLedger, safeLedgerPage]
  );

  const undoableTx = useMemo(
    () => [...game.transactions].reverse().filter((t) => t.type !== 'GAME_SETUP' && t.type !== 'REVERSAL'),
    [game.transactions]
  );

  const openUndo = async (tx: TransactionRecord) => {
    setUndoTarget(tx);
    setUndoReason('');
    setUndoDeps([]);
    try {
      const res = await api.getDependencies(game.id, tx.id);
      setUndoDeps(res.dependencies);
    } catch {
      setUndoDeps([]);
    }
  };

  const handleConfirmUndo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!undoTarget) return;
    setBusy(true);
    try {
      const res = await api.undoTransaction(game.id, undoTarget.id, {
        reason: undoReason.trim(),
        idempotencyKey: newIdempotencyKey('undo'),
      });
      onGameUpdated(res.game);
      onReconciled(res.reconciliation);
      setUndoTarget(null);
      setUndoReason('');
      onToast('success', 'Transaction reversed with linked compensating entries.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Undo failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRedo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!redoTarget) return;
    setBusy(true);
    try {
      const res = await api.redoTransaction(game.id, redoTarget.id, {
        reason: redoReason.trim() || 'Banker redo replay',
        idempotencyKey: newIdempotencyKey('redo'),
      });
      onGameUpdated(res.game);
      onReconciled(res.reconciliation);
      setRedoTarget(null);
      setRedoReason('');
      onToast('success', 'Exact original transaction replayed without rerolling.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Redo failed.');
    } finally {
      setBusy(false);
    }
  };

  const exportLedgerCsv = () => {
    downloadCsv(
      `ledger-${game.id}.csv`,
      ['Entry ID', 'TX ID', 'Account Type', 'Account', 'Type', 'Signed Delta (M)', 'Balance Before (M)', 'Balance After (M)', 'Memo', 'Timestamp'],
      game.ledgerEntries.map((e) => [
        e.id,
        e.transactionId,
        e.accountType,
        e.accountName,
        e.entryType,
        (e.signedDeltaUnits / 10_000).toFixed(4),
        (e.balanceBeforeUnits / 10_000).toFixed(4),
        (e.balanceAfterUnits / 10_000).toFixed(4),
        e.memo,
        e.createdAt,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Ledger, Undo/Redo & Audit"
        subtitle="Immutable append-only history. Every undo posts compensating entries — nothing is ever deleted or rerolled."
        action={
          <Button variant="secondary" size="sm" onClick={exportLedgerCsv}>
            <Download className="w-3.5 h-3.5" />
            Export Ledger CSV
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-1 p-1 glass-subtle rounded-xl w-fit">
        {[
          { id: 'LEDGER' as const, label: `Transactions (${game.transactions.length})` },
          { id: 'UNDO' as const, label: 'Undo / Redo Centre' },
          { id: 'AUDIT' as const, label: `Audit Log (${game.auditLogs.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 min-h-[38px] text-xs font-medium rounded-lg transition-all cursor-pointer border ${
              tab === t.id
                ? 'bg-blue-600/14 dark:bg-blue-500/22 text-blue-700 dark:text-sky-100 border-blue-500/35 dark:border-blue-400/45 shadow-[0_0_14px_-4px_rgba(59,130,246,0.35)]'
                : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-white hover:bg-blue-950/5 dark:hover:bg-white/6'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Ledger & Transactions Tab */}
      {tab === 'LEDGER' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search summary, reason, or transaction ID..."
                className="pl-9"
              />
            </div>
            <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="sm:w-48">
              {txTypes.map((t) => (
                <option key={t} value={t}>{t === 'ALL' ? 'All Types' : t.replace(/_/g, ' ')}</option>
              ))}
            </Select>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} className="sm:w-40">
              <option value="ALL">All Statuses</option>
              <option value="COMMITTED">Committed</option>
              <option value="REVERSED">Reversed</option>
            </Select>
          </div>

          <Card padding="p-0" className="overflow-hidden">
            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 glass-table-head border-b border-blue-900/10 dark:border-blue-200/14 text-slate-600 dark:text-slate-400 z-10">
                  <tr className="text-left">
                    <th className="py-3 px-4 font-medium">#</th>
                    <th className="py-3 px-3 font-medium">Type</th>
                    <th className="py-3 px-3 font-medium">Summary &amp; Reason</th>
                    <th className="py-3 px-3 font-medium text-right">Amount</th>
                    <th className="py-3 px-3 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedTx.map((tx) => (
                    <tr
                      key={tx.id}
                      className={`border-b border-blue-900/8 dark:border-blue-200/10 last:border-0 hover:bg-blue-500/6 dark:hover:bg-blue-400/8 transition-colors ${
                        tx.status === 'REVERSED' ? 'opacity-55' : ''
                      }`}
                    >
                      <td className="py-2.5 px-4 num text-slate-500 dark:text-slate-400">{tx.seq}</td>
                      <td className="py-2.5 px-3 font-medium text-blue-700 dark:text-sky-300 whitespace-nowrap">
                        {tx.type.replace(/_/g, ' ')}
                      </td>
                      <td className="py-2.5 px-3">
                        <p
                          className={`font-medium ${
                            tx.status === 'REVERSED'
                              ? 'line-through text-slate-500 dark:text-slate-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {tx.summary}
                        </p>
                        <p className="text-slate-600 dark:text-slate-400">
                          {tx.reason}
                          {tx.type === 'RENT_COLLECT' && typeof tx.meta?.rentPercent === 'number' && (
                            <>
                              {' · '}
                              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                {tx.meta.rentPercent}%{' '}
                                {getRentSourceLabel(
                                  (tx.meta.rentSource as RentSource) || 'DEFAULT_10',
                                  tx.meta.rentPercent
                                )}
                              </span>
                            </>
                          )}
                          {' · '}ID <span className="num text-slate-500 dark:text-slate-500">{tx.id}</span>
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-right num font-semibold text-amber-700 dark:text-[#E6C068] whitespace-nowrap">
                        {formatMoney(tx.amountUnits)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={
                            tx.status === 'REVERSED'
                              ? 'text-rose-600 dark:text-rose-400 font-medium'
                              : 'text-emerald-700 dark:text-emerald-400 font-medium'
                          }
                        >
                          {tx.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-500 dark:text-slate-400 whitespace-nowrap num">
                        {new Date(tx.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                  {pagedTx.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-10 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                        No transactions match your current filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {filteredTx.length > PAGE_SIZE && (
              <div className="px-4 py-3 border-t border-blue-900/10 dark:border-blue-200/14 glass-table-head flex items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
                <span className="num">
                  Showing {(safeTxPage - 1) * PAGE_SIZE + 1}–{Math.min(safeTxPage * PAGE_SIZE, filteredTx.length)} of {filteredTx.length}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setTxPage((p) => Math.max(1, p - 1))}
                    disabled={safeTxPage <= 1}
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Prev
                  </Button>
                  <span className="num px-1 text-slate-800 dark:text-slate-200">
                    {safeTxPage} / {totalTxPages}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setTxPage((p) => Math.min(totalTxPages, p + 1))}
                    disabled={safeTxPage >= totalTxPages}
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </Card>

          <Card padding="p-0" className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-blue-900/10 dark:border-blue-200/14 glass-table-head flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Double-Entry Ledger Postings ({game.ledgerEntries.length})
              </h3>
            </div>
            <div className="overflow-x-auto max-h-[380px]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 glass-table-head border-b border-blue-900/10 dark:border-blue-200/14 text-slate-600 dark:text-slate-400 z-10">
                  <tr className="text-left">
                    <th className="py-2.5 px-4 font-medium">Account</th>
                    <th className="py-2.5 px-3 font-medium">Memo</th>
                    <th className="py-2.5 px-3 font-medium text-right">Delta</th>
                    <th className="py-2.5 px-4 font-medium text-right">Balance After</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedLedger.map((e) => (
                    <tr
                      key={e.id}
                      className="border-b border-blue-900/8 dark:border-blue-200/10 last:border-0 hover:bg-blue-500/6 dark:hover:bg-blue-400/8 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {e.accountName}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{e.memo}</td>
                      <td
                        className={`py-2.5 px-3 text-right num font-semibold whitespace-nowrap ${
                          e.signedDeltaUnits >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatMoney(e.signedDeltaUnits, { showSign: true })}
                      </td>
                      <td className="py-2.5 px-4 text-right num text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {formatMoney(e.balanceAfterUnits)}
                      </td>
                    </tr>
                  ))}
                  {pagedLedger.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                        No ledger postings recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {reversedLedger.length > PAGE_SIZE && (
              <div className="px-4 py-3 border-t border-blue-900/10 dark:border-blue-200/14 glass-table-head flex items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
                <span className="num">
                  Showing {(safeLedgerPage - 1) * PAGE_SIZE + 1}–{Math.min(safeLedgerPage * PAGE_SIZE, reversedLedger.length)} of {reversedLedger.length}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setLedgerPage((p) => Math.max(1, p - 1))}
                    disabled={safeLedgerPage <= 1}
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Prev
                  </Button>
                  <span className="num px-1 text-slate-800 dark:text-slate-200">
                    {safeLedgerPage} / {totalLedgerPages}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setLedgerPage((p) => Math.min(totalLedgerPages, p + 1))}
                    disabled={safeLedgerPage >= totalLedgerPages}
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Undo / Redo Centre */}
      {tab === 'UNDO' && (
        <div className="space-y-4">
          <Notice tone="info" title="Banker-only audited reversal">
            Reversing requires explicit confirmation and a written reason. If later transactions depend on the same player or property, undo them in reverse chronological order first.
          </Notice>

          <Card padding="p-0" className="overflow-hidden">
            <div className="divide-y divide-blue-900/8 dark:divide-blue-200/10">
              {undoableTx.length === 0 ? (
                <p className="px-5 py-10 text-sm text-slate-500 dark:text-slate-400 text-center">
                  No undoable actions recorded yet.
                </p>
              ) : (
                undoableTx.map((tx) => (
                  <div
                    key={tx.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-blue-500/5 dark:hover:bg-white/4 transition-colors"
                  >
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-medium ${
                          tx.status === 'REVERSED'
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        <span className="num text-blue-700 dark:text-sky-300">#{tx.seq}</span> · {tx.summary}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        {tx.reason} · {new Date(tx.createdAt).toLocaleString()}
                        {tx.reversedByTxId ? ` · Reversed by ${tx.reversedByTxId}` : ''}
                        {tx.redoneByTxId ? ` · Redone by ${tx.redoneByTxId}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {tx.status === 'COMMITTED' ? (
                        <Button variant="danger" size="sm" onClick={() => openUndo(tx)}>
                          <Undo2 className="w-3.5 h-3.5" />
                          Undo
                        </Button>
                      ) : !tx.redoneByTxId ? (
                        <Button variant="cyan" size="sm" onClick={() => { setRedoTarget(tx); setRedoReason(''); }}>
                          <Redo2 className="w-3.5 h-3.5" />
                          Redo
                        </Button>
                      ) : (
                        <span className="text-xs text-slate-500 dark:text-slate-500 px-2">Redone</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Audit Log Tab */}
      {tab === 'AUDIT' && (
        <Card padding="p-0" className="overflow-hidden">
          <div className="divide-y divide-blue-900/8 dark:divide-blue-200/10 max-h-[600px] overflow-y-auto">
            {game.auditLogs.map((a) => (
              <div
                key={a.id}
                className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-blue-500/5 dark:hover:bg-white/4 transition-colors"
              >
                <div>
                  <p className="font-semibold text-blue-700 dark:text-sky-300">
                    {a.action} · <span className="font-normal text-slate-800 dark:text-slate-200">{a.details}</span>
                  </p>
                  <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                    By {a.actor} · Entity: {a.entityType}/{a.entityId}
                    {a.reason ? ` · Reason: ${a.reason}` : ''}
                  </p>
                </div>
                <span className="text-slate-500 dark:text-slate-500 whitespace-nowrap num">
                  {new Date(a.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
            {game.auditLogs.length === 0 && (
              <p className="px-5 py-10 text-sm text-slate-500 dark:text-slate-400 text-center">
                No audit entries recorded yet.
              </p>
            )}
          </div>
        </Card>
      )}

      {/* Undo Confirmation Modal */}
      <Modal
        open={Boolean(undoTarget)}
        onClose={() => setUndoTarget(null)}
        title="Confirm Undo / Reversal"
        subtitle="Original record stays permanently in history; compensating entries are posted."
      >
        {undoTarget && (
          <form onSubmit={handleConfirmUndo} className="space-y-4">
            <div className="glass-subtle rounded-xl p-3.5 text-sm">
              <p className="font-semibold text-slate-900 dark:text-white">{undoTarget.summary}</p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                TX <span className="num text-slate-800 dark:text-slate-300">{undoTarget.id}</span> · Amount{' '}
                <span className="num font-semibold text-amber-700 dark:text-[#E6C068]">{formatMoney(undoTarget.amountUnits)}</span>
              </p>
            </div>

            {undoDeps.length > 0 && (
              <Notice tone="danger" title={`${undoDeps.length} dependent later transaction(s) detected`}>
                <div className="text-xs space-y-1 mt-1">
                  <p className="flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    Undo these newer transactions first in reverse chronological order:
                  </p>
                  {undoDeps.slice(-3).map((d) => (
                    <p key={d.id} className="font-medium text-rose-800 dark:text-rose-100">
                      #{d.seq} — {d.summary}
                    </p>
                  ))}
                </div>
              </Notice>
            )}

            <Field label="Reason for Undo (required)">
              <Input
                value={undoReason}
                onChange={(e) => setUndoReason(e.target.value)}
                placeholder="e.g. Incorrect player selected, physical dice misread..."
                required
                minLength={2}
              />
            </Field>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setUndoTarget(null)}>Cancel</Button>
              <Button type="submit" variant="danger" disabled={busy || undoDeps.length > 0}>
                {busy ? 'Reversing...' : 'Confirm Exact Reversal'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Redo Confirmation Modal */}
      <Modal
        open={Boolean(redoTarget)}
        onClose={() => setRedoTarget(null)}
        title="Confirm Redo"
        subtitle="Replays the exact original recorded outcome — never rerolls RNG."
      >
        {redoTarget && (
          <form onSubmit={handleConfirmRedo} className="space-y-4">
            <div className="glass-subtle rounded-xl p-3.5 text-sm">
              <p className="font-semibold text-slate-900 dark:text-white">{redoTarget.summary}</p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                ID: <span className="num text-slate-800 dark:text-slate-300">{redoTarget.id}</span>
              </p>
            </div>
            <Field label="Reason for Redo">
              <Input value={redoReason} onChange={(e) => setRedoReason(e.target.value)} placeholder="Restoring valid action..." />
            </Field>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setRedoTarget(null)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? 'Replaying...' : 'Confirm Redo'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
