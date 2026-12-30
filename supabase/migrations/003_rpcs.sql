-- ============================================================================
-- THIS IS BUSINESS — Server-Only Atomic RPC Functions (Migration 003)
-- ============================================================================
-- Execute privileges are restricted to service_role only so clients cannot
-- bypass server-side authorization or manipulate balances directly.
-- ============================================================================

-- ── 1. Ledger Reconciliation Check ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.reconcile_game_ledger(p_game_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bank_stored NUMERIC(18,4);
  v_bank_ledger NUMERIC(18,4);
  v_unbalanced INT;
  v_player_mismatches INT;
BEGIN
  SELECT current_balance_m INTO v_bank_stored
    FROM public.bank_accounts
    WHERE game_id = p_game_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('balanced', false, 'error', 'Game bank account not found');
  END IF;

  SELECT COALESCE(SUM(signed_delta_m), 0) INTO v_bank_ledger
    FROM public.ledger_entries
    WHERE game_id = p_game_id AND account_type = 'BANK';

  SELECT COUNT(*) INTO v_unbalanced FROM (
    SELECT transaction_id FROM public.ledger_entries
    WHERE game_id = p_game_id
    GROUP BY transaction_id
    HAVING SUM(signed_delta_m) <> 0
  ) t;

  SELECT COUNT(*) INTO v_player_mismatches FROM (
    SELECT p.id
    FROM public.game_players p
    LEFT JOIN (
      SELECT account_id, COALESCE(SUM(signed_delta_m), 0) AS ledger_sum
      FROM public.ledger_entries
      WHERE game_id = p_game_id AND account_type = 'PLAYER'
      GROUP BY account_id
    ) l ON l.account_id = p.id
    WHERE p.game_id = p_game_id AND p.cash_balance_m <> COALESCE(l.ledger_sum, p.starting_balance_m)
  ) pm;

  RETURN jsonb_build_object(
    'balanced', (v_bank_stored = v_bank_ledger AND v_unbalanced = 0 AND v_player_mismatches = 0),
    'bank_stored_m', v_bank_stored,
    'bank_ledger_m', v_bank_ledger,
    'unbalanced_transactions', v_unbalanced,
    'player_mismatches', v_player_mismatches
  );
END;
$$;

-- ── 2. Atomic Optimistic-Locked Game Snapshot Save ────────────────────────────
-- Uses SELECT ... FOR UPDATE on games so simultaneous actions from multiple
-- devices are serialized cleanly and never overwrite each other silently.
CREATE OR REPLACE FUNCTION public.lock_and_bump_game_version(
  p_game_id TEXT,
  p_expected_version INT DEFAULT NULL
)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current_version INT;
BEGIN
  SELECT version INTO v_current_version
    FROM public.games
    WHERE id = p_game_id
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'GAME_NOT_FOUND';
  END IF;

  IF p_expected_version IS NOT NULL AND v_current_version <> p_expected_version THEN
    RAISE EXCEPTION 'VERSION_CONFLICT:%', v_current_version;
  END IF;

  UPDATE public.games
    SET version = v_current_version + 1,
        last_saved_at = now(),
        updated_at = now()
    WHERE id = p_game_id;

  RETURN v_current_version + 1;
END;
$$;

-- ── 3. Restrict RPC Execution Strictly to service_role ────────────────────────
REVOKE EXECUTE ON FUNCTION public.reconcile_game_ledger(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.lock_and_bump_game_version(TEXT, INT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.reconcile_game_ledger(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.lock_and_bump_game_version(TEXT, INT) TO service_role;
