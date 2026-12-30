import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { api } from '../lib/api.ts';
import { FLAG_EMOJI } from '../shared/catalog.ts';
import { formatMoney, parseMoneyToUnits, unitsToDisplayNumber } from '../shared/money.ts';
import {
  DEFAULT_RENT_PERCENT,
  MAX_RENT_PERCENT,
  computePropertyCurrentRentUnits,
  computeUpgradeCostUnits,
  getRentSourceLabel,
} from '../shared/rules.ts';
import type { GameRecord, RentRulesConfig } from '../shared/types.ts';
import { Button, Card, Field, Input, Notice, SectionHeader, Select } from '../components/ui.tsx';

function parsePercentInput(raw: string, label: string): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: false, error: `${label} cannot be blank. Enter a value from 0 to ${MAX_RENT_PERCENT}%.` };
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return { ok: false, error: `${label} must be a valid number.` };
  if (num < 0) return { ok: false, error: `${label} cannot be negative.` };
  if (num > MAX_RENT_PERCENT) return { ok: false, error: `${label} cannot exceed ${MAX_RENT_PERCENT}%.` };
  return { ok: true, value: Math.round(num * 100) / 100 };
}

function sourceBadgeClasses(source: 'DEFAULT_10' | 'GLOBAL_PERCENT' | 'PROPERTY_PERCENT' | 'PROPERTY_FIXED'): string {
  if (source === 'PROPERTY_PERCENT' || source === 'PROPERTY_FIXED') {
    return 'text-amber-700 dark:text-[#F3D88E] bg-amber-500/12 border-amber-500/35';
  }
  if (source === 'GLOBAL_PERCENT') {
    return 'text-blue-700 dark:text-sky-300 bg-blue-500/12 border-blue-500/35';
  }
  return 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 border-emerald-500/30';
}

export function RentRulesView({
  game,
  onGameUpdated,
  onToast,
}: {
  game: GameRecord;
  onGameUpdated: (g: GameRecord) => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [ruleName, setRuleName] = useState(game.rentRules.ruleName);
  const [baseRentPercent, setBaseRentPercent] = useState(
    String(Number.isFinite(game.rentRules.baseRentPercent) ? game.rentRules.baseRentPercent : DEFAULT_RENT_PERCENT)
  );
  const [payOwnerDirectly, setPayOwnerDirectly] = useState(game.rentRules.payOwnerDirectly);
  const [allowSelfRent, setAllowSelfRent] = useState(game.rentRules.allowSelfRent);
  const [multipliers, setMultipliers] = useState<Record<number, string>>({
    0: String(game.rentRules.upgradeMultipliers[0] ?? 1),
    1: String(game.rentRules.upgradeMultipliers[1] ?? 1.5),
    2: String(game.rentRules.upgradeMultipliers[2] ?? 2),
    3: String(game.rentRules.upgradeMultipliers[3] ?? 3),
    4: String(game.rentRules.upgradeMultipliers[4] ?? 4),
    5: String(game.rentRules.upgradeMultipliers[5] ?? 5),
  });
  const [percentOverrides, setPercentOverrides] = useState<Record<number, string>>(() => {
    const out: Record<number, string> = {};
    for (const [k, v] of Object.entries(game.rentRules.propertyPercentOverrides ?? {})) {
      if (typeof v === 'number' && Number.isFinite(v)) out[Number(k)] = String(v);
    }
    return out;
  });
  const [fixedOverrides, setFixedOverrides] = useState<Record<number, string>>(() => {
    const out: Record<number, string> = {};
    for (const [k, v] of Object.entries(game.rentRules.propertyOverrides ?? {})) {
      if (typeof v === 'number' && Number.isFinite(v)) out[Number(k)] = String(unitsToDisplayNumber(v));
    }
    return out;
  });
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const playerMap = useMemo(() => new Map(game.players.map((p) => [p.id, p])), [game.players]);

  // Build live draft rent rules so banker sees auto-calculated amounts immediately as they type
  const draftRentRules = useMemo<RentRulesConfig>(() => {
    const parsedGlobal = parsePercentInput(baseRentPercent, 'Global rent %');
    const safeGlobal = parsedGlobal.ok ? parsedGlobal.value : DEFAULT_RENT_PERCENT;

    const draftPct: Record<number, number> = {};
    for (const [sp, val] of Object.entries(percentOverrides)) {
      if (val.trim() === '') continue;
      const p = parsePercentInput(val, `Space #${sp} custom rent %`);
      if (p.ok) draftPct[Number(sp)] = p.value;
    }

    const draftFixed: Record<number, number> = {};
    for (const [sp, val] of Object.entries(fixedOverrides)) {
      if (val.trim() === '') continue;
      const p = parseMoneyToUnits(val, { allowZero: true, maxDecimals: 4 });
      if (p.ok) draftFixed[Number(sp)] = p.units;
    }

    const draftMult: Record<number, number> = {};
    for (const [lvl, val] of Object.entries(multipliers)) {
      const n = Number(val);
      draftMult[Number(lvl)] = Number.isFinite(n) && n >= 0 ? n : 1;
    }

    return {
      ...game.rentRules,
      configured: true,
      mode: 'PERCENT_OF_PRICE',
      baseRentPercent: safeGlobal,
      propertyPercentOverrides: draftPct,
      propertyOverrides: draftFixed,
      upgradeMultipliers: draftMult,
      payOwnerDirectly,
      allowSelfRent,
    };
  }, [baseRentPercent, percentOverrides, fixedOverrides, multipliers, payOwnerDirectly, allowSelfRent, game.rentRules]);

  const counts = useMemo(() => {
    let defaultCount = 0;
    let globalCount = 0;
    let customCount = 0;
    for (const prop of game.properties) {
      const calc = computePropertyCurrentRentUnits(prop, draftRentRules);
      if (calc.source === 'DEFAULT_10') defaultCount++;
      else if (calc.source === 'GLOBAL_PERCENT') globalCount++;
      else customCount++;
    }
    return { defaultCount, globalCount, customCount };
  }, [game.properties, draftRentRules]);

  const handleRestoreGlobalDefault = () => {
    setBaseRentPercent(String(DEFAULT_RENT_PERCENT));
    setRuleName('Default 10% Rent Schedule');
    setFormError(null);
    onToast('info', 'Global rent percentage reset to 10% default. Click Save Rent Settings to apply.');
  };

  const handleRestoreAllToDefault = () => {
    setBaseRentPercent(String(DEFAULT_RENT_PERCENT));
    setPercentOverrides({});
    setFixedOverrides({});
    setRuleName('Default 10% Rent Schedule');
    setFormError(null);
    onToast('info', 'All properties reset to 10% default preview. Click Save Rent Settings to apply.');
  };

  const handleResetRow = (spaceNumber: number) => {
    setPercentOverrides((prev) => {
      const next = { ...prev };
      delete next[spaceNumber];
      return next;
    });
    setFixedOverrides((prev) => {
      const next = { ...prev };
      delete next[spaceNumber];
      return next;
    });
    setFormError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const parsedGlobal = parsePercentInput(baseRentPercent, 'Global rent %');
    if (!parsedGlobal.ok) {
      setFormError(parsedGlobal.error);
      onToast('error', parsedGlobal.error);
      return;
    }

    const parsedMult: Record<number, number> = {};
    for (const [lvl, val] of Object.entries(multipliers)) {
      const trimmed = val.trim();
      const num = Number(trimmed);
      if (trimmed === '' || !Number.isFinite(num) || num < 0 || num > 100) {
        const msg = `Upgrade multiplier for Level ${lvl} must be a valid number between 0 and 100.`;
        setFormError(msg);
        onToast('error', msg);
        return;
      }
      parsedMult[Number(lvl)] = num;
    }

    const parsedPctOverrides: Record<number, number> = {};
    for (const [sp, val] of Object.entries(percentOverrides)) {
      if (val.trim() === '') continue;
      const p = parsePercentInput(val, `Space #${sp} custom rent %`);
      if (!p.ok) {
        setFormError(p.error);
        onToast('error', p.error);
        return;
      }
      parsedPctOverrides[Number(sp)] = p.value;
    }

    const parsedFixedOverrides: Record<number, number> = {};
    for (const [sp, val] of Object.entries(fixedOverrides)) {
      if (val.trim() === '') continue;
      const p = parseMoneyToUnits(val, { allowZero: true, maxDecimals: 4 });
      if (!p.ok) {
        const msg = `Invalid fixed rent amount for space #${sp}: ${p.error}`;
        setFormError(msg);
        onToast('error', msg);
        return;
      }
      parsedFixedOverrides[Number(sp)] = p.units;
    }

    setBusy(true);
    try {
      const res = await api.updateRules(game.id, {
        rentRules: {
          configured: true,
          ruleName:
            ruleName.trim() ||
            (parsedGlobal.value === DEFAULT_RENT_PERCENT
              ? 'Default 10% Rent Schedule'
              : `Global ${parsedGlobal.value}% Rent Schedule`),
          mode: 'PERCENT_OF_PRICE',
          baseRentPercent: parsedGlobal.value,
          upgradeMultipliers: parsedMult,
          propertyPercentOverrides: parsedPctOverrides,
          propertyOverrides: parsedFixedOverrides,
          payOwnerDirectly,
          allowSelfRent,
        },
        checklist: {
          rentRulesConfirmed: true,
        },
        note: note.trim() || `Rent settings saved (Global ${parsedGlobal.value}%, ${Object.keys(parsedPctOverrides).length + Object.keys(parsedFixedOverrides).length} custom)`,
      });
      onGameUpdated(res.game);
      setNote('');
      onToast('success', `Rent rules saved (v${res.ruleVersion}). All 37 properties have active rent.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save rent rules.';
      setFormError(msg);
      onToast('error', msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Rent Rules & Overrides"
        subtitle="Automatic 10% default rent applies to every company immediately. Priority: Custom % → Custom Fixed → Global % → Default (10%)."
        action={
          <Button type="button" variant="secondary" size="sm" onClick={handleRestoreAllToDefault} disabled={busy}>
            <RotateCcw className="w-3.5 h-3.5" />
            Restore All to Default 10%
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card padding="p-4">
          <p className="text-xs text-slate-600 dark:text-slate-400">Default (10%)</p>
          <p className="num text-xl font-semibold text-emerald-700 dark:text-emerald-300 mt-0.5">{counts.defaultCount} properties</p>
        </Card>
        <Card padding="p-4">
          <p className="text-xs text-slate-600 dark:text-slate-400">Global Override ({draftRentRules.baseRentPercent}%)</p>
          <p className="num text-xl font-semibold text-blue-700 dark:text-sky-300 mt-0.5">{counts.globalCount} properties</p>
        </Card>
        <Card padding="p-4">
          <p className="text-xs text-slate-600 dark:text-slate-400">Custom Property Overrides</p>
          <p className="num text-xl font-semibold text-amber-700 dark:text-[#F3D88E] mt-0.5">{counts.customCount} properties</p>
        </Card>
      </div>

      {formError && (
        <Notice tone="danger" title="Invalid rent setting">
          {formError}
        </Notice>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        <Card className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <Field label="Schedule Name">
              <Input value={ruleName} onChange={(e) => setRuleName(e.target.value)} required />
            </Field>
            <Field
              label="Global Rent % (default: 10%)"
              hint={`Applies to all properties without a custom override (0–${MAX_RENT_PERCENT}%).`}
            >
              <Input
                type="number"
                step="0.1"
                min="0"
                max={MAX_RENT_PERCENT}
                value={baseRentPercent}
                onChange={(e) => {
                  setBaseRentPercent(e.target.value);
                  setFormError(null);
                }}
                className="num"
                required
              />
            </Field>
            <Button type="button" variant="secondary" onClick={handleRestoreGlobalDefault} disabled={busy}>
              <RotateCcw className="w-4 h-4" />
              Reset Global to 10%
            </Button>
          </div>

          <div className="flex flex-wrap gap-6 text-sm text-slate-800 dark:text-slate-200">
            <label className="flex items-center gap-2.5 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                className="w-4 h-4 accent-blue-600 dark:accent-blue-400 cursor-pointer"
                checked={payOwnerDirectly}
                onChange={(e) => setPayOwnerDirectly(e.target.checked)}
              />
              Pay rent directly to property owner (unchecked = pays Bank)
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                className="w-4 h-4 accent-blue-600 dark:accent-blue-400 cursor-pointer"
                checked={allowSelfRent}
                onChange={(e) => setAllowSelfRent(e.target.checked)}
              />
              Allow self-rent on own property
            </label>
          </div>

          <div className="pt-4 border-t border-blue-900/10 dark:border-blue-200/12">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">
              Upgrade Level Rent Multipliers (Default: 1.0x, 1.5x, 2.0x, 3.0x, 4.0x, 5.0x)
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[0, 1, 2, 3, 4, 5].map((lvl) => (
                <Field key={lvl} label={`Level ${lvl}`}>
                  <Input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    className="num"
                    value={multipliers[lvl]}
                    onChange={(e) => setMultipliers((prev) => ({ ...prev, [lvl]: e.target.value }))}
                  />
                </Field>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end pt-3 border-t border-blue-900/10 dark:border-blue-200/12">
            <Field label="Audit Note (optional)" className="md:col-span-2">
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Increased NASA Space Ventures rent to 15%..."
              />
            </Field>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? 'Saving...' : 'Save Rent Settings'}
            </Button>
          </div>
        </Card>

        <Card padding="p-0" className="overflow-hidden">
          <div className="px-5 py-4 border-b border-blue-900/10 dark:border-blue-200/14 glass-table-head">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              All 37 Properties — Rent Rate &amp; Live Calculation Preview
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Leave overrides blank to use the global rate ({draftRentRules.baseRentPercent}%). Custom % takes highest priority.
            </p>
          </div>
          <div className="overflow-x-auto max-h-[500px]">
            <table className="w-full text-sm">
              <thead className="sticky top-0 glass-table-head border-b border-blue-900/10 dark:border-blue-200/14 text-xs text-slate-600 dark:text-slate-400 z-10">
                <tr className="text-left">
                  <th className="py-2.5 px-3 font-medium">#</th>
                  <th className="py-2.5 px-3 font-medium">Company</th>
                  <th className="py-2.5 px-3 font-medium text-right">Price</th>
                  <th className="py-2.5 px-3 font-medium">Custom %</th>
                  <th className="py-2.5 px-3 font-medium">Fixed (M)</th>
                  <th className="py-2.5 px-3 font-medium">Source</th>
                  <th className="py-2.5 px-3 font-medium text-right">Live Rent</th>
                  <th className="py-2.5 px-3 font-medium text-right">Reset</th>
                </tr>
              </thead>
              <tbody>
                {game.properties.map((p) => {
                  const preview = computePropertyCurrentRentUnits(p, draftRentRules);
                  const owner = p.ownerPlayerId ? playerMap.get(p.ownerPlayerId) : null;
                  const hasOverride =
                    (percentOverrides[p.spaceNumber] ?? '').trim() !== '' ||
                    (fixedOverrides[p.spaceNumber] ?? '').trim() !== '';
                  return (
                    <tr
                      key={p.spaceNumber}
                      className="border-b border-blue-900/8 dark:border-blue-200/10 last:border-0 hover:bg-blue-500/6 dark:hover:bg-blue-400/8 transition-colors"
                    >
                      <td className="py-2 px-3 num text-xs text-slate-500 dark:text-slate-400">{p.spaceNumber}</td>
                      <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        <div>
                          <span>
                            {FLAG_EMOJI[p.flagCode] || ''} {p.companyName}
                          </span>
                          <p className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                            {owner ? `Owned: ${owner.name}` : 'Available'} · Lv {p.upgradeLevel}
                          </p>
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right num text-xs text-amber-700 dark:text-[#E6C068] whitespace-nowrap">
                        {formatMoney(p.purchasePriceUnits, { compact: true })}
                      </td>
                      <td className="py-2 px-3 w-28">
                        <Input
                          type="number"
                          step="0.1"
                          min="0"
                          max={MAX_RENT_PERCENT}
                          placeholder={`${draftRentRules.baseRentPercent}%`}
                          className="num text-xs py-1.5 min-h-[36px]"
                          value={percentOverrides[p.spaceNumber] ?? ''}
                          onChange={(e) => {
                            setPercentOverrides((prev) => ({ ...prev, [p.spaceNumber]: e.target.value }));
                            setFormError(null);
                          }}
                        />
                      </td>
                      <td className="py-2 px-3 w-28">
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Auto"
                          className="num text-xs py-1.5 min-h-[36px]"
                          value={fixedOverrides[p.spaceNumber] ?? ''}
                          onChange={(e) => {
                            setFixedOverrides((prev) => ({ ...prev, [p.spaceNumber]: e.target.value }));
                            setFormError(null);
                          }}
                        />
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[11px] font-medium ${sourceBadgeClasses(
                            preview.source
                          )}`}
                        >
                          {getRentSourceLabel(preview.source, preview.rentPercent)}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right num text-xs whitespace-nowrap">
                        <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                          {formatMoney(preview.rentUnits, { compact: true })}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {preview.rentPercent}%{preview.multiplier !== 1 ? ` × ${preview.multiplier}x` : ''}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={!hasOverride}
                          onClick={() => handleResetRow(p.spaceNumber)}
                          title="Reset this property to global/default rent"
                        >
                          Reset
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </form>
    </div>
  );
}

export function UpgradeRulesView({
  game,
  onGameUpdated,
  onToast,
}: {
  game: GameRecord;
  onGameUpdated: (g: GameRecord) => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [enabled, setEnabled] = useState(game.upgradeRules.enabled);
  const [costMode, setCostMode] = useState(game.upgradeRules.costMode);
  const [costPercent, setCostPercent] = useState(String(game.upgradeRules.costPercentPerLevel));
  const [fixedCostM, setFixedCostM] = useState(String(unitsToDisplayNumber(game.upgradeRules.fixedCostUnits)));
  const [maxLevel, setMaxLevel] = useState(String(game.upgradeRules.maxLevel));
  const [includeInNetWorth, setIncludeInNetWorth] = useState(game.upgradeRules.includeInNetWorth);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const fixed = parseMoneyToUnits(fixedCostM, { allowZero: true, maxDecimals: 2 });
      if (!fixed.ok) throw new Error(fixed.error);
      const res = await api.updateRules(game.id, {
        upgradeRules: {
          configured: true,
          enabled,
          costMode,
          costPercentPerLevel: Math.max(0, Number(costPercent) || 50),
          fixedCostUnits: fixed.units,
          maxLevel: Math.max(1, Math.min(10, Math.trunc(Number(maxLevel) || 5))),
          includeInNetWorth,
        },
        netWorthIncludesUpgrades: includeInNetWorth,
        checklist: { upgradeRulesConfirmed: true },
        note: note.trim() || 'Upgrade rules saved and confirmed',
      });
      onGameUpdated(res.game);
      setNote('');
      onToast('success', `Upgrade rules saved (v${res.ruleVersion}).`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save upgrade rules.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Upgrade Rules Configuration"
        subtitle="Proposed defaults (50% of purchase price per level, max Level 5) are editable before and during play with version tracking."
      />

      <Notice tone="info" title="Proposed Defaults — Editable">
        These upgrade costs and maximum levels are suggested defaults, not immutable board rules. Confirm to unlock game start.
      </Notice>

      <form onSubmit={handleSave} className="space-y-6">
        <Card className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Field label="Cost Model">
              <Select value={costMode} onChange={(e) => setCostMode(e.target.value as typeof costMode)}>
                <option value="PERCENT_OF_PRICE">% of original price (proposed: 50%)</option>
                <option value="FIXED_AMOUNT">Fixed amount per level</option>
                <option value="CUSTOM_PER_PROPERTY">Custom per property</option>
              </Select>
            </Field>
            {costMode === 'PERCENT_OF_PRICE' && (
              <Field label="Cost % Per Level">
                <Input type="number" min="0" max="500" value={costPercent} onChange={(e) => setCostPercent(e.target.value)} />
              </Field>
            )}
            {costMode === 'FIXED_AMOUNT' && (
              <Field label="Fixed Cost (M USD)">
                <Input type="number" min="0" step="0.01" value={fixedCostM} onChange={(e) => setFixedCostM(e.target.value)} />
              </Field>
            )}
            <Field label="Maximum Upgrade Level">
              <Input type="number" min="1" max="10" value={maxLevel} onChange={(e) => setMaxLevel(e.target.value)} />
            </Field>
          </div>

          <div className="flex flex-wrap gap-6 text-sm text-slate-800 dark:text-slate-200">
            <label className="flex items-center gap-2.5 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                className="w-4 h-4 accent-blue-600 dark:accent-blue-400 cursor-pointer"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              Enable property upgrades
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                className="w-4 h-4 accent-blue-600 dark:accent-blue-400 cursor-pointer"
                checked={includeInNetWorth}
                onChange={(e) => setIncludeInNetWorth(e.target.checked)}
              />
              Count upgrade value toward player net worth
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end pt-3 border-t border-blue-900/10 dark:border-blue-200/12">
            <Field label="Audit Note" className="md:col-span-2">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Approved upgrade schedule..." />
            </Field>
            <Button type="submit" variant="primary" disabled={busy}>
              Save &amp; Confirm Upgrade Rules
            </Button>
          </div>
        </Card>

        <Card padding="p-0" className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-blue-900/10 dark:border-blue-200/14 glass-table-head">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Sample Upgrade Cost Preview
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-5">
            {game.properties.slice(0, 8).map((p) => (
              <div key={p.spaceNumber} className="glass-subtle rounded-xl p-3.5 text-xs">
                <p className="font-semibold text-slate-900 dark:text-white">
                  {FLAG_EMOJI[p.flagCode]} {p.companyName}
                </p>
                <p className="text-slate-600 dark:text-slate-400 mt-1">
                  Price{' '}
                  <span className="num text-slate-800 dark:text-slate-200">
                    {formatMoney(p.purchasePriceUnits, { compact: true })}
                  </span>
                </p>
                <p className="num font-semibold text-amber-700 dark:text-[#E6C068] mt-1.5">
                  Next Lv Cost: {formatMoney(computeUpgradeCostUnits(p, game.upgradeRules), { compact: true })}
                </p>
              </div>
            ))}
          </div>
        </Card>
      </form>
    </div>
  );
}
