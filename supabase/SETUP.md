# Supabase PostgreSQL Setup Guide — THIS IS BUSINESS

1. Create a new Supabase project at https://supabase.com (or open your existing project).
2. Open **SQL Editor → New Query** and run these files in exact order:
   1. `supabase/migrations/001_schema.sql`
   2. `supabase/migrations/002_rls.sql`
   3. `supabase/migrations/003_rpcs.sql`
   4. `supabase/seed.sql`
3. Copy your project credentials from **Supabase Dashboard → Project Settings → API**:
   - `SUPABASE_URL` — Project URL (e.g. `https://xxxxx.supabase.co`)
   - `SUPABASE_ANON_KEY` — Project API `anon` / `public` key
   - `SUPABASE_SERVICE_ROLE_KEY` — Project API `service_role` / `secret` key (**server-side only — never expose in frontend code**)
4. Add those three variables in **Google AI Studio → Secrets** (or your deployment environment variables).
5. Security model:
   - Row Level Security (RLS) is enabled on all tables; direct client writes are blocked.
   - All financial writes run atomically through the Express server using `SUPABASE_SERVICE_ROLE_KEY`.
   - Players join sessions using a unique game code (no registration required).
   - Multi-device sync uses session-isolated Supabase Realtime Broadcast channels triggered only after the server confirms the database commit.
6. After credentials are configured, the migration script will back up `data/db.json`, migrate all existing games/players/properties/transactions into Supabase without duplicates, verify record counts and ledger balance, and switch Supabase to the primary database.
