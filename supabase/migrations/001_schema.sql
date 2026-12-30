-- ============================================================================
-- THIS IS BUSINESS — Complete Supabase PostgreSQL Schema (Migration 001)
-- ============================================================================
-- Uses TEXT primary keys for game/player/tx IDs so existing records in
-- data/db.json (e.g. "game_231eb901821a") migrate cleanly with zero ID loss.
-- Monetary values are stored as NUMERIC(18,4) in M USD (4 exact decimals)
-- matching the server's 10,000-unit fixed-point integer math (units / 10000).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── 1. Authoritative 48-Space Board Catalog ─────────────────────────────────
CREATE TABLE IF NOT EXISTS public.board_spaces (
  space_number INT PRIMARY KEY CHECK (space_number BETWEEN 1 AND 48),
  space_type TEXT NOT NULL CHECK (space_type IN ('START', 'PROPERTY', 'BUSINESS_EVENT', 'TAX', 'STOCK_EXCHANGE')),
  display_name TEXT NOT NULL,
  region TEXT,
  country TEXT,
  flag_code TEXT,
  purchase_price_m NUMERIC(18,4),
  note TEXT
);

-- ── 2. Game Sessions ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.games (
  id TEXT PRIMARY KEY,
  game_code TEXT NOT NULL UNIQUE CHECK (game_code ~ '^[A-Z0-9]{4,12}$'),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'SETUP' CHECK (status IN ('SETUP', 'ACTIVE', 'ARCHIVED', 'ENDED')),
  turn_tracking_enabled BOOLEAN NOT NULL DEFAULT true,
  current_round INT NOT NULL DEFAULT 1 CHECK (current_round >= 1),
  current_turn_player_index INT NOT NULL DEFAULT 0 CHECK (current_turn_player_index >= 0),
  rule_version INT NOT NULL DEFAULT 1 CHECK (rule_version >= 1),
  net_worth_includes_upgrades BOOLEAN NOT NULL DEFAULT true,
  checklist JSONB NOT NULL DEFAULT '{}'::jsonb,
  version INT NOT NULL DEFAULT 1 CHECK (version >= 1),
  winner_player_id TEXT,
  last_saved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── 3. Banker Settings & Central Bank Account (one row per game) ──────────────
CREATE TABLE IF NOT EXISTS public.banker_settings (
  game_id TEXT PRIMARY KEY REFERENCES public.games(id) ON DELETE CASCADE,
  bank_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  upgrade_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  pin_enabled BOOLEAN NOT NULL DEFAULT false,
  pin_hash TEXT, -- Optional scrypt/argon2 server-side hash; NEVER exposed to client
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.bank_accounts (
  game_id TEXT PRIMARY KEY REFERENCES public.games(id) ON DELETE CASCADE,
  opening_reserve_m NUMERIC(18,4) NOT NULL DEFAULT 10000.0000 CHECK (opening_reserve_m >= 0),
  current_balance_m NUMERIC(18,4) NOT NULL DEFAULT 10000.0000,
  min_reserve_warning_m NUMERIC(18,4) NOT NULL DEFAULT 1500.0000 CHECK (min_reserve_warning_m >= 0),
  allow_negative_bank BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── 4. Rent Rules (default 10% always active; custom % & fixed overrides) ─────
CREATE TABLE IF NOT EXISTS public.rent_rules (
  game_id TEXT PRIMARY KEY REFERENCES public.games(id) ON DELETE CASCADE,
  configured BOOLEAN NOT NULL DEFAULT true,
  rule_name TEXT NOT NULL DEFAULT 'Default 10% Rent Schedule',
  description TEXT NOT NULL DEFAULT 'Default 10% rent of original purchase price is active automatically.',
  mode TEXT NOT NULL DEFAULT 'PERCENT_OF_PRICE' CHECK (mode IN ('PERCENT_OF_PRICE', 'FIXED_PER_PROPERTY')),
  base_rent_percent NUMERIC(8,2) NOT NULL DEFAULT 10.00 CHECK (base_rent_percent >= 0 AND base_rent_percent <= 500),
  upgrade_multipliers JSONB NOT NULL DEFAULT '{"0":1,"1":1.5,"2":2,"3":3,"4":4,"5":5}'::jsonb,
  property_percent_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  property_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  allow_self_rent BOOLEAN NOT NULL DEFAULT false,
  pay_owner_directly BOOLEAN NOT NULL DEFAULT true,
  version INT NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── 5. Immutable Rule Version History ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.rule_versions (
  id TEXT PRIMARY KEY DEFAULT ('rv_' || encode(gen_random_bytes(8), 'hex')),
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  version INT NOT NULL,
  rent_rules JSONB NOT NULL,
  upgrade_rules JSONB NOT NULL,
  bank_rules JSONB NOT NULL,
  note TEXT NOT NULL,
  changed_by TEXT NOT NULL DEFAULT 'Banker',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (game_id, version)
);

-- ── 6. Players & Shared Balances ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.game_players (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  player_number INT NOT NULL CHECK (player_number >= 1),
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  avatar_initials TEXT NOT NULL,
  starting_balance_m NUMERIC(18,4) NOT NULL DEFAULT 300.0000 CHECK (starting_balance_m >= 0),
  cash_balance_m NUMERIC(18,4) NOT NULL DEFAULT 300.0000 CHECK (cash_balance_m >= 0),
  position INT NOT NULL DEFAULT 1 CHECK (position BETWEEN 1 AND 48),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (game_id, player_number)
);

-- ── 7. Property Ownership, Purchases & Upgrade History ────────────────────────
CREATE TABLE IF NOT EXISTS public.property_states (
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  space_number INT NOT NULL REFERENCES public.board_spaces(space_number),
  company_name TEXT NOT NULL,
  region TEXT NOT NULL,
  country TEXT NOT NULL,
  flag_code TEXT NOT NULL,
  purchase_price_m NUMERIC(18,4) NOT NULL CHECK (purchase_price_m >= 0),
  owner_player_id TEXT REFERENCES public.game_players(id) ON DELETE SET NULL,
  upgrade_level INT NOT NULL DEFAULT 0 CHECK (upgrade_level >= 0),
  custom_base_rent_m NUMERIC(18,4) CHECK (custom_base_rent_m IS NULL OR custom_base_rent_m >= 0),
  custom_upgrade_cost_m NUMERIC(18,4) CHECK (custom_upgrade_cost_m IS NULL OR custom_upgrade_cost_m >= 0),
  purchase_timestamp TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (game_id, space_number)
);

CREATE TABLE IF NOT EXISTS public.property_ownership_history (
  id TEXT PRIMARY KEY DEFAULT ('own_' || encode(gen_random_bytes(8), 'hex')),
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  space_number INT NOT NULL REFERENCES public.board_spaces(space_number),
  tx_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('BUY', 'ASSIGN', 'TRANSFER', 'SALE_P2P', 'SELL_BANK', 'REVERSAL')),
  from_player_id TEXT REFERENCES public.game_players(id) ON DELETE SET NULL,
  to_player_id TEXT REFERENCES public.game_players(id) ON DELETE SET NULL,
  amount_m NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (amount_m >= 0),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.property_upgrade_history (
  id TEXT PRIMARY KEY DEFAULT ('upg_' || encode(gen_random_bytes(8), 'hex')),
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  space_number INT NOT NULL REFERENCES public.board_spaces(space_number),
  tx_id TEXT NOT NULL,
  from_level INT NOT NULL CHECK (from_level >= 0),
  to_level INT NOT NULL CHECK (to_level >= 0),
  cost_m NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (cost_m >= 0),
  reversed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── 8. Immutable Transaction History & Double-Entry Ledger ────────────────────
CREATE TABLE IF NOT EXISTS public.transactions (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  seq BIGINT NOT NULL,
  tx_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'COMMITTED' CHECK (status IN ('COMMITTED', 'REVERSED')),
  summary TEXT NOT NULL,
  reason TEXT NOT NULL,
  board_space INT CHECK (board_space IS NULL OR board_space BETWEEN 1 AND 48),
  round_number INT,
  affected_player_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  affected_property_spaces JSONB NOT NULL DEFAULT '[]'::jsonb,
  amount_m NUMERIC(18,4) NOT NULL DEFAULT 0,
  rule_version INT NOT NULL DEFAULT 1,
  idempotency_key TEXT NOT NULL,
  reversal_of_tx_id TEXT,
  reversed_by_tx_id TEXT,
  redo_of_tx_id TEXT,
  redone_by_tx_id TEXT,
  performed_by TEXT NOT NULL DEFAULT 'Banker',
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (game_id, seq),
  UNIQUE (game_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS public.ledger_entries (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  transaction_id TEXT NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  account_type TEXT NOT NULL CHECK (account_type IN ('BANK', 'PLAYER')),
  account_id TEXT NOT NULL,
  account_name TEXT NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('DEBIT', 'CREDIT')),
  amount_m NUMERIC(18,4) NOT NULL CHECK (amount_m >= 0),
  signed_delta_m NUMERIC(18,4) NOT NULL,
  balance_before_m NUMERIC(18,4) NOT NULL,
  balance_after_m NUMERIC(18,4) NOT NULL,
  memo TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── 9. Rent Payments (detailed audit linked to transactions) ──────────────────
CREATE TABLE IF NOT EXISTS public.rent_payments (
  id TEXT PRIMARY KEY DEFAULT ('rnt_' || encode(gen_random_bytes(8), 'hex')),
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  transaction_id TEXT NOT NULL UNIQUE REFERENCES public.transactions(id) ON DELETE CASCADE,
  space_number INT NOT NULL REFERENCES public.board_spaces(space_number),
  payer_player_id TEXT NOT NULL REFERENCES public.game_players(id),
  owner_player_id TEXT NOT NULL REFERENCES public.game_players(id),
  paid_to_bank BOOLEAN NOT NULL DEFAULT false,
  purchase_price_m NUMERIC(18,4) NOT NULL CHECK (purchase_price_m >= 0),
  base_rent_m NUMERIC(18,4) NOT NULL CHECK (base_rent_m >= 0),
  rent_percent NUMERIC(8,2) NOT NULL CHECK (rent_percent >= 0 AND rent_percent <= 500),
  rent_source TEXT NOT NULL CHECK (rent_source IN ('DEFAULT_10', 'GLOBAL_PERCENT', 'PROPERTY_PERCENT', 'PROPERTY_FIXED')),
  upgrade_level INT NOT NULL DEFAULT 0 CHECK (upgrade_level >= 0),
  multiplier NUMERIC(8,2) NOT NULL DEFAULT 1.00 CHECK (multiplier >= 0),
  amount_paid_m NUMERIC(18,4) NOT NULL CHECK (amount_paid_m >= 0),
  rule_version INT NOT NULL DEFAULT 1,
  idempotency_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (game_id, idempotency_key)
);

-- ── 10. Stock Market Transactions (Fixed 60/40; dice recorded only) ───────────
CREATE TABLE IF NOT EXISTS public.stock_investments (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  transaction_id TEXT NOT NULL UNIQUE REFERENCES public.transactions(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES public.game_players(id),
  player_name TEXT NOT NULL,
  round_number INT,
  board_space INT,
  investment_m NUMERIC(18,4) NOT NULL CHECK (investment_m > 0),
  die1 INT NOT NULL CHECK (die1 BETWEEN 1 AND 6),
  die2 INT NOT NULL CHECK (die2 BETWEEN 1 AND 6),
  dice_total INT NOT NULL GENERATED ALWAYS AS (die1 + die2) STORED,
  category TEXT NOT NULL CHECK (category IN ('PROFIT', 'LOSS')),
  percentage INT NOT NULL,
  delta_m NUMERIC(18,4) NOT NULL,
  return_m NUMERIC(18,4) NOT NULL CHECK (return_m >= 0),
  player_balance_before_m NUMERIC(18,4) NOT NULL,
  player_balance_after_m NUMERIC(18,4) NOT NULL,
  bank_balance_before_m NUMERIC(18,4) NOT NULL,
  bank_balance_after_m NUMERIC(18,4) NOT NULL,
  status TEXT NOT NULL DEFAULT 'COMMITTED' CHECK (status IN ('COMMITTED', 'REVERSED')),
  idempotency_key TEXT NOT NULL,
  rng_audit_hash TEXT NOT NULL,
  rule_version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (game_id, idempotency_key),
  CONSTRAINT chk_stock_pct_range CHECK (
    (category = 'PROFIT' AND percentage BETWEEN 20 AND 300) OR
    (category = 'LOSS' AND percentage BETWEEN -100 AND -20)
  )
);

-- ── 11. Business Event & Tax/Penalty Decks + Draw Outcomes ────────────────────
CREATE TABLE IF NOT EXISTS public.game_cards (
  id TEXT NOT NULL,
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  deck_type TEXT NOT NULL CHECK (deck_type IN ('BUSINESS_EVENT', 'TAX')),
  card_number INT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('FIXED', 'RANDOM_RANGE')),
  fixed_amount_m NUMERIC(18,4) CHECK (fixed_amount_m IS NULL OR fixed_amount_m >= 0),
  min_amount_m NUMERIC(18,4) CHECK (min_amount_m IS NULL OR min_amount_m >= 0),
  max_amount_m NUMERIC(18,4) CHECK (max_amount_m IS NULL OR max_amount_m >= 0),
  enabled BOOLEAN NOT NULL DEFAULT true,
  is_proposed BOOLEAN NOT NULL DEFAULT true,
  version INT NOT NULL DEFAULT 1,
  PRIMARY KEY (game_id, id),
  UNIQUE (game_id, deck_type, card_number)
);

CREATE TABLE IF NOT EXISTS public.deck_states (
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  deck_type TEXT NOT NULL CHECK (deck_type IN ('BUSINESS_EVENT', 'TAX')),
  cycle INT NOT NULL DEFAULT 1 CHECK (cycle >= 1),
  shuffled_order JSONB NOT NULL DEFAULT '[]'::jsonb,
  next_index INT NOT NULL DEFAULT 0 CHECK (next_index >= 0),
  total_draws INT NOT NULL DEFAULT 0 CHECK (total_draws >= 0),
  last_shuffle_id TEXT NOT NULL,
  last_shuffled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (game_id, deck_type)
);

CREATE TABLE IF NOT EXISTS public.pending_card_draws (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  deck_type TEXT NOT NULL CHECK (deck_type IN ('BUSINESS_EVENT', 'TAX')),
  card_id TEXT NOT NULL,
  card_number INT NOT NULL,
  card_version INT NOT NULL,
  card_title TEXT NOT NULL,
  card_description TEXT NOT NULL,
  card_mode TEXT NOT NULL CHECK (card_mode IN ('FIXED', 'RANDOM_RANGE')),
  player_id TEXT NOT NULL REFERENCES public.game_players(id),
  board_space INT NOT NULL,
  cycle INT NOT NULL,
  draw_index INT NOT NULL,
  shuffle_id TEXT NOT NULL,
  resolved_amount_m NUMERIC(18,4) NOT NULL CHECK (resolved_amount_m >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.card_draw_history (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  transaction_id TEXT REFERENCES public.transactions(id) ON DELETE SET NULL,
  deck_type TEXT NOT NULL CHECK (deck_type IN ('BUSINESS_EVENT', 'TAX')),
  card_id TEXT NOT NULL,
  card_number INT NOT NULL,
  card_version INT NOT NULL,
  card_title TEXT NOT NULL,
  card_description TEXT NOT NULL,
  card_mode TEXT NOT NULL CHECK (card_mode IN ('FIXED', 'RANDOM_RANGE')),
  player_id TEXT NOT NULL REFERENCES public.game_players(id),
  player_name TEXT NOT NULL,
  board_space INT NOT NULL CHECK (board_space BETWEEN 1 AND 48),
  cycle INT NOT NULL,
  draw_index INT NOT NULL,
  shuffle_id TEXT NOT NULL,
  resolved_amount_m NUMERIC(18,4) NOT NULL CHECK (resolved_amount_m >= 0),
  overridden_by_banker BOOLEAN NOT NULL DEFAULT false,
  player_balance_before_m NUMERIC(18,4) NOT NULL,
  player_balance_after_m NUMERIC(18,4) NOT NULL,
  bank_balance_before_m NUMERIC(18,4) NOT NULL,
  bank_balance_after_m NUMERIC(18,4) NOT NULL,
  status TEXT NOT NULL DEFAULT 'COMMITTED' CHECK (status IN ('COMMITTED', 'REVERSED')),
  idempotency_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (game_id, idempotency_key)
);

-- ── 12. Dice Rolls, Movement & Turn History ───────────────────────────────────
CREATE TABLE IF NOT EXISTS public.turn_history (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES public.game_players(id),
  player_name TEXT NOT NULL,
  round_number INT NOT NULL CHECK (round_number >= 1),
  from_position INT NOT NULL CHECK (from_position BETWEEN 1 AND 48),
  to_position INT NOT NULL CHECK (to_position BETWEEN 1 AND 48),
  die1 INT CHECK (die1 IS NULL OR die1 BETWEEN 1 AND 6),
  die2 INT CHECK (die2 IS NULL OR die2 BETWEEN 1 AND 6),
  passed_start BOOLEAN NOT NULL DEFAULT false,
  landed_on_start BOOLEAN NOT NULL DEFAULT false,
  note TEXT,
  is_manual_correction BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── 13. Completed Games & Winners Summary ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.game_results (
  game_id TEXT PRIMARY KEY REFERENCES public.games(id) ON DELETE CASCADE,
  game_code TEXT NOT NULL UNIQUE,
  game_name TEXT NOT NULL,
  winner_player_id TEXT REFERENCES public.game_players(id) ON DELETE SET NULL,
  winner_name TEXT,
  winner_net_worth_m NUMERIC(18,4),
  final_standings JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_transactions INT NOT NULL DEFAULT 0,
  total_rounds INT NOT NULL DEFAULT 1,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── 14. Audit Logs & Idempotency Cache ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY,
  game_id TEXT REFERENCES public.games(id) ON DELETE CASCADE,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details TEXT NOT NULL,
  reason TEXT,
  tx_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.idempotency_records (
  game_id TEXT NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  response JSONB NOT NULL,
  tx_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (game_id, idempotency_key)
);

-- ── Indexes for Fast Queries, Session Lookup & History Pagination ─────────────
CREATE INDEX IF NOT EXISTS idx_games_code ON public.games(game_code);
CREATE INDEX IF NOT EXISTS idx_games_status_updated ON public.games(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_players_game ON public.game_players(game_id, player_number);
CREATE INDEX IF NOT EXISTS idx_props_game_owner ON public.property_states(game_id, owner_player_id);
CREATE INDEX IF NOT EXISTS idx_own_hist_game_space ON public.property_ownership_history(game_id, space_number, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_upg_hist_game_space ON public.property_upgrade_history(game_id, space_number, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tx_game_seq ON public.transactions(game_id, seq DESC);
CREATE INDEX IF NOT EXISTS idx_tx_game_type_status ON public.transactions(game_id, tx_type, status);
CREATE INDEX IF NOT EXISTS idx_ledger_game_tx ON public.ledger_entries(game_id, transaction_id);
CREATE INDEX IF NOT EXISTS idx_ledger_game_account ON public.ledger_entries(game_id, account_type, account_id);
CREATE INDEX IF NOT EXISTS idx_rent_pay_game ON public.rent_payments(game_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_game_player ON public.stock_investments(game_id, player_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cards_game_deck ON public.game_cards(game_id, deck_type, enabled);
CREATE INDEX IF NOT EXISTS idx_draws_game_created ON public.card_draw_history(game_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_turns_game_created ON public.turn_history(game_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_results_completed ON public.game_results(completed_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_game_created ON public.audit_logs(game_id, created_at DESC);
