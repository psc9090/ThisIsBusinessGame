/**
 * Typed API client for THIS IS BUSINESS server.
 * Sends custom X-Requested-With header on requests.
 */
import type {
  AccessStatus,
  CardDrawRecord,
  CardTemplate,
  DeckType,
  GameRecord,
  GameSummary,
  MigrationReport,
  PendingCardDraw,
  StockInvestmentRecord,
  TransactionRecord,
} from '../shared/types.ts';

export function newIdempotencyKey(prefix = 'op'): string {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type ApiSyncEvent =
  | { status: 'syncing' }
  | { status: 'saved'; gameId?: string; lastSavedAt?: string }
  | { status: 'error'; message: string; code?: string; gameId?: string };

const syncListeners = new Set<(ev: ApiSyncEvent) => void>();
const knownGameVersion = new Map<string, number>();

export function subscribeApiSyncEvents(fn: (ev: ApiSyncEvent) => void): () => void {
  syncListeners.add(fn);
  return () => {
    syncListeners.delete(fn);
  };
}

function emitSyncEvent(ev: ApiSyncEvent) {
  for (const fn of syncListeners) {
    try {
      fn(ev);
    } catch {
      // Ignore listener errors
    }
  }
}

async function singleAttempt<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'ThisIsBusinessBanker',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const gameMatch = path.match(/^\/api\/games\/([^/]+)/);
  const gameIdFromPath = gameMatch ? decodeURIComponent(gameMatch[1]) : undefined;
  const method = (options.method || 'GET').toUpperCase();
  if (
    gameIdFromPath &&
    method !== 'GET' &&
    !headers['X-Expected-Version'] &&
    knownGameVersion.has(gameIdFromPath)
  ) {
    headers['X-Expected-Version'] = String(knownGameVersion.get(gameIdFromPath));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14_000);
  let res: Response;
  try {
    res = await fetch(path, {
      ...options,
      headers,
      credentials: 'include',
      cache: 'no-store',
      signal: options.signal ?? controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Server request timed out. Please try again.', 0, 'TIMEOUT');
    }
    throw new ApiError(
      err instanceof Error ? err.message : 'Unable to reach the server.',
      0,
      'NETWORK_ERROR'
    );
  } finally {
    clearTimeout(timer);
  }

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data?.code);
  }

  if (!isJson || data === null) {
    throw new ApiError('Unexpected response from server. Please reload and try again.', res.status, 'INVALID_RESPONSE');
  }

  if (data && typeof data === 'object' && 'game' in data && (data as { game?: GameRecord }).game) {
    const g = (data as { game: GameRecord }).game;
    if (g.id && typeof g.version === 'number') {
      knownGameVersion.set(g.id, g.version);
    }
  }
  return data as T;
}

async function request<T>(path: string, options: RequestInit = {}, retries = 2): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const isWrite = method !== 'GET' && method !== 'HEAD';
  const hasIdempotency =
    typeof options.body === 'string' && options.body.includes('"idempotencyKey"');
  const canRetry = method === 'GET' || hasIdempotency;
  const maxAttempts = canRetry ? retries + 1 : 1;

  const gameMatch = path.match(/^\/api\/games\/([^/]+)/);
  const gameIdFromPath = gameMatch ? decodeURIComponent(gameMatch[1]) : undefined;

  if (isWrite) emitSyncEvent({ status: 'syncing' });

  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const res = await singleAttempt<T>(path, options);
      if (isWrite || path.startsWith('/api/games/')) {
        const maybeGame = (res as { game?: GameRecord } | null)?.game;
        emitSyncEvent({
          status: 'saved',
          gameId: maybeGame?.id ?? gameIdFromPath,
          lastSavedAt: maybeGame?.lastSavedAt || maybeGame?.updatedAt,
        });
      }
      return res;
    } catch (err) {
      lastErr = err;
      const isTransient =
        err instanceof ApiError && (err.status === 0 || err.status >= 502);
      if (!isTransient || attempt === maxAttempts - 1) {
        if (isWrite || (err instanceof ApiError && (err.status === 0 || err.status >= 500 || err.code === 'VERSION_CONFLICT'))) {
          emitSyncEvent({
            status: 'error',
            message: err instanceof Error ? err.message : 'Database request failed',
            code: err instanceof ApiError ? err.code : undefined,
            gameId: gameIdFromPath,
          });
        }
        throw err;
      }
      await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    }
  }
  throw lastErr;
}

export interface ReconciliationReport {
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
}

export interface SupabaseHealthReport {
  connected: boolean;
  supabasePrimary?: boolean;
  error?: string;
  diagnostics: {
    supabaseConfigured: boolean;
    supabaseUrlSet: boolean;
    supabaseAnonSet: boolean;
    supabaseServiceSet: boolean;
    urlHost: string | null;
    anonKeyFormat: string;
    serviceKeyFormat: string;
  };
  missingTables: string[];
  hasLegacySchemaMismatch: boolean;
  tables: Record<string, { exists: boolean; count?: number }>;
  migrationReport?: MigrationReport;
}

export const api = {
  accessStatus: (gameId?: string | null) =>
    request<AccessStatus>(gameId ? `/api/access/status?gameId=${encodeURIComponent(gameId)}` : '/api/access/status'),
  realtimeConfig: () =>
    request<{ enabled: boolean; url: string | null; anonKey: string | null }>('/api/realtime/config'),
  supabaseHealth: () => request<SupabaseHealthReport>('/api/supabase/health'),
  runMigration: () =>
    request<{ report: MigrationReport; health: SupabaseHealthReport }>('/api/supabase/migrate', { method: 'POST' }),

  verifyBankerPin: (pin: string, gameId?: string | null) =>
    request<{ authenticated: boolean; role: 'BANKER' | 'PLAYER' }>('/api/access/pin/login', {
      method: 'POST',
      body: JSON.stringify({ pin, gameId: gameId ?? undefined }),
    }),
  logoutBankerPin: () =>
    request<{ authenticated: boolean; role: 'BANKER' | 'PLAYER' }>('/api/access/pin/logout', { method: 'POST' }),
  setRole: (role: 'BANKER' | 'PLAYER', gameId?: string | null) =>
    request<{ role: 'BANKER' | 'PLAYER'; authenticated: boolean }>('/api/access/role', {
      method: 'POST',
      body: JSON.stringify({ role, gameId: gameId ?? undefined }),
    }),
  setGameBankerPin: (gameId: string, pin: string | null) =>
    request<{ pinEnabled: boolean }>(`/api/games/${encodeURIComponent(gameId)}/banker-pin`, {
      method: 'POST',
      body: JSON.stringify({ pin }),
    }),

  listGames: () => request<{ games: GameSummary[] }>('/api/games'),
  joinGameByCode: (gameCode: string) =>
    request<{ game: GameRecord; reconciliation: ReconciliationReport; role: 'BANKER' | 'PLAYER' }>('/api/games/join', {
      method: 'POST',
      body: JSON.stringify({ gameCode }),
    }),
  createGame: (body: {
    name: string;
    openingReserveM?: number;
    minReserveWarningM?: number;
    turnTrackingEnabled?: boolean;
    players?: Array<{ name: string; startingBalanceM?: number; color?: string }>;
  }) =>
    request<{ game: GameRecord }>('/api/games', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getGame: (gameId: string) =>
    request<{ game: GameRecord; reconciliation: ReconciliationReport }>(`/api/games/${encodeURIComponent(gameId)}`),
  deleteGame: (gameId: string) =>
    request<{ deleted: boolean; gameId: string }>(`/api/games/${encodeURIComponent(gameId)}`, {
      method: 'DELETE',
      body: JSON.stringify({ confirm: true }),
    }),
  updateGameMeta: (gameId: string, body: { name?: string; status?: GameRecord['status'] }) =>
    request<{ game: GameRecord }>(`/api/games/${encodeURIComponent(gameId)}/meta`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  startGame: (gameId: string, idempotencyKey: string) =>
    request<{ game: GameRecord }>(`/api/games/${encodeURIComponent(gameId)}/start`, {
      method: 'POST',
      body: JSON.stringify({ idempotencyKey }),
    }),
  updateRules: (gameId: string, body: Record<string, unknown>) =>
    request<{ game: GameRecord; ruleVersion: number }>(`/api/games/${encodeURIComponent(gameId)}/rules`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  addPlayer: (gameId: string, body: { name: string; startingBalanceRaw: string; color?: string; reason?: string; idempotencyKey: string }) =>
    request<{ game: GameRecord }>(`/api/games/${encodeURIComponent(gameId)}/players`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updatePlayer: (gameId: string, playerId: string, body: { name?: string; color?: string; status?: 'ACTIVE' | 'ARCHIVED' }) =>
    request<{ game: GameRecord }>(`/api/games/${encodeURIComponent(gameId)}/players/${encodeURIComponent(playerId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  fundBank: (gameId: string, body: { amountRaw: string; reason: string; idempotencyKey: string }) =>
    request<{ game: GameRecord; reconciliation: ReconciliationReport }>(`/api/games/${encodeURIComponent(gameId)}/bank/fund`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  adjustMoney: (gameId: string, body: { playerId: string; direction: 'ADD' | 'DEDUCT'; amountRaw: string; reason: string; idempotencyKey: string }) =>
    request<{ game: GameRecord }>(`/api/games/${encodeURIComponent(gameId)}/money/adjust`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  transferMoney: (gameId: string, body: { fromPlayerId: string; toPlayerId: string; amountRaw: string; reason: string; idempotencyKey: string }) =>
    request<{ game: GameRecord }>(`/api/games/${encodeURIComponent(gameId)}/money/transfer`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  buyProperty: (gameId: string, space: number, body: { playerId: string; reason?: string; idempotencyKey: string }) =>
    request<{ game: GameRecord; transaction: TransactionRecord }>(`/api/games/${encodeURIComponent(gameId)}/properties/${space}/buy`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  assignProperty: (gameId: string, space: number, body: { playerId: string; chargeRaw: string; reason: string; idempotencyKey: string }) =>
    request<{ game: GameRecord }>(`/api/games/${encodeURIComponent(gameId)}/properties/${space}/assign`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  transferProperty: (gameId: string, space: number, body: { toPlayerId: string; salePriceRaw: string; reason: string; idempotencyKey: string }) =>
    request<{ game: GameRecord }>(`/api/games/${encodeURIComponent(gameId)}/properties/${space}/transfer`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  sellPropertyToBank: (gameId: string, space: number, body: { reason: string; idempotencyKey: string }) =>
    request<{ game: GameRecord }>(`/api/games/${encodeURIComponent(gameId)}/properties/${space}/sell-bank`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  collectRent: (gameId: string, space: number, body: { payerPlayerId: string; reason?: string; idempotencyKey: string }) =>
    request<{ game: GameRecord; rentUnits: number; rentPercent: number; rentSource: string; transaction: TransactionRecord }>(`/api/games/${encodeURIComponent(gameId)}/properties/${space}/rent`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  upgradeProperty: (gameId: string, space: number, body: { reason?: string; idempotencyKey: string }) =>
    request<{ game: GameRecord; transaction: TransactionRecord }>(`/api/games/${encodeURIComponent(gameId)}/properties/${space}/upgrade`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  investStock: (gameId: string, body: { playerId: string; amountRaw: string; die1: number; die2: number; boardSpace?: number | null; idempotencyKey: string }) =>
    request<{ game: GameRecord; record: StockInvestmentRecord; transaction: TransactionRecord }>(
      `/api/games/${encodeURIComponent(gameId)}/stock/invest`,
      { method: 'POST', body: JSON.stringify(body) }
    ),

  drawCard: (gameId: string, body: { deckType: DeckType; playerId: string; boardSpace: number; idempotencyKey: string }) =>
    request<{ game: GameRecord; pendingDraw: PendingCardDraw; reshuffled: boolean }>(
      `/api/games/${encodeURIComponent(gameId)}/cards/draw`,
      { method: 'POST', body: JSON.stringify(body) }
    ),
  confirmCardDraw: (gameId: string, body: { pendingDrawId: string; overrideAmountRaw?: string; insufficientFundsAction?: string; idempotencyKey: string }) =>
    request<{ game: GameRecord; drawRecord: CardDrawRecord; transaction: TransactionRecord }>(
      `/api/games/${encodeURIComponent(gameId)}/cards/confirm`,
      { method: 'POST', body: JSON.stringify(body) }
    ),
  editCard: (gameId: string, body: { deckType: DeckType; cardId: string; patch: Partial<CardTemplate> }) =>
    request<{ game: GameRecord; card: CardTemplate }>(`/api/games/${encodeURIComponent(gameId)}/cards/edit`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  reshuffleDeck: (gameId: string, body: { deckType: DeckType; reason?: string }) =>
    request<{ game: GameRecord }>(`/api/games/${encodeURIComponent(gameId)}/cards/reshuffle`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  advanceTurn: (gameId: string, body: { die1?: number; die2?: number; targetPosition?: number; note?: string; idempotencyKey: string }) =>
    request<{ game: GameRecord }>(`/api/games/${encodeURIComponent(gameId)}/turns/advance`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  correctPosition: (gameId: string, body: { playerId: string; toPosition: number; reason: string; idempotencyKey: string }) =>
    request<{ game: GameRecord }>(`/api/games/${encodeURIComponent(gameId)}/turns/position`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getDependencies: (gameId: string, txId: string) =>
    request<{ dependencies: TransactionRecord[] }>(`/api/games/${encodeURIComponent(gameId)}/transactions/${encodeURIComponent(txId)}/dependencies`),
  undoTransaction: (gameId: string, txId: string, body: { reason: string; idempotencyKey: string }) =>
    request<{ game: GameRecord; reconciliation: ReconciliationReport }>(
      `/api/games/${encodeURIComponent(gameId)}/transactions/${encodeURIComponent(txId)}/undo`,
      { method: 'POST', body: JSON.stringify(body) }
    ),
  redoTransaction: (gameId: string, txId: string, body: { reason: string; idempotencyKey: string }) =>
    request<{ game: GameRecord; reconciliation: ReconciliationReport }>(
      `/api/games/${encodeURIComponent(gameId)}/transactions/${encodeURIComponent(txId)}/redo`,
      { method: 'POST', body: JSON.stringify(body) }
    ),

  reconcile: (gameId: string) =>
    request<{ reconciliation: ReconciliationReport }>(`/api/games/${encodeURIComponent(gameId)}/reconcile`),
  exportGame: async (gameId: string) => {
    const headers: Record<string, string> = {
      'X-Requested-With': 'ThisIsBusinessBanker',
    };
    const res = await fetch(`/api/games/${encodeURIComponent(gameId)}/export`, {
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new ApiError(data?.error || `Export failed (${res.status})`, res.status, data?.code);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `this-is-business-${gameId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  },
  importGame: (payload: { game: GameRecord }) =>
    request<{ game: GameRecord }>('/api/games/import', { method: 'POST', body: JSON.stringify(payload) }),
};
