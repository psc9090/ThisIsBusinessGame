/**
 * Shared pure calculation helpers for rent, upgrades, net worth, and ledger reconciliation.
 * Both server (authoritative) and client (instant previews) use the exact same integer logic.
 */
import type { GameRecord, Player, PropertyState, RentRulesConfig, RentSource, UpgradeRulesConfig } from './types.ts';
import { multiplyUnitsByFactor, multiplyUnitsByPercent } from './money.ts';

export const DEFAULT_RENT_PERCENT = 10;
export const MAX_RENT_PERCENT = 500;

export interface ComputedRentResult {
  configured: boolean;
  baseRentUnits: number;
  rentPercent: number; // Effective base percentage of purchase price (e.g. 10, 15, or derived for fixed override)
  source: RentSource;
  multiplier: number;
  rentUnits: number;
}

function isValidPercent(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= MAX_RENT_PERCENT;
}

function isValidUnits(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

function unitsFromPercent(purchasePriceUnits: number, percent: number): number {
  const factorUnits = Math.round(percent * 100); // supports up to 2 decimal places (e.g. 10.5% -> 1050 bps)
  const res = (BigInt(purchasePriceUnits) * BigInt(factorUnits)) / 10_000n;
  return Number(res);
}

export function getRentSourceLabel(source: RentSource, rentPercent?: number): string {
  if (source === 'PROPERTY_PERCENT') return 'Custom %';
  if (source === 'PROPERTY_FIXED') return 'Custom Fixed';
  if (source === 'GLOBAL_PERCENT') return rentPercent !== undefined ? `Global (${rentPercent}%)` : 'Global %';
  return 'Default (10%)';
}

export function resolvePropertyBaseRent(
  property: PropertyState,
  rentRules: RentRulesConfig
): { baseRentUnits: number; rentPercent: number; source: RentSource } {
  // Priority 1: Valid property-specific custom rent percentage
  const pctOverride = rentRules.propertyPercentOverrides?.[property.spaceNumber];
  if (isValidPercent(pctOverride)) {
    return {
      baseRentUnits: unitsFromPercent(property.purchasePriceUnits, pctOverride),
      rentPercent: pctOverride,
      source: 'PROPERTY_PERCENT',
    };
  }

  // Priority 2: Valid legacy fixed property override (banker rule override or property-level fixed override)
  const fixedOverride = rentRules.propertyOverrides?.[property.spaceNumber];
  if (isValidUnits(fixedOverride)) {
    const derivedPct =
      property.purchasePriceUnits > 0
        ? Math.round((fixedOverride / property.purchasePriceUnits) * 10_000) / 100
        : 0;
    return {
      baseRentUnits: Math.round(fixedOverride),
      rentPercent: derivedPct,
      source: 'PROPERTY_FIXED',
    };
  }
  if (isValidUnits(property.customBaseRentUnits)) {
    const derivedPct =
      property.purchasePriceUnits > 0
        ? Math.round((property.customBaseRentUnits / property.purchasePriceUnits) * 10_000) / 100
        : 0;
    return {
      baseRentUnits: Math.round(property.customBaseRentUnits),
      rentPercent: derivedPct,
      source: 'PROPERTY_FIXED',
    };
  }

  // Priority 3: Global custom rent percentage (if configured and valid)
  if (rentRules.configured && rentRules.mode === 'PERCENT_OF_PRICE' && isValidPercent(rentRules.baseRentPercent)) {
    const isDefaultTen = Math.abs(rentRules.baseRentPercent - DEFAULT_RENT_PERCENT) < 1e-9;
    return {
      baseRentUnits: unitsFromPercent(property.purchasePriceUnits, rentRules.baseRentPercent),
      rentPercent: rentRules.baseRentPercent,
      source: isDefaultTen ? 'DEFAULT_10' : 'GLOBAL_PERCENT',
    };
  }

  // Priority 4: Automatic default 10% of purchase price (never leaves rent missing/unconfigured)
  return {
    baseRentUnits: unitsFromPercent(property.purchasePriceUnits, DEFAULT_RENT_PERCENT),
    rentPercent: DEFAULT_RENT_PERCENT,
    source: 'DEFAULT_10',
  };
}

export function computePropertyBaseRentUnits(
  property: PropertyState,
  rentRules: RentRulesConfig
): number {
  return resolvePropertyBaseRent(property, rentRules).baseRentUnits;
}

export function computePropertyCurrentRentUnits(
  property: PropertyState,
  rentRules: RentRulesConfig
): ComputedRentResult {
  const base = resolvePropertyBaseRent(property, rentRules);
  const rawMult = rentRules.upgradeMultipliers?.[property.upgradeLevel];
  const multiplier = typeof rawMult === 'number' && Number.isFinite(rawMult) && rawMult >= 0 ? rawMult : 1;
  const rentUnits = multiplyUnitsByFactor(base.baseRentUnits, multiplier);
  return {
    configured: true,
    baseRentUnits: base.baseRentUnits,
    rentPercent: base.rentPercent,
    source: base.source,
    multiplier,
    rentUnits,
  };
}

export function computeUpgradeCostUnits(
  property: PropertyState,
  upgradeRules: UpgradeRulesConfig
): number {
  if (upgradeRules.propertyCostOverrides[property.spaceNumber] !== undefined) {
    return upgradeRules.propertyCostOverrides[property.spaceNumber];
  }
  if (property.customUpgradeCostUnits !== null) {
    return property.customUpgradeCostUnits;
  }
  if (upgradeRules.costMode === 'FIXED_AMOUNT') {
    return upgradeRules.fixedCostUnits;
  }
  if (upgradeRules.costMode === 'PERCENT_OF_PRICE') {
    return multiplyUnitsByPercent(property.purchasePriceUnits, Math.round(upgradeRules.costPercentPerLevel));
  }
  return multiplyUnitsByPercent(property.purchasePriceUnits, Math.round(upgradeRules.costPercentPerLevel));
}

export function computePlayerMetrics(game: GameRecord, player: Player) {
  const ownedProps = game.properties.filter((p) => p.ownerPlayerId === player.id);
  const propertyPurchaseValueUnits = ownedProps.reduce((sum, p) => sum + p.purchasePriceUnits, 0);

  let upgradeValueUnits = 0;
  for (const prop of ownedProps) {
    const activeUpgrades = prop.upgradeHistory.filter((u) => !u.reversed);
    upgradeValueUnits += activeUpgrades.reduce((s, u) => s + u.costUnits, 0);
  }

  const stockItems = game.stockHistory.filter((s) => s.playerId === player.id && s.status === 'COMMITTED');
  const stockInvestedUnits = stockItems.reduce((s, x) => s + x.investmentUnits, 0);
  const stockProfitUnits = stockItems.filter((x) => x.deltaUnits > 0).reduce((s, x) => s + x.deltaUnits, 0);
  const stockLossUnits = stockItems.filter((x) => x.deltaUnits < 0).reduce((s, x) => s + Math.abs(x.deltaUnits), 0);
  const stockNetUnits = stockProfitUnits - stockLossUnits;

  const playerEntries = game.ledgerEntries.filter(
    (e) => e.accountType === 'PLAYER' && e.accountId === player.id
  );
  const totalIncomeUnits = playerEntries
    .filter((e) => e.signedDeltaUnits > 0)
    .reduce((s, e) => s + e.signedDeltaUnits, 0);
  const totalExpenseUnits = playerEntries
    .filter((e) => e.signedDeltaUnits < 0)
    .reduce((s, e) => s + Math.abs(e.signedDeltaUnits), 0);

  const eventRewardsUnits = game.cardDrawHistory
    .filter((d) => d.playerId === player.id && d.deckType === 'BUSINESS_EVENT' && d.status === 'COMMITTED')
    .reduce((s, d) => s + d.resolvedAmountUnits, 0);

  const taxPaidUnits = game.cardDrawHistory
    .filter((d) => d.playerId === player.id && d.deckType === 'TAX' && d.status === 'COMMITTED')
    .reduce((s, d) => s + d.resolvedAmountUnits, 0);

  const netWorthUnits =
    player.cashUnits +
    propertyPurchaseValueUnits +
    (game.upgradeRules.includeInNetWorth && game.netWorthIncludesUpgrades ? upgradeValueUnits : 0);

  return {
    ownedProperties: ownedProps,
    propertyCount: ownedProps.length,
    propertyPurchaseValueUnits,
    upgradeValueUnits,
    stockCount: stockItems.length,
    stockInvestedUnits,
    stockProfitUnits,
    stockLossUnits,
    stockNetUnits,
    eventRewardsUnits,
    taxPaidUnits,
    totalIncomeUnits,
    totalExpenseUnits,
    netWorthUnits,
  };
}

export function reconcileGameLedger(game: GameRecord): {
  balanced: boolean;
  ledgerSumUnits: number;
  bankExpectedUnits: number;
  bankActualUnits: number;
  bankDeltaUnits: number;
  players: Array<{
    playerId: string;
    name: string;
    expectedUnits: number;
    actualUnits: number;
    deltaUnits: number;
    ok: boolean;
  }>;
  unbalancedTransactions: string[];
  discrepancies: string[];
} {
  const discrepancies: string[] = [];
  const txSums = new Map<string, number>();

  let bankExpected = 0;
  const playerExpected = new Map<string, number>();
  for (const p of game.players) playerExpected.set(p.id, 0);

  let totalLedgerSum = 0;
  for (const e of game.ledgerEntries) {
    totalLedgerSum += e.signedDeltaUnits;
    txSums.set(e.transactionId, (txSums.get(e.transactionId) ?? 0) + e.signedDeltaUnits);
    if (e.accountType === 'BANK') {
      bankExpected += e.signedDeltaUnits;
    } else {
      playerExpected.set(e.accountId, (playerExpected.get(e.accountId) ?? 0) + e.signedDeltaUnits);
    }
  }

  const treasuryTypes = new Set(['GAME_SETUP', 'BANK_FUNDING', 'PLAYER_ADD']);
  const txTypeById = new Map<string, { type: string; reversedType?: string }>();
  for (const tx of game.transactions) {
    txTypeById.set(tx.id, {
      type: tx.type,
      reversedType: typeof tx.meta?.reversedType === 'string' ? tx.meta.reversedType : undefined,
    });
  }

  const unbalancedTransactions: string[] = [];
  for (const [txId, sum] of txSums.entries()) {
    const info = txTypeById.get(txId);
    const isTreasury =
      info &&
      (treasuryTypes.has(info.type) ||
        (info.type === 'REVERSAL' && info.reversedType && treasuryTypes.has(info.reversedType)));
    if (!isTreasury && sum !== 0) {
      unbalancedTransactions.push(txId);
      discrepancies.push(`Transaction ${txId} is unbalanced by ${sum} units.`);
    }
  }

  const bankDelta = game.bankBalanceUnits - bankExpected;
  if (bankDelta !== 0) {
    discrepancies.push(`Bank balance mismatch: stored ${game.bankBalanceUnits}, ledger ${bankExpected}.`);
  }

  const players = game.players.map((p) => {
    const exp = playerExpected.get(p.id) ?? 0;
    const delta = p.cashUnits - exp;
    if (delta !== 0) {
      discrepancies.push(`Player ${p.name} balance mismatch: stored ${p.cashUnits}, ledger ${exp}.`);
    }
    return {
      playerId: p.id,
      name: p.name,
      expectedUnits: exp,
      actualUnits: p.cashUnits,
      deltaUnits: delta,
      ok: delta === 0,
    };
  });

  // Note: Initial GAME_SETUP and BANK_FUNDING and PLAYER_ADD credit/debit system reserve via equity account,
  // or keep balanced double entry via matching bank/player entries. We include an explicit check!
  const balanced = discrepancies.length === 0 && unbalancedTransactions.length === 0;
  return {
    balanced,
    ledgerSumUnits: totalLedgerSum,
    bankExpectedUnits: bankExpected,
    bankActualUnits: game.bankBalanceUnits,
    bankDeltaUnits: bankDelta,
    players,
    unbalancedTransactions,
    discrepancies,
  };
}

export function canStartGame(game: GameRecord): { ready: boolean; blockers: string[] } {
  const blockers: string[] = [];
  if (!game.name.trim()) blockers.push('Game name is required.');
  const activePlayers = game.players.filter((p) => p.status === 'ACTIVE');
  if (activePlayers.length < 1) blockers.push('Add at least 1 player before starting.');
  if (!game.checklist.bankReserveConfirmed) blockers.push('Confirm Bank Reserve & policy.');
  if (!game.checklist.rentRulesConfirmed) blockers.push('Review & confirm Rent rules.');
  if (!game.checklist.upgradeRulesConfirmed) blockers.push('Review & confirm Upgrade rules.');
  if (!game.checklist.eventDeckConfirmed) blockers.push('Review & confirm Business Event deck.');
  if (!game.checklist.taxDeckConfirmed) blockers.push('Review & confirm Tax/Penalty deck.');
  if (!game.checklist.stockFixedRulesAcknowledged) blockers.push('Acknowledge fixed Stock Market rules.');
  return { ready: blockers.length === 0, blockers };
}

export function computeCardRangePreview(minM?: number, maxM?: number, fixedM?: number, mode?: string): string {
  if (mode === 'FIXED' && fixedM !== undefined) return `${fixedM} M USD`;
  if (mode === 'RANDOM_RANGE' && minM !== undefined && maxM !== undefined) return `${minM}–${maxM} M USD`;
  return 'Unset';
}
