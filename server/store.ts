/**
 * Atomic file-backed persistent store helpers.
 * Runs exclusively on the server. Preserves all existing game records, players, and history.
 */
import fs from 'fs';
import path from 'path';
import type { GameRecord } from '../src/shared/types.ts';
import { DEFAULT_RENT_PERCENT, MAX_RENT_PERCENT } from '../src/shared/rules.ts';

export function normalizeGameRentRules(game: GameRecord): boolean {
  let changed = false;
  if (!game.rentRules) return false;
  if (!game.rentRules.propertyPercentOverrides || typeof game.rentRules.propertyPercentOverrides !== 'object') {
    game.rentRules.propertyPercentOverrides = {};
    changed = true;
  }
  if (!game.rentRules.propertyOverrides || typeof game.rentRules.propertyOverrides !== 'object') {
    game.rentRules.propertyOverrides = {};
    changed = true;
  }
  if (
    typeof game.rentRules.baseRentPercent !== 'number' ||
    !Number.isFinite(game.rentRules.baseRentPercent) ||
    game.rentRules.baseRentPercent < 0 ||
    game.rentRules.baseRentPercent > MAX_RENT_PERCENT
  ) {
    game.rentRules.baseRentPercent = DEFAULT_RENT_PERCENT;
    changed = true;
  }
  if (!game.rentRules.configured || game.rentRules.mode === 'UNCONFIGURED') {
    game.rentRules.configured = true;
    game.rentRules.mode = 'PERCENT_OF_PRICE';
    if (game.rentRules.ruleName.includes('Unconfigured')) {
      game.rentRules.ruleName = 'Default 10% Rent Schedule';
    }
    if (game.rentRules.description.includes('not prescribed') || game.rentRules.description.includes('deliberately custom')) {
      game.rentRules.description =
        'Default 10% rent of original purchase price is active automatically. Banker can set a global % or per-property overrides anytime.';
    }
    changed = true;
  }
  if (game.checklist && !game.checklist.rentRulesConfirmed) {
    game.checklist.rentRulesConfirmed = true;
    changed = true;
  }
  return changed;
}

export interface DatabaseState {
  banker?: unknown; // Legacy field preserved if present in existing db.json
  games: Record<string, GameRecord>;
  schemaVersion: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const DEFAULT_DB: DatabaseState = {
  games: {},
  schemaVersion: 1,
};

let memoryDb: DatabaseState | null = null;
const gameLocks = new Map<string, Promise<unknown>>();

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadDb(): DatabaseState {
  if (memoryDb) return memoryDb;
  ensureDataDir();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseState;
      memoryDb = {
        ...parsed,
        games: parsed.games ?? {},
        schemaVersion: parsed.schemaVersion ?? 1,
      };
      let migrated = false;
      for (const game of Object.values(memoryDb.games)) {
        if (normalizeGameRentRules(game)) migrated = true;
      }
      if (migrated) {
        persistDb(memoryDb);
      }
      return memoryDb;
    } catch (err) {
      console.error('Failed to read db.json, backing up and starting fresh:', err);
      const backup = path.join(DATA_DIR, `db.corrupt.${Date.now()}.json`);
      fs.copyFileSync(DB_FILE, backup);
    }
  }
  memoryDb = structuredClone(DEFAULT_DB);
  persistDb(memoryDb);
  return memoryDb;
}

export function persistDb(db: DatabaseState = loadDb()): void {
  ensureDataDir();
  const tmpFile = path.join(DATA_DIR, `.db.tmp.${process.pid}.${Date.now()}.json`);
  fs.writeFileSync(tmpFile, JSON.stringify(db), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

/**
 * Per-game mutex so concurrent financial actions are serialized atomically.
 */
export async function withGameLock<T>(gameId: string, fn: () => T | Promise<T>): Promise<T> {
  const prev = gameLocks.get(gameId) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  gameLocks.set(gameId, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (gameLocks.get(gameId) === next) {
      gameLocks.delete(gameId);
    }
  }
}

export function getSupabaseEnvStatus() {
  const url = Boolean(process.env.SUPABASE_URL?.trim());
  const anon = Boolean(process.env.SUPABASE_ANON_KEY?.trim());
  const service = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  return {
    supabaseConfigured: url && (anon || service),
    supabaseUrlSet: url,
    supabaseAnonSet: anon,
    supabaseServiceSet: service,
  };
}
