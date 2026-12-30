import React, { useMemo, useState } from 'react';
import { Search, ArrowUpCircle, ArrowRightLeft, DollarSign, ShoppingBag, UserCheck } from 'lucide-react';
import { api, newIdempotencyKey } from '../lib/api.ts';
import { FLAG_EMOJI, REGION_LABELS } from '../shared/catalog.ts';
import { formatMoney } from '../shared/money.ts';
import { computePropertyCurrentRentUnits, computeUpgradeCostUnits, getRentSourceLabel } from '../shared/rules.ts';
import type { GameRecord, PropertyState, RegionKey } from '../shared/types.ts';
import {
  Button,
  Card,
  Field,
  Input,
  Modal,
  Notice,
  SectionHeader,
  Select,
  useDebouncedValue,
} from '../components/ui.tsx';

export function PropertiesView({
  game,
  focusedSpace,
  onClearFocus,
  onGameUpdated,
  onNavigate,
  onToast,
}: {
  game: GameRecord;
  focusedSpace: number | null;
  onClearFocus: () => void;
  onGameUpdated: (g: GameRecord) => void;
  onNavigate: (view: string) => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 150);
  const [regionFilter, setRegionFilter] = useState<'ALL' | RegionKey>('ALL');
  const [ownerFilter, setOwnerFilter] = useState<string>('ALL');
  const [selectedSpace, setSelectedSpace] = useState<number | null>(focusedSpace);
  const [activeAction, setActiveAction] = useState<'BUY' | 'ASSIGN' | 'TRANSFER' | 'RENT' | 'SELL_BANK' | 'UPGRADE' | null>(null);
  const [playerId, setPlayerId] = useState(game.players.find((p) => p.status === 'ACTIVE')?.id ?? '');
  const [amountRaw, setAmountRaw] = useState('0');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const activePlayers = useMemo(() => game.players.filter((p) => p.status === 'ACTIVE'), [game.players]);

  const playerMap = useMemo(() => {
    const map = new Map<string, (typeof game.players)[number]>();
    for (const p of game.players) map.set(p.id, p);
    return map;
  }, [game.players]);

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return game.properties.filter((p) => {
      if (regionFilter !== 'ALL' && p.region !== regionFilter) return false;
      if (ownerFilter === 'UNOWNED' && p.ownerPlayerId !== null) return false;
      if (ownerFilter === 'OWNED' && p.ownerPlayerId === null) return false;
      if (ownerFilter !== 'ALL' && ownerFilter !== 'UNOWNED' && ownerFilter !== 'OWNED' && p.ownerPlayerId !== ownerFilter) {
        return false;
      }
      if (q && !p.companyName.toLowerCase().includes(q) && !String(p.spaceNumber).includes(q) && !p.country.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [game.properties, regionFilter, ownerFilter, debouncedSearch]);

  const openSpace = (space: number) => {
    setSelectedSpace(space);
    setActiveAction(null);
    setAmountRaw('0');
    setReason('');
    setPlayerId(activePlayers[0]?.id ?? '');
  };

  const prop: PropertyState | null = selectedSpace
    ? game.properties.find((p) => p.spaceNumber === selectedSpace) ?? null
    : null;
  const owner = prop?.ownerPlayerId ? playerMap.get(prop.ownerPlayerId) ?? null : null;
  const rentCalc = prop ? computePropertyCurrentRentUnits(prop, game.rentRules) : null;
  const upgradeCost = prop ? computeUpgradeCostUnits(prop, game.upgradeRules) : 0;

  const closeModal = () => {
    setSelectedSpace(null);
    setActiveAction(null);
    onClearFocus();
  };

  const handleAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prop || !activeAction) return;
    setBusy(true);
    try {
      let res;
      if (activeAction === 'BUY') {
        res = await api.buyProperty(game.id, prop.spaceNumber, {
          playerId,
          reason,
          idempotencyKey: newIdempotencyKey('buy'),
        });
      } else if (activeAction === 'ASSIGN') {
        res = await api.assignProperty(game.id, prop.spaceNumber, {
          playerId,
          chargeRaw: amountRaw,
          reason,
          idempotencyKey: newIdempotencyKey('asg'),
        });
      } else if (activeAction === 'TRANSFER') {
        res = await api.transferProperty(game.id, prop.spaceNumber, {
          toPlayerId: playerId,
          salePriceRaw: amountRaw,
          reason,
          idempotencyKey: newIdempotencyKey('trf'),
        });
      } else if (activeAction === 'RENT') {
        res = await api.collectRent(game.id, prop.spaceNumber, {
          payerPlayerId: playerId,
          reason,
          idempotencyKey: newIdempotencyKey('rnt'),
        });
      } else if (activeAction === 'SELL_BANK') {
        res = await api.sellPropertyToBank(game.id, prop.spaceNumber, {
          reason,
          idempotencyKey: newIdempotencyKey('sbk'),
        });
      } else if (activeAction === 'UPGRADE') {
        res = await api.upgradeProperty(game.id, prop.spaceNumber, {
          reason,
          idempotencyKey: newIdempotencyKey('upg'),
        });
      }
      if (res) {
        onGameUpdated(res.game);
        onToast('success', `${prop.companyName} updated and recorded in ledger.`);
        setActiveAction(null);
        setReason('');
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Property operation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Property Directory"
        subtitle="All 37 fixed company properties with exact purchase prices, live ownership, upgrade levels, and rent previews."
        action={
          <>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('rent')}>
              Rent Rules
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('upgrades')}>
              Upgrade Rules
            </Button>
          </>
        }
      />

      {/* Search & Filters */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company, country, or space number..."
            className="pl-9"
          />
        </div>
        <Select value={regionFilter} onChange={(e) => setRegionFilter(e.target.value as typeof regionFilter)} className="md:w-48">
          <option value="ALL">All Regions</option>
          <option value="USA">USA (12)</option>
          <option value="INDIA">India (7)</option>
          <option value="EUROPE_UK">Europe &amp; UK (10)</option>
          <option value="ASIA_EX_INDIA">Asia excl. India (8)</option>
        </Select>
        <Select value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)} className="md:w-48">
          <option value="ALL">All Statuses</option>
          <option value="UNOWNED">Unowned</option>
          <option value="OWNED">Owned</option>
          {activePlayers.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </Select>
      </div>

      {/* Directory Table */}
      <Card padding="p-0" className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-600 dark:text-slate-400 border-b border-blue-900/10 dark:border-blue-200/12 glass-table-head">
                <th className="py-3 px-4 font-medium">#</th>
                <th className="py-3 px-3 font-medium">Company</th>
                <th className="py-3 px-3 font-medium">Region</th>
                <th className="py-3 px-3 font-medium text-right">Purchase Price</th>
                <th className="py-3 px-3 font-medium">Owner</th>
                <th className="py-3 px-3 font-medium text-center">Level</th>
                <th className="py-3 px-3 font-medium text-right">Current Rent</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => {
                const pOwner = p.ownerPlayerId ? playerMap.get(p.ownerPlayerId) ?? null : null;
                const rCalc = computePropertyCurrentRentUnits(p, game.rentRules);
                return (
                  <tr
                    key={p.spaceNumber}
                    onClick={() => openSpace(p.spaceNumber)}
                    className="border-b border-blue-900/8 dark:border-blue-200/10 last:border-0 hover:bg-blue-600/4 dark:hover:bg-blue-400/6 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4 num text-xs text-slate-500 dark:text-slate-400">{p.spaceNumber}</td>
                    <td className="py-3 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {FLAG_EMOJI[p.flagCode] || ''} {p.companyName}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {REGION_LABELS[p.region]} · {p.country}
                    </td>
                    <td className="py-3 px-3 text-right num font-semibold text-amber-700 dark:text-[#E6C068] whitespace-nowrap">
                      {formatMoney(p.purchasePriceUnits, { compact: true })}
                    </td>
                    <td className="py-3 px-3 text-xs whitespace-nowrap">
                      {pOwner ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: pOwner.color, boxShadow: `0 0 8px ${pOwner.color}` }}
                          />
                          {pOwner.name}
                        </span>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">Unowned</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center num text-xs font-medium text-blue-700 dark:text-blue-300 whitespace-nowrap">
                      Lv {p.upgradeLevel}
                    </td>
                    <td className="py-3 px-3 text-right num text-xs whitespace-nowrap">
                      <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatMoney(rCalc.rentUnits, { compact: true })}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {rCalc.rentPercent}% · {getRentSourceLabel(rCalc.source, rCalc.rentPercent)}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <Button
                        variant="cyan"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          openSpace(p.spaceNumber);
                        }}
                      >
                        Manage
                      </Button>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                    No properties match your current search and filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Property Details & Banker Workflow Modal */}
      <Modal
        open={Boolean(prop)}
        onClose={closeModal}
        title={prop ? `${FLAG_EMOJI[prop.flagCode] || ''} #${prop.spaceNumber} ${prop.companyName}` : ''}
        subtitle={prop ? `${REGION_LABELS[prop.region]} · ${prop.country} · Fixed Price ${formatMoney(prop.purchasePriceUnits)}` : ''}
        maxWidth="max-w-2xl"
      >
        {prop && (
          <div className="space-y-5">
            {prop.spaceNumber === 13 && (
              <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                NASA Space Ventures is a fictional commercial space-business property and does not represent private ownership of NASA.
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 glass-subtle rounded-xl p-4 text-sm">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Current Owner</p>
                <p className="font-semibold text-slate-900 dark:text-white mt-0.5 flex items-center gap-1.5">
                  {owner ? (
                    <>
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: owner.color, boxShadow: `0 0 8px ${owner.color}` }}
                      />
                      {owner.name}
                    </>
                  ) : (
                    <span className="text-slate-400">Unowned</span>
                  )}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Upgrade Level</p>
                <p className="num font-semibold text-blue-700 dark:text-blue-300 mt-0.5">
                  Lv {prop.upgradeLevel} / {game.upgradeRules.maxLevel}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Current Rent</p>
                <p className="num font-semibold text-amber-700 dark:text-[#E6C068] mt-0.5">
                  {rentCalc ? formatMoney(rentCalc.rentUnits, { compact: true }) : '—'}
                </p>
                {rentCalc && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {rentCalc.rentPercent}% · {getRentSourceLabel(rentCalc.source, rentCalc.rentPercent)}
                  </p>
                )}
              </div>
            </div>

            {!activeAction ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {!owner ? (
                  <>
                    <Button variant="primary" onClick={() => setActiveAction('BUY')}>
                      <ShoppingBag className="w-4 h-4" />
                      Purchase
                    </Button>
                    <Button variant="secondary" onClick={() => setActiveAction('ASSIGN')}>
                      <UserCheck className="w-4 h-4" />
                      Assign / Custom
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant="gold"
                      onClick={() => {
                        const eligible = activePlayers.find((p) => game.rentRules.allowSelfRent || p.id !== owner?.id);
                        if (eligible) setPlayerId(eligible.id);
                        setActiveAction('RENT');
                      }}
                    >
                      <DollarSign className="w-4 h-4" />
                      Collect Rent
                    </Button>
                    <Button
                      variant="primary"
                      onClick={() => setActiveAction('UPGRADE')}
                      disabled={prop.upgradeLevel >= game.upgradeRules.maxLevel || !game.upgradeRules.enabled}
                    >
                      <ArrowUpCircle className="w-4 h-4" />
                      Upgrade ({formatMoney(upgradeCost, { compact: true })})
                    </Button>
                    <Button variant="secondary" onClick={() => setActiveAction('TRANSFER')}>
                      <ArrowRightLeft className="w-4 h-4" />
                      Transfer / Sale
                    </Button>
                    {game.bankRules.allowBankBuyback && (
                      <Button variant="danger" onClick={() => setActiveAction('SELL_BANK')}>
                        Sell to Bank
                      </Button>
                    )}
                  </>
                )}
              </div>
            ) : (
              <form onSubmit={handleAction} className="space-y-4 glass-subtle rounded-xl p-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {activeAction === 'BUY' && 'Confirm Property Purchase'}
                    {activeAction === 'ASSIGN' && 'Assign Property (Custom Charge / Free)'}
                    {activeAction === 'TRANSFER' && 'Transfer or Player-to-Player Sale'}
                    {activeAction === 'RENT' && 'Collect Rent'}
                    {activeAction === 'UPGRADE' && `Upgrade to Level ${prop.upgradeLevel + 1}`}
                    {activeAction === 'SELL_BANK' && 'Sell Property Back to Bank'}
                  </h4>
                  <button
                    type="button"
                    onClick={() => setActiveAction(null)}
                    className="text-xs font-medium text-blue-700 dark:text-blue-300 hover:underline cursor-pointer min-h-[36px] px-2"
                  >
                    Back
                  </button>
                </div>

                {activeAction === 'RENT' && !rentCalc?.configured && (
                  <Notice tone="warning" title="Rent not configured">
                    Configure rent rules before collecting rent on this property.
                  </Notice>
                )}

                {(activeAction === 'BUY' || activeAction === 'ASSIGN' || activeAction === 'TRANSFER' || activeAction === 'RENT') && (
                  <Field
                    label={
                      activeAction === 'RENT'
                        ? 'Payer (Visitor)'
                        : activeAction === 'TRANSFER'
                        ? 'Recipient / Buyer'
                        : 'Buyer / Assignee'
                    }
                  >
                    <Select value={playerId} onChange={(e) => setPlayerId(e.target.value)} required>
                      {activePlayers
                        .filter((p) => {
                          if (activeAction === 'TRANSFER') return p.id !== owner?.id;
                          if (activeAction === 'RENT' && !game.rentRules.allowSelfRent) return p.id !== owner?.id;
                          return true;
                        })
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({formatMoney(p.cashUnits, { compact: true })})
                          </option>
                        ))}
                    </Select>
                  </Field>
                )}

                {(activeAction === 'ASSIGN' || activeAction === 'TRANSFER') && (
                  <Field
                    label={activeAction === 'ASSIGN' ? 'Charge Amount (M USD, 0 for free)' : 'Sale Price (M USD, 0 for free transfer)'}
                  >
                    <Input type="number" min="0" step="0.01" value={amountRaw} onChange={(e) => setAmountRaw(e.target.value)} required />
                  </Field>
                )}

                {activeAction === 'BUY' && (
                  <p className="text-sm text-slate-700 dark:text-slate-300">
                    Fixed purchase price{' '}
                    <span className="num font-semibold text-amber-700 dark:text-[#E6C068]">
                      {formatMoney(prop.purchasePriceUnits)}
                    </span>{' '}
                    will be deducted from the selected buyer and credited to the Central Bank atomically.
                  </p>
                )}

                {activeAction === 'RENT' && rentCalc && (
                  <p className="text-sm text-slate-700 dark:text-slate-300">
                    Rent due:{' '}
                    <span className="num font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatMoney(rentCalc.rentUnits)}
                    </span>{' '}
                    ({rentCalc.rentPercent}% · {getRentSourceLabel(rentCalc.source, rentCalc.rentPercent)} · Base{' '}
                    <span className="num text-slate-900 dark:text-slate-100">{formatMoney(rentCalc.baseRentUnits, { compact: true })}</span> ×{' '}
                    <span className="num text-blue-700 dark:text-blue-300">{rentCalc.multiplier}x</span>) paid to{' '}
                    <strong className="text-slate-900 dark:text-white">{game.rentRules.payOwnerDirectly ? owner?.name : 'Central Bank'}</strong>.
                  </p>
                )}

                {activeAction === 'UPGRADE' && (
                  <p className="text-sm text-slate-700 dark:text-slate-300">
                    Cost:{' '}
                    <span className="num font-semibold text-amber-700 dark:text-[#E6C068]">{formatMoney(upgradeCost)}</span> deducted from{' '}
                    <strong className="text-slate-900 dark:text-white">{owner?.name}</strong> for Level {prop.upgradeLevel} → Level {prop.upgradeLevel + 1} (
                    {game.upgradeRules.levelLabels[prop.upgradeLevel + 1] ?? 'Expansion'}).
                  </p>
                )}

                {activeAction === 'SELL_BANK' && (
                  <p className="text-sm text-slate-700 dark:text-slate-300">
                    Bank will buy back {prop.companyName} at{' '}
                    <span className="num font-semibold text-amber-700 dark:text-[#E6C068]">{game.bankRules.bankBuybackPercent}%</span> of original purchase price.
                  </p>
                )}

                <Field label={activeAction === 'ASSIGN' ? 'Reason (required)' : 'Note / Reason (optional)'}>
                  <Input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Record context for audit log..."
                    required={activeAction === 'ASSIGN'}
                  />
                </Field>

                <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                  <Button type="button" variant="secondary" onClick={() => setActiveAction(null)}>Cancel</Button>
                  <Button type="submit" variant="primary" disabled={busy}>
                    {busy ? 'Processing...' : 'Confirm & Commit'}
                  </Button>
                </div>
              </form>
            )}

            {/* Ownership & Upgrade History */}
            <div className="pt-4 border-t border-blue-900/10 dark:border-blue-200/12 space-y-2">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Ownership &amp; Upgrade History</p>
              {prop.ownershipHistory.length === 0 && prop.upgradeHistory.length === 0 ? (
                <p className="text-xs text-slate-500">No recorded events for this property yet.</p>
              ) : (
                <div className="space-y-1.5 max-h-[180px] overflow-y-auto text-xs pr-1">
                  {prop.ownershipHistory.map((h, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between gap-3 text-slate-800 dark:text-slate-200 glass-subtle px-3 py-2 rounded-lg"
                    >
                      <span>
                        <span className="font-medium text-blue-700 dark:text-blue-300">{h.action}</span>{' '}
                        {h.amountUnits > 0 ? (
                          <span className="num text-amber-700 dark:text-[#E6C068]">({formatMoney(h.amountUnits, { compact: true })})</span>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">(Free)</span>
                        )}
                        {h.reason ? <span className="text-slate-500 dark:text-slate-400"> · {h.reason}</span> : ''}
                      </span>
                      <span className="text-slate-500 shrink-0 num">{new Date(h.timestamp).toLocaleTimeString()}</span>
                    </div>
                  ))}
                  {prop.upgradeHistory.map((u, i) => (
                    <div
                      key={`u-${i}`}
                      className="flex items-center justify-between gap-3 text-slate-800 dark:text-slate-200 bg-amber-500/10 border border-amber-500/25 px-3 py-2 rounded-lg"
                    >
                      <span className={u.reversed ? 'line-through text-slate-400 dark:text-slate-500' : ''}>
                        <span className="font-medium text-amber-800 dark:text-[#E6C068]">UPGRADE</span> Lv {u.fromLevel} → {u.toLevel}{' '}
                        <span className="num">({formatMoney(u.costUnits, { compact: true })})</span>
                      </span>
                      <span className="text-slate-500 shrink-0 num">{new Date(u.timestamp).toLocaleTimeString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
