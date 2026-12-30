/**
 * Primary Supabase PostgreSQL storage engine, migration & verification runner,
 * Realtime server broadcaster, and optional per-game Banker PIN store.
 *
 * Uses service_role / sb_secret_ ONLY on the server.
 * Monetary values convert cleanly between 10,000-unit integer math and NUMERIC(18,4) M USD.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin, getSupabaseCredentials } from './supabase.ts';
import {
  GameError,
  computeGameStandings,
  deriveGameCode,
  reconcileGameLedger,
} from './engine.ts';
import { normalizeGameRentRules } from './store.ts';
import { AUTHORITATIVE_BOARD_SPACES } from '../src/shared/catalog.ts';
import type {
  AuditLogEntry,
  CardDrawRecord,
  CardTemplate,
  DeckState,
  GameRecord,
  GameSummary,
  LedgerEntry,
  MigrationGameCheck,
  MigrationReport,
  PendingCardDraw,
  Player,
  PropertyState,
  RuleVersionRecord,
  StockInvestmentRecord,
  TransactionRecord,
  TurnHistoryEntry,
} from '../src/shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const BACKUP_FILE = path.join(DATA_DIR, 'db.backup.pre-supabase.json');

export function unitsToM(units: number): number {
  return Number((units / 10_000).toFixed(4));
}

export function mToUnits(m: number | string | null | undefined): number {
  if (m === null || m === undefined) return 0;
  const n = typeof m === 'string' ? Number(m) : m;
  return Number.isFinite(n) ? Math.round(n * 10_000) : 0;
}

function requireAdmin(): SupabaseClient {
  const client = getSupabaseAdmin();
  if (!client) {
    throw new GameError(
      'Supabase PostgreSQL is not configured. Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
      503,
      'SUPABASE_NOT_CONFIGURED'
    );
  }
  return client;
}

async function retryAsync<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (err instanceof GameError && err.status >= 400 && err.status < 500) {
        throw err;
      }
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 120 * (i + 1)));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

function throwIfPgError(context: string, error: { message: string; code?: string } | null) {
  if (error) {
    throw new GameError(`Database error (${context}): ${error.message}`, 502, error.code || 'SUPABASE_ERROR');
  }
}

let boardCatalogChecked = false;

async function ensureBoardCatalogSeeded(client: SupabaseClient): Promise<void> {
  if (boardCatalogChecked) return;
  const { count, error } = await client.from('board_spaces').select('*', { count: 'exact', head: true });
  throwIfPgError('check board_spaces', error);
  if ((count ?? 0) >= 48) {
    boardCatalogChecked = true;
    return;
  }

  const rows = AUTHORITATIVE_BOARD_SPACES.map((s) => ({
    space_number: s.spaceNumber,
    space_type: s.type,
    display_name: s.name,
    region: s.region ?? null,
    country: s.country ?? null,
    flag_code: s.flagCode ?? null,
    purchase_price_m: s.purchasePriceUnits !== undefined ? unitsToM(s.purchasePriceUnits) : null,
    note: s.note ?? null,
  }));
  const { error: upErr } = await client.from('board_spaces').upsert(rows, { onConflict: 'space_number' });
  throwIfPgError('seed board_spaces', upErr);
  boardCatalogChecked = true;
}

/**
 * Persists an entire GameRecord snapshot to PostgreSQL safely & idempotently.
 * Performs optimistic concurrency check via lock_and_bump_game_version when expectedVersion is provided.
 */
export async function saveGameToSupabase(
  game: GameRecord,
  options: { isNew?: boolean; includeCards?: boolean; expectedVersion?: number } = {}
): Promise<GameRecord> {
  const client = requireAdmin();
  normalizeGameRentRules(game);
  const gameCode = deriveGameCode(game.id, game.gameCode);
  game.gameCode = gameCode;

  return retryAsync(async () => {
    await ensureBoardCatalogSeeded(client);

    const ts = new Date().toISOString();
    const { standings, winner } = computeGameStandings(game);

    // Determine authoritative version
    let targetVersion = game.version || 1;
    if (!options.isNew && options.expectedVersion !== undefined) {
      const { data: bumped, error: rpcErr } = await client.rpc('lock_and_bump_game_version', {
        p_game_id: game.id,
        p_expected_version: options.expectedVersion,
      });
      if (rpcErr) {
        if (/VERSION_CONFLICT/i.test(rpcErr.message)) {
          throw new GameError(
            'This game was updated on another device. Refreshing latest cloud state.',
            409,
            'VERSION_CONFLICT'
          );
        }
        if (/GAME_NOT_FOUND/i.test(rpcErr.message)) {
          // Fall through to full upsert if somehow missing
        } else {
          throw new GameError(`Version lock failed: ${rpcErr.message}`, 502, 'LOCK_ERROR');
        }
      } else if (typeof bumped === 'number') {
        targetVersion = bumped;
      }
    }

    game.version = targetVersion;
    game.lastSavedAt = ts;
    game.updatedAt = ts;

    // 1. Master game row
    const { error: gameErr } = await client.from('games').upsert(
      {
        id: game.id,
        game_code: gameCode,
        name: game.name,
        status: game.status,
        turn_tracking_enabled: game.turnTrackingEnabled,
        current_round: game.currentRound,
        current_turn_player_index: game.currentTurnPlayerIndex,
        rule_version: game.ruleVersion,
        net_worth_includes_upgrades: game.netWorthIncludesUpgrades,
        checklist: game.checklist,
        version: targetVersion,
        winner_player_id: winner?.playerId ?? null,
        last_saved_at: ts,
        started_at: game.startedAt,
        ended_at: game.endedAt,
        created_at: game.createdAt,
        updated_at: ts,
      },
      { onConflict: 'id' }
    );
    throwIfPgError('games', gameErr);

    // 2. Banker settings, bank account, rent rules (in parallel)
    const [bsRes, baRes, rrRes] = await Promise.all([
      client.from('banker_settings').upsert(
        {
          game_id: game.id,
          bank_rules: game.bankRules,
          upgrade_rules: game.upgradeRules,
          updated_at: ts,
        },
        { onConflict: 'game_id' }
      ),
      client.from('bank_accounts').upsert(
        {
          game_id: game.id,
          opening_reserve_m: unitsToM(game.bankOpeningReserveUnits),
          current_balance_m: unitsToM(game.bankBalanceUnits),
          min_reserve_warning_m: unitsToM(game.bankRules.minReserveWarningUnits),
          allow_negative_bank: Boolean(game.bankRules.allowNegativeBank),
          updated_at: ts,
        },
        { onConflict: 'game_id' }
      ),
      client.from('rent_rules').upsert(
        {
          game_id: game.id,
          configured: true,
          rule_name: game.rentRules.ruleName,
          description: game.rentRules.description,
          mode: game.rentRules.mode === 'FIXED_PER_PROPERTY' ? 'FIXED_PER_PROPERTY' : 'PERCENT_OF_PRICE',
          base_rent_percent: game.rentRules.baseRentPercent,
          upgrade_multipliers: game.rentRules.upgradeMultipliers,
          property_percent_overrides: game.rentRules.propertyPercentOverrides ?? {},
          property_overrides: game.rentRules.propertyOverrides ?? {},
          allow_self_rent: Boolean(game.rentRules.allowSelfRent),
          pay_owner_directly: Boolean(game.rentRules.payOwnerDirectly),
          version: game.rentRules.version,
          updated_at: ts,
        },
        { onConflict: 'game_id' }
      ),
    ]);
    throwIfPgError('banker_settings', bsRes.error);
    throwIfPgError('bank_accounts', baRes.error);
    throwIfPgError('rent_rules', rrRes.error);

    // 3. Players MUST be saved before properties, transactions, stock, draws, turns
    if (game.players.length > 0) {
      const playerRows = game.players.map((p) => ({
        id: p.id,
        game_id: game.id,
        player_number: p.playerNumber,
        name: p.name,
        color: p.color,
        avatar_initials: p.avatarInitials,
        starting_balance_m: unitsToM(p.startingBalanceUnits),
        cash_balance_m: unitsToM(p.cashUnits),
        position: Math.max(1, Math.min(48, p.position || 1)),
        status: p.status,
        created_at: p.createdAt,
        updated_at: p.updatedAt,
      }));
      const { error: plErr } = await client.from('game_players').upsert(playerRows, { onConflict: 'id' });
      throwIfPgError('game_players', plErr);
    }

    // 4. Rule versions & Property states
    const propRows = game.properties.map((p) => ({
      game_id: game.id,
      space_number: p.spaceNumber,
      company_name: p.companyName,
      region: p.region,
      country: p.country,
      flag_code: p.flagCode,
      purchase_price_m: unitsToM(p.purchasePriceUnits),
      owner_player_id: p.ownerPlayerId,
      upgrade_level: p.upgradeLevel,
      custom_base_rent_m: p.customBaseRentUnits !== null ? unitsToM(p.customBaseRentUnits) : null,
      custom_upgrade_cost_m: p.customUpgradeCostUnits !== null ? unitsToM(p.customUpgradeCostUnits) : null,
      purchase_timestamp: p.purchaseTimestamp,
      updated_at: ts,
    }));

    const rvRows = game.ruleHistory.map((rv) => ({
      id: `${game.id}_rv_${rv.version}`,
      game_id: game.id,
      version: rv.version,
      rent_rules: rv.rentRules,
      upgrade_rules: rv.upgradeRules,
      bank_rules: rv.bankRules,
      note: rv.note,
      changed_by: rv.changedBy,
      created_at: rv.changedAt,
    }));

    const [propRes, rvRes] = await Promise.all([
      propRows.length > 0
        ? client.from('property_states').upsert(propRows, { onConflict: 'game_id,space_number' })
        : Promise.resolve({ error: null }),
      rvRows.length > 0
        ? client.from('rule_versions').upsert(rvRows, { onConflict: 'game_id,version' })
        : Promise.resolve({ error: null }),
    ]);
    throwIfPgError('property_states', propRes.error);
    throwIfPgError('rule_versions', rvRes.error);

    // 5. Property ownership & upgrade history
    const ownRows = game.properties.flatMap((prop) =>
      prop.ownershipHistory.map((h, idx) => ({
        id: `${game.id}_own_${prop.spaceNumber}_${idx}_${h.txId}`,
        game_id: game.id,
        space_number: prop.spaceNumber,
        tx_id: h.txId,
        action: h.action,
        from_player_id: h.fromPlayerId,
        to_player_id: h.toPlayerId,
        amount_m: unitsToM(h.amountUnits),
        reason: h.reason ?? null,
        created_at: h.timestamp,
      }))
    );
    const upgRows = game.properties.flatMap((prop) =>
      prop.upgradeHistory.map((h, idx) => ({
        id: `${game.id}_upg_${prop.spaceNumber}_${idx}_${h.txId}`,
        game_id: game.id,
        space_number: prop.spaceNumber,
        tx_id: h.txId,
        from_level: h.fromLevel,
        to_level: h.toLevel,
        cost_m: unitsToM(h.costUnits),
        reversed: Boolean(h.reversed),
        created_at: h.timestamp,
      }))
    );

    const [ownRes, upgRes] = await Promise.all([
      ownRows.length > 0
        ? client.from('property_ownership_history').upsert(ownRows, { onConflict: 'id' })
        : Promise.resolve({ error: null }),
      upgRows.length > 0
        ? client.from('property_upgrade_history').upsert(upgRows, { onConflict: 'id' })
        : Promise.resolve({ error: null }),
    ]);
    throwIfPgError('property_ownership_history', ownRes.error);
    throwIfPgError('property_upgrade_history', upgRes.error);

    // 6. Transactions MUST precede ledger_entries, rent_payments, stock_investments, card_draw_history
    if (game.transactions.length > 0) {
      const txRows = game.transactions.map((t) => ({
        id: t.id,
        game_id: game.id,
        seq: t.seq,
        tx_type: t.type,
        status: t.status,
        summary: t.summary,
        reason: t.reason,
        board_space: t.boardSpace,
        round_number: t.roundNumber,
        affected_player_ids: t.affectedPlayerIds,
        affected_property_spaces: t.affectedPropertySpaces,
        amount_m: unitsToM(t.amountUnits),
        rule_version: t.ruleVersion,
        idempotency_key: t.idempotencyKey,
        reversal_of_tx_id: t.reversalOfTxId ?? null,
        reversed_by_tx_id: t.reversedByTxId ?? null,
        redo_of_tx_id: t.redoOfTxId ?? null,
        redone_by_tx_id: t.redoneByTxId ?? null,
        performed_by: t.performedBy,
        meta: t.meta ?? {},
        created_at: t.createdAt,
      }));
      const { error: txErr } = await client.from('transactions').upsert(txRows, { onConflict: 'id' });
      throwIfPgError('transactions', txErr);
    }

    // 7. Double-entry ledger, rent payments, stock investments
    const ledgerRows = game.ledgerEntries.map((e) => ({
      id: e.id,
      game_id: game.id,
      transaction_id: e.transactionId,
      account_type: e.accountType,
      account_id: e.accountId,
      account_name: e.accountName,
      entry_type: e.entryType,
      amount_m: unitsToM(e.amountUnits),
      signed_delta_m: unitsToM(e.signedDeltaUnits),
      balance_before_m: unitsToM(e.balanceBeforeUnits),
      balance_after_m: unitsToM(e.balanceAfterUnits),
      memo: e.memo,
      created_at: e.createdAt,
    }));

    const rentRows = game.transactions
      .filter((t) => t.type === 'RENT_COLLECT' && t.meta && typeof t.meta.payerPlayerId === 'string')
      .map((t) => {
        const m = t.meta as Record<string, unknown>;
        return {
          id: `rnt_${t.id}`,
          game_id: game.id,
          transaction_id: t.id,
          space_number: Number(m.spaceNumber ?? t.boardSpace ?? 2),
          payer_player_id: String(m.payerPlayerId),
          owner_player_id: String(m.ownerPlayerId),
          paid_to_bank: Boolean(m.paidToBank),
          purchase_price_m: unitsToM(Number(m.purchasePriceUnits ?? 0)),
          base_rent_m: unitsToM(Number(m.baseRentUnits ?? t.amountUnits)),
          rent_percent: Number(m.rentPercent ?? 10),
          rent_source: String(m.rentSource ?? 'DEFAULT_10'),
          upgrade_level: Number(m.upgradeLevel ?? 0),
          multiplier: Number(m.multiplier ?? 1),
          amount_paid_m: unitsToM(Number(m.rentUnits ?? t.amountUnits)),
          rule_version: Number(m.rentRuleVersion ?? t.ruleVersion ?? 1),
          idempotency_key: t.idempotencyKey,
          created_at: t.createdAt,
        };
      });

    const stockRows = game.stockHistory.map((s) => ({
      id: s.id,
      game_id: game.id,
      transaction_id: s.transactionId,
      player_id: s.playerId,
      player_name: s.playerName,
      round_number: s.roundNumber,
      board_space: s.boardSpace,
      investment_m: unitsToM(s.investmentUnits),
      die1: s.die1,
      die2: s.die2,
      // dice_total is GENERATED ALWAYS AS (die1 + die2) STORED
      category: s.category,
      percentage: s.percentage,
      delta_m: unitsToM(s.deltaUnits),
      return_m: unitsToM(s.returnUnits),
      player_balance_before_m: unitsToM(s.playerBalanceBeforeUnits),
      player_balance_after_m: unitsToM(s.playerBalanceAfterUnits),
      bank_balance_before_m: unitsToM(s.bankBalanceBeforeUnits),
      bank_balance_after_m: unitsToM(s.bankBalanceAfterUnits),
      status: s.status,
      idempotency_key: s.idempotencyKey,
      rng_audit_hash: s.rngAuditHash,
      rule_version: s.ruleVersion,
      created_at: s.createdAt,
    }));

    const [ledRes, rntRes, stkRes] = await Promise.all([
      ledgerRows.length > 0
        ? client.from('ledger_entries').upsert(ledgerRows, { onConflict: 'id' })
        : Promise.resolve({ error: null }),
      rentRows.length > 0
        ? client.from('rent_payments').upsert(rentRows, { onConflict: 'transaction_id' })
        : Promise.resolve({ error: null }),
      stockRows.length > 0
        ? client.from('stock_investments').upsert(stockRows, { onConflict: 'id' })
        : Promise.resolve({ error: null }),
    ]);
    throwIfPgError('ledger_entries', ledRes.error);
    throwIfPgError('rent_payments', rntRes.error);
    throwIfPgError('stock_investments', stkRes.error);

    // 8. Cards (if requested / new game / migration) & deck states
    if (options.isNew || options.includeCards) {
      const cardRows = [...game.eventCards, ...game.taxCards].map((c) => ({
        id: c.id,
        game_id: game.id,
        deck_type: c.deckType,
        card_number: c.cardNumber,
        title: c.title,
        description: c.description,
        mode: c.mode,
        fixed_amount_m: c.fixedAmountM ?? null,
        min_amount_m: c.minAmountM ?? null,
        max_amount_m: c.maxAmountM ?? null,
        enabled: c.enabled,
        is_proposed: c.isProposed,
        version: c.version,
      }));
      if (cardRows.length > 0) {
        const { error: cardErr } = await client.from('game_cards').upsert(cardRows, { onConflict: 'game_id,id' });
        throwIfPgError('game_cards', cardErr);
      }
    }

    const deckRows = [game.eventDeckState, game.taxDeckState].map((d) => ({
      game_id: game.id,
      deck_type: d.deckType,
      cycle: d.cycle,
      shuffled_order: d.order,
      next_index: d.nextIndex,
      total_draws: d.totalDraws,
      last_shuffle_id: d.lastShuffleId,
      last_shuffled_at: d.lastShuffledAt,
    }));
    const { error: deckErr } = await client.from('deck_states').upsert(deckRows, { onConflict: 'game_id,deck_type' });
    throwIfPgError('deck_states', deckErr);

    // 9. Pending card draws (only active PENDING_CONFIRMATION rows)
    const { error: delPendingErr } = await client.from('pending_card_draws').delete().eq('game_id', game.id);
    throwIfPgError('clear pending_card_draws', delPendingErr);

    const activePending = game.pendingCardDraws.filter((d) => d.status === 'PENDING_CONFIRMATION');
    if (activePending.length > 0) {
      const pdrRows = activePending.map((d) => ({
        id: d.id,
        game_id: game.id,
        deck_type: d.deckType,
        card_id: d.cardId,
        card_number: d.cardNumber,
        card_version: d.cardVersion,
        card_title: d.cardTitle,
        card_description: d.cardDescription,
        card_mode: d.mode,
        player_id: d.playerId,
        board_space: d.boardSpace,
        cycle: d.cycle,
        draw_index: d.drawIndex,
        shuffle_id: d.shuffleId,
        resolved_amount_m: unitsToM(d.resolvedAmountUnits),
        created_at: d.createdAt,
      }));
      const { error: pdrErr } = await client.from('pending_card_draws').insert(pdrRows);
      throwIfPgError('pending_card_draws', pdrErr);
    }

    // 10. Card draw history, Turn history, Audit logs, Idempotency records
    const cdrRows = game.cardDrawHistory.map((d) => ({
      id: d.id,
      game_id: game.id,
      transaction_id: d.transactionId,
      deck_type: d.deckType,
      card_id: d.cardId,
      card_number: d.cardNumber,
      card_version: d.cardVersion,
      card_title: d.cardTitle,
      card_description: d.cardDescription,
      card_mode: d.mode,
      player_id: d.playerId,
      player_name: d.playerName,
      board_space: d.boardSpace,
      cycle: d.cycle,
      draw_index: d.drawIndex,
      shuffle_id: d.shuffleId,
      resolved_amount_m: unitsToM(d.resolvedAmountUnits),
      overridden_by_banker: Boolean(d.insufficientFundsAction),
      player_balance_before_m: unitsToM(d.playerBalanceBeforeUnits),
      player_balance_after_m: unitsToM(d.playerBalanceAfterUnits),
      bank_balance_before_m: unitsToM(d.bankBalanceBeforeUnits),
      bank_balance_after_m: unitsToM(d.bankBalanceAfterUnits),
      status: d.status,
      idempotency_key: d.idempotencyKey,
      created_at: d.createdAt,
    }));

    const turnRows = game.turnHistory.map((t) => ({
      id: t.id,
      game_id: game.id,
      player_id: t.playerId,
      player_name: t.playerName,
      round_number: Math.max(1, t.roundNumber),
      from_position: Math.max(1, Math.min(48, t.fromPosition)),
      to_position: Math.max(1, Math.min(48, t.toPosition)),
      die1: t.die1 ?? null,
      die2: t.die2 ?? null,
      passed_start: t.toPosition < t.fromPosition && t.toPosition !== 1,
      landed_on_start: t.toPosition === 1,
      note: t.note ?? null,
      is_manual_correction: false,
      created_at: t.createdAt,
    }));

    const auditRows = game.auditLogs.slice(0, 500).map((a) => ({
      id: a.id,
      game_id: a.gameId ?? game.id,
      actor: a.actor,
      action: a.action,
      entity_type: a.entityType,
      entity_id: a.entityId,
      details: a.details,
      reason: a.reason ?? null,
      tx_id: a.txId ?? null,
      created_at: a.createdAt,
    }));

    const idkEntries = Object.entries(game.idempotencyCache || {}).map(([key, val]) => ({
      game_id: game.id,
      idempotency_key: key,
      response: val.response ?? {},
      tx_id: val.txId ?? null,
      created_at: val.createdAt ?? ts,
    }));

    const [cdrRes, trnRes, audRes, idkRes] = await Promise.all([
      cdrRows.length > 0
        ? client.from('card_draw_history').upsert(cdrRows, { onConflict: 'id' })
        : Promise.resolve({ error: null }),
      turnRows.length > 0
        ? client.from('turn_history').upsert(turnRows, { onConflict: 'id' })
        : Promise.resolve({ error: null }),
      auditRows.length > 0
        ? client.from('audit_logs').upsert(auditRows, { onConflict: 'id' })
        : Promise.resolve({ error: null }),
      idkEntries.length > 0
        ? client.from('idempotency_records').upsert(idkEntries, { onConflict: 'game_id,idempotency_key' })
        : Promise.resolve({ error: null }),
    ]);
    throwIfPgError('card_draw_history', cdrRes.error);
    throwIfPgError('turn_history', trnRes.error);
    throwIfPgError('audit_logs', audRes.error);
    throwIfPgError('idempotency_records', idkRes.error);

    // 11. Completed Game Results & Winners
    if (game.status === 'ENDED') {
      const { error: resErr } = await client.from('game_results').upsert(
        {
          game_id: game.id,
          game_code: gameCode,
          game_name: game.name,
          winner_player_id: winner?.playerId ?? null,
          winner_name: winner?.name ?? null,
          winner_net_worth_m: winner ? unitsToM(winner.netWorthUnits) : null,
          final_standings: standings.map((s, idx) => ({
            rank: idx + 1,
            playerId: s.playerId,
            name: s.name,
            color: s.color,
            cashUnits: s.cashUnits,
            netWorthUnits: s.netWorthUnits,
            propertyCount: s.propertyCount,
          })),
          total_transactions: game.transactions.length,
          total_rounds: game.currentRound,
          completed_at: game.endedAt ?? ts,
        },
        { onConflict: 'game_id' }
      );
      throwIfPgError('game_results', resErr);
    } else {
      await client.from('game_results').delete().eq('game_id', game.id);
    }

    return game;
  });
}

/**
 * Loads an entire GameRecord cleanly from Supabase PostgreSQL.
 */
export async function loadGameFromSupabase(gameId: string): Promise<GameRecord | null> {
  const client = requireAdmin();

  return retryAsync(async () => {
    const { data: gRow, error: gErr } = await client.from('games').select('*').eq('id', gameId).maybeSingle();
    throwIfPgError('load games', gErr);
    if (!gRow) return null;

    const [
      bsRes,
      baRes,
      rrRes,
      rvRes,
      plRes,
      propRes,
      ownRes,
      upgRes,
      txRes,
      ledRes,
      stkRes,
      cardRes,
      deckRes,
      pdrRes,
      cdrRes,
      trnRes,
      audRes,
      idkRes,
    ] = await Promise.all([
      client.from('banker_settings').select('game_id, bank_rules, upgrade_rules, updated_at').eq('game_id', gameId).maybeSingle(),
      client.from('bank_accounts').select('*').eq('game_id', gameId).maybeSingle(),
      client.from('rent_rules').select('*').eq('game_id', gameId).maybeSingle(),
      client.from('rule_versions').select('*').eq('game_id', gameId).order('version', { ascending: false }),
      client.from('game_players').select('*').eq('game_id', gameId).order('player_number', { ascending: true }),
      client.from('property_states').select('*').eq('game_id', gameId).order('space_number', { ascending: true }),
      client.from('property_ownership_history').select('*').eq('game_id', gameId).order('created_at', { ascending: true }),
      client.from('property_upgrade_history').select('*').eq('game_id', gameId).order('created_at', { ascending: true }),
      client.from('transactions').select('*').eq('game_id', gameId).order('seq', { ascending: true }),
      client.from('ledger_entries').select('*').eq('game_id', gameId).order('created_at', { ascending: true }),
      client.from('stock_investments').select('*').eq('game_id', gameId).order('created_at', { ascending: false }),
      client.from('game_cards').select('*').eq('game_id', gameId).order('card_number', { ascending: true }),
      client.from('deck_states').select('*').eq('game_id', gameId),
      client.from('pending_card_draws').select('*').eq('game_id', gameId).order('created_at', { ascending: false }),
      client.from('card_draw_history').select('*').eq('game_id', gameId).order('created_at', { ascending: false }),
      client.from('turn_history').select('*').eq('game_id', gameId).order('created_at', { ascending: false }),
      client.from('audit_logs').select('*').eq('game_id', gameId).order('created_at', { ascending: false }),
      client.from('idempotency_records').select('*').eq('game_id', gameId),
    ]);

    for (const [name, r] of [
      ['banker_settings', bsRes],
      ['bank_accounts', baRes],
      ['rent_rules', rrRes],
      ['rule_versions', rvRes],
      ['game_players', plRes],
      ['property_states', propRes],
      ['property_ownership_history', ownRes],
      ['property_upgrade_history', upgRes],
      ['transactions', txRes],
      ['ledger_entries', ledRes],
      ['stock_investments', stkRes],
      ['game_cards', cardRes],
      ['deck_states', deckRes],
      ['pending_card_draws', pdrRes],
      ['card_draw_history', cdrRes],
      ['turn_history', trnRes],
      ['audit_logs', audRes],
      ['idempotency_records', idkRes],
    ] as const) {
      throwIfPgError(`load ${name}`, r.error);
    }

    const players: Player[] = (plRes.data || []).map((p) => ({
      id: p.id,
      gameId: p.game_id,
      name: p.name,
      playerNumber: p.player_number,
      color: p.color,
      avatarInitials: p.avatar_initials,
      startingBalanceUnits: mToUnits(p.starting_balance_m),
      cashUnits: mToUnits(p.cash_balance_m),
      position: p.position,
      status: p.status,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
    }));
    const playerNameById = new Map(players.map((p) => [p.id, p.name]));

    const ownBySpace = new Map<number, PropertyState['ownershipHistory']>();
    for (const o of ownRes.data || []) {
      const list = ownBySpace.get(o.space_number) ?? [];
      list.push({
        txId: o.tx_id,
        action: o.action,
        fromPlayerId: o.from_player_id,
        toPlayerId: o.to_player_id,
        amountUnits: mToUnits(o.amount_m),
        reason: o.reason ?? undefined,
        timestamp: o.created_at,
      });
      ownBySpace.set(o.space_number, list);
    }

    const upgBySpace = new Map<number, PropertyState['upgradeHistory']>();
    for (const u of upgRes.data || []) {
      const list = upgBySpace.get(u.space_number) ?? [];
      list.push({
        txId: u.tx_id,
        fromLevel: u.from_level,
        toLevel: u.to_level,
        costUnits: mToUnits(u.cost_m),
        timestamp: u.created_at,
        reversed: Boolean(u.reversed),
      });
      upgBySpace.set(u.space_number, list);
    }

    const properties: PropertyState[] = (propRes.data || []).map((p) => ({
      spaceNumber: p.space_number,
      companyName: p.company_name,
      region: p.region,
      country: p.country,
      flagCode: p.flag_code,
      purchasePriceUnits: mToUnits(p.purchase_price_m),
      ownerPlayerId: p.owner_player_id,
      upgradeLevel: p.upgrade_level,
      customBaseRentUnits: p.custom_base_rent_m !== null ? mToUnits(p.custom_base_rent_m) : null,
      customUpgradeCostUnits: p.custom_upgrade_cost_m !== null ? mToUnits(p.custom_upgrade_cost_m) : null,
      purchaseTimestamp: p.purchase_timestamp,
      ownershipHistory: ownBySpace.get(p.space_number) ?? [],
      upgradeHistory: upgBySpace.get(p.space_number) ?? [],
    }));

    const transactions: TransactionRecord[] = (txRes.data || []).map((t) => ({
      id: t.id,
      seq: Number(t.seq),
      gameId: t.game_id,
      type: t.tx_type,
      status: t.status,
      summary: t.summary,
      reason: t.reason,
      boardSpace: t.board_space,
      roundNumber: t.round_number,
      affectedPlayerIds: Array.isArray(t.affected_player_ids) ? t.affected_player_ids : [],
      affectedPropertySpaces: Array.isArray(t.affected_property_spaces) ? t.affected_property_spaces : [],
      amountUnits: mToUnits(t.amount_m),
      ruleVersion: t.rule_version,
      idempotencyKey: t.idempotency_key,
      reversalOfTxId: t.reversal_of_tx_id ?? undefined,
      reversedByTxId: t.reversed_by_tx_id ?? undefined,
      redoOfTxId: t.redo_of_tx_id ?? undefined,
      redoneByTxId: t.redone_by_tx_id ?? undefined,
      performedBy: t.performed_by,
      meta: (t.meta as Record<string, unknown>) || {},
      createdAt: t.created_at,
    }));
    const txById = new Map(transactions.map((t) => [t.id, t]));

    const ledgerEntries: LedgerEntry[] = (ledRes.data || []).map((e) => ({
      id: e.id,
      transactionId: e.transaction_id,
      gameId: e.game_id,
      accountType: e.account_type,
      accountId: e.account_id,
      accountName: e.account_name,
      entryType: e.entry_type,
      amountUnits: mToUnits(e.amount_m),
      signedDeltaUnits: mToUnits(e.signed_delta_m),
      balanceBeforeUnits: mToUnits(e.balance_before_m),
      balanceAfterUnits: mToUnits(e.balance_after_m),
      memo: e.memo,
      createdAt: e.created_at,
    }));

    const stockHistory: StockInvestmentRecord[] = (stkRes.data || []).map((s) => ({
      id: s.id,
      gameId: s.game_id,
      transactionId: s.transaction_id,
      roundNumber: s.round_number,
      playerId: s.player_id,
      playerName: s.player_name,
      boardSpace: s.board_space,
      investmentUnits: mToUnits(s.investment_m),
      die1: s.die1,
      die2: s.die2,
      diceTotal: s.dice_total ?? s.die1 + s.die2,
      category: s.category,
      percentage: s.percentage,
      deltaUnits: mToUnits(s.delta_m),
      returnUnits: mToUnits(s.return_m),
      playerBalanceBeforeUnits: mToUnits(s.player_balance_before_m),
      playerBalanceAfterUnits: mToUnits(s.player_balance_after_m),
      bankBalanceBeforeUnits: mToUnits(s.bank_balance_before_m),
      bankBalanceAfterUnits: mToUnits(s.bank_balance_after_m),
      status: s.status,
      idempotencyKey: s.idempotency_key,
      rngAuditHash: s.rng_audit_hash,
      ruleVersion: s.rule_version,
      createdAt: s.created_at,
    }));

    const allCards: CardTemplate[] = (cardRes.data || []).map((c) => ({
      id: c.id,
      cardNumber: c.card_number,
      deckType: c.deck_type,
      title: c.title,
      description: c.description,
      mode: c.mode,
      fixedAmountM: c.fixed_amount_m !== null ? Number(c.fixed_amount_m) : undefined,
      minAmountM: c.min_amount_m !== null ? Number(c.min_amount_m) : undefined,
      maxAmountM: c.max_amount_m !== null ? Number(c.max_amount_m) : undefined,
      enabled: c.enabled,
      isProposed: c.is_proposed,
      version: c.version,
    }));
    const cardById = new Map(allCards.map((c) => [c.id, c]));
    const eventCards = allCards.filter((c) => c.deckType === 'BUSINESS_EVENT');
    const taxCards = allCards.filter((c) => c.deckType === 'TAX');

    const decksByType = new Map<string, DeckState>();
    for (const d of deckRes.data || []) {
      decksByType.set(d.deck_type, {
        deckType: d.deck_type,
        cycle: d.cycle,
        order: Array.isArray(d.shuffled_order) ? d.shuffled_order : [],
        nextIndex: d.next_index,
        totalDraws: d.total_draws,
        lastShuffleId: d.last_shuffle_id,
        lastShuffledAt: d.last_shuffled_at,
      });
    }

    const pendingCardDraws: PendingCardDraw[] = (pdrRes.data || []).map((d) => {
      const card = cardById.get(d.card_id);
      return {
        id: d.id,
        gameId: d.game_id,
        deckType: d.deck_type,
        cardId: d.card_id,
        cardNumber: d.card_number,
        cardTitle: d.card_title,
        cardDescription: d.card_description,
        cardVersion: d.card_version,
        mode: d.card_mode,
        configuredMinM: card?.minAmountM,
        configuredMaxM: card?.maxAmountM,
        configuredFixedM: card?.fixedAmountM,
        resolvedAmountUnits: mToUnits(d.resolved_amount_m),
        playerId: d.player_id,
        playerName: playerNameById.get(d.player_id) || 'Player',
        boardSpace: d.board_space,
        cycle: d.cycle,
        drawIndex: d.draw_index,
        shuffleId: d.shuffle_id,
        createdAt: d.created_at,
        reshuffledBeforeDraw: false,
        status: 'PENDING_CONFIRMATION',
      };
    });

    const cardDrawHistory: CardDrawRecord[] = (cdrRes.data || []).map((d) => {
      const card = cardById.get(d.card_id);
      const tx = d.transaction_id ? txById.get(d.transaction_id) : undefined;
      return {
        id: d.id,
        gameId: d.game_id,
        transactionId: d.transaction_id || '',
        deckType: d.deck_type,
        cardId: d.card_id,
        cardNumber: d.card_number,
        cardTitle: d.card_title,
        cardDescription: d.card_description,
        cardVersion: d.card_version,
        mode: d.card_mode,
        configuredMinM: card?.minAmountM,
        configuredMaxM: card?.maxAmountM,
        configuredFixedM: card?.fixedAmountM,
        resolvedAmountUnits: mToUnits(d.resolved_amount_m),
        playerId: d.player_id,
        playerName: d.player_name,
        boardSpace: d.board_space,
        roundNumber: tx?.roundNumber ?? null,
        cycle: d.cycle,
        drawIndex: d.draw_index,
        shuffleId: d.shuffle_id,
        playerBalanceBeforeUnits: mToUnits(d.player_balance_before_m),
        playerBalanceAfterUnits: mToUnits(d.player_balance_after_m),
        bankBalanceBeforeUnits: mToUnits(d.bank_balance_before_m),
        bankBalanceAfterUnits: mToUnits(d.bank_balance_after_m),
        status: d.status,
        insufficientFundsAction:
          typeof tx?.meta?.insufficientFundsAction === 'string' ? tx.meta.insufficientFundsAction : undefined,
        idempotencyKey: d.idempotency_key,
        createdAt: d.created_at,
      };
    });

    const turnTxs = transactions.filter((t) => t.type === 'TURN_ADVANCE');
    const turnHistory: TurnHistoryEntry[] = (trnRes.data || []).map((t) => {
      const matchedTx = turnTxs.find(
        (tx) =>
          tx.meta?.playerId === t.player_id &&
          tx.meta?.toPos === t.to_position &&
          tx.meta?.prevRound === t.round_number &&
          Math.abs(new Date(tx.createdAt).getTime() - new Date(t.created_at).getTime()) < 5000
      );
      return {
        id: t.id,
        txId: matchedTx?.id || '',
        roundNumber: t.round_number,
        playerId: t.player_id,
        playerName: t.player_name,
        fromPosition: t.from_position,
        toPosition: t.to_position,
        die1: t.die1 ?? undefined,
        die2: t.die2 ?? undefined,
        diceTotal: t.die1 && t.die2 ? t.die1 + t.die2 : undefined,
        note: t.note ?? undefined,
        createdAt: t.created_at,
        status: matchedTx?.status === 'REVERSED' ? 'REVERSED' : 'COMMITTED',
      };
    });

    const ruleHistory: RuleVersionRecord[] = (rvRes.data || []).map((r) => ({
      version: r.version,
      note: r.note,
      changedBy: r.changed_by,
      changedAt: r.created_at,
      rentRules: r.rent_rules,
      upgradeRules: r.upgrade_rules,
      bankRules: r.bank_rules,
    }));

    const auditLogs: AuditLogEntry[] = (audRes.data || []).map((a) => ({
      id: a.id,
      gameId: a.game_id,
      actor: a.actor,
      action: a.action,
      entityType: a.entity_type,
      entityId: a.entity_id,
      details: a.details,
      reason: a.reason ?? undefined,
      txId: a.tx_id ?? undefined,
      createdAt: a.created_at,
    }));

    const idempotencyCache: GameRecord['idempotencyCache'] = {};
    for (const r of idkRes.data || []) {
      idempotencyCache[r.idempotency_key] = {
        response: r.response,
        txId: r.tx_id ?? undefined,
        createdAt: r.created_at,
      };
    }

    const rrRow = rrRes.data;
    const bsRow = bsRes.data;
    const baRow = baRes.data;

    const maxSeq = transactions.reduce((m, t) => Math.max(m, t.seq), 0);

    const game: GameRecord = {
      id: gRow.id,
      gameCode: gRow.game_code,
      name: gRow.name,
      status: gRow.status,
      turnTrackingEnabled: gRow.turn_tracking_enabled,
      currentRound: gRow.current_round,
      currentTurnPlayerIndex: gRow.current_turn_player_index,
      ruleVersion: gRow.rule_version,
      netWorthIncludesUpgrades: gRow.net_worth_includes_upgrades,
      checklist: gRow.checklist,
      bankRules: bsRow?.bank_rules,
      rentRules: {
        configured: rrRow?.configured ?? true,
        ruleName: rrRow?.rule_name ?? 'Default 10% Rent Schedule',
        description: rrRow?.description ?? '',
        mode: rrRow?.mode ?? 'PERCENT_OF_PRICE',
        baseRentPercent: Number(rrRow?.base_rent_percent ?? 10),
        upgradeMultipliers: rrRow?.upgrade_multipliers ?? { 0: 1, 1: 1.5, 2: 2, 3: 3, 4: 4, 5: 5 },
        propertyPercentOverrides: rrRow?.property_percent_overrides ?? {},
        propertyOverrides: rrRow?.property_overrides ?? {},
        allowSelfRent: Boolean(rrRow?.allow_self_rent),
        payOwnerDirectly: rrRow?.pay_owner_directly ?? true,
        version: rrRow?.version ?? 1,
      },
      upgradeRules: bsRow?.upgrade_rules,
      bankBalanceUnits: mToUnits(baRow?.current_balance_m),
      bankOpeningReserveUnits: mToUnits(baRow?.opening_reserve_m),
      players,
      properties,
      eventCards,
      taxCards,
      eventDeckState: decksByType.get('BUSINESS_EVENT') ?? {
        deckType: 'BUSINESS_EVENT',
        cycle: 1,
        order: eventCards.map((c) => c.id),
        nextIndex: 0,
        totalDraws: 0,
        lastShuffleId: 'shf_default_evt',
        lastShuffledAt: gRow.created_at,
      },
      taxDeckState: decksByType.get('TAX') ?? {
        deckType: 'TAX',
        cycle: 1,
        order: taxCards.map((c) => c.id),
        nextIndex: 0,
        totalDraws: 0,
        lastShuffleId: 'shf_default_tax',
        lastShuffledAt: gRow.created_at,
      },
      pendingCardDraws,
      cardDrawHistory,
      stockHistory,
      transactions,
      ledgerEntries,
      turnHistory,
      ruleHistory,
      auditLogs,
      idempotencyCache,
      nextTxSeq: maxSeq + 1,
      lastSavedAt: gRow.last_saved_at,
      createdAt: gRow.created_at,
      updatedAt: gRow.updated_at,
      startedAt: gRow.started_at,
      endedAt: gRow.ended_at,
      version: gRow.version,
    };

    normalizeGameRentRules(game);
    return game;
  });
}

export async function findGameIdByCode(gameCode: string): Promise<string | null> {
  const client = requireAdmin();
  const normalized = gameCode.trim().toUpperCase();
  const { data, error } = await client.from('games').select('id').eq('game_code', normalized).maybeSingle();
  throwIfPgError('find game by code', error);
  return data?.id ?? null;
}

export async function listGamesFromSupabase(): Promise<GameSummary[]> {
  const client = requireAdmin();
  return retryAsync(async () => {
    const [gRes, baRes, bsRes, plRes, prRes, upgRes, txRes, resRes] = await Promise.all([
      client.from('games').select('*').order('updated_at', { ascending: false }),
      client.from('bank_accounts').select('game_id, current_balance_m'),
      client.from('banker_settings').select('game_id, upgrade_rules'),
      client.from('game_players').select('id, game_id, name, color, cash_balance_m, status, player_number').order('player_number', { ascending: true }),
      client.from('property_states').select('game_id, space_number, owner_player_id, purchase_price_m'),
      client.from('property_upgrade_history').select('game_id, space_number, cost_m, reversed'),
      client.from('transactions').select('game_id'),
      client.from('game_results').select('*'),
    ]);
    throwIfPgError('list games', gRes.error);
    throwIfPgError('list bank_accounts', baRes.error);
    throwIfPgError('list banker_settings', bsRes.error);
    throwIfPgError('list game_players', plRes.error);
    throwIfPgError('list property_states', prRes.error);
    throwIfPgError('list property_upgrade_history', upgRes.error);
    throwIfPgError('list transactions', txRes.error);
    throwIfPgError('list game_results', resRes.error);

    const bankByGame = new Map((baRes.data || []).map((b) => [b.game_id, mToUnits(b.current_balance_m)]));
    const upgradeInclByGame = new Map(
      (bsRes.data || []).map((b) => [b.game_id, b.upgrade_rules?.includeInNetWorth !== false])
    );
    const txCountByGame = new Map<string, number>();
    for (const t of txRes.data || []) {
      txCountByGame.set(t.game_id, (txCountByGame.get(t.game_id) ?? 0) + 1);
    }

    const upgradesByGameSpace = new Map<string, number>();
    for (const u of upgRes.data || []) {
      if (u.reversed) continue;
      const k = `${u.game_id}:${u.space_number}`;
      upgradesByGameSpace.set(k, (upgradesByGameSpace.get(k) ?? 0) + mToUnits(u.cost_m));
    }

    const ownedByGame = new Map<string, number>();
    const propValByOwner = new Map<string, number>();
    for (const p of prRes.data || []) {
      if (!p.owner_player_id) continue;
      ownedByGame.set(p.game_id, (ownedByGame.get(p.game_id) ?? 0) + 1);
      const upgVal = upgradeInclByGame.get(p.game_id) ? upgradesByGameSpace.get(`${p.game_id}:${p.space_number}`) ?? 0 : 0;
      const k = `${p.game_id}:${p.owner_player_id}`;
      propValByOwner.set(k, (propValByOwner.get(k) ?? 0) + mToUnits(p.purchase_price_m) + upgVal);
    }

    const playersByGame = new Map<string, GameSummary['players']>();
    for (const pl of plRes.data || []) {
      if (pl.status !== 'ACTIVE') continue;
      const cashUnits = mToUnits(pl.cash_balance_m);
      const propUnits = propValByOwner.get(`${pl.game_id}:${pl.id}`) ?? 0;
      const list = playersByGame.get(pl.game_id) ?? [];
      list.push({
        id: pl.id,
        name: pl.name,
        color: pl.color,
        cashUnits,
        netWorthUnits: cashUnits + propUnits,
      });
      playersByGame.set(pl.game_id, list);
    }

    const resultsByGame = new Map((resRes.data || []).map((r) => [r.game_id, r]));

    return (gRes.data || []).map((g) => {
      const players = playersByGame.get(g.id) ?? [];
      const sorted = [...players].sort((a, b) => b.netWorthUnits - a.netWorthUnits || b.cashUnits - a.cashUnits);
      const storedResult = resultsByGame.get(g.id);
      const winner =
        g.status === 'ENDED'
          ? storedResult?.winner_player_id
            ? {
                playerId: storedResult.winner_player_id,
                name: storedResult.winner_name || 'Winner',
                netWorthUnits: mToUnits(storedResult.winner_net_worth_m),
              }
            : sorted.length > 0
            ? { playerId: sorted[0].id, name: sorted[0].name, netWorthUnits: sorted[0].netWorthUnits }
            : null
          : null;

      return {
        id: g.id,
        gameCode: g.game_code,
        name: g.name,
        status: g.status,
        playerCount: players.length,
        players,
        winner,
        bankBalanceUnits: bankByGame.get(g.id) ?? 0,
        currentRound: g.current_round,
        propertiesOwned: ownedByGame.get(g.id) ?? 0,
        transactionCount: txCountByGame.get(g.id) ?? 0,
        lastSavedAt: g.last_saved_at ?? g.updated_at,
        updatedAt: g.updated_at,
        createdAt: g.created_at,
        endedAt: g.ended_at,
      };
    });
  });
}

export async function deleteGameFromSupabase(gameId: string): Promise<void> {
  const client = requireAdmin();
  const childTables = [
    'idempotency_records',
    'audit_logs',
    'game_results',
    'turn_history',
    'card_draw_history',
    'pending_card_draws',
    'deck_states',
    'game_cards',
    'stock_investments',
    'rent_payments',
    'ledger_entries',
    'transactions',
    'property_upgrade_history',
    'property_ownership_history',
    'property_states',
    'rule_versions',
    'rent_rules',
    'bank_accounts',
    'banker_settings',
    'game_players',
  ];
  for (const t of childTables) {
    const { error } = await client.from(t).delete().eq('game_id', gameId);
    throwIfPgError(`delete ${t}`, error);
  }
  const { error: gErr } = await client.from('games').delete().eq('id', gameId);
  throwIfPgError('delete game', gErr);
}

// ── OPTIONAL BANKER PIN HASHING & VERIFICATION ──────────────────
function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPinHash(pin: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(pin, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export async function getGameBankerPinInfo(gameId?: string | null): Promise<{ pinRequired: boolean; pinHash?: string | null }> {
  if (!gameId) return { pinRequired: false, pinHash: null };
  const client = getSupabaseAdmin();
  if (!client) return { pinRequired: false, pinHash: null };
  const { data } = await client
    .from('banker_settings')
    .select('pin_enabled, pin_hash')
    .eq('game_id', gameId)
    .maybeSingle();
  return {
    pinRequired: Boolean(data?.pin_enabled && data?.pin_hash),
    pinHash: data?.pin_hash ?? null,
  };
}

export async function verifyBankerPin(pin: string, gameId?: string | null): Promise<boolean> {
  if (!gameId) return false;
  const info = await getGameBankerPinInfo(gameId);
  if (!info.pinRequired || !info.pinHash) return true;
  return verifyPinHash(pin.trim(), info.pinHash);
}

export async function setGameBankerPin(gameId: string, pin: string | null): Promise<boolean> {
  const client = requireAdmin();
  const enabled = Boolean(pin && pin.trim().length > 0);
  const hash = enabled && pin ? hashPin(pin.trim()) : null;
  const { error } = await client
    .from('banker_settings')
    .update({ pin_enabled: enabled, pin_hash: hash, updated_at: new Date().toISOString() })
    .eq('game_id', gameId);
  throwIfPgError('update banker PIN', error);
  return enabled;
}

// ── REALTIME SERVER BROADCAST ────────────────────────────────────
export async function broadcastGameEvent(
  event: string,
  payload: { gameId: string; gameCode?: string; version?: number; updatedAt?: string; summary?: GameSummary }
): Promise<void> {
  const client = getSupabaseAdmin();
  if (!client) return;
  try {
    const gameCh = client.channel(`tib:game:${payload.gameId}`);
    const lobbyCh = client.channel('tib:lobby');
    await Promise.all([
      gameCh.httpSend('game_updated', { event, ...payload }),
      lobbyCh.httpSend('lobby_updated', { event, gameId: payload.gameId, gameCode: payload.gameCode }),
    ]);
    await Promise.all([client.removeChannel(gameCh), client.removeChannel(lobbyCh)]);
  } catch (err) {
    console.warn('Realtime broadcast skipped:', err instanceof Error ? err.message : String(err));
  }
}

export function getPublicRealtimeConfig() {
  const { url, anonKey } = getSupabaseCredentials();
  return {
    enabled: Boolean(url && anonKey),
    url: url || null,
    anonKey: anonKey || null,
  };
}

// ── BACKUP, MIGRATION & RECORD VERIFICATION ─────────────────────
function ensurePreSupabaseBackup(): boolean {
  if (!fs.existsSync(DB_FILE)) return false;
  if (!fs.existsSync(BACKUP_FILE)) {
    fs.copyFileSync(DB_FILE, BACKUP_FILE);
  }
  try {
    const stat = fs.statSync(BACKUP_FILE);
    const parsed = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8'));
    return stat.size > 0 && Boolean(parsed?.games);
  } catch {
    return false;
  }
}

export async function verifyMigratedGameInSupabase(expectedGame: GameRecord): Promise<MigrationGameCheck> {
  const client = requireAdmin();
  const discrepancies: string[] = [];

  const [plCountRes, propCountRes, txCountRes, loaded] = await Promise.all([
    client.from('game_players').select('*', { count: 'exact', head: true }).eq('game_id', expectedGame.id),
    client.from('property_states').select('*', { count: 'exact', head: true }).eq('game_id', expectedGame.id),
    client.from('transactions').select('*', { count: 'exact', head: true }).eq('game_id', expectedGame.id),
    loadGameFromSupabase(expectedGame.id),
  ]);

  const playersInDb = plCountRes.count ?? 0;
  const propertiesInDb = propCountRes.count ?? 0;
  const transactionsInDb = txCountRes.count ?? 0;

  if (playersInDb !== expectedGame.players.length) {
    discrepancies.push(`Players mismatch: expected ${expectedGame.players.length}, DB has ${playersInDb}`);
  }
  if (propertiesInDb !== expectedGame.properties.length) {
    discrepancies.push(`Properties mismatch: expected ${expectedGame.properties.length}, DB has ${propertiesInDb}`);
  }
  if (transactionsInDb !== expectedGame.transactions.length) {
    discrepancies.push(`Transactions mismatch: expected ${expectedGame.transactions.length}, DB has ${transactionsInDb}`);
  }

  let ledgerBalanced = false;
  if (!loaded) {
    discrepancies.push('Failed to reload game from Supabase');
  } else {
    if (loaded.bankBalanceUnits !== expectedGame.bankBalanceUnits) {
      discrepancies.push(
        `Bank balance mismatch: expected ${expectedGame.bankBalanceUnits}, DB has ${loaded.bankBalanceUnits}`
      );
    }
    for (const p of expectedGame.players) {
      const lp = loaded.players.find((x) => x.id === p.id);
      if (!lp) {
        discrepancies.push(`Missing player ${p.id} (${p.name})`);
      } else if (lp.cashUnits !== p.cashUnits || lp.position !== p.position) {
        discrepancies.push(
          `Player ${p.name} mismatch: expected cash=${p.cashUnits} pos=${p.position}, DB cash=${lp.cashUnits} pos=${lp.position}`
        );
      }
    }
    const recon = reconcileGameLedger(loaded);
    ledgerBalanced = recon.balanced;
    if (!recon.balanced) {
      discrepancies.push(`Ledger reconciliation failed: ${recon.discrepancies.join('; ')}`);
    }
  }

  return {
    gameId: expectedGame.id,
    name: expectedGame.name,
    gameCode: deriveGameCode(expectedGame.id, expectedGame.gameCode),
    playersExpected: expectedGame.players.length,
    playersInDb,
    propertiesExpected: expectedGame.properties.length,
    propertiesInDb,
    transactionsExpected: expectedGame.transactions.length,
    transactionsInDb,
    ledgerBalanced,
    verified: discrepancies.length === 0,
    discrepancies,
  };
}

export async function migrateLocalDbToSupabase(): Promise<MigrationReport> {
  const backupVerified = ensurePreSupabaseBackup();
  const ts = new Date().toISOString();

  if (!fs.existsSync(DB_FILE)) {
    return {
      migrated: true,
      skippedAlreadyPresent: true,
      backupFile: 'data/db.backup.pre-supabase.json',
      backupVerified,
      gamesCount: 0,
      verifiedGameIds: [],
      checks: [],
      lastVerifiedAt: ts,
    };
  }

  const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) as { games?: Record<string, GameRecord> };
  const localGames = Object.values(raw.games || {});
  const client = requireAdmin();

  let skippedAll = true;
  const checks: MigrationGameCheck[] = [];

  for (const game of localGames) {
    normalizeGameRentRules(game);
    game.gameCode = deriveGameCode(game.id, game.gameCode);

    // Check if already cleanly present in Supabase (prevents duplicate migrations!)
    const preCheck = await verifyMigratedGameInSupabase(game).catch(() => null);
    if (preCheck && preCheck.verified) {
      checks.push(preCheck);
      continue;
    }

    skippedAll = false;
    await client.from('games').select('id').eq('id', game.id).maybeSingle();
    await saveGameToSupabase(game, { isNew: true, includeCards: true });
    const postCheck = await verifyMigratedGameInSupabase(game);
    checks.push(postCheck);
  }

  return {
    migrated: checks.every((c) => c.verified),
    skippedAlreadyPresent: skippedAll,
    backupFile: 'data/db.backup.pre-supabase.json',
    backupVerified,
    gamesCount: localGames.length,
    verifiedGameIds: checks.filter((c) => c.verified).map((c) => c.gameId),
    checks,
    lastVerifiedAt: ts,
    error: checks.some((c) => !c.verified)
      ? checks
          .filter((c) => !c.verified)
          .flatMap((c) => c.discrepancies)
          .join('; ')
      : undefined,
  };
}
