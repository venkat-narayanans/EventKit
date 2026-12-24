-- How the app uses app_workspace_state: one row per record, with ids such as
-- "rec:teams:<id>". The old single rows "default" and "auth_accounts" are read once, copied
-- into separate rows, and then left untouched as a backup.
-- certificate_verification_index is not read or written by the app at present.

-- Minimal, ultra-low-cost serverless sync schema for Feztra on Vercel + Supabase Free Tier.
-- Organizer/student bulk data & certificate PNG templates stay local in browser IndexedDB/localStorage.
-- Only essential cross-device workspace state and lightweight certificate verification metadata live here.

CREATE TABLE IF NOT EXISTS public.app_workspace_state (
  id TEXT PRIMARY KEY DEFAULT 'default',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.app_workspace_state ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.certificate_verification_index (
  certificate_code TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  event_title TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  award_role TEXT NOT NULL,
  batch_type TEXT NOT NULL CHECK (batch_type IN ('participation', 'winner')),
  team_name TEXT NOT NULL DEFAULT '',
  college_name TEXT NOT NULL DEFAULT '',
  project_title TEXT,
  leaderboard_place TEXT,
  issue_date TEXT NOT NULL,
  verification_hash TEXT NOT NULL,
  verification_url TEXT NOT NULL DEFAULT '',
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.certificate_verification_index ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_cert_verify_event_id
  ON public.certificate_verification_index (event_id);

DROP POLICY IF EXISTS "cert_verify_public_read" ON public.certificate_verification_index;
CREATE POLICY "cert_verify_public_read"
  ON public.certificate_verification_index
  FOR SELECT
  TO anon, authenticated
  USING (TRUE);
