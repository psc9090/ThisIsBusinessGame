/**
 * Authoritative server-side game & financial engine for THIS IS BUSINESS.
 * - Fixed-point integer money math (1 M USD = 10,000 units)
 * - Balanced double-entry ledger entries
 * - Cryptographically secure RNG (crypto.randomInt)
 * - Strict idempotency on every mutating operation
 * - Universal undo/redo with dependency checks & exact result preservation
 */
import crypto from 'crypto';
import {
  AUTHORITATIVE_BOARD_SPACES,
  PROPOSED_UPGRADE_LEVEL_LABELS,
  PROPOSED_UPGRADE_MULTIPLIERS,
  PLAYER_COLORS,
  getDefaultEventCards,
  getDefaultTaxCards,
  validateBoardCatalog,
} from '../src/shared/catalog.ts';
import {
  calculateStockOutcome,
  formatMoney,
  mUsdToUnits,
  multiplyUnitsByPercent,
  parseMoneyToUnits,
} from '../src/shared/money.ts';
import {
  canStartGame,
  computePlayerMetrics,
  computePropertyCurrentRentUnits,
  computeUpgradeCostUnits,
  reconcileGameLedger,
} from '../src/shared/rules.ts';
import type {
  CardDrawRecord,
  CardTemplate,
  DeckState,
  DeckType,
  GameRecord,
  GameSummary,
  LedgerEntry,
  PendingCardDraw,
  Player,
  PropertyState,
  RentRulesConfig,
  StockInvestmentRecord,
  TransactionRecord,
  TransactionType,
  UpgradeRulesConfig,
  BankRulesConfig,
} from '../src/shared/types.ts';

export class GameError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = 'BAD_REQUEST') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function uid(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

/**
 * Cryptographically secure Fisher-Yates shuffle using crypto.randomInt.
 */
export function secureShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildInitialDeckState(deckType: DeckType, cards: CardTemplate[], cycle = 1): DeckState {
  const enabledIds = cards.filter((c) => c.enabled).map((c) => c.id);
  const order = secureShuffle(enabledIds);
  return {
    deckType,
    cycle,
    order,
    nextIndex: 0,
    totalDraws: 0,
    lastShuffleId: uid('shf'),
    lastShuffledAt: nowIso(),
  };
}

function buildInitialProperties(): PropertyState[] {
  return AUTHORITATIVE_BOARD_SPACES.filter((s) => s.type === 'PROPERTY').map((s) => ({
    spaceNumber: s.spaceNumber,
    companyName: s.name,
    region: s.region!,
    country: s.country!,
    flagCode: s.flagCode!,
    purchasePriceUnits: s.purchasePriceUnits!,
    ownerPlayerId: null,
    upgradeLevel: 0,
    customBaseRentUnits: null,
    customUpgradeCostUnits: null,
    purchaseTimestamp: null,
    ownershipHistory: [],
    upgradeHistory: [],
  }));
}

const GAME_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateGameCode(existingCodes?: Set<string>): string {
  for (let attempt = 0; attempt < 40; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += GAME_CODE_ALPHABET[crypto.randomInt(0, GAME_CODE_ALPHABET.length)];
    }
    if (!existingCodes || !existingCodes.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

export function deriveGameCode(gameId: string, currentCode?: string): string {
  if (currentCode && /^[A-Z0-9]{4,12}$/.test(currentCode)) return currentCode;
  const cleaned = gameId.replace(/^game_/, '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (cleaned.length >= 6) return cleaned.slice(0, 6);
  return cleaned.padEnd(6, 'X');
}

export function computeGameStandings(game: GameRecord) {
  const active = game.players.filter((p) => p.status === 'ACTIVE');
  const standings = active
    .map((p) => {
      const m = computePlayerMetrics(game, p);
      return {
        playerId: p.id,
        name: p.name,
        color: p.color,
        cashUnits: p.cashUnits,
        netWorthUnits: m.netWorthUnits,
        propertyCount: m.propertyCount,
      };
    })
    .sort((a, b) => b.netWorthUnits - a.netWorthUnits || b.cashUnits - a.cashUnits);
  const winner =
    game.status === 'ENDED' && standings.length > 0
      ? {
          playerId: standings[0].playerId,
          name: standings[0].name,
          netWorthUnits: standings[0].netWorthUnits,
        }
      : null;
  return { standings, winner };
}

export function getGameSummary(game: GameRecord): GameSummary {
  const { standings, winner } = computeGameStandings(game);
  return {
    id: game.id,
    gameCode: deriveGameCode(game.id, game.gameCode),
    name: game.name,
    status: game.status,
    playerCount: standings.length,
    players: standings.map((s) => ({
      id: s.playerId,
      name: s.name,
      color: s.color,
      cashUnits: s.cashUnits,
      netWorthUnits: s.netWorthUnits,
    })),
    winner,
    bankBalanceUnits: game.bankBalanceUnits,
    currentRound: game.currentRound,
    propertiesOwned: game.properties.filter((p) => p.ownerPlayerId !== null).length,
    transactionCount: game.transactions.length,
    lastSavedAt: game.lastSavedAt || game.updatedAt,
    updatedAt: game.updatedAt,
    createdAt: game.createdAt,
    endedAt: game.endedAt,
  };
}

function logAudit(
  game: GameRecord,
  actor: string,
  action: string,
  entityType: string,
  entityId: string,
  details: string,
  reason?: string,
  txId?: string
) {
  game.auditLogs.unshift({
    id: uid('aud'),
    gameId: game.id,
    actor,
    action,
    entityType,
    entityId,
    details,
    reason,
    txId,
    createdAt: nowIso(),
  });
}

function appendTx(
  game: GameRecord,
  params: {
    type: TransactionType;
    summary: string;
    reason: string;
    boardSpace?: number | null;
    affectedPlayerIds?: string[];
    affectedPropertySpaces?: number[];
    amountUnits: number;
    idempotencyKey: string;
    performedBy: string;
    meta?: Record<string, unknown>;
    reversalOfTxId?: string;
    redoOfTxId?: string;
  }
): TransactionRecord {
  const tx: TransactionRecord = {
    id: uid('tx'),
    seq: game.nextTxSeq++,
    gameId: game.id,
    type: params.type,
    status: 'COMMITTED',
    summary: params.summary,
    reason: params.reason,
    boardSpace: params.boardSpace ?? null,
    roundNumber: game.turnTrackingEnabled ? game.currentRound : null,
    affectedPlayerIds: params.affectedPlayerIds ?? [],
    affectedPropertySpaces: params.affectedPropertySpaces ?? [],
    amountUnits: params.amountUnits,
    ruleVersion: game.ruleVersion,
    idempotencyKey: params.idempotencyKey,
    performedBy: params.performedBy,
    meta: params.meta ?? {},
    reversalOfTxId: params.reversalOfTxId,
    redoOfTxId: params.redoOfTxId,
    createdAt: nowIso(),
  };
  game.transactions.push(tx);
  return tx;
}

/**
 * Post a balanced double-entry pair: `fromAccount` loses `amountUnits`, `toAccount` gains `amountUnits`.
 */
function postDoubleEntry(
  game: GameRecord,
  txId: string,
  amountUnits: number,
  from: { type: 'BANK' | 'PLAYER'; id: string; name: string },
  to: { type: 'BANK' | 'PLAYER'; id: string; name: string },
  memo: string
) {
  if (amountUnits <= 0) return;
  const ts = nowIso();

  let fromBefore = 0;
  let fromAfter = 0;
  if (from.type === 'BANK') {
    fromBefore = game.bankBalanceUnits;
    fromAfter = fromBefore - amountUnits;
    game.bankBalanceUnits = fromAfter;
  } else {
    const p = game.players.find((x) => x.id === from.id);
    if (!p) throw new GameError('Source player not found', 404, 'PLAYER_NOT_FOUND');
    fromBefore = p.cashUnits;
    fromAfter = fromBefore - amountUnits;
    if (fromAfter < 0) {
      throw new GameError(`Insufficient cash for ${p.name}: needs ${formatMoney(amountUnits)}, has ${formatMoney(fromBefore)}.`, 400, 'INSUFFICIENT_FUNDS');
    }
    p.cashUnits = fromAfter;
    p.updatedAt = ts;
  }

  let toBefore = 0;
  let toAfter = 0;
  if (to.type === 'BANK') {
    toBefore = game.bankBalanceUnits;
    toAfter = toBefore + amountUnits;
    game.bankBalanceUnits = toAfter;
  } else {
    const p = game.players.find((x) => x.id === to.id);
    if (!p) throw new GameError('Recipient player not found', 404, 'PLAYER_NOT_FOUND');
    toBefore = p.cashUnits;
    toAfter = toBefore + amountUnits;
    p.cashUnits = toAfter;
    p.updatedAt = ts;
  }

  const debit: LedgerEntry = {
    id: uid('led'),
    transactionId: txId,
    gameId: game.id,
    accountType: from.type,
    accountId: from.id,
    accountName: from.name,
    entryType: 'DEBIT',
    amountUnits,
    signedDeltaUnits: -amountUnits,
    balanceBeforeUnits: fromBefore,
    balanceAfterUnits: fromAfter,
    memo,
    createdAt: ts,
  };
  const credit: LedgerEntry = {
    id: uid('led'),
    transactionId: txId,
    gameId: game.id,
    accountType: to.type,
    accountId: to.id,
    accountName: to.name,
    entryType: 'CREDIT',
    amountUnits,
    signedDeltaUnits: amountUnits,
    balanceBeforeUnits: toBefore,
    balanceAfterUnits: toAfter,
    memo,
    createdAt: ts,
  };
  game.ledgerEntries.push(debit, credit);
}

/**
 * Treasury equity entry (for GAME_SETUP opening bank reserve, BANK_FUNDING, and PLAYER_ADD starting cash).
 * Balanced by offsetting a pair where needed: for opening reserve & starting cash we use a single BANK/PLAYER credit
 * or balanced pair referencing `TREASURY` so `sum(bank + players) === totalCapitalIssued` and every transfer balances.
 */
function postTreasuryFundingEntry(
  game: GameRecord,
  txId: string,
  account: { type: 'BANK' | 'PLAYER'; id: string; name: string },
  amountUnits: number,
  memo: string
) {
  if (amountUnits === 0) return;
  const ts = nowIso();
  let before = 0;
  let after = 0;
  if (account.type === 'BANK') {
    before = game.bankBalanceUnits;
    after = before + amountUnits;
    game.bankBalanceUnits = after;
  } else {
    const p = game.players.find((x) => x.id === account.id);
    if (!p) throw new GameError('Player not found', 404);
    before = p.cashUnits;
    after = before + amountUnits;
    p.cashUnits = after;
    p.updatedAt = ts;
  }
  const entry: LedgerEntry = {
    id: uid('led'),
    transactionId: txId,
    gameId: game.id,
    accountType: account.type,
    accountId: account.id,
    accountName: account.name,
    entryType: amountUnits >= 0 ? 'CREDIT' : 'DEBIT',
    amountUnits: Math.abs(amountUnits),
    signedDeltaUnits: amountUnits,
    balanceBeforeUnits: before,
    balanceAfterUnits: after,
    memo,
    createdAt: ts,
  };
  game.ledgerEntries.push(entry);
}

function getIdempotent<T>(game: GameRecord, key: string): T | null {
  const hit = game.idempotencyCache[key];
  return hit ? (hit.response as T) : null;
}

function saveIdempotent(game: GameRecord, key: string, response: unknown, txId?: string) {
  game.idempotencyCache[key] = { response, txId, createdAt: nowIso() };
  game.version += 1;
  game.updatedAt = nowIso();
}

function requirePlayer(game: GameRecord, playerId: string): Player {
  const p = game.players.find((x) => x.id === playerId && x.status === 'ACTIVE');
  if (!p) throw new GameError('Active player not found in this game.', 404, 'PLAYER_NOT_FOUND');
  return p;
}

function requireProperty(game: GameRecord, spaceNumber: number): PropertyState {
  const prop = game.properties.find((p) => p.spaceNumber === spaceNumber);
  if (!prop) throw new GameError(`Property space ${spaceNumber} not found.`, 404, 'PROPERTY_NOT_FOUND');
  return prop;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'P';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function createGameRecord(input: {
  name: string;
  openingReserveM?: number;
  minReserveWarningM?: number;
  turnTrackingEnabled?: boolean;
  players?: Array<{ name: string; startingBalanceM?: number; color?: string }>;
  actor: string;
}): GameRecord {
  const validation = validateBoardCatalog();
  if (!validation.valid) {
    throw new GameError(`Board catalog validation failed: ${validation.errors.join('; ')}`, 500, 'INVALID_CATALOG');
  }

  const ts = nowIso();
  const id = uid('game');
  const openingReserveUnits = mUsdToUnits(input.openingReserveM ?? 10_000);
  const minReserveWarningUnits = mUsdToUnits(input.minReserveWarningM ?? 1_500);
  const eventCards = getDefaultEventCards();
  const taxCards = getDefaultTaxCards();

  const game: GameRecord = {
    id,
    gameCode: generateGameCode(),
    name: input.name.trim(),
    status: 'SETUP',
    turnTrackingEnabled: input.turnTrackingEnabled ?? true,
    currentRound: 1,
    currentTurnPlayerIndex: 0,
    ruleVersion: 1,
    netWorthIncludesUpgrades: true,
    checklist: {
      playersReady: Boolean(input.players && input.players.length > 0),
      bankReserveConfirmed: false,
      rentRulesConfirmed: true,
      upgradeRulesConfirmed: false,
      eventDeckConfirmed: false,
      taxDeckConfirmed: false,
      stockFixedRulesAcknowledged: false,
    },
    bankRules: {
      openingReserveUnits,
      minReserveWarningUnits,
      blockStockIfInsufficientReserve: true,
      blockRewardIfInsufficientReserve: true,
      allowNegativeBank: false,
      bankBuybackPercent: 50,
      allowBankBuyback: false,
      allowP2PSale: true,
      transferFeeUnits: 0,
      startPassingRewardUnits: 0,
      startLandingRewardUnits: 0,
      requireBankerConfirmOnRules: true,
      version: 1,
    },
    rentRules: {
      configured: true,
      ruleName: 'Default 10% Rent Schedule',
      description:
        'Default 10% rent of original purchase price is active automatically. Banker can set a global % or per-property overrides anytime.',
      mode: 'PERCENT_OF_PRICE',
      baseRentPercent: 10,
      upgradeMultipliers: { ...PROPOSED_UPGRADE_MULTIPLIERS },
      propertyPercentOverrides: {},
      propertyOverrides: {},
      allowSelfRent: false,
      payOwnerDirectly: true,
      version: 1,
    },
    upgradeRules: {
      configured: false,
      enabled: true,
      costMode: 'PERCENT_OF_PRICE',
      costPercentPerLevel: 50,
      fixedCostUnits: mUsdToUnits(25),
      maxLevel: 5,
      levelLabels: { ...PROPOSED_UPGRADE_LEVEL_LABELS },
      propertyCostOverrides: {},
      includeInNetWorth: true,
      requireOwnership: true,
      allowUpgradeSale: false,
      allowUpgradeReversal: true,
      version: 1,
    },
    bankBalanceUnits: 0,
    bankOpeningReserveUnits: openingReserveUnits,
    players: [],
    properties: buildInitialProperties(),
    eventCards,
    taxCards,
    eventDeckState: buildInitialDeckState('BUSINESS_EVENT', eventCards, 1),
    taxDeckState: buildInitialDeckState('TAX', taxCards, 1),
    pendingCardDraws: [],
    cardDrawHistory: [],
    stockHistory: [],
    transactions: [],
    ledgerEntries: [],
    turnHistory: [],
    ruleHistory: [],
    auditLogs: [],
    idempotencyCache: {},
    nextTxSeq: 1,
    lastSavedAt: ts,
    createdAt: ts,
    updatedAt: ts,
    startedAt: null,
    endedAt: null,
    version: 1,
  };

  // Seed opening bank reserve transaction
  const setupTx = appendTx(game, {
    type: 'GAME_SETUP',
    summary: `Game "${game.name}" initialized with bank reserve ${formatMoney(openingReserveUnits)}`,
    reason: 'Initial game creation',
    amountUnits: openingReserveUnits,
    idempotencyKey: `setup_${id}`,
    performedBy: input.actor,
  });
  // Balanced double-entry for game setup: track as treasury issue via matching entry to preserve reconciliation
  postTreasuryFundingEntry(game, setupTx.id, { type: 'BANK', id: 'BANK', name: 'Central Bank' }, openingReserveUnits, 'Opening bank reserve');
  game.ruleHistory.push({
    version: 1,
    note: 'Initial game creation (proposed defaults awaiting banker confirmation)',
    changedBy: input.actor,
    changedAt: ts,
    rentRules: structuredClone(game.rentRules),
    upgradeRules: structuredClone(game.upgradeRules),
    bankRules: structuredClone(game.bankRules),
  });

  if (input.players && input.players.length > 0) {
    input.players.forEach((p, idx) => {
      const startUnits = mUsdToUnits(p.startingBalanceM ?? 300);
      addPlayerOp(game, {
        name: p.name,
        startingBalanceUnits: startUnits,
        color: p.color ?? PLAYER_COLORS[idx % PLAYER_COLORS.length],
        idempotencyKey: `init_player_${id}_${idx}`,
        actor: input.actor,
        reason: 'Initial player setup',
      });
    });
    game.checklist.playersReady = true;
  }

  logAudit(game, input.actor, 'CREATE_GAME', 'GAME', game.id, `Created game "${game.name}"`, 'New game setup', setupTx.id);
  return game;
}

export function addPlayerOp(
  game: GameRecord,
  input: {
    name: string;
    startingBalanceUnits: number;
    color?: string;
    idempotencyKey: string;
    actor: string;
    reason?: string;
  }
) {
  const cached = getIdempotent<{ player: Player; transaction: TransactionRecord }>(game, input.idempotencyKey);
  if (cached) return cached;

  const trimmed = input.name.trim();
  if (!trimmed) throw new GameError('Player name is required.');
  if (input.startingBalanceUnits < 0) throw new GameError('Starting balance cannot be negative.');

  const ts = nowIso();
  const nextNumber = game.players.length + 1;
  const player: Player = {
    id: uid('plr'),
    gameId: game.id,
    name: trimmed,
    playerNumber: nextNumber,
    color: input.color || PLAYER_COLORS[(nextNumber - 1) % PLAYER_COLORS.length],
    avatarInitials: getInitials(trimmed),
    startingBalanceUnits: input.startingBalanceUnits,
    cashUnits: 0,
    position: 1,
    status: 'ACTIVE',
    createdAt: ts,
    updatedAt: ts,
  };
  game.players.push(player);

  const tx = appendTx(game, {
    type: 'PLAYER_ADD',
    summary: `Added player ${player.name} (${formatMoney(input.startingBalanceUnits)})`,
    reason: input.reason || 'Player added with starting capital',
    affectedPlayerIds: [player.id],
    amountUnits: input.startingBalanceUnits,
    idempotencyKey: input.idempotencyKey,
    performedBy: input.actor,
    meta: { playerId: player.id, startingBalanceUnits: input.startingBalanceUnits },
  });

  if (input.startingBalanceUnits > 0) {
    // Deduct from central bank or record as player starting allocation?
    // Master spec: player cash + bank balance reconcile. Using bank issuance keeps double-entry exact, OR treasury entry.
    // Let's keep bankOpeningReserve intact for banker clarity and use treasury funding entry with balancing pair check.
    postTreasuryFundingEntry(
      game,
      tx.id,
      { type: 'PLAYER', id: player.id, name: player.name },
      input.startingBalanceUnits,
      `Starting balance for ${player.name}`
    );
  }
  game.checklist.playersReady = game.players.filter((p) => p.status === 'ACTIVE').length >= 1;
  logAudit(game, input.actor, 'ADD_PLAYER', 'PLAYER', player.id, `Added ${player.name} with ${formatMoney(input.startingBalanceUnits)}`, input.reason, tx.id);

  const result = { player, transaction: tx };
  saveIdempotent(game, input.idempotencyKey, result, tx.id);
  return result;
}

export function startGameOp(game: GameRecord, input: { idempotencyKey: string; actor: string }) {
  const cached = getIdempotent<{ gameStatus: string }>(game, input.idempotencyKey);
  if (cached) return cached;

  const check = canStartGame(game);
  if (!check.ready) {
    throw new GameError(`Cannot start game yet: ${check.blockers.join(' ')}`, 400, 'SETUP_INCOMPLETE');
  }
  game.status = 'ACTIVE';
  game.startedAt = nowIso();
  game.eventDeckState = buildInitialDeckState('BUSINESS_EVENT', game.eventCards, 1);
  game.taxDeckState = buildInitialDeckState('TAX', game.taxCards, 1);
  logAudit(game, input.actor, 'START_GAME', 'GAME', game.id, `Game started at rule version v${game.ruleVersion}`);
  const result = { gameStatus: game.status, startedAt: game.startedAt };
  saveIdempotent(game, input.idempotencyKey, result);
  return result;
}

export function fundBankOp(
  game: GameRecord,
  input: { amountUnits: number; reason: string; idempotencyKey: string; actor: string }
) {
  const cached = getIdempotent<{ bankBalanceUnits: number; transaction: TransactionRecord }>(game, input.idempotencyKey);
  if (cached) return cached;
  if (input.amountUnits === 0) throw new GameError('Amount must be non-zero.');
  if (!input.reason.trim()) throw new GameError('Reason is required for bank reserve adjustments.');
  if (game.bankBalanceUnits + input.amountUnits < 0 && !game.bankRules.allowNegativeBank) {
    throw new GameError('Bank reserve cannot go negative under the active policy.');
  }

  const tx = appendTx(game, {
    type: 'BANK_FUNDING',
    summary: `Bank reserve ${input.amountUnits > 0 ? 'funded +' : 'reduced '}${formatMoney(Math.abs(input.amountUnits))}`,
    reason: input.reason.trim(),
    amountUnits: Math.abs(input.amountUnits),
    idempotencyKey: input.idempotencyKey,
    performedBy: input.actor,
    meta: { deltaUnits: input.amountUnits },
  });
  postTreasuryFundingEntry(game, tx.id, { type: 'BANK', id: 'BANK', name: 'Central Bank' }, input.amountUnits, input.reason.trim());
  logAudit(game, input.actor, 'BANK_FUNDING', 'BANK', 'BANK', tx.summary, input.reason, tx.id);

  const result = { bankBalanceUnits: game.bankBalanceUnits, transaction: tx };
  saveIdempotent(game, input.idempotencyKey, result, tx.id);
  return result;
}

export function adjustPlayerMoneyOp(
  game: GameRecord,
  input: {
    playerId: string;
    direction: 'ADD' | 'DEDUCT';
    amountUnits: number;
    reason: string;
    idempotencyKey: string;
    actor: string;
  }
) {
  const cached = getIdempotent<{ player: Player; transaction: TransactionRecord }>(game, input.idempotencyKey);
  if (cached) return cached;
  const player = requirePlayer(game, input.playerId);
  if (input.amountUnits <= 0) throw new GameError('Amount must be greater than zero.');
  if (!input.reason.trim()) throw new GameError('A reason is required for every balance adjustment.');

  if (input.direction === 'ADD') {
    if (game.bankBalanceUnits < input.amountUnits && !game.bankRules.allowNegativeBank) {
      throw new GameError(`Bank reserve (${formatMoney(game.bankBalanceUnits)}) is insufficient to pay ${formatMoney(input.amountUnits)}.`, 400, 'INSUFFICIENT_RESERVE');
    }
    const tx = appendTx(game, {
      type: 'MONEY_ADD',
      summary: `Bank paid ${player.name} ${formatMoney(input.amountUnits)}`,
      reason: input.reason.trim(),
      affectedPlayerIds: [player.id],
      amountUnits: input.amountUnits,
      idempotencyKey: input.idempotencyKey,
      performedBy: input.actor,
      meta: { direction: 'ADD', playerId: player.id, amountUnits: input.amountUnits },
    });
    postDoubleEntry(
      game,
      tx.id,
      input.amountUnits,
      { type: 'BANK', id: 'BANK', name: 'Central Bank' },
      { type: 'PLAYER', id: player.id, name: player.name },
      input.reason.trim()
    );
    logAudit(game, input.actor, 'MONEY_ADD', 'PLAYER', player.id, tx.summary, input.reason, tx.id);
    const result = { player, transaction: tx };
    saveIdempotent(game, input.idempotencyKey, result, tx.id);
    return result;
  } else {
    if (player.cashUnits < input.amountUnits) {
      throw new GameError(`${player.name} has ${formatMoney(player.cashUnits)}, cannot deduct ${formatMoney(input.amountUnits)}.`, 400, 'INSUFFICIENT_FUNDS');
    }
    const tx = appendTx(game, {
      type: 'MONEY_DEDUCT',
      summary: `Deducted ${formatMoney(input.amountUnits)} from ${player.name} to Bank`,
      reason: input.reason.trim(),
      affectedPlayerIds: [player.id],
      amountUnits: input.amountUnits,
      idempotencyKey: input.idempotencyKey,
      performedBy: input.actor,
      meta: { direction: 'DEDUCT', playerId: player.id, amountUnits: input.amountUnits },
    });
    postDoubleEntry(
      game,
      tx.id,
      input.amountUnits,
      { type: 'PLAYER', id: player.id, name: player.name },
      { type: 'BANK', id: 'BANK', name: 'Central Bank' },
      input.reason.trim()
    );
    logAudit(game, input.actor, 'MONEY_DEDUCT', 'PLAYER', player.id, tx.summary, input.reason, tx.id);
    const result = { player, transaction: tx };
    saveIdempotent(game, input.idempotencyKey, result, tx.id);
    return result;
  }
}

export function transferMoneyOp(
  game: GameRecord,
  input: {
    fromPlayerId: string;
    toPlayerId: string;
    amountUnits: number;
    reason: string;
    idempotencyKey: string;
    actor: string;
  }
) {
  const cached = getIdempotent<{ transaction: TransactionRecord }>(game, input.idempotencyKey);
  if (cached) return cached;
  if (input.fromPlayerId === input.toPlayerId) throw new GameError('Cannot transfer to the same player.');
  const from = requirePlayer(game, input.fromPlayerId);
  const to = requirePlayer(game, input.toPlayerId);
  if (input.amountUnits <= 0) throw new GameError('Transfer amount must be greater than zero.');
  const fee = game.bankRules.transferFeeUnits || 0;
  if (from.cashUnits < input.amountUnits + fee) {
    throw new GameError(`${from.name} needs ${formatMoney(input.amountUnits + fee)} (incl. fee), has ${formatMoney(from.cashUnits)}.`, 400, 'INSUFFICIENT_FUNDS');
  }

  const tx = appendTx(game, {
    type: 'TRANSFER',
    summary: `${from.name} → ${to.name}: ${formatMoney(input.amountUnits)}`,
    reason: input.reason.trim() || 'Player-to-player transfer',
    affectedPlayerIds: [from.id, to.id],
    amountUnits: input.amountUnits,
    idempotencyKey: input.idempotencyKey,
    performedBy: input.actor,
    meta: { fromPlayerId: from.id, toPlayerId: to.id, amountUnits: input.amountUnits, feeUnits: fee },
  });
  postDoubleEntry(
    game,
    tx.id,
    input.amountUnits,
    { type: 'PLAYER', id: from.id, name: from.name },
    { type: 'PLAYER', id: to.id, name: to.name },
    input.reason.trim() || 'Player-to-player transfer'
  );
  if (fee > 0) {
    postDoubleEntry(
      game,
      tx.id,
      fee,
      { type: 'PLAYER', id: from.id, name: from.name },
      { type: 'BANK', id: 'BANK', name: 'Central Bank' },
      'Transfer fee'
    );
  }
  logAudit(game, input.actor, 'TRANSFER', 'PLAYER', from.id, tx.summary, input.reason, tx.id);
  const result = { transaction: tx };
  saveIdempotent(game, input.idempotencyKey, result, tx.id);
  return result;
}

export function buyPropertyOp(
  game: GameRecord,
  input: { playerId: string; spaceNumber: number; idempotencyKey: string; actor: string; reason?: string }
) {
  const cached = getIdempotent<{ property: PropertyState; transaction: TransactionRecord }>(game, input.idempotencyKey);
  if (cached) return cached;
  const player = requirePlayer(game, input.playerId);
  const prop = requireProperty(game, input.spaceNumber);
  if (prop.ownerPlayerId !== null) {
    throw new GameError(`${prop.companyName} is already owned.`, 400, 'PROPERTY_OWNED');
  }
  if (player.cashUnits < prop.purchasePriceUnits) {
    throw new GameError(`${player.name} has ${formatMoney(player.cashUnits)}, needs ${formatMoney(prop.purchasePriceUnits)}.`, 400, 'INSUFFICIENT_FUNDS');
  }

  const ts = nowIso();
  const tx = appendTx(game, {
    type: 'PROPERTY_BUY',
    summary: `${player.name} bought ${prop.companyName} (#${prop.spaceNumber}) for ${formatMoney(prop.purchasePriceUnits)}`,
    reason: input.reason?.trim() || 'Property purchase at fixed listed price',
    boardSpace: prop.spaceNumber,
    affectedPlayerIds: [player.id],
    affectedPropertySpaces: [prop.spaceNumber],
    amountUnits: prop.purchasePriceUnits,
    idempotencyKey: input.idempotencyKey,
    performedBy: input.actor,
    meta: { playerId: player.id, spaceNumber: prop.spaceNumber, priceUnits: prop.purchasePriceUnits },
  });
  postDoubleEntry(
    game,
    tx.id,
    prop.purchasePriceUnits,
    { type: 'PLAYER', id: player.id, name: player.name },
    { type: 'BANK', id: 'BANK', name: 'Central Bank' },
    `Purchase ${prop.companyName} (#${prop.spaceNumber})`
  );
  prop.ownerPlayerId = player.id;
  prop.purchaseTimestamp = ts;
  prop.ownershipHistory.push({
    txId: tx.id,
    action: 'BUY',
    fromPlayerId: null,
    toPlayerId: player.id,
    amountUnits: prop.purchasePriceUnits,
    reason: input.reason,
    timestamp: ts,
  });
  logAudit(game, input.actor, 'PROPERTY_BUY', 'PROPERTY', String(prop.spaceNumber), tx.summary, input.reason, tx.id);
  const result = { property: prop, transaction: tx };
  saveIdempotent(game, input.idempotencyKey, result, tx.id);
  return result;
}

export function assignPropertyOp(
  game: GameRecord,
  input: {
    playerId: string;
    spaceNumber: number;
    chargeUnits: number;
    reason: string;
    idempotencyKey: string;
    actor: string;
  }
) {
  const cached = getIdempotent<{ property: PropertyState; transaction: TransactionRecord }>(game, input.idempotencyKey);
  if (cached) return cached;
  const player = requirePlayer(game, input.playerId);
  const prop = requireProperty(game, input.spaceNumber);
  if (!input.reason.trim()) throw new GameError('A reason is required for direct property assignment.');
  if (input.chargeUnits < 0) throw new GameError('Charge cannot be negative.');
  if (prop.ownerPlayerId !== null) throw new GameError(`${prop.companyName} is already owned. Transfer it instead.`);
  if (player.cashUnits < input.chargeUnits) {
    throw new GameError(`${player.name} has insufficient cash for this assignment charge.`, 400, 'INSUFFICIENT_FUNDS');
  }

  const ts = nowIso();
  const tx = appendTx(game, {
    type: 'PROPERTY_ASSIGN',
    summary: `Assigned ${prop.companyName} (#${prop.spaceNumber}) to ${player.name} (${input.chargeUnits === 0 ? 'Free' : formatMoney(input.chargeUnits)})`,
    reason: input.reason.trim(),
    boardSpace: prop.spaceNumber,
    affectedPlayerIds: [player.id],
    affectedPropertySpaces: [prop.spaceNumber],
    amountUnits: input.chargeUnits,
    idempotencyKey: input.idempotencyKey,
    performedBy: input.actor,
    meta: { playerId: player.id, spaceNumber: prop.spaceNumber, chargeUnits: input.chargeUnits },
  });
  if (input.chargeUnits > 0) {
    postDoubleEntry(
      game,
      tx.id,
      input.chargeUnits,
      { type: 'PLAYER', id: player.id, name: player.name },
      { type: 'BANK', id: 'BANK', name: 'Central Bank' },
      `Assigned ${prop.companyName}`
    );
  }
  prop.ownerPlayerId = player.id;
  prop.purchaseTimestamp = ts;
  prop.ownershipHistory.push({
    txId: tx.id,
    action: 'ASSIGN',
    fromPlayerId: null,
    toPlayerId: player.id,
    amountUnits: input.chargeUnits,
    reason: input.reason.trim(),
    timestamp: ts,
  });
  logAudit(game, input.actor, 'PROPERTY_ASSIGN', 'PROPERTY', String(prop.spaceNumber), tx.summary, input.reason, tx.id);
  const result = { property: prop, transaction: tx };
  saveIdempotent(game, input.idempotencyKey, result, tx.id);
  return result;
}

export function transferPropertyOp(
  game: GameRecord,
  input: {
    spaceNumber: number;
    toPlayerId: string;
    salePriceUnits: number; // 0 for free transfer
    reason: string;
    idempotencyKey: string;
    actor: string;
  }
) {
  const cached = getIdempotent<{ property: PropertyState; transaction: TransactionRecord }>(game, input.idempotencyKey);
  if (cached) return cached;
  const prop = requireProperty(game, input.spaceNumber);
  if (!prop.ownerPlayerId) throw new GameError(`${prop.companyName} is currently unowned.`);
  if (prop.ownerPlayerId === input.toPlayerId) throw new GameError('Recipient already owns this property.');
  const from = requirePlayer(game, prop.ownerPlayerId);
  const to = requirePlayer(game, input.toPlayerId);
  if (input.salePriceUnits < 0) throw new GameError('Sale price cannot be negative.');
  if (input.salePriceUnits > 0 && !game.bankRules.allowP2PSale) {
    throw new GameError('Player-to-player property sales are disabled in Game Settings.');
  }
  if (to.cashUnits < input.salePriceUnits) {
    throw new GameError(`${to.name} has ${formatMoney(to.cashUnits)}, needs ${formatMoney(input.salePriceUnits)}.`, 400, 'INSUFFICIENT_FUNDS');
  }

  const ts = nowIso();
  const isSale = input.salePriceUnits > 0;
  const tx = appendTx(game, {
    type: isSale ? 'PROPERTY_SALE_P2P' : 'PROPERTY_TRANSFER',
    summary: isSale
      ? `${to.name} bought ${prop.companyName} from ${from.name} for ${formatMoney(input.salePriceUnits)}`
      : `Transferred ${prop.companyName} from ${from.name} to ${to.name}`,
    reason: input.reason.trim() || (isSale ? 'Player-to-player property sale' : 'Property transfer'),
    boardSpace: prop.spaceNumber,
    affectedPlayerIds: [from.id, to.id],
    affectedPropertySpaces: [prop.spaceNumber],
    amountUnits: input.salePriceUnits,
    idempotencyKey: input.idempotencyKey,
    performedBy: input.actor,
    meta: { spaceNumber: prop.spaceNumber, fromPlayerId: from.id, toPlayerId: to.id, salePriceUnits: input.salePriceUnits },
  });
  if (isSale) {
    postDoubleEntry(
      game,
      tx.id,
      input.salePriceUnits,
      { type: 'PLAYER', id: to.id, name: to.name },
      { type: 'PLAYER', id: from.id, name: from.name },
      `Property sale: ${prop.companyName}`
    );
  }
  prop.ownerPlayerId = to.id;
  prop.ownershipHistory.push({
    txId: tx.id,
    action: isSale ? 'SALE_P2P' : 'TRANSFER',
    fromPlayerId: from.id,
    toPlayerId: to.id,
    amountUnits: input.salePriceUnits,
    reason: input.reason.trim(),
    timestamp: ts,
  });
  logAudit(game, input.actor, tx.type, 'PROPERTY', String(prop.spaceNumber), tx.summary, input.reason, tx.id);
  const result = { property: prop, transaction: tx };
  saveIdempotent(game, input.idempotencyKey, result, tx.id);
  return result;
}

export function sellPropertyToBankOp(
  game: GameRecord,
  input: { spaceNumber: number; reason: string; idempotencyKey: string; actor: string }
) {
  const cached = getIdempotent<{ property: PropertyState; transaction: TransactionRecord }>(game, input.idempotencyKey);
  if (cached) return cached;
  const prop = requireProperty(game, input.spaceNumber);
  if (!prop.ownerPlayerId) throw new GameError(`${prop.companyName} is unowned.`);
  if (!game.bankRules.allowBankBuyback) {
    throw new GameError('Selling properties back to the bank is disabled in Game Settings.');
  }
  const owner = requirePlayer(game, prop.ownerPlayerId);
  const payoutUnits = multiplyUnitsByPercent(prop.purchasePriceUnits, Math.round(game.bankRules.bankBuybackPercent));
  if (game.bankBalanceUnits < payoutUnits && !game.bankRules.allowNegativeBank) {
    throw new GameError('Bank reserve is insufficient to buy back this property.', 400, 'INSUFFICIENT_RESERVE');
  }

  const ts = nowIso();
  const prevUpgradeLevel = prop.upgradeLevel;
  const tx = appendTx(game, {
    type: 'PROPERTY_SELL_BANK',
    summary: `${owner.name} sold ${prop.companyName} to Bank for ${formatMoney(payoutUnits)} (${game.bankRules.bankBuybackPercent}%)`,
    reason: input.reason.trim() || 'Property sell-back to bank',
    boardSpace: prop.spaceNumber,
    affectedPlayerIds: [owner.id],
    affectedPropertySpaces: [prop.spaceNumber],
    amountUnits: payoutUnits,
    idempotencyKey: input.idempotencyKey,
    performedBy: input.actor,
    meta: { spaceNumber: prop.spaceNumber, fromPlayerId: owner.id, payoutUnits, prevUpgradeLevel },
  });
  if (payoutUnits > 0) {
    postDoubleEntry(
      game,
      tx.id,
      payoutUnits,
      { type: 'BANK', id: 'BANK', name: 'Central Bank' },
      { type: 'PLAYER', id: owner.id, name: owner.name },
      `Bank buyback: ${prop.companyName}`
    );
  }
  prop.ownerPlayerId = null;
  prop.upgradeLevel = 0;
  prop.ownershipHistory.push({
    txId: tx.id,
    action: 'SELL_BANK',
    fromPlayerId: owner.id,
    toPlayerId: null,
    amountUnits: payoutUnits,
    reason: input.reason.trim(),
    timestamp: ts,
  });
  logAudit(game, input.actor, 'PROPERTY_SELL_BANK', 'PROPERTY', String(prop.spaceNumber), tx.summary, input.reason, tx.id);
  const result = { property: prop, transaction: tx };
  saveIdempotent(game, input.idempotencyKey, result, tx.id);
  return result;
}

export function collectRentOp(
  game: GameRecord,
  input: { payerPlayerId: string; spaceNumber: number; idempotencyKey: string; actor: string; reason?: string }
) {
  const cached = getIdempotent<{ transaction: TransactionRecord; rentUnits: number; rentPercent: number; rentSource: string }>(game, input.idempotencyKey);
  if (cached) return cached;
  const payer = requirePlayer(game, input.payerPlayerId);
  const prop = requireProperty(game, input.spaceNumber);
  if (!prop.ownerPlayerId) throw new GameError(`${prop.companyName} is unowned; rent cannot be collected.`);
  const owner = requirePlayer(game, prop.ownerPlayerId);
  if (payer.id === owner.id && !game.rentRules.allowSelfRent) {
    throw new GameError('Self-rent is disabled; payer owns this property.');
  }
  const rentCalc = computePropertyCurrentRentUnits(prop, game.rentRules);
  if (!rentCalc.configured || rentCalc.rentUnits === null) {
    throw new GameError(`Rent not configured for ${prop.companyName}. Configure Rent Rules first.`, 400, 'RENT_NOT_CONFIGURED');
  }
  if (payer.cashUnits < rentCalc.rentUnits) {
    throw new GameError(`${payer.name} has ${formatMoney(payer.cashUnits)}, needs ${formatMoney(rentCalc.rentUnits)} for rent.`, 400, 'INSUFFICIENT_FUNDS');
  }

  const recipient = game.rentRules.payOwnerDirectly
    ? { type: 'PLAYER' as const, id: owner.id, name: owner.name }
    : { type: 'BANK' as const, id: 'BANK', name: 'Central Bank' };

  const tx = appendTx(game, {
    type: 'RENT_COLLECT',
    summary: `${payer.name} paid ${formatMoney(rentCalc.rentUnits)} rent (${rentCalc.rentPercent}%${rentCalc.multiplier !== 1 ? ` × ${rentCalc.multiplier}x` : ''}) to ${recipient.name} for ${prop.companyName} (Lv ${prop.upgradeLevel})`,
    reason: input.reason?.trim() || `Rent rule: ${game.rentRules.ruleName} (v${game.rentRules.version})`,
    boardSpace: prop.spaceNumber,
    affectedPlayerIds: recipient.type === 'PLAYER' ? [payer.id, owner.id] : [payer.id],
    affectedPropertySpaces: [prop.spaceNumber],
    amountUnits: rentCalc.rentUnits,
    idempotencyKey: input.idempotencyKey,
    performedBy: input.actor,
    meta: {
      payerPlayerId: payer.id,
      payerName: payer.name,
      ownerPlayerId: owner.id,
      ownerName: owner.name,
      paidToBank: !game.rentRules.payOwnerDirectly,
      spaceNumber: prop.spaceNumber,
      companyName: prop.companyName,
      purchasePriceUnits: prop.purchasePriceUnits,
      rentUnits: rentCalc.rentUnits,
      baseRentUnits: rentCalc.baseRentUnits,
      rentPercent: rentCalc.rentPercent,
      rentSource: rentCalc.source,
      multiplier: rentCalc.multiplier,
      upgradeLevel: prop.upgradeLevel,
      rentRuleVersion: game.rentRules.version,
    },
  });
  postDoubleEntry(
    game,
    tx.id,
    rentCalc.rentUnits,
    { type: 'PLAYER', id: payer.id, name: payer.name },
    recipient,
    `Rent for ${prop.companyName} (#${prop.spaceNumber}) · ${rentCalc.rentPercent}%`
  );
  logAudit(game, input.actor, 'RENT_COLLECT', 'PROPERTY', String(prop.spaceNumber), tx.summary, input.reason, tx.id);
  const result = { transaction: tx, rentUnits: rentCalc.rentUnits, rentPercent: rentCalc.rentPercent, rentSource: rentCalc.source };
  saveIdempotent(game, input.idempotencyKey, result, tx.id);
  return result;
}

export function upgradePropertyOp(
  game: GameRecord,
  input: { spaceNumber: number; idempotencyKey: string; actor: string; reason?: string }
) {
  const cached = getIdempotent<{ property: PropertyState; transaction: TransactionRecord }>(game, input.idempotencyKey);
  if (cached) return cached;
  if (!game.upgradeRules.enabled) throw new GameError('Property upgrades are currently disabled.');
  const prop = requireProperty(game, input.spaceNumber);
  if (game.upgradeRules.requireOwnership && !prop.ownerPlayerId) {
    throw new GameError(`${prop.companyName} must be owned before upgrading.`);
  }
  if (!prop.ownerPlayerId) throw new GameError('Property has no owner.');
  const owner = requirePlayer(game, prop.ownerPlayerId);
  if (prop.upgradeLevel >= game.upgradeRules.maxLevel) {
    throw new GameError(`${prop.companyName} is already at maximum Level ${game.upgradeRules.maxLevel}.`);
  }
  const costUnits = computeUpgradeCostUnits(prop, game.upgradeRules);
  if (owner.cashUnits < costUnits) {
    throw new GameError(`${owner.name} has ${formatMoney(owner.cashUnits)}, needs ${formatMoney(costUnits)} to upgrade.`, 400, 'INSUFFICIENT_FUNDS');
  }

  const fromLevel = prop.upgradeLevel;
  const toLevel = fromLevel + 1;
  const ts = nowIso();
  const tx = appendTx(game, {
    type: 'PROPERTY_UPGRADE',
    summary: `${owner.name} upgraded ${prop.companyName} from Lv ${fromLevel} → Lv ${toLevel} (${formatMoney(costUnits)})`,
    reason: input.reason?.trim() || `Upgrade level ${toLevel} (${game.upgradeRules.levelLabels[toLevel] ?? 'Expansion'})`,
    boardSpace: prop.spaceNumber,
    affectedPlayerIds: [owner.id],
    affectedPropertySpaces: [prop.spaceNumber],
    amountUnits: costUnits,
    idempotencyKey: input.idempotencyKey,
    performedBy: input.actor,
    meta: { spaceNumber: prop.spaceNumber, ownerPlayerId: owner.id, fromLevel, toLevel, costUnits },
  });
  postDoubleEntry(
    game,
    tx.id,
    costUnits,
    { type: 'PLAYER', id: owner.id, name: owner.name },
    { type: 'BANK', id: 'BANK', name: 'Central Bank' },
    `Upgrade ${prop.companyName} Lv ${fromLevel} → ${toLevel}`
  );
  prop.upgradeLevel = toLevel;
  prop.upgradeHistory.push({
    txId: tx.id,
    fromLevel,
    toLevel,
    costUnits,
    timestamp: ts,
  });
  logAudit(game, input.actor, 'PROPERTY_UPGRADE', 'PROPERTY', String(prop.spaceNumber), tx.summary, input.reason, tx.id);
  const result = { property: prop, transaction: tx };
  saveIdempotent(game, input.idempotencyKey, result, tx.id);
  return result;
}

/**
 * AUTHORITATIVE STOCK MARKET SIMULATOR
 * Strict rules: 60% profit (+20..+300 integer %), 40% loss (-20..-100 integer %).
 * Dice 1 & 2 recorded only — NEVER influence outcome!
 */
export function executeStockInvestmentOp(
  game: GameRecord,
  input: {
    playerId: string;
    amountRaw: string | number;
    die1: number;
    die2: number;
    boardSpace?: number | null;
    idempotencyKey: string;
    actor: string;
  }
) {
  const cached = getIdempotent<{ record: StockInvestmentRecord; transaction: TransactionRecord }>(game, input.idempotencyKey);
  if (cached) return cached;

  const player = requirePlayer(game, input.playerId);

  // Strict dice validation: integers 1..6 only
  if (!Number.isInteger(input.die1) || input.die1 < 1 || input.die1 > 6) {
    throw new GameError('Die 1 must be a whole number from 1 to 6.', 400, 'INVALID_DIE');
  }
  if (!Number.isInteger(input.die2) || input.die2 < 1 || input.die2 > 6) {
    throw new GameError('Die 2 must be a whole number from 1 to 6.', 400, 'INVALID_DIE');
  }

  // Strict investment amount validation (max 2 decimals for input, > 0)
  const parsed = parseMoneyToUnits(input.amountRaw, { allowZero: false, allowNegative: false, maxDecimals: 2 });
  if (!parsed.ok) {
    throw new GameError(parsed.error, 400, 'INVALID_AMOUNT');
  }
  const investmentUnits = parsed.units;
  if (player.cashUnits < investmentUnits) {
    throw new GameError(
      `Insufficient cash: ${player.name} has ${formatMoney(player.cashUnits)} and tried to invest ${formatMoney(investmentUnits)}.`,
      400,
      'INSUFFICIENT_FUNDS'
    );
  }

  // Reserve check BEFORE generating any random outcome!
  // Max possible final return = 4x investment (net bank payout = 3x investment).
  const maxPossibleProfitUnits = multiplyUnitsByPercent(investmentUnits, 300);
  if (
    game.bankRules.blockStockIfInsufficientReserve &&
    !game.bankRules.allowNegativeBank &&
    game.bankBalanceUnits < maxPossibleProfitUnits
  ) {
    throw new GameError(
      `Insufficient bank reserve to guarantee max +300% return. Needed: ${formatMoney(maxPossibleProfitUnits)} additional reserve; bank currently holds ${formatMoney(game.bankBalanceUnits)}.`,
      400,
      'INSUFFICIENT_RESERVE'
    );
  }

  // Cryptographically secure unbiased sampling (dice NEVER used here!)
  const categoryRoll = crypto.randomInt(0, 100);
  const category: 'PROFIT' | 'LOSS' = categoryRoll < 60 ? 'PROFIT' : 'LOSS';
  const percentage =
    category === 'PROFIT'
      ? crypto.randomInt(20, 301) // 20..300 inclusive (281 outcomes)
      : -crypto.randomInt(20, 101); // -20..-100 inclusive (81 outcomes)

  const calc = calculateStockOutcome(investmentUnits, category, percentage);

  const playerBefore = player.cashUnits;
  const bankBefore = game.bankBalanceUnits;
  const ts = nowIso();
  const rngAuditHash = crypto
    .createHash('sha256')
    .update(`${game.id}|${input.idempotencyKey}|${category}|${percentage}|${ts}|${crypto.randomBytes(8).toString('hex')}`)
    .digest('hex')
    .slice(0, 24);

  const signStr = percentage > 0 ? `+${percentage}%` : `−${Math.abs(percentage)}%`;
  const tx = appendTx(game, {
    type: 'STOCK_INVESTMENT',
    summary: `${player.name} invested ${formatMoney(investmentUnits)} → ${category} ${signStr} (Return ${formatMoney(calc.returnUnits)})`,
    reason: `Stock Exchange simulator (Dice ${input.die1}+${input.die2}=${input.die1 + input.die2}, recorded only)`,
    boardSpace: input.boardSpace ?? 24,
    affectedPlayerIds: [player.id],
    amountUnits: investmentUnits,
    idempotencyKey: input.idempotencyKey,
    performedBy: input.actor,
    meta: {
      playerId: player.id,
      investmentUnits,
      die1: input.die1,
      die2: input.die2,
      category,
      percentage,
      deltaUnits: calc.deltaUnits,
      returnUnits: calc.returnUnits,
      rngAuditHash,
    },
  });

  // Two linked double-entry transfers: (1) investment player → bank, (2) return bank → player
  postDoubleEntry(
    game,
    tx.id,
    investmentUnits,
    { type: 'PLAYER', id: player.id, name: player.name },
    { type: 'BANK', id: 'BANK', name: 'Central Bank' },
    `Stock investment (${player.name})`
  );
  if (calc.returnUnits > 0) {
    postDoubleEntry(
      game,
      tx.id,
      calc.returnUnits,
      { type: 'BANK', id: 'BANK', name: 'Central Bank' },
      { type: 'PLAYER', id: player.id, name: player.name },
      `Stock return ${category} ${signStr}`
    );
  }

  const record: StockInvestmentRecord = {
    id: uid('stk'),
    gameId: game.id,
    transactionId: tx.id,
    roundNumber: game.turnTrackingEnabled ? game.currentRound : null,
    playerId: player.id,
    playerName: player.name,
    boardSpace: input.boardSpace ?? null,
    investmentUnits,
    die1: input.die1,
    die2: input.die2,
    diceTotal: input.die1 + input.die2,
    category,
    percentage,
    deltaUnits: calc.deltaUnits,
    returnUnits: calc.returnUnits,
    playerBalanceBeforeUnits: playerBefore,
    playerBalanceAfterUnits: player.cashUnits,
    bankBalanceBeforeUnits: bankBefore,
    bankBalanceAfterUnits: game.bankBalanceUnits,
    status: 'COMMITTED',
    idempotencyKey: input.idempotencyKey,
    rngAuditHash,
    ruleVersion: game.ruleVersion,
    createdAt: ts,
  };
  game.stockHistory.unshift(record);
  logAudit(game, input.actor, 'STOCK_INVESTMENT', 'STOCK', record.id, tx.summary, `Dice ${input.die1},${input.die2}`, tx.id);

  const result = { record, transaction: tx };
  saveIdempotent(game, input.idempotencyKey, result, tx.id);
  return result;
}

/**
 * Draw next card from Business Event or Tax/Penalty deck (does NOT apply money until banker confirms!).
 * Idempotent: returning the same pending draw if retried with same key.
 */
export function drawCardOp(
  game: GameRecord,
  input: {
    deckType: DeckType;
    playerId: string;
    boardSpace: number;
    idempotencyKey: string;
    actor: string;
  }
) {
  const cached = getIdempotent<{ pendingDraw: PendingCardDraw; reshuffled: boolean }>(game, input.idempotencyKey);
  if (cached) return cached;

  const player = requirePlayer(game, input.playerId);
  const validSpaces = input.deckType === 'BUSINESS_EVENT' ? [14, 25, 36, 37] : [22, 23, 38];
  if (!validSpaces.includes(input.boardSpace)) {
    throw new GameError(
      `Space #${input.boardSpace} is not a valid ${input.deckType === 'BUSINESS_EVENT' ? 'Business Event (14, 25, 36, 37)' : 'Tax (22, 23, 38)'} space.`,
      400,
      'INVALID_SPACE'
    );
  }

  const cards = input.deckType === 'BUSINESS_EVENT' ? game.eventCards : game.taxCards;
  const deckState = input.deckType === 'BUSINESS_EVENT' ? game.eventDeckState : game.taxDeckState;
  const enabledCards = cards.filter((c) => c.enabled);
  if (enabledCards.length === 0) {
    throw new GameError(`No enabled cards in the ${input.deckType} deck.`);
  }

  let reshuffled = false;
  if (deckState.nextIndex >= deckState.order.length || deckState.order.length === 0) {
    deckState.cycle += 1;
    deckState.order = secureShuffle(enabledCards.map((c) => c.id));
    deckState.nextIndex = 0;
    deckState.lastShuffleId = uid('shf');
    deckState.lastShuffledAt = nowIso();
    reshuffled = true;
    logAudit(game, input.actor, 'DECK_RESHUFFLE', input.deckType, deckState.lastShuffleId, `Deck exhausted; reshuffled cycle ${deckState.cycle} (${deckState.order.length} cards).`);
  }

  const cardId = deckState.order[deckState.nextIndex];
  let card = cards.find((c) => c.id === cardId && c.enabled);
  if (!card) {
    // Safety fallback if cards edited
    deckState.order = secureShuffle(enabledCards.map((c) => c.id));
    deckState.nextIndex = 0;
    card = enabledCards.find((c) => c.id === deckState.order[0])!;
  }

  const drawIndex = deckState.nextIndex;
  deckState.nextIndex += 1;
  deckState.totalDraws += 1;

  // For RANDOM_RANGE, sample ONCE on server using crypto.randomInt
  let resolvedM = 0;
  if (card.mode === 'FIXED') {
    resolvedM = card.fixedAmountM ?? 0;
  } else {
    const lo = Math.min(card.minAmountM ?? 0, card.maxAmountM ?? 0);
    const hi = Math.max(card.minAmountM ?? 0, card.maxAmountM ?? 0);
    resolvedM = lo === hi ? lo : crypto.randomInt(lo, hi + 1);
  }
  const resolvedAmountUnits = mUsdToUnits(resolvedM);

  const pendingDraw: PendingCardDraw = {
    id: uid('pdr'),
    gameId: game.id,
    deckType: input.deckType,
    cardId: card.id,
    cardNumber: card.cardNumber,
    cardTitle: card.title,
    cardDescription: card.description,
    cardVersion: card.version,
    mode: card.mode,
    configuredMinM: card.minAmountM,
    configuredMaxM: card.maxAmountM,
    configuredFixedM: card.fixedAmountM,
    resolvedAmountUnits,
    playerId: player.id,
    playerName: player.name,
    boardSpace: input.boardSpace,
    cycle: deckState.cycle,
    drawIndex,
    shuffleId: deckState.lastShuffleId,
    createdAt: nowIso(),
    reshuffledBeforeDraw: reshuffled,
    status: 'PENDING_CONFIRMATION',
  };
  game.pendingCardDraws.unshift(pendingDraw);
  logAudit(game, input.actor, 'CARD_DRAWN', input.deckType, pendingDraw.id, `Drew #${card.cardNumber} "${card.title}" (${formatMoney(resolvedAmountUnits)}) for ${player.name} at space #${input.boardSpace}`);

  const result = { pendingDraw, reshuffled };
  saveIdempotent(game, input.idempotencyKey, result);
  return result;
}

export function confirmCardDrawOp(
  game: GameRecord,
  input: {
    pendingDrawId: string;
    overrideAmountUnits?: number; // explicit banker decision for insufficient funds on tax
    insufficientFundsAction?: string;
    idempotencyKey: string;
    actor: string;
  }
) {
  const cached = getIdempotent<{ drawRecord: CardDrawRecord; transaction: TransactionRecord }>(game, input.idempotencyKey);
  if (cached) return cached;

  const pending = game.pendingCardDraws.find((d) => d.id === input.pendingDrawId);
  if (!pending) throw new GameError('Pending card draw not found.', 404);
  if (pending.status !== 'PENDING_CONFIRMATION') {
    throw new GameError(`This card draw is already ${pending.status}.`);
  }
  const player = requirePlayer(game, pending.playerId);
  const amountUnits =
    input.overrideAmountUnits !== undefined ? input.overrideAmountUnits : pending.resolvedAmountUnits;
  if (amountUnits < 0) throw new GameError('Applied amount cannot be negative.');

  const playerBefore = player.cashUnits;
  const bankBefore = game.bankBalanceUnits;

  if (pending.deckType === 'BUSINESS_EVENT') {
    if (game.bankRules.blockRewardIfInsufficientReserve && !game.bankRules.allowNegativeBank && game.bankBalanceUnits < amountUnits) {
      throw new GameError(`Bank reserve (${formatMoney(game.bankBalanceUnits)}) is insufficient to pay reward ${formatMoney(amountUnits)}.`, 400, 'INSUFFICIENT_RESERVE');
    }
    const tx = appendTx(game, {
      type: 'EVENT_REWARD',
      summary: `${player.name} received ${formatMoney(amountUnits)} — ${pending.cardTitle}`,
      reason: `Business Event card #${pending.cardNumber} (${pending.mode}) at space #${pending.boardSpace}`,
      boardSpace: pending.boardSpace,
      affectedPlayerIds: [player.id],
      amountUnits,
      idempotencyKey: input.idempotencyKey,
      performedBy: input.actor,
      meta: { pendingDrawId: pending.id, cardId: pending.cardId, deckType: pending.deckType, amountUnits },
    });
    if (amountUnits > 0) {
      postDoubleEntry(
        game,
        tx.id,
        amountUnits,
        { type: 'BANK', id: 'BANK', name: 'Central Bank' },
        { type: 'PLAYER', id: player.id, name: player.name },
        `Event: ${pending.cardTitle}`
      );
    }
    pending.status = 'CONFIRMED';
    const drawRecord: CardDrawRecord = {
      id: uid('cdr'),
      gameId: game.id,
      transactionId: tx.id,
      deckType: pending.deckType,
      cardId: pending.cardId,
      cardNumber: pending.cardNumber,
      cardTitle: pending.cardTitle,
      cardDescription: pending.cardDescription,
      cardVersion: pending.cardVersion,
      mode: pending.mode,
      configuredMinM: pending.configuredMinM,
      configuredMaxM: pending.configuredMaxM,
      configuredFixedM: pending.configuredFixedM,
      resolvedAmountUnits: amountUnits,
      playerId: player.id,
      playerName: player.name,
      boardSpace: pending.boardSpace,
      roundNumber: game.turnTrackingEnabled ? game.currentRound : null,
      cycle: pending.cycle,
      drawIndex: pending.drawIndex,
      shuffleId: pending.shuffleId,
      playerBalanceBeforeUnits: playerBefore,
      playerBalanceAfterUnits: player.cashUnits,
      bankBalanceBeforeUnits: bankBefore,
      bankBalanceAfterUnits: game.bankBalanceUnits,
      status: 'COMMITTED',
      idempotencyKey: input.idempotencyKey,
      createdAt: nowIso(),
    };
    game.cardDrawHistory.unshift(drawRecord);
    logAudit(game, input.actor, 'EVENT_REWARD', 'CARD_DRAW', drawRecord.id, tx.summary, undefined, tx.id);
    const result = { drawRecord, transaction: tx };
    saveIdempotent(game, input.idempotencyKey, result, tx.id);
    return result;
  } else {
    // TAX / PENALTY — block negative cash!
    if (player.cashUnits < amountUnits) {
      throw new GameError(
        `${player.name} has ${formatMoney(player.cashUnits)}, which cannot cover ${formatMoney(amountUnits)}. Choose an explicit banker decision (adjust payment to available cash or postpone after asset sale).`,
        400,
        'INSUFFICIENT_FUNDS'
      );
    }
    const tx = appendTx(game, {
      type: 'TAX_PENALTY',
      summary: `${player.name} paid ${formatMoney(amountUnits)} — ${pending.cardTitle}`,
      reason: input.insufficientFundsAction
        ? `Tax/Penalty #${pending.cardNumber} (${input.insufficientFundsAction})`
        : `Tax/Penalty card #${pending.cardNumber} (${pending.mode}) at space #${pending.boardSpace}`,
      boardSpace: pending.boardSpace,
      affectedPlayerIds: [player.id],
      amountUnits,
      idempotencyKey: input.idempotencyKey,
      performedBy: input.actor,
      meta: {
        pendingDrawId: pending.id,
        cardId: pending.cardId,
        deckType: pending.deckType,
        amountUnits,
        originalAmountUnits: pending.resolvedAmountUnits,
        insufficientFundsAction: input.insufficientFundsAction,
      },
    });
    if (amountUnits > 0) {
      postDoubleEntry(
        game,
        tx.id,
        amountUnits,
        { type: 'PLAYER', id: player.id, name: player.name },
        { type: 'BANK', id: 'BANK', name: 'Central Bank' },
        `Tax: ${pending.cardTitle}`
      );
    }
    pending.status = 'CONFIRMED';
    const drawRecord: CardDrawRecord = {
      id: uid('cdr'),
      gameId: game.id,
      transactionId: tx.id,
      deckType: pending.deckType,
      cardId: pending.cardId,
      cardNumber: pending.cardNumber,
      cardTitle: pending.cardTitle,
      cardDescription: pending.cardDescription,
      cardVersion: pending.cardVersion,
      mode: pending.mode,
      configuredMinM: pending.configuredMinM,
      configuredMaxM: pending.configuredMaxM,
      configuredFixedM: pending.configuredFixedM,
      resolvedAmountUnits: amountUnits,
      playerId: player.id,
      playerName: player.name,
      boardSpace: pending.boardSpace,
      roundNumber: game.turnTrackingEnabled ? game.currentRound : null,
      cycle: pending.cycle,
      drawIndex: pending.drawIndex,
      shuffleId: pending.shuffleId,
      playerBalanceBeforeUnits: playerBefore,
      playerBalanceAfterUnits: player.cashUnits,
      bankBalanceBeforeUnits: bankBefore,
      bankBalanceAfterUnits: game.bankBalanceUnits,
      status: 'COMMITTED',
      insufficientFundsAction: input.insufficientFundsAction,
      idempotencyKey: input.idempotencyKey,
      createdAt: nowIso(),
    };
    game.cardDrawHistory.unshift(drawRecord);
    logAudit(game, input.actor, 'TAX_PENALTY', 'CARD_DRAW', drawRecord.id, tx.summary, input.insufficientFundsAction, tx.id);
    const result = { drawRecord, transaction: tx };
    saveIdempotent(game, input.idempotencyKey, result, tx.id);
    return result;
  }
}

export function advanceTurnOp(
  game: GameRecord,
  input: {
    die1?: number;
    die2?: number;
    targetPosition?: number;
    note?: string;
    idempotencyKey: string;
    actor: string;
  }
) {
  const cached = getIdempotent<{ currentRound: number; currentTurnPlayerIndex: number; entry: unknown }>(game, input.idempotencyKey);
  if (cached) return cached;

  const activePlayers = game.players.filter((p) => p.status === 'ACTIVE');
  if (activePlayers.length === 0) throw new GameError('No active players.');
  const idx = game.currentTurnPlayerIndex % activePlayers.length;
  const player = activePlayers[idx];
  const fromPos = player.position;
  let toPos = input.targetPosition ?? fromPos;

  if (input.die1 !== undefined && input.die2 !== undefined) {
    if (!Number.isInteger(input.die1) || input.die1 < 1 || input.die1 > 6 || !Number.isInteger(input.die2) || input.die2 < 1 || input.die2 > 6) {
      throw new GameError('Dice values must be integers from 1 to 6.');
    }
    if (input.targetPosition === undefined) {
      toPos = ((fromPos - 1 + input.die1 + input.die2) % 48) + 1;
    }
  }
  if (!Number.isInteger(toPos) || toPos < 1 || toPos > 48) {
    throw new GameError('Board space must be between 1 and 48.');
  }

  const prevRound = game.currentRound;
  const prevIdx = game.currentTurnPlayerIndex;
  player.position = toPos;

  const nextIdx = (idx + 1) % activePlayers.length;
  const nextRound = nextIdx === 0 ? prevRound + 1 : prevRound;
  game.currentTurnPlayerIndex = nextIdx;
  game.currentRound = nextRound;

  const tx = appendTx(game, {
    type: 'TURN_ADVANCE',
    summary: `Round ${prevRound}: ${player.name} moved #${fromPos} → #${toPos}`,
    reason:
      input.note?.trim() ||
      (input.die1 !== undefined && input.die2 !== undefined
        ? `Dice ${input.die1}+${input.die2}=${input.die1 + input.die2}`
        : 'Turn advanced'),
    boardSpace: toPos,
    affectedPlayerIds: [player.id],
    amountUnits: 0,
    idempotencyKey: input.idempotencyKey,
    performedBy: input.actor,
    meta: { playerId: player.id, fromPos, toPos, prevRound, prevIdx, nextRound, nextIdx, die1: input.die1, die2: input.die2 },
  });

  const entry = {
    id: uid('trn'),
    txId: tx.id,
    roundNumber: prevRound,
    playerId: player.id,
    playerName: player.name,
    fromPosition: fromPos,
    toPosition: toPos,
    die1: input.die1,
    die2: input.die2,
    diceTotal: input.die1 !== undefined && input.die2 !== undefined ? input.die1 + input.die2 : undefined,
    note: input.note,
    createdAt: nowIso(),
    status: 'COMMITTED' as const,
  };
  game.turnHistory.unshift(entry);
  logAudit(game, input.actor, 'TURN_ADVANCE', 'TURN', entry.id, tx.summary, input.note, tx.id);

  const result = { currentRound: game.currentRound, currentTurnPlayerIndex: game.currentTurnPlayerIndex, entry, transaction: tx };
  saveIdempotent(game, input.idempotencyKey, result, tx.id);
  return result;
}

export function correctPositionOp(
  game: GameRecord,
  input: { playerId: string; toPosition: number; reason: string; idempotencyKey: string; actor: string }
) {
  const cached = getIdempotent<{ transaction: TransactionRecord }>(game, input.idempotencyKey);
  if (cached) return cached;
  const player = requirePlayer(game, input.playerId);
  if (!Number.isInteger(input.toPosition) || input.toPosition < 1 || input.toPosition > 48) {
    throw new GameError('Board space must be between 1 and 48.');
  }
  if (!input.reason.trim()) throw new GameError('A reason is required to correct board position.');

  const fromPos = player.position;
  player.position = input.toPosition;
  const tx = appendTx(game, {
    type: 'POSITION_CORRECTION',
    summary: `Position corrected: ${player.name} #${fromPos} → #${input.toPosition}`,
    reason: input.reason.trim(),
    boardSpace: input.toPosition,
    affectedPlayerIds: [player.id],
    amountUnits: 0,
    idempotencyKey: input.idempotencyKey,
    performedBy: input.actor,
    meta: { playerId: player.id, fromPos, toPos: input.toPosition },
  });
  logAudit(game, input.actor, 'POSITION_CORRECTION', 'PLAYER', player.id, tx.summary, input.reason, tx.id);
  const result = { transaction: tx };
  saveIdempotent(game, input.idempotencyKey, result, tx.id);
  return result;
}

export function updateRulesOp(
  game: GameRecord,
  input: {
    rentRules?: Partial<RentRulesConfig>;
    upgradeRules?: Partial<UpgradeRulesConfig>;
    bankRules?: Partial<BankRulesConfig>;
    checklist?: Partial<GameRecord['checklist']>;
    turnTrackingEnabled?: boolean;
    netWorthIncludesUpgrades?: boolean;
    note: string;
    actor: string;
  }
) {
  const prevRent = structuredClone(game.rentRules);
  const prevUpgrade = structuredClone(game.upgradeRules);
  const prevBank = structuredClone(game.bankRules);

  if (input.rentRules) {
    const incoming = input.rentRules;
    const nextBasePercent =
      incoming.baseRentPercent !== undefined ? incoming.baseRentPercent : game.rentRules.baseRentPercent;
    if (typeof nextBasePercent !== 'number' || !Number.isFinite(nextBasePercent) || nextBasePercent < 0 || nextBasePercent > 500) {
      throw new GameError('Global rent percentage must be a valid number between 0% and 500%.', 400, 'INVALID_RENT_PERCENT');
    }

    const nextPctOverrides: Record<number, number> = {};
    const rawPctOverrides = incoming.propertyPercentOverrides ?? game.rentRules.propertyPercentOverrides ?? {};
    for (const [k, v] of Object.entries(rawPctOverrides)) {
      const spaceNum = Number(k);
      if (!Number.isInteger(spaceNum) || spaceNum < 1 || spaceNum > 48) {
        throw new GameError(`Invalid property space number #${k} for custom rent percentage.`, 400, 'INVALID_SPACE');
      }
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 500) {
        throw new GameError(`Custom rent percentage for space #${spaceNum} must be between 0% and 500%.`, 400, 'INVALID_RENT_PERCENT');
      }
      nextPctOverrides[spaceNum] = Math.round(v * 100) / 100;
    }

    const nextFixedOverrides: Record<number, number> = {};
    const rawFixedOverrides = incoming.propertyOverrides ?? game.rentRules.propertyOverrides ?? {};
    for (const [k, v] of Object.entries(rawFixedOverrides)) {
      const spaceNum = Number(k);
      if (!Number.isInteger(spaceNum) || spaceNum < 1 || spaceNum > 48) {
        throw new GameError(`Invalid property space number #${k} for fixed rent override.`, 400, 'INVALID_SPACE');
      }
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
        throw new GameError(`Fixed rent override for space #${spaceNum} must be a non-negative number.`, 400, 'INVALID_RENT_AMOUNT');
      }
      nextFixedOverrides[spaceNum] = Math.round(v);
    }

    const nextMultipliers: Record<number, number> = {};
    const rawMult = incoming.upgradeMultipliers ?? game.rentRules.upgradeMultipliers;
    for (const [k, v] of Object.entries(rawMult)) {
      const lvl = Number(k);
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) {
        throw new GameError(`Upgrade multiplier for Level ${k} must be between 0 and 100.`, 400, 'INVALID_MULTIPLIER');
      }
      nextMultipliers[lvl] = v;
    }

    // Never allow rent rules to regress into blocking UNCONFIGURED mode
    const rawMode = incoming.mode ?? game.rentRules.mode;
    const nextMode = rawMode === 'UNCONFIGURED' ? 'PERCENT_OF_PRICE' : rawMode;

    game.rentRules = {
      ...game.rentRules,
      ...incoming,
      configured: true,
      mode: nextMode,
      baseRentPercent: Math.round(nextBasePercent * 100) / 100,
      upgradeMultipliers: nextMultipliers,
      propertyPercentOverrides: nextPctOverrides,
      propertyOverrides: nextFixedOverrides,
      version: game.rentRules.version + 1,
    };
  }
  if (input.upgradeRules) {
    game.upgradeRules = {
      ...game.upgradeRules,
      ...input.upgradeRules,
      levelLabels: input.upgradeRules.levelLabels ?? game.upgradeRules.levelLabels,
      propertyCostOverrides: input.upgradeRules.propertyCostOverrides ?? game.upgradeRules.propertyCostOverrides,
      version: game.upgradeRules.version + 1,
    };
  }
  if (input.bankRules) {
    game.bankRules = {
      ...game.bankRules,
      ...input.bankRules,
      version: game.bankRules.version + 1,
    };
  }
  if (input.checklist) {
    game.checklist = { ...game.checklist, ...input.checklist };
  }
  if (input.turnTrackingEnabled !== undefined) {
    game.turnTrackingEnabled = input.turnTrackingEnabled;
  }
  if (input.netWorthIncludesUpgrades !== undefined) {
    game.netWorthIncludesUpgrades = input.netWorthIncludesUpgrades;
  }

  game.ruleVersion += 1;
  game.updatedAt = nowIso();
  game.version += 1;

  game.ruleHistory.unshift({
    version: game.ruleVersion,
    note: input.note.trim() || 'Rules updated by banker',
    changedBy: input.actor,
    changedAt: nowIso(),
    rentRules: structuredClone(game.rentRules),
    upgradeRules: structuredClone(game.upgradeRules),
    bankRules: structuredClone(game.bankRules),
  });

  const tx = appendTx(game, {
    type: 'RULE_CHANGE',
    summary: `Rules updated to v${game.ruleVersion}: ${input.note.trim() || 'Configuration change'}`,
    reason: input.note.trim() || 'Rule configuration update',
    amountUnits: 0,
    idempotencyKey: `rule_${game.id}_v${game.ruleVersion}_${Date.now()}`,
    performedBy: input.actor,
    meta: { prevRent, prevUpgrade, prevBank },
  });
  logAudit(game, input.actor, 'RULE_CHANGE', 'RULES', `v${game.ruleVersion}`, tx.summary, input.note, tx.id);
  return { ruleVersion: game.ruleVersion, transaction: tx };
}

export function updateCardOp(
  game: GameRecord,
  input: {
    deckType: DeckType;
    cardId: string;
    patch: Partial<Pick<CardTemplate, 'title' | 'description' | 'mode' | 'fixedAmountM' | 'minAmountM' | 'maxAmountM' | 'enabled'>>;
    actor: string;
  }
) {
  const list = input.deckType === 'BUSINESS_EVENT' ? game.eventCards : game.taxCards;
  const card = list.find((c) => c.id === input.cardId);
  if (!card) throw new GameError('Card not found.', 404);

  if (input.patch.mode === 'FIXED' || (input.patch.mode === undefined && card.mode === 'FIXED')) {
    const val = input.patch.fixedAmountM ?? card.fixedAmountM ?? 0;
    if (val < 0 || !Number.isFinite(val)) throw new GameError('Fixed amount must be non-negative.');
  }
  if (input.patch.mode === 'RANDOM_RANGE' || (input.patch.mode === undefined && card.mode === 'RANDOM_RANGE')) {
    const lo = input.patch.minAmountM ?? card.minAmountM ?? 0;
    const hi = input.patch.maxAmountM ?? card.maxAmountM ?? 0;
    if (lo < 0 || hi < 0 || lo > hi) throw new GameError('Random range requires 0 ≤ min ≤ max.');
  }

  Object.assign(card, input.patch);
  card.version += 1;
  card.isProposed = false; // banker explicitly edited/approved
  game.version += 1;
  game.updatedAt = nowIso();
  logAudit(game, input.actor, 'CARD_UPDATED', input.deckType, card.id, `Updated card #${card.cardNumber} "${card.title}" (v${card.version})`);
  return { card };
}

export function reshuffleDeckOp(game: GameRecord, input: { deckType: DeckType; actor: string; reason?: string }) {
  const cards = input.deckType === 'BUSINESS_EVENT' ? game.eventCards : game.taxCards;
  const currentState = input.deckType === 'BUSINESS_EVENT' ? game.eventDeckState : game.taxDeckState;
  const nextState = buildInitialDeckState(input.deckType, cards, currentState.cycle + 1);
  if (input.deckType === 'BUSINESS_EVENT') game.eventDeckState = nextState;
  else game.taxDeckState = nextState;

  const tx = appendTx(game, {
    type: 'DECK_RESHUFFLE',
    summary: `Reshuffled ${input.deckType === 'BUSINESS_EVENT' ? 'Business Event' : 'Tax/Penalty'} deck (Cycle ${nextState.cycle})`,
    reason: input.reason?.trim() || 'Manual banker reshuffle',
    amountUnits: 0,
    idempotencyKey: `shf_${nextState.lastShuffleId}`,
    performedBy: input.actor,
  });
  logAudit(game, input.actor, 'DECK_RESHUFFLE', input.deckType, nextState.lastShuffleId, tx.summary, input.reason, tx.id);
  game.version += 1;
  game.updatedAt = nowIso();
  return { deckState: nextState, transaction: tx };
}

/**
 * Find transactions that happened AFTER `targetTx` and touch the same players or properties.
 */
export function findTransactionDependencies(game: GameRecord, targetTxId: string): TransactionRecord[] {
  const target = game.transactions.find((t) => t.id === targetTxId);
  if (!target) return [];
  return game.transactions.filter(
    (t) =>
      t.seq > target.seq &&
      t.status === 'COMMITTED' &&
      t.type !== 'REVERSAL' &&
      t.id !== target.id &&
      (t.affectedPropertySpaces.some((s) => target.affectedPropertySpaces.includes(s)) ||
        t.affectedPlayerIds.some((p) => target.affectedPlayerIds.includes(p)))
  );
}

/**
 * UNIVERSAL UNDO — exact compensating entries, zero deletion, zero rerolling.
 */
export function undoTransactionOp(
  game: GameRecord,
  input: { txId: string; reason: string; idempotencyKey: string; actor: string; allowDependentOverride?: boolean }
) {
  const cached = getIdempotent<{ reversalTx: TransactionRecord; originalTx: TransactionRecord }>(game, input.idempotencyKey);
  if (cached) return cached;
  if (!input.reason.trim()) throw new GameError('A written reason is required for every undo.');

  const tx = game.transactions.find((t) => t.id === input.txId);
  if (!tx) throw new GameError('Transaction not found.', 404);
  if (tx.status === 'REVERSED') throw new GameError('This transaction has already been reversed.');
  if (tx.type === 'REVERSAL' || tx.type === 'GAME_SETUP') {
    throw new GameError(`${tx.type} transactions cannot be undone directly.`);
  }

  const deps = findTransactionDependencies(game, tx.id);
  if (deps.length > 0 && !input.allowDependentOverride) {
    throw new GameError(
      `This transaction has ${deps.length} later dependent transaction(s) affecting the same player/property. Undo them in reverse chronological order first (latest: ${deps[deps.length - 1].summary}).`,
      409,
      'HAS_DEPENDENCIES'
    );
  }

  // Validate ledger reversal won't push any player cash below zero!
  const originalEntries = game.ledgerEntries.filter((e) => e.transactionId === tx.id);
  const deltaCheck = new Map<string, { type: 'BANK' | 'PLAYER'; delta: number; name: string }>();
  for (const e of originalEntries) {
    const k = `${e.accountType}:${e.accountId}`;
    const prev = deltaCheck.get(k) ?? { type: e.accountType, delta: 0, name: e.accountName };
    prev.delta += -e.signedDeltaUnits; // reverse direction
    deltaCheck.set(k, prev);
  }
  for (const [k, info] of deltaCheck.entries()) {
    const id = k.split(':')[1];
    if (info.type === 'PLAYER') {
      const p = game.players.find((x) => x.id === id);
      if (p && p.cashUnits + info.delta < 0) {
        throw new GameError(
          `Cannot undo: reversing would make ${p.name}'s cash negative (${formatMoney(p.cashUnits + info.delta)}). Undo later transactions first.`,
          400,
          'UNDO_WOULD_OVERDRAW'
        );
      }
    } else if (info.type === 'BANK' && !game.bankRules.allowNegativeBank) {
      if (game.bankBalanceUnits + info.delta < 0) {
        throw new GameError('Cannot undo: reversing would make the Bank reserve negative.', 400, 'INSUFFICIENT_RESERVE');
      }
    }
  }

  const reversalTx = appendTx(game, {
    type: 'REVERSAL',
    summary: `UNDO: ${tx.summary}`,
    reason: input.reason.trim(),
    boardSpace: tx.boardSpace,
    affectedPlayerIds: [...tx.affectedPlayerIds],
    affectedPropertySpaces: [...tx.affectedPropertySpaces],
    amountUnits: tx.amountUnits,
    idempotencyKey: input.idempotencyKey,
    performedBy: input.actor,
    reversalOfTxId: tx.id,
    meta: { reversedType: tx.type, originalTxId: tx.id },
  });

  // Create exact inverted ledger entries
  const ts = nowIso();
  for (const e of originalEntries) {
    const invDelta = -e.signedDeltaUnits;
    let before = 0;
    let after = 0;
    if (e.accountType === 'BANK') {
      before = game.bankBalanceUnits;
      after = before + invDelta;
      game.bankBalanceUnits = after;
    } else {
      const p = game.players.find((x) => x.id === e.accountId)!;
      before = p.cashUnits;
      after = before + invDelta;
      p.cashUnits = after;
      p.updatedAt = ts;
    }
    game.ledgerEntries.push({
      id: uid('led'),
      transactionId: reversalTx.id,
      gameId: game.id,
      accountType: e.accountType,
      accountId: e.accountId,
      accountName: e.accountName,
      entryType: invDelta >= 0 ? 'CREDIT' : 'DEBIT',
      amountUnits: Math.abs(invDelta),
      signedDeltaUnits: invDelta,
      balanceBeforeUnits: before,
      balanceAfterUnits: after,
      memo: `Reversal of ${tx.id}: ${input.reason.trim()}`,
      createdAt: ts,
    });
  }

  // Revert domain side effects cleanly without deleting history
  if (tx.type === 'PROPERTY_BUY' || tx.type === 'PROPERTY_ASSIGN') {
    const prop = game.properties.find((p) => p.spaceNumber === tx.meta.spaceNumber);
    if (prop) {
      prop.ownerPlayerId = null;
      prop.purchaseTimestamp = null;
      prop.ownershipHistory.push({
        txId: reversalTx.id,
        action: 'REVERSAL',
        fromPlayerId: String(tx.meta.playerId),
        toPlayerId: null,
        amountUnits: tx.amountUnits,
        reason: input.reason.trim(),
        timestamp: ts,
      });
    }
  } else if (tx.type === 'PROPERTY_TRANSFER' || tx.type === 'PROPERTY_SALE_P2P') {
    const prop = game.properties.find((p) => p.spaceNumber === tx.meta.spaceNumber);
    if (prop) {
      prop.ownerPlayerId = String(tx.meta.fromPlayerId);
      prop.ownershipHistory.push({
        txId: reversalTx.id,
        action: 'REVERSAL',
        fromPlayerId: String(tx.meta.toPlayerId),
        toPlayerId: String(tx.meta.fromPlayerId),
        amountUnits: tx.amountUnits,
        reason: input.reason.trim(),
        timestamp: ts,
      });
    }
  } else if (tx.type === 'PROPERTY_SELL_BANK') {
    const prop = game.properties.find((p) => p.spaceNumber === tx.meta.spaceNumber);
    if (prop) {
      prop.ownerPlayerId = String(tx.meta.fromPlayerId);
      prop.upgradeLevel = Number(tx.meta.prevUpgradeLevel ?? 0);
      prop.ownershipHistory.push({
        txId: reversalTx.id,
        action: 'REVERSAL',
        fromPlayerId: null,
        toPlayerId: String(tx.meta.fromPlayerId),
        amountUnits: tx.amountUnits,
        reason: input.reason.trim(),
        timestamp: ts,
      });
    }
  } else if (tx.type === 'PROPERTY_UPGRADE') {
    const prop = game.properties.find((p) => p.spaceNumber === tx.meta.spaceNumber);
    if (prop) {
      prop.upgradeLevel = Number(tx.meta.fromLevel);
      const uEntry = prop.upgradeHistory.find((u) => u.txId === tx.id);
      if (uEntry) uEntry.reversed = true;
    }
  } else if (tx.type === 'STOCK_INVESTMENT') {
    const stk = game.stockHistory.find((s) => s.transactionId === tx.id);
    if (stk) stk.status = 'REVERSED';
  } else if (tx.type === 'EVENT_REWARD' || tx.type === 'TAX_PENALTY') {
    const cdr = game.cardDrawHistory.find((c) => c.transactionId === tx.id);
    if (cdr) cdr.status = 'REVERSED';
  } else if (tx.type === 'TURN_ADVANCE') {
    const p = game.players.find((x) => x.id === tx.meta.playerId);
    if (p) p.position = Number(tx.meta.fromPos);
    game.currentRound = Number(tx.meta.prevRound);
    game.currentTurnPlayerIndex = Number(tx.meta.prevIdx);
    const th = game.turnHistory.find((t) => t.txId === tx.id);
    if (th) th.status = 'REVERSED';
  } else if (tx.type === 'POSITION_CORRECTION') {
    const p = game.players.find((x) => x.id === tx.meta.playerId);
    if (p) p.position = Number(tx.meta.fromPos);
  } else if (tx.type === 'PLAYER_ADD') {
    const p = game.players.find((x) => x.id === tx.meta.playerId);
    if (p) p.status = 'ARCHIVED';
  }

  tx.status = 'REVERSED';
  tx.reversedByTxId = reversalTx.id;

  logAudit(game, input.actor, 'UNDO_TRANSACTION', 'TRANSACTION', tx.id, `Reversed "${tx.summary}"`, input.reason.trim(), reversalTx.id);
  const result = { reversalTx, originalTx: tx };
  saveIdempotent(game, input.idempotencyKey, result, reversalTx.id);
  return result;
}

/**
 * UNIVERSAL REDO — replays the exact recorded original transaction and result (NEVER rerolls!).
 */
export function redoTransactionOp(
  game: GameRecord,
  input: { txId: string; reason: string; idempotencyKey: string; actor: string }
) {
  const cached = getIdempotent<{ redoTx: TransactionRecord; originalTx: TransactionRecord }>(game, input.idempotencyKey);
  if (cached) return cached;

  const tx = game.transactions.find((t) => t.id === input.txId);
  if (!tx) throw new GameError('Original transaction not found.', 404);
  if (tx.status !== 'REVERSED') throw new GameError('Only reversed transactions can be redone.');
  if (tx.redoneByTxId) throw new GameError('This transaction has already been redone.');

  const originalEntries = game.ledgerEntries.filter((e) => e.transactionId === tx.id);
  const deltaCheck = new Map<string, { type: 'BANK' | 'PLAYER'; delta: number }>();
  for (const e of originalEntries) {
    const k = `${e.accountType}:${e.accountId}`;
    const prev = deltaCheck.get(k) ?? { type: e.accountType, delta: 0 };
    prev.delta += e.signedDeltaUnits;
    deltaCheck.set(k, prev);
  }
  for (const [k, info] of deltaCheck.entries()) {
    const id = k.split(':')[1];
    if (info.type === 'PLAYER') {
      const p = game.players.find((x) => x.id === id);
      if (p && p.cashUnits + info.delta < 0) {
        throw new GameError(`Cannot redo: ${p.name} has insufficient cash.`, 400, 'INSUFFICIENT_FUNDS');
      }
    } else if (info.type === 'BANK' && !game.bankRules.allowNegativeBank) {
      if (game.bankBalanceUnits + info.delta < 0) {
        throw new GameError('Cannot redo: Bank reserve is insufficient.', 400, 'INSUFFICIENT_RESERVE');
      }
    }
  }

  const redoTx = appendTx(game, {
    type: tx.type,
    summary: `REDO: ${tx.summary}`,
    reason: input.reason.trim() || `Redo of reversed transaction ${tx.id}`,
    boardSpace: tx.boardSpace,
    affectedPlayerIds: [...tx.affectedPlayerIds],
    affectedPropertySpaces: [...tx.affectedPropertySpaces],
    amountUnits: tx.amountUnits,
    idempotencyKey: input.idempotencyKey,
    performedBy: input.actor,
    redoOfTxId: tx.id,
    meta: structuredClone(tx.meta),
  });

  const ts = nowIso();
  for (const e of originalEntries) {
    let before = 0;
    let after = 0;
    if (e.accountType === 'BANK') {
      before = game.bankBalanceUnits;
      after = before + e.signedDeltaUnits;
      game.bankBalanceUnits = after;
    } else {
      const p = game.players.find((x) => x.id === e.accountId)!;
      before = p.cashUnits;
      after = before + e.signedDeltaUnits;
      p.cashUnits = after;
      p.updatedAt = ts;
    }
    game.ledgerEntries.push({
      id: uid('led'),
      transactionId: redoTx.id,
      gameId: game.id,
      accountType: e.accountType,
      accountId: e.accountId,
      accountName: e.accountName,
      entryType: e.entryType,
      amountUnits: e.amountUnits,
      signedDeltaUnits: e.signedDeltaUnits,
      balanceBeforeUnits: before,
      balanceAfterUnits: after,
      memo: `Redo of ${tx.id}: ${e.memo}`,
      createdAt: ts,
    });
  }

  // Reapply exact recorded side effects (zero rerolling!)
  if (tx.type === 'PROPERTY_BUY' || tx.type === 'PROPERTY_ASSIGN') {
    const prop = game.properties.find((p) => p.spaceNumber === tx.meta.spaceNumber);
    if (prop) prop.ownerPlayerId = String(tx.meta.playerId);
  } else if (tx.type === 'PROPERTY_TRANSFER' || tx.type === 'PROPERTY_SALE_P2P') {
    const prop = game.properties.find((p) => p.spaceNumber === tx.meta.spaceNumber);
    if (prop) prop.ownerPlayerId = String(tx.meta.toPlayerId);
  } else if (tx.type === 'PROPERTY_SELL_BANK') {
    const prop = game.properties.find((p) => p.spaceNumber === tx.meta.spaceNumber);
    if (prop) {
      prop.ownerPlayerId = null;
      prop.upgradeLevel = 0;
    }
  } else if (tx.type === 'PROPERTY_UPGRADE') {
    const prop = game.properties.find((p) => p.spaceNumber === tx.meta.spaceNumber);
    if (prop) {
      prop.upgradeLevel = Number(tx.meta.toLevel);
      const uEntry = prop.upgradeHistory.find((u) => u.txId === tx.id);
      if (uEntry) uEntry.reversed = false;
    }
  } else if (tx.type === 'STOCK_INVESTMENT') {
    const stk = game.stockHistory.find((s) => s.transactionId === tx.id);
    if (stk) stk.status = 'COMMITTED';
  } else if (tx.type === 'EVENT_REWARD' || tx.type === 'TAX_PENALTY') {
    const cdr = game.cardDrawHistory.find((c) => c.transactionId === tx.id);
    if (cdr) cdr.status = 'COMMITTED';
  } else if (tx.type === 'TURN_ADVANCE') {
    const p = game.players.find((x) => x.id === tx.meta.playerId);
    if (p) p.position = Number(tx.meta.toPos);
    game.currentRound = Number(tx.meta.nextRound);
    game.currentTurnPlayerIndex = Number(tx.meta.nextIdx);
    const th = game.turnHistory.find((t) => t.txId === tx.id);
    if (th) th.status = 'COMMITTED';
  } else if (tx.type === 'POSITION_CORRECTION') {
    const p = game.players.find((x) => x.id === tx.meta.playerId);
    if (p) p.position = Number(tx.meta.toPos);
  } else if (tx.type === 'PLAYER_ADD') {
    const p = game.players.find((x) => x.id === tx.meta.playerId);
    if (p) p.status = 'ACTIVE';
  }

  tx.redoneByTxId = redoTx.id;
  logAudit(game, input.actor, 'REDO_TRANSACTION', 'TRANSACTION', tx.id, `Redid "${tx.summary}"`, input.reason.trim(), redoTx.id);
  const result = { redoTx, originalTx: tx };
  saveIdempotent(game, input.idempotencyKey, result, redoTx.id);
  return result;
}

export { reconcileGameLedger };
