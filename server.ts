/**
 * THIS IS BUSINESS — Express 5 Full-Stack Server
 * Authoritative game & financial engine backed by Supabase PostgreSQL as primary DB,
 * double-entry ledger, CSPRNG stock/card engines, Realtime broadcast, optional Banker PIN,
 * idempotent API routes, and Vite middleware.
 */
import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import {
  getSupabaseEnvStatus,
  loadDb,
  normalizeGameRentRules,
  persistDb,
  withGameLock,
} from './server/store.ts';
import { getSupabaseDiagnostics, inspectSupabaseSchema } from './server/supabase.ts';
import {
  broadcastGameEvent,
  deleteGameFromSupabase,
  findGameIdByCode,
  getGameBankerPinInfo,
  getPublicRealtimeConfig,
  listGamesFromSupabase,
  loadGameFromSupabase,
  migrateLocalDbToSupabase,
  saveGameToSupabase,
  setGameBankerPin,
  verifyBankerPin,
} from './server/supabaseStore.ts';
import {
  GameError,
  addPlayerOp,
  adjustPlayerMoneyOp,
  advanceTurnOp,
  assignPropertyOp,
  buyPropertyOp,
  collectRentOp,
  confirmCardDrawOp,
  correctPositionOp,
  createGameRecord,
  deriveGameCode,
  drawCardOp,
  executeStockInvestmentOp,
  findTransactionDependencies,
  fundBankOp,
  generateGameCode,
  getGameSummary,
  reconcileGameLedger,
  redoTransactionOp,
  reshuffleDeckOp,
  sellPropertyToBankOp,
  startGameOp,
  transferMoneyOp,
  transferPropertyOp,
  undoTransactionOp,
  updateCardOp,
  updateRulesOp,
  upgradePropertyOp,
} from './server/engine.ts';
import { validateBoardCatalog } from './src/shared/catalog.ts';
import { parseMoneyToUnits } from './src/shared/money.ts';
import type { GameRecord, MigrationReport } from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

let supabasePrimary = false;
let lastMigrationReport: MigrationReport | undefined = undefined;

// Server-side HMAC key for signing HttpOnly role/PIN session cookies (never sent to client)
const COOKIE_SECRET = crypto
  .createHash('sha256')
  .update(
    process.env.BANKER_COOKIE_SECRET ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      crypto.randomBytes(32).toString('hex')
  )
  .digest();

interface AuthedRequest extends Request {
  banker?: { name: string; role: 'BANKER' | 'PLAYER'; authenticated: boolean };
}

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function signToken(payload: string): string {
  const sig = crypto.createHmac('sha256', COOKIE_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyToken(token: string | undefined, expectedPrefix: string): string | null {
  if (!token) return null;
  const lastDot = token.lastIndexOf('.');
  if (lastDot <= 0) return null;
  const payload = token.slice(0, lastDot);
  const sig = token.slice(lastDot + 1);
  if (!payload.startsWith(expectedPrefix)) return null;
  const expectedSig = crypto.createHmac('sha256', COOKIE_SECRET).update(payload).digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return payload;
}

function setSignedCookie(req: Request, res: Response, name: string, value: string | null) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  if (value === null) {
    res.clearCookie(name, {
      httpOnly: true,
      sameSite: isHttps ? 'none' : 'lax',
      secure: isHttps,
      path: '/',
    });
    return;
  }
  res.cookie(name, signToken(value), {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

async function resolveCallerRole(req: AuthedRequest, gameId?: string | null) {
  const cookies = parseCookies(req);
  const bankerPayload = verifyToken(cookies.tib_banker, 'BANKER:');
  const playerPayload = verifyToken(cookies.tib_role, 'PLAYER:');
  const pinInfo = await getGameBankerPinInfo(gameId);

  const scopedPlayerGameId =
    playerPayload && playerPayload.startsWith('PLAYER:') && playerPayload !== 'PLAYER:ANY'
      ? playerPayload.slice('PLAYER:'.length)
      : null;

  if (pinInfo.pinRequired) {
    const validForAll = bankerPayload === 'BANKER:GLOBAL';
    const validForGame = Boolean(gameId && bankerPayload === `BANKER:${gameId}`);
    const authenticated = validForAll || validForGame;
    return {
      pinRequired: true,
      authenticated,
      role: authenticated ? ('BANKER' as const) : ('PLAYER' as const),
      scopedGameId: authenticated ? null : scopedPlayerGameId,
    };
  }

  // No PIN configured: single-device banker works directly unless caller joined as a Player session
  const isPlayerSession = Boolean(playerPayload);
  return {
    pinRequired: false,
    authenticated: !isPlayerSession,
    role: isPlayerSession ? ('PLAYER' as const) : ('BANKER' as const),
    scopedGameId: isPlayerSession ? scopedPlayerGameId : null,
  };
}

function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  req.banker = { name: 'Banker', role: 'BANKER', authenticated: true };
  next();
}

async function assertSessionScope(req: AuthedRequest, targetGameId: string): Promise<void> {
  const access = await resolveCallerRole(req, targetGameId);
  if (access.scopedGameId && access.scopedGameId !== targetGameId) {
    throw new GameError(
      'This device session is scoped to a different game code.',
      403,
      'SESSION_ISOLATED'
    );
  }
}

async function requireBankerPrivilege(req: AuthedRequest, gameId?: string | null): Promise<void> {
  const access = await resolveCallerRole(req, gameId);
  if (access.scopedGameId && gameId && access.scopedGameId !== gameId) {
    throw new GameError('This device session is scoped to a different game code.', 403, 'SESSION_ISOLATED');
  }
  if (access.pinRequired && !access.authenticated) {
    throw new GameError('Banker PIN required for this action.', 403, 'BANKER_PIN_REQUIRED');
  }
  if (!access.pinRequired && access.role === 'PLAYER') {
    throw new GameError(
      'This device is in Player view. Switch to Banker mode in Settings to perform banker-only actions.',
      403,
      'PLAYER_VIEW_READONLY'
    );
  }
  req.banker = { name: 'Banker', role: access.role, authenticated: access.authenticated };
}

async function loadGameOrThrow(gameId: string): Promise<GameRecord> {
  if (supabasePrimary) {
    const g = await loadGameFromSupabase(gameId);
    if (!g) throw new GameError('Game not found.', 404, 'GAME_NOT_FOUND');
    return g;
  }
  const db = loadDb();
  const game = db.games[gameId];
  if (!game) throw new GameError('Game not found.', 404, 'GAME_NOT_FOUND');
  return game;
}

async function saveGameAndBroadcast(
  game: GameRecord,
  event: string,
  options: { isNew?: boolean; includeCards?: boolean; expectedVersion?: number } = {}
): Promise<GameRecord> {
  if (supabasePrimary) {
    const saved = await saveGameToSupabase(game, options);
    void broadcastGameEvent(event, {
      gameId: saved.id,
      gameCode: saved.gameCode,
      version: saved.version,
      updatedAt: saved.updatedAt,
      summary: getGameSummary(saved),
    });
    return saved;
  }
  const db = loadDb();
  game.lastSavedAt = new Date().toISOString();
  db.games[game.id] = game;
  persistDb(db);
  return game;
}

function asyncRoute(fn: (req: AuthedRequest, res: Response) => Promise<void> | void) {
  return async (req: AuthedRequest, res: Response) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof GameError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.issues[0]?.message || 'Validation failed', issues: err.issues });
        return;
      }
      console.error('Server error:', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Internal server error' });
    }
  };
}

function sanitizeIdempotencyKey(raw?: unknown): string {
  if (typeof raw === 'string' && raw.trim().length >= 6 && raw.trim().length <= 128) {
    return raw.trim();
  }
  return `idk_${crypto.randomBytes(10).toString('hex')}`;
}

async function runLockedMutation<T>(
  gameId: string,
  eventName: string,
  opts: { includeCards?: boolean; bankerOnly?: boolean },
  fn: (game: GameRecord) => T | Promise<T>,
  req: AuthedRequest
): Promise<{ result: T; game: GameRecord }> {
  await assertSessionScope(req, gameId);
  if (opts.bankerOnly) {
    await requireBankerPrivilege(req, gameId);
  }
  const rawExpected = req.headers['x-expected-version'];
  const clientExpectedVersion =
    typeof rawExpected === 'string' && /^\d+$/.test(rawExpected) ? Number(rawExpected) : undefined;
  const reqIdk =
    typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : undefined;

  return withGameLock(gameId, async () => {
    const g = await loadGameOrThrow(gameId);
    const prevVersion = g.version;
    const isIdempotentReplay = Boolean(reqIdk && g.idempotencyCache?.[reqIdk]);

    if (!isIdempotentReplay && clientExpectedVersion !== undefined && clientExpectedVersion !== prevVersion) {
      throw new GameError(
        'Game state changed on another device. Synced to the latest state — please retry your action.',
        409,
        'VERSION_CONFLICT'
      );
    }

    const result = await fn(g);
    if (isIdempotentReplay || g.version === prevVersion) {
      return { result, game: g };
    }

    const saved = await saveGameAndBroadcast(g, eventName, {
      expectedVersion: prevVersion,
      includeCards: opts.includeCards,
    });
    return { result, game: saved };
  });
}

async function startServer() {
  // Validate authoritative 48-space catalog on server boot
  const catCheck = validateBoardCatalog();
  if (!catCheck.valid) {
    throw new Error(`Authoritative board catalog invalid: ${catCheck.errors.join(', ')}`);
  }

  // Initialize Supabase PostgreSQL as primary database & auto-migrate existing data/db.json safely
  const diag = getSupabaseDiagnostics();
  if (diag.supabaseConfigured) {
    try {
      const schema = await inspectSupabaseSchema();
      if (schema.connected && !schema.hasLegacySchemaMismatch && schema.missingTables.length === 0) {
        supabasePrimary = true;
        lastMigrationReport = await migrateLocalDbToSupabase();
        console.log(
          `Supabase PostgreSQL connected (${diag.urlHost}). Primary DB active. Verified games: ${lastMigrationReport.verifiedGameIds.join(', ') || 'none'}`
        );
      } else {
        console.warn(
          `Supabase configured but schema incomplete. Missing tables: ${schema.missingTables.join(', ')}`
        );
      }
    } catch (err) {
      console.error('Supabase startup migration/check failed:', err);
    }
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  // Lightweight Origin/Host CSRF guard for browser requests on mutating API routes
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    const origin = req.headers.origin;
    if (origin) {
      try {
        const originHost = new URL(origin).host;
        const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '');
        if (reqHost && originHost !== reqHost) {
          res.status(403).json({ error: 'Cross-origin request blocked.', code: 'CSRF_ORIGIN_MISMATCH' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Invalid Origin header.', code: 'CSRF_ORIGIN_INVALID' });
        return;
      }
    }
    next();
  });

  // ── ACCESS, BANKER PIN & SUPABASE HEALTH STATUS ──────────────
  app.get(
    '/api/access/status',
    asyncRoute(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const envStatus = getSupabaseEnvStatus();
      const diagnostics = getSupabaseDiagnostics();
      const rt = getPublicRealtimeConfig();
      const gameId = typeof req.query.gameId === 'string' ? req.query.gameId : null;
      const roleInfo = await resolveCallerRole(req, gameId);
      res.json({
        ...envStatus,
        supabasePrimary,
        anonKeyFormat: diagnostics.anonKeyFormat,
        serviceKeyFormat: diagnostics.serviceKeyFormat,
        realtimeEnabled: rt.enabled && supabasePrimary,
        bankerPinRequired: roleInfo.pinRequired,
        bankerAuthenticated: roleInfo.authenticated,
        role: roleInfo.role,
        migrationStatus: lastMigrationReport,
      });
    })
  );

  app.get('/api/realtime/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getPublicRealtimeConfig());
  });

  app.get('/api/supabase/health', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const report = await inspectSupabaseSchema();
    res.json({
      ...report,
      supabasePrimary,
      migrationReport: lastMigrationReport,
    });
  });

  app.post(
    '/api/supabase/migrate',
    requireAuth,
    asyncRoute(async (_req, res) => {
      const schema = await inspectSupabaseSchema();
      if (!schema.connected || schema.missingTables.length > 0) {
        throw new GameError(
          `Supabase tables missing: ${schema.missingTables.join(', ')}`,
          503,
          'SCHEMA_INCOMPLETE'
        );
      }
      supabasePrimary = true;
      lastMigrationReport = await migrateLocalDbToSupabase();
      res.json({ report: lastMigrationReport, health: schema });
    })
  );

  app.post(
    '/api/access/pin/login',
    asyncRoute(async (req, res) => {
      const schema = z.object({
        pin: z.string().min(1).max(64),
        gameId: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const ok = await verifyBankerPin(body.pin, body.gameId);
      if (!ok) {
        throw new GameError('Incorrect Banker PIN.', 401, 'INVALID_PIN');
      }
      setSignedCookie(req, res, 'tib_banker', body.gameId ? `BANKER:${body.gameId}` : 'BANKER:GLOBAL');
      setSignedCookie(req, res, 'tib_role', null);
      res.json({ authenticated: true, role: 'BANKER' });
    })
  );

  app.post('/api/access/pin/logout', (req, res) => {
    setSignedCookie(req, res, 'tib_banker', null);
    setSignedCookie(req, res, 'tib_role', 'PLAYER:ANY');
    res.json({ authenticated: false, role: 'PLAYER' });
  });

  app.post(
    '/api/access/role',
    asyncRoute(async (req, res) => {
      const schema = z.object({
        role: z.enum(['BANKER', 'PLAYER']),
        gameId: z.string().optional(),
      });
      const body = schema.parse(req.body);
      if (body.role === 'PLAYER') {
        setSignedCookie(req, res, 'tib_banker', null);
        setSignedCookie(req, res, 'tib_role', body.gameId ? `PLAYER:${body.gameId}` : 'PLAYER:ANY');
        res.json({ role: 'PLAYER', authenticated: false });
        return;
      }
      const current = await resolveCallerRole(req, body.gameId ?? null);
      if (current.scopedGameId && (!body.gameId || current.scopedGameId !== body.gameId)) {
        throw new GameError('This device session is scoped to a different game.', 403, 'SESSION_ISOLATED');
      }
      const pinInfo = await getGameBankerPinInfo(body.gameId);
      if (pinInfo.pinRequired) {
        if (!current.authenticated) {
          throw new GameError('Enter Banker PIN to unlock Banker mode.', 403, 'BANKER_PIN_REQUIRED');
        }
      }
      setSignedCookie(req, res, 'tib_role', null);
      res.json({ role: 'BANKER', authenticated: true });
    })
  );

  app.post(
    '/api/games/:gameId/banker-pin',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      await requireBankerPrivilege(req, gameId);
      const schema = z.object({ pin: z.string().max(64).nullable() });
      const body = schema.parse(req.body);
      const cleanPin = body.pin?.trim() ? body.pin.trim() : null;
      const enabled = await setGameBankerPin(gameId, cleanPin);
      if (enabled) {
        setSignedCookie(req, res, 'tib_banker', `BANKER:${gameId}`);
        setSignedCookie(req, res, 'tib_role', null);
      } else {
        setSignedCookie(req, res, 'tib_banker', null);
      }
      res.json({ pinEnabled: enabled });
    })
  );

  // ── CATALOG HEALTH ────────────────────────────────────────────
  app.get('/api/catalog/validate', (_req, res) => {
    res.json(validateBoardCatalog());
  });

  // ── GAMES LIST, JOIN BY CODE, CREATE, READ & DELETE ──────────
  app.get(
    '/api/games',
    requireAuth,
    asyncRoute(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const caller = await resolveCallerRole(req, null);
      if (supabasePrimary) {
        let summaries = await listGamesFromSupabase();
        if (caller.scopedGameId) {
          summaries = summaries.filter((s) => s.id === caller.scopedGameId);
        }
        res.json({ games: summaries });
        return;
      }
      const db = loadDb();
      let summaries = Object.values(db.games)
        .map(getGameSummary)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      if (caller.scopedGameId) {
        summaries = summaries.filter((s) => s.id === caller.scopedGameId);
      }
      res.json({ games: summaries });
    })
  );

  app.post(
    '/api/games/join',
    asyncRoute(async (req, res) => {
      const schema = z.object({
        gameCode: z.string().min(4).max(12),
      });
      const body = schema.parse(req.body);
      const normalized = body.gameCode.trim().toUpperCase();

      let gameId: string | null = null;
      if (supabasePrimary) {
        gameId = await findGameIdByCode(normalized);
      } else {
        const db = loadDb();
        const found = Object.values(db.games).find(
          (g) => deriveGameCode(g.id, g.gameCode).toUpperCase() === normalized || g.id.toUpperCase() === normalized
        );
        gameId = found?.id ?? null;
      }

      if (!gameId) {
        throw new GameError(`No game found with session code "${normalized}". Check the code and try again.`, 404, 'GAME_CODE_NOT_FOUND');
      }

      const game = await loadGameOrThrow(gameId);
      const cookies = parseCookies(req);
      const bankerPayload = verifyToken(cookies.tib_banker, 'BANKER:');
      const bankerForThisGame =
        bankerPayload === 'BANKER:GLOBAL' || bankerPayload === `BANKER:${game.id}`;
      // Put joining devices into Player view unless already authenticated as Banker for this specific game
      if (!bankerForThisGame) {
        if (bankerPayload) {
          setSignedCookie(req, res, 'tib_banker', null);
        }
        setSignedCookie(req, res, 'tib_role', `PLAYER:${game.id}`);
      }
      const afterRole = await resolveCallerRole(req, game.id);
      res.json({
        game,
        reconciliation: reconcileGameLedger(game),
        role: afterRole.role,
      });
    })
  );

  app.post(
    '/api/games',
    requireAuth,
    asyncRoute(async (req, res) => {
      const schema = z.object({
        name: z.string().min(1).max(100),
        openingReserveM: z.number().min(0).max(10_000_000).optional(),
        minReserveWarningM: z.number().min(0).max(10_000_000).optional(),
        turnTrackingEnabled: z.boolean().optional(),
        players: z
          .array(
            z.object({
              name: z.string().min(1).max(60),
              startingBalanceM: z.number().min(0).max(1_000_000).optional(),
              color: z.string().max(20).optional(),
            })
          )
          .max(12)
          .optional(),
      });
      const body = schema.parse(req.body);
      const existingSummaries = supabasePrimary
        ? await listGamesFromSupabase()
        : Object.values(loadDb().games).map(getGameSummary);
      const usedCodes = new Set(existingSummaries.map((g) => g.gameCode));
      const game = createGameRecord({ ...body, actor: req.banker!.name });
      game.gameCode = generateGameCode(usedCodes);

      const saved = await saveGameAndBroadcast(game, 'game_created', { isNew: true, includeCards: true });
      // Creator acts as Banker by default
      setSignedCookie(req, res, 'tib_role', null);
      res.status(201).json({ game: saved });
    })
  );

  app.get(
    '/api/games/:gameId',
    requireAuth,
    asyncRoute(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const gameId = String(req.params.gameId);
      await assertSessionScope(req, gameId);
      const game = await loadGameOrThrow(gameId);
      res.json({ game, reconciliation: reconcileGameLedger(game) });
    })
  );

  app.delete(
    '/api/games/:gameId',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      await requireBankerPrivilege(req, gameId);
      const schema = z.object({ confirm: z.literal(true) });
      schema.parse(req.body);

      await withGameLock(gameId, async () => {
        const existing = await loadGameOrThrow(gameId);
        if (supabasePrimary) {
          await deleteGameFromSupabase(existing.id);
          void broadcastGameEvent('game_deleted', {
            gameId: existing.id,
            gameCode: existing.gameCode,
          });
        } else {
          const db = loadDb();
          delete db.games[existing.id];
          persistDb(db);
        }
      });

      res.json({ deleted: true, gameId });
    })
  );

  app.patch(
    '/api/games/:gameId/meta',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const schema = z.object({
        name: z.string().min(1).max(100).optional(),
        status: z.enum(['SETUP', 'ACTIVE', 'ARCHIVED', 'ENDED']).optional(),
      });
      const body = schema.parse(req.body);
      const { game } = await runLockedMutation(
        gameId,
        'meta_updated',
        { bankerOnly: true },
        (g) => {
          if (body.name) g.name = body.name.trim();
          if (body.status) {
            g.status = body.status;
            if (body.status === 'ENDED') g.endedAt = new Date().toISOString();
            else if (body.status === 'ACTIVE') g.endedAt = null;
          }
          g.updatedAt = new Date().toISOString();
          g.version += 1;
          g.auditLogs.unshift({
            id: `aud_${crypto.randomBytes(6).toString('hex')}`,
            gameId: g.id,
            actor: req.banker!.name,
            action: 'GAME_META_UPDATED',
            entityType: 'GAME',
            entityId: g.id,
            details: `Updated game meta: ${JSON.stringify(body)}`,
            createdAt: new Date().toISOString(),
          });
          return true;
        },
        req
      );
      res.json({ game });
    })
  );

  app.post(
    '/api/games/:gameId/start',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const idempotencyKey = sanitizeIdempotencyKey(req.body?.idempotencyKey);
      const { result, game } = await runLockedMutation(
        gameId,
        'game_started',
        { bankerOnly: true },
        (g) => startGameOp(g, { idempotencyKey, actor: req.banker!.name }),
        req
      );
      res.json({ ...result, game });
    })
  );

  // ── RULES & CHECKLIST ─────────────────────────────────────────
  app.post(
    '/api/games/:gameId/rules',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const rentRulesSchema = z
        .object({
          configured: z.boolean().optional(),
          ruleName: z.string().min(1).max(120).optional(),
          description: z.string().max(400).optional(),
          mode: z.enum(['UNCONFIGURED', 'PERCENT_OF_PRICE', 'FIXED_PER_PROPERTY']).optional(),
          baseRentPercent: z.number().finite().min(0).max(500).optional(),
          upgradeMultipliers: z.record(z.string(), z.number().finite().min(0).max(100)).optional(),
          propertyPercentOverrides: z.record(z.string(), z.number().finite().min(0).max(500)).optional(),
          propertyOverrides: z.record(z.string(), z.number().finite().min(0)).optional(),
          allowSelfRent: z.boolean().optional(),
          payOwnerDirectly: z.boolean().optional(),
        })
        .optional();
      const parsedRent = rentRulesSchema.safeParse(req.body?.rentRules);
      if (!parsedRent.success) {
        res.status(400).json({
          error: 'Invalid rent rule settings. Percentages must be between 0% and 500% and amounts cannot be negative.',
          details: parsedRent.error.flatten(),
        });
        return;
      }
      const normalizedRent = parsedRent.data
        ? {
            ...parsedRent.data,
            upgradeMultipliers: parsedRent.data.upgradeMultipliers
              ? Object.fromEntries(Object.entries(parsedRent.data.upgradeMultipliers).map(([k, v]) => [Number(k), v]))
              : undefined,
            propertyPercentOverrides: parsedRent.data.propertyPercentOverrides
              ? Object.fromEntries(
                  Object.entries(parsedRent.data.propertyPercentOverrides).map(([k, v]) => [Number(k), v])
                )
              : undefined,
            propertyOverrides: parsedRent.data.propertyOverrides
              ? Object.fromEntries(Object.entries(parsedRent.data.propertyOverrides).map(([k, v]) => [Number(k), v]))
              : undefined,
          }
        : undefined;

      const { result, game } = await runLockedMutation(
        gameId,
        'rules_updated',
        { bankerOnly: true },
        (g) =>
          updateRulesOp(g, {
            rentRules: normalizedRent,
            upgradeRules: req.body?.upgradeRules,
            bankRules: req.body?.bankRules,
            checklist: req.body?.checklist,
            turnTrackingEnabled: req.body?.turnTrackingEnabled,
            netWorthIncludesUpgrades: req.body?.netWorthIncludesUpgrades,
            note: String(req.body?.note || 'Rule configuration updated'),
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  // ── PLAYERS ───────────────────────────────────────────────────
  app.post(
    '/api/games/:gameId/players',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const schema = z.object({
        name: z.string().min(1).max(60),
        startingBalanceRaw: z.union([z.string(), z.number()]).default('300'),
        color: z.string().max(20).optional(),
        reason: z.string().max(240).optional(),
        idempotencyKey: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const parsed = parseMoneyToUnits(body.startingBalanceRaw, { allowZero: true, maxDecimals: 2 });
      if (!parsed.ok) throw new GameError(parsed.error);

      const { result, game } = await runLockedMutation(
        gameId,
        'player_added',
        {},
        (g) =>
          addPlayerOp(g, {
            name: body.name,
            startingBalanceUnits: parsed.units,
            color: body.color,
            reason: body.reason,
            idempotencyKey: sanitizeIdempotencyKey(body.idempotencyKey),
            actor: req.banker!.name,
          }),
        req
      );
      res.status(201).json({ ...result, game });
    })
  );

  app.patch(
    '/api/games/:gameId/players/:playerId',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const playerId = String(req.params.playerId);
      const schema = z.object({
        name: z.string().min(1).max(60).optional(),
        color: z.string().max(20).optional(),
        status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
      });
      const body = schema.parse(req.body);
      const { game } = await runLockedMutation(
        gameId,
        'player_updated',
        { bankerOnly: Boolean(body.status) },
        (g) => {
          const p = g.players.find((x) => x.id === playerId);
          if (!p) throw new GameError('Player not found', 404);
          if (body.name) {
            p.name = body.name.trim();
            const parts = p.name.split(/\s+/).filter(Boolean);
            p.avatarInitials =
              parts.length > 1 ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase() : p.name.slice(0, 2).toUpperCase();
          }
          if (body.color) p.color = body.color;
          if (body.status) p.status = body.status;
          p.updatedAt = new Date().toISOString();
          g.updatedAt = p.updatedAt;
          return true;
        },
        req
      );
      res.json({ game });
    })
  );

  // ── BANKING & MONEY ───────────────────────────────────────────
  app.post(
    '/api/games/:gameId/bank/fund',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const schema = z.object({
        amountRaw: z.union([z.string(), z.number()]),
        reason: z.string().min(2).max(240),
        idempotencyKey: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const parsed = parseMoneyToUnits(body.amountRaw, { allowZero: false, allowNegative: true, maxDecimals: 2 });
      if (!parsed.ok) throw new GameError(parsed.error);
      const { result, game } = await runLockedMutation(
        gameId,
        'bank_funded',
        { bankerOnly: true },
        (g) =>
          fundBankOp(g, {
            amountUnits: parsed.units,
            reason: body.reason,
            idempotencyKey: sanitizeIdempotencyKey(body.idempotencyKey),
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game, reconciliation: reconcileGameLedger(game) });
    })
  );

  app.post(
    '/api/games/:gameId/money/adjust',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const schema = z.object({
        playerId: z.string().min(1),
        direction: z.enum(['ADD', 'DEDUCT']),
        amountRaw: z.union([z.string(), z.number()]),
        reason: z.string().min(2).max(240),
        idempotencyKey: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const parsed = parseMoneyToUnits(body.amountRaw, { allowZero: false, maxDecimals: 2 });
      if (!parsed.ok) throw new GameError(parsed.error);
      const { result, game } = await runLockedMutation(
        gameId,
        'money_adjusted',
        { bankerOnly: true },
        (g) =>
          adjustPlayerMoneyOp(g, {
            playerId: body.playerId,
            direction: body.direction,
            amountUnits: parsed.units,
            reason: body.reason,
            idempotencyKey: sanitizeIdempotencyKey(body.idempotencyKey),
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  app.post(
    '/api/games/:gameId/money/transfer',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const schema = z.object({
        fromPlayerId: z.string().min(1),
        toPlayerId: z.string().min(1),
        amountRaw: z.union([z.string(), z.number()]),
        reason: z.string().max(240).default('Player transfer'),
        idempotencyKey: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const parsed = parseMoneyToUnits(body.amountRaw, { allowZero: false, maxDecimals: 2 });
      if (!parsed.ok) throw new GameError(parsed.error);
      const { result, game } = await runLockedMutation(
        gameId,
        'money_transferred',
        {},
        (g) =>
          transferMoneyOp(g, {
            fromPlayerId: body.fromPlayerId,
            toPlayerId: body.toPlayerId,
            amountUnits: parsed.units,
            reason: body.reason,
            idempotencyKey: sanitizeIdempotencyKey(body.idempotencyKey),
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  // ── PROPERTIES, RENT & UPGRADES ───────────────────────────────
  app.post(
    '/api/games/:gameId/properties/:space/buy',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const spaceNumber = Number(req.params.space);
      const schema = z.object({
        playerId: z.string().min(1),
        reason: z.string().max(240).optional(),
        idempotencyKey: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const { result, game } = await runLockedMutation(
        gameId,
        'property_bought',
        {},
        (g) =>
          buyPropertyOp(g, {
            playerId: body.playerId,
            spaceNumber,
            reason: body.reason,
            idempotencyKey: sanitizeIdempotencyKey(body.idempotencyKey),
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  app.post(
    '/api/games/:gameId/properties/:space/assign',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const spaceNumber = Number(req.params.space);
      const schema = z.object({
        playerId: z.string().min(1),
        chargeRaw: z.union([z.string(), z.number()]).default('0'),
        reason: z.string().min(2).max(240),
        idempotencyKey: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const parsed = parseMoneyToUnits(body.chargeRaw, { allowZero: true, maxDecimals: 2 });
      if (!parsed.ok) throw new GameError(parsed.error);
      const { result, game } = await runLockedMutation(
        gameId,
        'property_assigned',
        { bankerOnly: true },
        (g) =>
          assignPropertyOp(g, {
            playerId: body.playerId,
            spaceNumber,
            chargeUnits: parsed.units,
            reason: body.reason,
            idempotencyKey: sanitizeIdempotencyKey(body.idempotencyKey),
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  app.post(
    '/api/games/:gameId/properties/:space/transfer',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const spaceNumber = Number(req.params.space);
      const schema = z.object({
        toPlayerId: z.string().min(1),
        salePriceRaw: z.union([z.string(), z.number()]).default('0'),
        reason: z.string().max(240).default('Property transfer'),
        idempotencyKey: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const parsed = parseMoneyToUnits(body.salePriceRaw, { allowZero: true, maxDecimals: 2 });
      if (!parsed.ok) throw new GameError(parsed.error);
      const { result, game } = await runLockedMutation(
        gameId,
        'property_transferred',
        {},
        (g) =>
          transferPropertyOp(g, {
            spaceNumber,
            toPlayerId: body.toPlayerId,
            salePriceUnits: parsed.units,
            reason: body.reason,
            idempotencyKey: sanitizeIdempotencyKey(body.idempotencyKey),
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  app.post(
    '/api/games/:gameId/properties/:space/sell-bank',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const spaceNumber = Number(req.params.space);
      const { result, game } = await runLockedMutation(
        gameId,
        'property_sold_bank',
        { bankerOnly: true },
        (g) =>
          sellPropertyToBankOp(g, {
            spaceNumber,
            reason: String(req.body?.reason || 'Sold back to bank'),
            idempotencyKey: sanitizeIdempotencyKey(req.body?.idempotencyKey),
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  app.post(
    '/api/games/:gameId/properties/:space/rent',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const spaceNumber = Number(req.params.space);
      const schema = z.object({
        payerPlayerId: z.string().min(1),
        reason: z.string().max(240).optional(),
        idempotencyKey: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const { result, game } = await runLockedMutation(
        gameId,
        'rent_collected',
        {},
        (g) =>
          collectRentOp(g, {
            payerPlayerId: body.payerPlayerId,
            spaceNumber,
            reason: body.reason,
            idempotencyKey: sanitizeIdempotencyKey(body.idempotencyKey),
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  app.post(
    '/api/games/:gameId/properties/:space/upgrade',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const spaceNumber = Number(req.params.space);
      const { result, game } = await runLockedMutation(
        gameId,
        'property_upgraded',
        {},
        (g) =>
          upgradePropertyOp(g, {
            spaceNumber,
            reason: String(req.body?.reason || ''),
            idempotencyKey: sanitizeIdempotencyKey(req.body?.idempotencyKey),
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  // ── STOCK MARKET SIMULATOR (FIXED 60/40 CSPRNG) ───────────────
  app.post(
    '/api/games/:gameId/stock/invest',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const schema = z.object({
        playerId: z.string().min(1),
        amountRaw: z.union([z.string(), z.number()]),
        die1: z.number().int().min(1).max(6),
        die2: z.number().int().min(1).max(6),
        boardSpace: z.number().int().min(1).max(48).nullable().optional(),
        idempotencyKey: z.string().min(6).max(128),
      });
      const body = schema.parse(req.body);
      const { result, game } = await runLockedMutation(
        gameId,
        'stock_invested',
        {},
        (g) =>
          executeStockInvestmentOp(g, {
            playerId: body.playerId,
            amountRaw: body.amountRaw,
            die1: body.die1,
            die2: body.die2,
            boardSpace: body.boardSpace ?? 24,
            idempotencyKey: body.idempotencyKey,
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  // ── BUSINESS EVENTS & TAX/PENALTY DECKS ───────────────────────
  app.post(
    '/api/games/:gameId/cards/draw',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const schema = z.object({
        deckType: z.enum(['BUSINESS_EVENT', 'TAX']),
        playerId: z.string().min(1),
        boardSpace: z.number().int().min(1).max(48),
        idempotencyKey: z.string().min(6).max(128),
      });
      const body = schema.parse(req.body);
      const { result, game } = await runLockedMutation(
        gameId,
        'card_drawn',
        {},
        (g) =>
          drawCardOp(g, {
            deckType: body.deckType,
            playerId: body.playerId,
            boardSpace: body.boardSpace,
            idempotencyKey: body.idempotencyKey,
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  app.post(
    '/api/games/:gameId/cards/confirm',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const schema = z.object({
        pendingDrawId: z.string().min(1),
        overrideAmountRaw: z.union([z.string(), z.number()]).optional(),
        insufficientFundsAction: z.string().max(120).optional(),
        idempotencyKey: z.string().min(6).max(128),
      });
      const body = schema.parse(req.body);
      let overrideUnits: number | undefined = undefined;
      if (body.overrideAmountRaw !== undefined && String(body.overrideAmountRaw).trim() !== '') {
        const p = parseMoneyToUnits(body.overrideAmountRaw, { allowZero: true, maxDecimals: 2 });
        if (!p.ok) throw new GameError(p.error);
        overrideUnits = p.units;
      }
      const { result, game } = await runLockedMutation(
        gameId,
        'card_confirmed',
        { bankerOnly: true },
        (g) =>
          confirmCardDrawOp(g, {
            pendingDrawId: body.pendingDrawId,
            overrideAmountUnits: overrideUnits,
            insufficientFundsAction: body.insufficientFundsAction,
            idempotencyKey: body.idempotencyKey,
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  app.post(
    '/api/games/:gameId/cards/edit',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const schema = z.object({
        deckType: z.enum(['BUSINESS_EVENT', 'TAX']),
        cardId: z.string().min(1),
        patch: z.object({
          title: z.string().min(1).max(120).optional(),
          description: z.string().max(300).optional(),
          mode: z.enum(['FIXED', 'RANDOM_RANGE']).optional(),
          fixedAmountM: z.number().min(0).max(10_000).optional(),
          minAmountM: z.number().min(0).max(10_000).optional(),
          maxAmountM: z.number().min(0).max(10_000).optional(),
          enabled: z.boolean().optional(),
        }),
      });
      const body = schema.parse(req.body);
      const { result, game } = await runLockedMutation(
        gameId,
        'card_edited',
        { includeCards: true, bankerOnly: true },
        (g) =>
          updateCardOp(g, {
            deckType: body.deckType,
            cardId: body.cardId,
            patch: body.patch,
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  app.post(
    '/api/games/:gameId/cards/reshuffle',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const schema = z.object({
        deckType: z.enum(['BUSINESS_EVENT', 'TAX']),
        reason: z.string().max(240).optional(),
      });
      const body = schema.parse(req.body);
      const { result, game } = await runLockedMutation(
        gameId,
        'deck_reshuffled',
        { bankerOnly: true },
        (g) => reshuffleDeckOp(g, { deckType: body.deckType, actor: req.banker!.name, reason: body.reason }),
        req
      );
      res.json({ ...result, game });
    })
  );

  // ── TURNS & POSITION ──────────────────────────────────────────
  app.post(
    '/api/games/:gameId/turns/advance',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const schema = z.object({
        die1: z.number().int().min(1).max(6).optional(),
        die2: z.number().int().min(1).max(6).optional(),
        targetPosition: z.number().int().min(1).max(48).optional(),
        note: z.string().max(200).optional(),
        idempotencyKey: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const { result, game } = await runLockedMutation(
        gameId,
        'turn_advanced',
        {},
        (g) =>
          advanceTurnOp(g, {
            ...body,
            idempotencyKey: sanitizeIdempotencyKey(body.idempotencyKey),
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  app.post(
    '/api/games/:gameId/turns/position',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const schema = z.object({
        playerId: z.string().min(1),
        toPosition: z.number().int().min(1).max(48),
        reason: z.string().min(2).max(240),
        idempotencyKey: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const { result, game } = await runLockedMutation(
        gameId,
        'position_corrected',
        { bankerOnly: true },
        (g) =>
          correctPositionOp(g, {
            ...body,
            idempotencyKey: sanitizeIdempotencyKey(body.idempotencyKey),
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game });
    })
  );

  // ── UNDO / REDO & RECONCILIATION ──────────────────────────────
  app.get(
    '/api/games/:gameId/transactions/:txId/dependencies',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      await assertSessionScope(req, gameId);
      const g = await loadGameOrThrow(gameId);
      const deps = findTransactionDependencies(g, String(req.params.txId));
      res.json({ dependencies: deps });
    })
  );

  app.post(
    '/api/games/:gameId/transactions/:txId/undo',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const txId = String(req.params.txId);
      const schema = z.object({
        reason: z.string().min(2).max(300),
        idempotencyKey: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const { result, game } = await runLockedMutation(
        gameId,
        'transaction_undone',
        { bankerOnly: true },
        (g) =>
          undoTransactionOp(g, {
            txId,
            reason: body.reason,
            idempotencyKey: sanitizeIdempotencyKey(body.idempotencyKey),
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game, reconciliation: reconcileGameLedger(game) });
    })
  );

  app.post(
    '/api/games/:gameId/transactions/:txId/redo',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      const txId = String(req.params.txId);
      const schema = z.object({
        reason: z.string().max(300).default('Banker redo'),
        idempotencyKey: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const { result, game } = await runLockedMutation(
        gameId,
        'transaction_redone',
        { bankerOnly: true },
        (g) =>
          redoTransactionOp(g, {
            txId,
            reason: body.reason,
            idempotencyKey: sanitizeIdempotencyKey(body.idempotencyKey),
            actor: req.banker!.name,
          }),
        req
      );
      res.json({ ...result, game, reconciliation: reconcileGameLedger(game) });
    })
  );

  app.get(
    '/api/games/:gameId/reconcile',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      await assertSessionScope(req, gameId);
      const g = await loadGameOrThrow(gameId);
      res.json({ reconciliation: reconcileGameLedger(g) });
    })
  );

  // ── BACKUP EXPORT / IMPORT ────────────────────────────────────
  app.get(
    '/api/games/:gameId/export',
    requireAuth,
    asyncRoute(async (req, res) => {
      const gameId = String(req.params.gameId);
      await assertSessionScope(req, gameId);
      const g = await loadGameOrThrow(gameId);
      res.setHeader('Content-Disposition', `attachment; filename="this-is-business-${g.id}.json"`);
      res.json({ exportedAt: new Date().toISOString(), format: 'this-is-business-v1', game: g });
    })
  );

  app.post(
    '/api/games/import',
    requireAuth,
    asyncRoute(async (req, res) => {
      const payload = req.body as { game?: GameRecord };
      if (!payload?.game?.id || !payload?.game?.name || !Array.isArray(payload.game.properties)) {
        throw new GameError('Invalid backup JSON file.');
      }
      const imported = structuredClone(payload.game);
      normalizeGameRentRules(imported);

      const existing = supabasePrimary
        ? await loadGameFromSupabase(imported.id).catch(() => null)
        : loadDb().games[imported.id];
      if (existing) {
        imported.id = `game_${crypto.randomBytes(6).toString('hex')}`;
        imported.name = `${imported.name} (Restored)`;
        imported.gameCode = generateGameCode();
      } else {
        imported.gameCode = deriveGameCode(imported.id, imported.gameCode);
      }
      imported.updatedAt = new Date().toISOString();

      const saved = await saveGameAndBroadcast(imported, 'game_imported', { isNew: true, includeCards: true });
      res.status(201).json({ game: saved });
    })
  );

  // ── VITE / STATIC FRONTEND ────────────────────────────────────
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((req, res) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'API route not found' });
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`THIS IS BUSINESS server listening on http://localhost:${PORT}`);
    console.log(`Board catalog verified: ${JSON.stringify(catCheck.counts)}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
