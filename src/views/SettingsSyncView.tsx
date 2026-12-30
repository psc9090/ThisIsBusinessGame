import React, { useState, useEffect } from 'react';
import { Download, Database, CheckCircle2, AlertTriangle, Moon, Sun, Palette, Lock, RefreshCw, ShieldCheck, Radio } from 'lucide-react';
import { api, type SupabaseHealthReport } from '../lib/api.ts';
import { unitsToDisplayNumber } from '../shared/money.ts';
import type { AccessStatus, GameRecord } from '../shared/types.ts';
import {
  Button,
  Card,
  Field,
  Input,
  Notice,
  SectionHeader,
  ThemeSwitcher,
  type AppTheme,
} from '../components/ui.tsx';

export function SettingsSyncView({
  game,
  accessStatus,
  theme,
  onChangeTheme,
  reducedMotion,
  onToggleReducedMotion,
  onGameUpdated,
  onRefreshAccess,
  onToast,
}: {
  game: GameRecord | null;
  accessStatus: AccessStatus;
  theme: AppTheme;
  onChangeTheme: (next: AppTheme) => void;
  reducedMotion: boolean;
  onToggleReducedMotion: (val: boolean) => void;
  onGameUpdated: (g: GameRecord) => void;
  onRefreshAccess?: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [minReserveM, setMinReserveM] = useState(
    game ? String(unitsToDisplayNumber(game.bankRules.minReserveWarningUnits)) : '1500'
  );
  const [blockStock, setBlockStock] = useState(game?.bankRules.blockStockIfInsufficientReserve ?? true);
  const [blockReward, setBlockReward] = useState(game?.bankRules.blockRewardIfInsufficientReserve ?? true);
  const [allowBankBuyback, setAllowBankBuyback] = useState(game?.bankRules.allowBankBuyback ?? false);
  const [bankBuybackPercent, setBankBuybackPercent] = useState(
    game ? String(game.bankRules.bankBuybackPercent) : '50'
  );
  const [allowP2PSale, setAllowP2PSale] = useState(game?.bankRules.allowP2PSale ?? true);
  const [turnTracking, setTurnTracking] = useState(game?.turnTrackingEnabled ?? true);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState<SupabaseHealthReport | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [pinLoginInput, setPinLoginInput] = useState('');
  const [pinBusy, setPinBusy] = useState(false);

  useEffect(() => {
    api.supabaseHealth().then(setHealth).catch(() => {});
  }, []);

  useEffect(() => {
    if (!game) return;
    setMinReserveM(String(unitsToDisplayNumber(game.bankRules.minReserveWarningUnits)));
    setBlockStock(game.bankRules.blockStockIfInsufficientReserve);
    setBlockReward(game.bankRules.blockRewardIfInsufficientReserve);
    setAllowBankBuyback(game.bankRules.allowBankBuyback);
    setBankBuybackPercent(String(game.bankRules.bankBuybackPercent));
    setAllowP2PSale(game.bankRules.allowP2PSale);
    setTurnTracking(game.turnTrackingEnabled);
  }, [game]);

  const handleRunMigrationCheck = async () => {
    setMigrating(true);
    try {
      const res = await api.runMigration();
      setHealth(res.health);
      if (onRefreshAccess) await onRefreshAccess();
      onToast(
        res.report.migrated ? 'success' : 'error',
        res.report.migrated
          ? `Verified ${res.report.verifiedGameIds.length} migrated game(s) in Supabase PostgreSQL.`
          : res.report.error || 'Migration verification reported discrepancies.'
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Migration verification failed.');
    } finally {
      setMigrating(false);
    }
  };

  const handleSavePin = async (pinVal: string | null) => {
    if (!game) return;
    setPinBusy(true);
    try {
      const res = await api.setGameBankerPin(game.id, pinVal);
      setNewPin('');
      if (onRefreshAccess) await onRefreshAccess();
      onToast('success', res.pinEnabled ? 'Banker PIN enabled for this session.' : 'Banker PIN disabled.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update Banker PIN.');
    } finally {
      setPinBusy(false);
    }
  };

  const handleSwitchRole = async (role: 'BANKER' | 'PLAYER') => {
    try {
      await api.setRole(role, game?.id ?? null);
      if (onRefreshAccess) await onRefreshAccess();
      onToast('info', `Switched to ${role === 'PLAYER' ? 'Player View' : 'Banker Mode'}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Cannot switch role without Banker PIN.');
    }
  };

  const handleSettingsPinUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinLoginInput.trim()) return;
    setPinBusy(true);
    try {
      await api.verifyBankerPin(pinLoginInput.trim(), game?.id ?? null);
      setPinLoginInput('');
      if (onRefreshAccess) await onRefreshAccess();
      onToast('success', 'Banker access unlocked.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Incorrect Banker PIN.');
    } finally {
      setPinBusy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!game) return;
    setBusy(true);
    try {
      const res = await api.updateRules(game.id, {
        bankRules: {
          minReserveWarningUnits: Math.max(0, Math.round((Number(minReserveM) || 0) * 10_000)),
          blockStockIfInsufficientReserve: blockStock,
          blockRewardIfInsufficientReserve: blockReward,
          allowBankBuyback,
          bankBuybackPercent: Math.max(0, Math.min(100, Number(bankBuybackPercent) || 0)),
          allowP2PSale,
        },
        turnTrackingEnabled: turnTracking,
        note: note.trim() || 'Game settings updated',
      });
      onGameUpdated(res.game);
      setNote('');
      onToast('success', `Game settings saved (v${res.ruleVersion}).`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    if (!game) return;
    try {
      await api.exportGame(game.id);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to export backup.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Settings & Access"
        subtitle="Manage appearance theme, game policies, backup exports, and Supabase deployment status."
        action={
          game ? (
            <Button variant="secondary" onClick={handleExport}>
              <Download className="w-4 h-4" />
              Download Full JSON Backup
            </Button>
          ) : undefined
        }
      />

      {/* Appearance & Dual-Theme Switcher */}
      <Card className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Palette className="w-5 h-5 text-blue-600 dark:text-sky-400" />
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Appearance &amp; Theme
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Switches instantaneously across every screen and persists automatically on this device.
              </p>
            </div>
          </div>
          <ThemeSwitcher theme={theme} onChange={onChangeTheme} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Midnight Blue Glass Preview Card */}
          <button
            type="button"
            onClick={() => onChangeTheme('midnight')}
            aria-pressed={theme === 'midnight'}
            className={`text-left rounded-2xl p-4 border transition-all duration-200 cursor-pointer ${
              theme === 'midnight'
                ? 'border-blue-500/70 ring-2 ring-blue-500/25 bg-blue-500/6 dark:bg-blue-500/12'
                : 'border-blue-900/12 dark:border-blue-200/14 hover:border-blue-500/40 dark:hover:border-blue-400/40 bg-white/40 dark:bg-white/3'
            }`}
          >
            <div className="relative h-24 rounded-xl overflow-hidden border border-blue-300/25 mb-3 bg-[#020817]">
              <div
                className="absolute -top-8 -left-8 w-36 h-36 rounded-full blur-2xl opacity-90"
                style={{ background: 'radial-gradient(circle, rgba(37,99,235,0.75) 0%, transparent 70%)' }}
              />
              <div
                className="absolute -top-6 -right-6 w-28 h-28 rounded-full blur-2xl opacity-75"
                style={{ background: 'radial-gradient(circle, rgba(99,102,241,0.55) 0%, transparent 70%)' }}
              />
              <div
                className="absolute -bottom-8 left-1/4 w-36 h-16 rounded-full blur-2xl opacity-65"
                style={{ background: 'radial-gradient(circle, rgba(249,115,22,0.45) 0%, transparent 70%)' }}
              />
              <div className="relative z-10 p-3 flex flex-col justify-between h-full">
                <div className="flex items-center justify-between">
                  <div className="h-2 w-16 rounded-full bg-white/80" />
                  <div className="h-4 w-10 rounded-md bg-blue-500/35 border border-blue-300/40" />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="h-9 rounded-lg bg-white/8 border border-blue-200/20 backdrop-blur-sm" />
                  <div className="h-9 rounded-lg bg-white/8 border border-blue-200/20 backdrop-blur-sm" />
                  <div className="h-9 rounded-lg bg-amber-400/15 border border-amber-300/35 backdrop-blur-sm" />
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Moon className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
                <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Midnight Blue Glass
                </span>
              </div>
              <span className="text-[11px] font-medium text-blue-700 dark:text-sky-300">
                {theme === 'midnight' ? 'Active · Default' : 'Default'}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Deep navy canvas with royal-blue glow, violet depth, warm bottom reflection, and frosted translucent panels.
            </p>
          </button>

          {/* Light Glass Preview Card */}
          <button
            type="button"
            onClick={() => onChangeTheme('light')}
            aria-pressed={theme === 'light'}
            className={`text-left rounded-2xl p-4 border transition-all duration-200 cursor-pointer ${
              theme === 'light'
                ? 'border-blue-500/70 ring-2 ring-blue-500/25 bg-blue-500/6 dark:bg-blue-500/12'
                : 'border-blue-900/12 dark:border-blue-200/14 hover:border-blue-500/40 dark:hover:border-blue-400/40 bg-white/40 dark:bg-white/3'
            }`}
          >
            <div className="relative h-24 rounded-xl overflow-hidden border border-blue-900/12 mb-3 bg-[#f1f6fd]">
              <div
                className="absolute -top-8 -left-8 w-36 h-36 rounded-full blur-2xl opacity-75"
                style={{ background: 'radial-gradient(circle, rgba(96,165,250,0.5) 0%, transparent 70%)' }}
              />
              <div
                className="absolute -top-6 -right-6 w-28 h-28 rounded-full blur-2xl opacity-65"
                style={{ background: 'radial-gradient(circle, rgba(165,180,252,0.5) 0%, transparent 70%)' }}
              />
              <div
                className="absolute -bottom-8 left-1/4 w-36 h-16 rounded-full blur-2xl opacity-55"
                style={{ background: 'radial-gradient(circle, rgba(251,146,60,0.32) 0%, transparent 70%)' }}
              />
              <div className="relative z-10 p-3 flex flex-col justify-between h-full">
                <div className="flex items-center justify-between">
                  <div className="h-2 w-16 rounded-full bg-slate-900/75" />
                  <div className="h-4 w-10 rounded-md bg-blue-600/20 border border-blue-500/35" />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="h-9 rounded-lg bg-white/80 border border-blue-900/10 shadow-sm" />
                  <div className="h-9 rounded-lg bg-white/80 border border-blue-900/10 shadow-sm" />
                  <div className="h-9 rounded-lg bg-amber-50/90 border border-amber-500/30 shadow-sm" />
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sun className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Light Glass
                </span>
              </div>
              <span className="text-[11px] font-medium text-blue-700 dark:text-sky-300">
                {theme === 'light' ? 'Active' : 'Daylight'}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Pearl-white &amp; icy sky-blue frosted surfaces, crisp navy typography, and soft blue ambient shadows.
            </p>
          </button>
        </div>
      </Card>

      {game && (
        <form onSubmit={handleSave}>
          <Card className="space-y-5">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Bank &amp; Trading Policies
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <Field label="Low Reserve Warning Threshold (M USD)">
                <Input type="number" min="0" step="1" value={minReserveM} onChange={(e) => setMinReserveM(e.target.value)} />
              </Field>
              <Field label="Bank Buyback Percentage (%)" hint="Used when bank buyback is enabled.">
                <Input
                  type="number"
                  min="0"
                  max="100"
                  value={bankBuybackPercent}
                  onChange={(e) => setBankBuybackPercent(e.target.value)}
                  disabled={!allowBankBuyback}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-slate-800 dark:text-slate-200 pt-2">
              <label className="flex items-center gap-2.5 cursor-pointer min-h-[38px]">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-blue-600 dark:accent-blue-400 cursor-pointer shrink-0"
                  checked={blockStock}
                  onChange={(e) => setBlockStock(e.target.checked)}
                />
                Block Stock trades if bank reserve cannot cover max +300% profit
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer min-h-[38px]">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-blue-600 dark:accent-blue-400 cursor-pointer shrink-0"
                  checked={blockReward}
                  onChange={(e) => setBlockReward(e.target.checked)}
                />
                Block Event rewards if bank reserve is insufficient
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer min-h-[38px]">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-blue-600 dark:accent-blue-400 cursor-pointer shrink-0"
                  checked={allowP2PSale}
                  onChange={(e) => setAllowP2PSale(e.target.checked)}
                />
                Allow player-to-player property sales
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer min-h-[38px]">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-blue-600 dark:accent-blue-400 cursor-pointer shrink-0"
                  checked={allowBankBuyback}
                  onChange={(e) => setAllowBankBuyback(e.target.checked)}
                />
                Allow selling properties back to bank
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer min-h-[38px]">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-blue-600 dark:accent-blue-400 cursor-pointer shrink-0"
                  checked={turnTracking}
                  onChange={(e) => setTurnTracking(e.target.checked)}
                />
                Enable round &amp; turn tracking
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end pt-3 border-t border-blue-900/10 dark:border-blue-200/12">
              <Field label="Audit Note" className="md:col-span-2">
                <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason for policy change..." />
              </Field>
              <Button type="submit" variant="primary" disabled={busy}>
                Save Settings
              </Button>
            </div>
          </Card>
        </form>
      )}

      <Card className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">Accessibility</h3>
        <label className="flex items-center gap-2.5 text-sm text-slate-800 dark:text-slate-200 cursor-pointer min-h-[38px]">
          <input
            type="checkbox"
            className="w-4 h-4 accent-blue-600 dark:accent-blue-400 cursor-pointer shrink-0"
            checked={reducedMotion}
            onChange={(e) => onToggleReducedMotion(e.target.checked)}
          />
          Reduce UI animations, ambient orbs, and card reveal transitions (respects system prefers-reduced-motion automatically)
        </label>
      </Card>

      <Card className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-amber-700 dark:text-[#E6C068]" />
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Supabase PostgreSQL Cloud Database &amp; Migration
              </h3>
              {health?.diagnostics?.urlHost && (
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {health.diagnostics.urlHost}
                </p>
              )}
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={handleRunMigrationCheck} disabled={migrating}>
            <RefreshCw className={`w-3.5 h-3.5 ${migrating ? 'animate-spin' : ''}`} />
            {migrating ? 'Verifying...' : 'Verify Cloud Sync & Migration'}
          </Button>
        </div>

        <Notice
          tone={accessStatus.supabasePrimary ? 'success' : 'info'}
          title={
            accessStatus.supabasePrimary
              ? 'Supabase PostgreSQL is active as your primary permanent database'
              : accessStatus.supabaseConfigured
              ? 'Supabase credentials detected — click Verify Cloud Sync above'
              : 'Running on local persistent store'
          }
        >
          Every financial action, property purchase, rent charge, stock trade, event/tax card draw, and completed game
          result is atomically committed to PostgreSQL with Row Level Security enabled and broadcast live via Supabase Realtime.
          Your original JSON backup at <code className="font-mono">data/db.backup.pre-supabase.json</code> is preserved untouched.
        </Notice>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          {[
            { label: 'SUPABASE_URL', ok: accessStatus.supabaseUrlSet, fmt: health?.diagnostics?.urlHost ? 'connected' : '' },
            { label: 'ANON / PUBLISHABLE', ok: accessStatus.supabaseAnonSet, fmt: accessStatus.anonKeyFormat || '' },
            { label: 'SERVICE / SECRET', ok: accessStatus.supabaseServiceSet, fmt: accessStatus.serviceKeyFormat || '' },
            { label: 'REALTIME SYNC', ok: Boolean(accessStatus.realtimeEnabled), fmt: accessStatus.realtimeEnabled ? 'broadcast' : 'off' },
          ].map((env) => (
            <div
              key={env.label}
              className={`rounded-xl px-3.5 py-3 flex items-center justify-between gap-2 border ${
                env.ok
                  ? 'bg-emerald-500/10 dark:bg-emerald-500/10 border-emerald-500/30 dark:border-emerald-400/28'
                  : 'glass-subtle'
              }`}
            >
              <div className="min-w-0">
                <p className="num font-medium text-slate-800 dark:text-slate-200 truncate">{env.label}</p>
                {env.fmt && <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{env.fmt}</p>}
              </div>
              {env.ok ? (
                env.label === 'REALTIME SYNC' ? (
                  <Radio className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                )
              ) : (
                <AlertTriangle className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
              )}
            </div>
          ))}
        </div>

        {(health?.migrationReport || accessStatus.migrationStatus)?.checks?.length ? (
          <div className="space-y-2 pt-2 border-t border-blue-900/10 dark:border-blue-200/12">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              Migrated Game Verification
            </p>
            {(health?.migrationReport || accessStatus.migrationStatus)!.checks.map((c) => (
              <div
                key={c.gameId}
                className="rounded-xl px-3.5 py-2.5 glass-subtle border border-blue-900/10 dark:border-blue-200/14 text-xs flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <span className="font-semibold text-slate-900 dark:text-white">{c.name}</span>{' '}
                  <span className="font-mono text-slate-500">({c.gameId} · Code {c.gameCode})</span>
                </div>
                <div className="flex flex-wrap items-center gap-3 num">
                  <span>Players: {c.playersInDb}/{c.playersExpected}</span>
                  <span>Properties: {c.propertiesInDb}/{c.propertiesExpected}</span>
                  <span>Tx: {c.transactionsInDb}/{c.transactionsExpected}</span>
                  <span className={c.verified && c.ledgerBalanced ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-500 font-semibold'}>
                    {c.verified && c.ledgerBalanced ? 'Verified & Balanced' : 'Check Needed'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </Card>

      {/* Device View & Optional Banker PIN Security */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <Lock className="w-5 h-5 text-blue-600 dark:text-sky-400" />
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Device Role &amp; Optional Banker PIN
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Current device mode: <strong className="text-slate-900 dark:text-white">{accessStatus.role === 'PLAYER' ? 'Player View' : 'Banker Mode'}</strong>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {accessStatus.role === 'PLAYER' ? (
              <Button variant="secondary" size="sm" onClick={() => handleSwitchRole('BANKER')}>
                Switch to Banker Mode
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => handleSwitchRole('PLAYER')}>
                Preview as Player View
              </Button>
            )}
          </div>
        </div>

        {accessStatus.bankerPinRequired && !accessStatus.bankerAuthenticated && (
          <form
            onSubmit={handleSettingsPinUnlock}
            className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end pt-2 border-t border-blue-900/10 dark:border-blue-200/12"
          >
            <Field
              label="Unlock Banker Console"
              hint="Banker PIN protection is enabled. Enter your PIN to unlock banker controls."
              className="sm:col-span-2"
            >
              <Input
                type="password"
                value={pinLoginInput}
                onChange={(e) => setPinLoginInput(e.target.value)}
                placeholder="Enter Banker PIN"
                required
              />
            </Field>
            <Button type="submit" variant="gold" size="sm" disabled={pinBusy || !pinLoginInput.trim()}>
              {pinBusy ? 'Verifying...' : 'Unlock Banker Mode'}
            </Button>
          </form>
        )}

        {game && accessStatus.role !== 'PLAYER' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end pt-2 border-t border-blue-900/10 dark:border-blue-200/12">
            <Field
              label={`Session Banker PIN for "${game.name}"`}
              hint={accessStatus.bankerPinRequired ? 'PIN protection is currently ACTIVE.' : 'Optional. Leave unset for instant single-device play.'}
              className="sm:col-span-2"
            >
              <Input
                type="password"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="Enter a PIN (4–20 chars) to protect Banker actions"
              />
            </Field>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={pinBusy || newPin.trim().length < 3}
                onClick={() => handleSavePin(newPin.trim())}
              >
                Save PIN
              </Button>
              {accessStatus.bankerPinRequired && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={pinBusy}
                  onClick={() => handleSavePin(null)}
                >
                  Disable PIN
                </Button>
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
