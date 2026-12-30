/**
 * Server-side Supabase PostgreSQL client, credential detection, and schema health checks.
 * Supports BOTH legacy JWT keys (eyJ...) and new Supabase sb_publishable_ / sb_secret_ key formats.
 * NEVER import or expose SUPABASE_SERVICE_ROLE_KEY in frontend code.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type KeyFormat = 'legacy_jwt' | 'sb_secret' | 'sb_publishable' | 'custom' | 'missing';

export interface SupabaseKeyDiagnostics {
  supabaseConfigured: boolean;
  supabaseUrlSet: boolean;
  supabaseAnonSet: boolean;
  supabaseServiceSet: boolean;
  urlHost: string | null;
  anonKeyFormat: KeyFormat;
  serviceKeyFormat: KeyFormat;
}

function detectKeyFormat(val: string | undefined, expected: 'anon' | 'service'): KeyFormat {
  const v = val?.trim();
  if (!v) return 'missing';
  if (v.startsWith('sb_secret_')) return 'sb_secret';
  if (v.startsWith('sb_publishable_')) return 'sb_publishable';
  if (v.startsWith('eyJ') && v.split('.').length === 3) return 'legacy_jwt';
  return expected === 'service' ? 'custom' : 'custom';
}

export function getSupabaseCredentials() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim();
  return { url, anonKey, serviceKey };
}

export function getSupabaseDiagnostics(): SupabaseKeyDiagnostics {
  const { url, anonKey, serviceKey } = getSupabaseCredentials();
  let urlHost: string | null = null;
  if (url) {
    try {
      urlHost = new URL(url).host;
    } catch {
      urlHost = 'invalid-url';
    }
  }
  const supabaseUrlSet = Boolean(url && urlHost && urlHost !== 'invalid-url');
  const supabaseAnonSet = Boolean(anonKey);
  const supabaseServiceSet = Boolean(serviceKey);
  return {
    supabaseConfigured: supabaseUrlSet && supabaseServiceSet,
    supabaseUrlSet,
    supabaseAnonSet,
    supabaseServiceSet,
    urlHost,
    anonKeyFormat: detectKeyFormat(anonKey, 'anon'),
    serviceKeyFormat: detectKeyFormat(serviceKey, 'service'),
  };
}

let adminClient: SupabaseClient | null = null;
let cachedCredKey = '';

export function getSupabaseAdmin(): SupabaseClient | null {
  const { url, serviceKey } = getSupabaseCredentials();
  if (!url || !serviceKey) return null;
  const key = `${url}::${serviceKey}`;
  if (adminClient && cachedCredKey === key) return adminClient;

  adminClient = createClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        'x-application-name': 'this-is-business-server',
      },
    },
  });
  cachedCredKey = key;
  return adminClient;
}

export const EXPECTED_TABLES = [
  'board_spaces',
  'games',
  'banker_settings',
  'bank_accounts',
  'rent_rules',
  'rule_versions',
  'game_players',
  'property_states',
  'property_ownership_history',
  'property_upgrade_history',
  'transactions',
  'ledger_entries',
  'rent_payments',
  'stock_investments',
  'game_cards',
  'deck_states',
  'pending_card_draws',
  'card_draw_history',
  'turn_history',
  'game_results',
  'audit_logs',
  'idempotency_records',
] as const;

export interface SchemaInspectionResult {
  connected: boolean;
  error?: string;
  diagnostics: SupabaseKeyDiagnostics;
  tables: Record<string, { exists: boolean; count?: number; error?: string }>;
  missingTables: string[];
  hasLegacySchemaMismatch: boolean;
  legacyHints: string[];
}

export async function inspectSupabaseSchema(): Promise<SchemaInspectionResult> {
  const diagnostics = getSupabaseDiagnostics();
  const client = getSupabaseAdmin();
  if (!client) {
    return {
      connected: false,
      error: 'Supabase URL or Service Role / Secret Key is missing.',
      diagnostics,
      tables: {},
      missingTables: [...EXPECTED_TABLES],
      hasLegacySchemaMismatch: false,
      legacyHints: [],
    };
  }

  const tables: Record<string, { exists: boolean; count?: number; error?: string }> = {};
  const missingTables: string[] = [];
  const legacyHints: string[] = [];

  await Promise.all(
    EXPECTED_TABLES.map(async (table) => {
      try {
        const { count, error } = await client.from(table).select('*', { count: 'exact', head: true });
        if (error) {
          tables[table] = { exists: false, error: error.message };
          missingTables.push(table);
        } else {
          tables[table] = { exists: true, count: count ?? 0 };
        }
      } catch (err) {
        tables[table] = { exists: false, error: err instanceof Error ? err.message : String(err) };
        missingTables.push(table);
      }
    })
  );

  // Check if games table has updated columns (game_code, last_saved_at, winner_player_id)
  if (tables.games?.exists) {
    const { error: colErr } = await client
      .from('games')
      .select('id, game_code, last_saved_at, winner_player_id')
      .limit(1);
    if (colErr) {
      legacyHints.push(`games column check: ${colErr.message}`);
    }
  }

  // Check if transactions table has affected_player_ids / summary (legacy vs updated)
  if (tables.transactions?.exists) {
    const { error: txColErr } = await client
      .from('transactions')
      .select('id, seq, affected_player_ids, performed_by')
      .limit(1);
    if (txColErr) {
      legacyHints.push(`transactions column check: ${txColErr.message}`);
    }
  }

  const anyExists = Object.values(tables).some((t) => t.exists);
  return {
    connected: anyExists || missingTables.length < EXPECTED_TABLES.length,
    diagnostics,
    tables,
    missingTables,
    hasLegacySchemaMismatch: legacyHints.length > 0 || missingTables.length > 0,
    legacyHints,
  };
}
