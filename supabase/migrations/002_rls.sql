-- ============================================================================
-- THIS IS BUSINESS — Row Level Security Policies (Migration 002)
-- ============================================================================
-- Security model:
--   • All writes and authoritative financial calculations run strictly on the
--     Express server using SUPABASE_SERVICE_ROLE_KEY (bypasses RLS safely).
--   • No user registration is required; players join via a unique game_code.
--   • RLS is ENABLED on every table with ZERO unrestricted public write or
--     unrestricted private-table read policies for anon/authenticated keys.
--   • Only the static, public 48-space board catalog allows read-only SELECT.
--   • Multi-device Realtime updates travel over session-isolated Broadcast
--     channels pushed by the server after database commit confirmation.
-- ============================================================================

ALTER TABLE public.board_spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banker_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rent_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rule_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_ownership_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_upgrade_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rent_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_investments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deck_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pending_card_draws ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.card_draw_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.turn_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_records ENABLE ROW LEVEL SECURITY;

-- Drop any legacy policies if re-running on an existing project
DROP POLICY IF EXISTS "board_spaces_read" ON public.board_spaces;
DROP POLICY IF EXISTS "board_spaces_public_read" ON public.board_spaces;

-- Static 48-space catalog is safe for read-only access
CREATE POLICY "board_spaces_public_read" ON public.board_spaces
  FOR SELECT TO anon, authenticated USING (true);

-- Explicitly deny direct anon/authenticated access to all game data tables.
-- All reads/writes MUST go through the Express server API (using service_role),
-- which enforces game-code isolation, server-side banker authorization,
-- idempotency, and atomic database transactions.
REVOKE ALL ON TABLE
  public.games,
  public.banker_settings,
  public.bank_accounts,
  public.rent_rules,
  public.rule_versions,
  public.game_players,
  public.property_states,
  public.property_ownership_history,
  public.property_upgrade_history,
  public.transactions,
  public.ledger_entries,
  public.rent_payments,
  public.stock_investments,
  public.game_cards,
  public.deck_states,
  public.pending_card_draws,
  public.card_draw_history,
  public.turn_history,
  public.game_results,
  public.audit_logs,
  public.idempotency_records
FROM anon, authenticated;

GRANT SELECT ON TABLE public.board_spaces TO anon, authenticated;
