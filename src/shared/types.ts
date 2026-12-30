/**
 * Shared domain types for THIS IS BUSINESS.
 */

export type SpaceType = 'START' | 'PROPERTY' | 'BUSINESS_EVENT' | 'TAX' | 'STOCK_EXCHANGE';
export type RegionKey = 'USA' | 'INDIA' | 'EUROPE_UK' | 'ASIA_EX_INDIA';

export interface BoardSpaceCatalogItem {
  spaceNumber: number;
  type: SpaceType;
  name: string;
  region?: RegionKey;
  country?: string;
  flagCode?: string;
  purchasePriceM?: number;
  purchasePriceUnits?: number;
  note?: string;
}

export type CardAmountMode = 'FIXED' | 'RANDOM_RANGE';
export type DeckType = 'BUSINESS_EVENT' | 'TAX';

export interface CardTemplate {
  id: string;
  cardNumber: number;
  deckType: DeckType;
  title: string;
  description: string;
  mode: CardAmountMode;
  fixedAmountM?: number;
  minAmountM?: number;
  maxAmountM?: number;
  enabled: boolean;
  isProposed: boolean;
  version: number;
}

export type TransactionType =
  | 'GAME_SETUP'
  | 'PLAYER_ADD'
  | 'BANK_FUNDING'
  | 'MONEY_ADD'
  | 'MONEY_DEDUCT'
  | 'TRANSFER'
  | 'PROPERTY_BUY'
  | 'PROPERTY_ASSIGN'
  | 'PROPERTY_TRANSFER'
  | 'PROPERTY_SALE_P2P'
  | 'PROPERTY_SELL_BANK'
  | 'RENT_COLLECT'
  | 'PROPERTY_UPGRADE'
  | 'STOCK_INVESTMENT'
  | 'EVENT_REWARD'
  | 'TAX_PENALTY'
  | 'TURN_ADVANCE'
  | 'POSITION_CORRECTION'
  | 'RULE_CHANGE'
  | 'DECK_RESHUFFLE'
  | 'REVERSAL';

export type TxStatus = 'COMMITTED' | 'REVERSED';

export interface LedgerEntry {
  id: string;
  transactionId: string;
  gameId: string;
  accountType: 'BANK' | 'PLAYER';
  accountId: string; // 'BANK' or player.id
  accountName: string;
  entryType: 'DEBIT' | 'CREDIT';
  amountUnits: number; // positive magnitude
  signedDeltaUnits: number; // + adds to account, - reduces account
  balanceBeforeUnits: number;
  balanceAfterUnits: number;
  memo: string;
  createdAt: string;
}

export interface Player {
  id: string;
  gameId: string;
  name: string;
  playerNumber: number;
  color: string;
  avatarInitials: string;
  startingBalanceUnits: number;
  cashUnits: number;
  position: number; // 1..48
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt: string;
  updatedAt: string;
}

export interface PropertyState {
  spaceNumber: number;
  companyName: string;
  region: RegionKey;
  country: string;
  flagCode: string;
  purchasePriceUnits: number;
  ownerPlayerId: string | null;
  upgradeLevel: number; // 0..maxLevel
  customBaseRentUnits: number | null; // null = unconfigured unless rentRule formula enabled
  customUpgradeCostUnits: number | null;
  purchaseTimestamp: string | null;
  ownershipHistory: Array<{
    txId: string;
    action: 'BUY' | 'ASSIGN' | 'TRANSFER' | 'SALE_P2P' | 'SELL_BANK' | 'REVERSAL';
    fromPlayerId: string | null;
    toPlayerId: string | null;
    amountUnits: number;
    reason?: string;
    timestamp: string;
  }>;
  upgradeHistory: Array<{
    txId: string;
    fromLevel: number;
    toLevel: number;
    costUnits: number;
    timestamp: string;
    reversed?: boolean;
  }>;
}

export type RentSource = 'DEFAULT_10' | 'GLOBAL_PERCENT' | 'PROPERTY_PERCENT' | 'PROPERTY_FIXED';

export interface RentRulesConfig {
  configured: boolean;
  ruleName: string;
  description: string;
  mode: 'UNCONFIGURED' | 'PERCENT_OF_PRICE' | 'FIXED_PER_PROPERTY';
  baseRentPercent: number; // Default 10 (automatically active when unconfigured)
  upgradeMultipliers: Record<number, number>; // e.g. {0:1,1:1.5,2:2,3:3,4:4,5:5}
  propertyPercentOverrides?: Record<number, number>; // spaceNumber -> custom rent % of purchase price
  propertyOverrides: Record<number, number>; // spaceNumber -> legacy fixed base rent units
  allowSelfRent: boolean;
  payOwnerDirectly: boolean; // false pays bank
  version: number;
}

export interface UpgradeRulesConfig {
  configured: boolean;
  enabled: boolean;
  costMode: 'PERCENT_OF_PRICE' | 'FIXED_AMOUNT' | 'CUSTOM_PER_PROPERTY';
  costPercentPerLevel: number; // PROPOSED default: 50
  fixedCostUnits: number;
  maxLevel: number; // PROPOSED default: 5
  levelLabels: Record<number, string>;
  propertyCostOverrides: Record<number, number>; // spaceNumber -> cost units
  includeInNetWorth: boolean;
  requireOwnership: boolean;
  allowUpgradeSale: boolean;
  allowUpgradeReversal: boolean;
  version: number;
}

export interface BankRulesConfig {
  openingReserveUnits: number;
  minReserveWarningUnits: number;
  blockStockIfInsufficientReserve: boolean;
  blockRewardIfInsufficientReserve: boolean;
  allowNegativeBank: boolean;
  bankBuybackPercent: number; // configurable before game start; 0 disables unless set
  allowBankBuyback: boolean;
  allowP2PSale: boolean;
  transferFeeUnits: number;
  startPassingRewardUnits: number;
  startLandingRewardUnits: number;
  requireBankerConfirmOnRules: boolean;
  version: number;
}

export interface DeckState {
  deckType: DeckType;
  cycle: number;
  order: string[]; // card IDs in shuffled order
  nextIndex: number; // pointer to next card to draw
  totalDraws: number;
  lastShuffleId: string;
  lastShuffledAt: string;
}

export interface CardDrawRecord {
  id: string;
  gameId: string;
  transactionId: string;
  deckType: DeckType;
  cardId: string;
  cardNumber: number;
  cardTitle: string;
  cardDescription: string;
  cardVersion: number;
  mode: CardAmountMode;
  configuredMinM?: number;
  configuredMaxM?: number;
  configuredFixedM?: number;
  resolvedAmountUnits: number; // positive magnitude
  playerId: string;
  playerName: string;
  boardSpace: number;
  roundNumber: number | null;
  cycle: number;
  drawIndex: number;
  shuffleId: string;
  playerBalanceBeforeUnits: number;
  playerBalanceAfterUnits: number;
  bankBalanceBeforeUnits: number;
  bankBalanceAfterUnits: number;
  status: TxStatus;
  insufficientFundsAction?: string;
  idempotencyKey: string;
  createdAt: string;
}

export interface PendingCardDraw {
  id: string;
  gameId: string;
  deckType: DeckType;
  cardId: string;
  cardNumber: number;
  cardTitle: string;
  cardDescription: string;
  cardVersion: number;
  mode: CardAmountMode;
  configuredMinM?: number;
  configuredMaxM?: number;
  configuredFixedM?: number;
  resolvedAmountUnits: number;
  playerId: string;
  playerName: string;
  boardSpace: number;
  cycle: number;
  drawIndex: number;
  shuffleId: string;
  createdAt: string;
  reshuffledBeforeDraw: boolean;
  status: 'PENDING_CONFIRMATION' | 'CONFIRMED' | 'CANCELLED_UNAPPLIED';
}

export interface StockInvestmentRecord {
  id: string;
  gameId: string;
  transactionId: string;
  roundNumber: number | null;
  playerId: string;
  playerName: string;
  boardSpace: number | null;
  investmentUnits: number;
  die1: number;
  die2: number;
  diceTotal: number;
  category: 'PROFIT' | 'LOSS';
  percentage: number; // +20..+300 or -20..-100
  deltaUnits: number; // +profit or -loss
  returnUnits: number; // >= 0
  playerBalanceBeforeUnits: number;
  playerBalanceAfterUnits: number;
  bankBalanceBeforeUnits: number;
  bankBalanceAfterUnits: number;
  status: TxStatus;
  idempotencyKey: string;
  rngAuditHash: string;
  ruleVersion: number;
  createdAt: string;
}

export interface TransactionRecord {
  id: string;
  seq: number;
  gameId: string;
  type: TransactionType;
  status: TxStatus;
  summary: string;
  reason: string;
  boardSpace: number | null;
  roundNumber: number | null;
  affectedPlayerIds: string[];
  affectedPropertySpaces: number[];
  amountUnits: number; // primary magnitude for display
  ruleVersion: number;
  idempotencyKey: string;
  reversalOfTxId?: string;
  reversedByTxId?: string;
  redoOfTxId?: string;
  redoneByTxId?: string;
  performedBy: string;
  meta: Record<string, unknown>;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  gameId: string | null;
  actor: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  reason?: string;
  txId?: string;
  createdAt: string;
}

export interface RuleVersionRecord {
  version: number;
  note: string;
  changedBy: string;
  changedAt: string;
  rentRules: RentRulesConfig;
  upgradeRules: UpgradeRulesConfig;
  bankRules: BankRulesConfig;
}

export interface TurnHistoryEntry {
  id: string;
  txId: string;
  roundNumber: number;
  playerId: string;
  playerName: string;
  fromPosition: number;
  toPosition: number;
  die1?: number;
  die2?: number;
  diceTotal?: number;
  note?: string;
  createdAt: string;
  status: TxStatus;
}

export interface GameSettingsChecklist {
  playersReady: boolean;
  bankReserveConfirmed: boolean;
  rentRulesConfirmed: boolean;
  upgradeRulesConfirmed: boolean;
  eventDeckConfirmed: boolean;
  taxDeckConfirmed: boolean;
  stockFixedRulesAcknowledged: boolean;
}

export interface GameRecord {
  id: string;
  name: string;
  status: 'SETUP' | 'ACTIVE' | 'ARCHIVED' | 'ENDED';
  turnTrackingEnabled: boolean;
  currentRound: number;
  currentTurnPlayerIndex: number;
  ruleVersion: number;
  netWorthIncludesUpgrades: boolean;
  checklist: GameSettingsChecklist;
  bankRules: BankRulesConfig;
  rentRules: RentRulesConfig;
  upgradeRules: UpgradeRulesConfig;
  bankBalanceUnits: number;
  bankOpeningReserveUnits: number;
  players: Player[];
  properties: PropertyState[];
  eventCards: CardTemplate[];
  taxCards: CardTemplate[];
  eventDeckState: DeckState;
  taxDeckState: DeckState;
  pendingCardDraws: PendingCardDraw[];
  cardDrawHistory: CardDrawRecord[];
  stockHistory: StockInvestmentRecord[];
  transactions: TransactionRecord[];
  ledgerEntries: LedgerEntry[];
  turnHistory: TurnHistoryEntry[];
  ruleHistory: RuleVersionRecord[];
  auditLogs: AuditLogEntry[];
  idempotencyCache: Record<string, { response: unknown; txId?: string; createdAt: string }>;
  nextTxSeq: number;
  gameCode?: string;
  lastSavedAt?: string;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  endedAt: string | null;
  version: number;
}

export interface GameSummaryPlayer {
  id: string;
  name: string;
  color: string;
  cashUnits: number;
  netWorthUnits: number;
}

export interface GameWinnerInfo {
  playerId: string;
  name: string;
  netWorthUnits: number;
}

export interface GameSummary {
  id: string;
  gameCode: string;
  name: string;
  status: GameRecord['status'];
  playerCount: number;
  players: GameSummaryPlayer[];
  winner: GameWinnerInfo | null;
  bankBalanceUnits: number;
  currentRound: number;
  propertiesOwned: number;
  transactionCount: number;
  lastSavedAt: string;
  updatedAt: string;
  createdAt: string;
  endedAt: string | null;
}

export interface MigrationGameCheck {
  gameId: string;
  name: string;
  gameCode: string;
  playersExpected: number;
  playersInDb: number;
  propertiesExpected: number;
  propertiesInDb: number;
  transactionsExpected: number;
  transactionsInDb: number;
  ledgerBalanced: boolean;
  verified: boolean;
  discrepancies: string[];
}

export interface MigrationReport {
  migrated: boolean;
  skippedAlreadyPresent: boolean;
  backupFile: string;
  backupVerified: boolean;
  gamesCount: number;
  verifiedGameIds: string[];
  checks: MigrationGameCheck[];
  lastVerifiedAt: string;
  error?: string;
}

export interface AccessStatus {
  supabaseConfigured: boolean;
  supabaseUrlSet: boolean;
  supabaseAnonSet: boolean;
  supabaseServiceSet: boolean;
  supabasePrimary?: boolean;
  anonKeyFormat?: string;
  serviceKeyFormat?: string;
  realtimeEnabled?: boolean;
  bankerPinRequired?: boolean;
  bankerAuthenticated?: boolean;
  role?: 'BANKER' | 'PLAYER';
  migrationStatus?: MigrationReport;
}
