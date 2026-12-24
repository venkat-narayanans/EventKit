-- NOT IN USE. The app stores its data in public.app_workspace_state (see 002), one row per
-- record. This file is a design for a later move to separate tables. It has not been applied
-- to the live database and does not cover newer features (checkpoints, mentors, volunteers).
-- =============================================================================
-- Feztra MULTI-TENANT SCHEMA & ROW-LEVEL SECURITY (POSTGRES / SUPABASE)
-- Normalized to eliminate base64/template duplication and enforce strict RBAC.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. ORGANIZER PROFILES
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  institution TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'single', 'pro', 'enterprise')),
  plan_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. SUBSCRIPTION & PAYMENT LEDGER
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  plan TEXT NOT NULL CHECK (plan IN ('single', 'pro', 'enterprise')),
  amount_paise INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'captured', 'failed', 'refunded')),
  razorpay_order_id TEXT UNIQUE,
  razorpay_payment_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. EVENTS
CREATE TABLE IF NOT EXISTS public.events (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  fest_id TEXT NOT NULL DEFAULT 'default-fest',
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  tagline TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  accent_color TEXT NOT NULL DEFAULT '#2563eb',
  venue TEXT NOT NULL,
  start_date TIMESTAMPTZ NOT NULL,
  end_date TIMESTAMPTZ NOT NULL,
  registration_deadline TIMESTAMPTZ NOT NULL,
  team_size_min INTEGER NOT NULL DEFAULT 1,
  team_size_max INTEGER NOT NULL DEFAULT 4,
  max_teams INTEGER NOT NULL DEFAULT 50,
  is_paid BOOLEAN NOT NULL DEFAULT FALSE,
  ticket_price INTEGER NOT NULL DEFAULT 0,
  upi_id TEXT,
  prizes JSONB NOT NULL DEFAULT '{}'::jsonb,
  rules JSONB NOT NULL DEFAULT '[]'::jsonb,
  leaderboard_finalized BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. EVENT STAFF RBAC (Volunteers, Co-Organizers, Judges)
CREATE TABLE IF NOT EXISTS public.event_staff (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id TEXT NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('coordinator', 'gate_volunteer', 'judge')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, email)
);

-- 5. REGISTERED TEAMS & MEMBERS
CREATE TABLE IF NOT EXISTS public.teams (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  team_name TEXT NOT NULL,
  leader_name TEXT NOT NULL,
  leader_email TEXT NOT NULL,
  college_name TEXT NOT NULL,
  members JSONB NOT NULL DEFAULT '[]'::jsonb,
  ticket_id TEXT NOT NULL UNIQUE,
  payment_status TEXT NOT NULL DEFAULT 'free' CHECK (payment_status IN ('free', 'pending', 'verified')),
  utr_number TEXT,
  checked_in BOOLEAN NOT NULL DEFAULT FALSE,
  checked_in_at TIMESTAMPTZ,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. MILESTONE SUBMISSIONS & GIT AUDIT
CREATE TABLE IF NOT EXISTS public.milestone_submissions (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  team_id TEXT NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  phase SMALLINT NOT NULL CHECK (phase IN (1, 2, 3)),
  problem_statement TEXT NOT NULL,
  tech_stack JSONB NOT NULL DEFAULT '[]'::jsonb,
  github_repo_url TEXT NOT NULL,
  live_demo_url TEXT,
  presentation_deck_url TEXT,
  commits_count INTEGER NOT NULL DEFAULT 0,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (team_id, phase)
);

-- 7. RUBRICS & MULTI-JUDGE SCORES
CREATE TABLE IF NOT EXISTS public.rubric_dimensions (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  weight_percentage NUMERIC(5,2) NOT NULL,
  max_points INTEGER NOT NULL DEFAULT 10
);

CREATE TABLE IF NOT EXISTS public.judge_scores (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  team_id TEXT NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  judge_name TEXT NOT NULL,
  judge_user_id UUID REFERENCES auth.users(id),
  scores JSONB NOT NULL,
  total_raw NUMERIC(6,2) NOT NULL,
  normalized_score NUMERIC(6,2),
  feedback TEXT,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, team_id, judge_name)
);

-- 8. NORMALIZED CERTIFICATE TEMPLATES (Stored ONCE per design version, zero duplication)
CREATE TABLE IF NOT EXISTS public.certificate_templates (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  background_url TEXT NOT NULL DEFAULT '',
  background_color TEXT,
  border_style TEXT,
  border_color TEXT,
  accent_color TEXT,
  elements JSONB NOT NULL DEFAULT '[]'::jsonb,
  width INTEGER NOT NULL DEFAULT 1200,
  height INTEGER NOT NULL DEFAULT 850,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. ISSUED CERTIFICATES (Lightweight rows referencing template_id)
CREATE TABLE IF NOT EXISTS public.certificates (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL REFERENCES public.certificate_templates(id),
  batch_type TEXT NOT NULL CHECK (batch_type IN ('participation', 'winner')),
  recipient_name TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  team_name TEXT NOT NULL,
  college_name TEXT NOT NULL,
  award_role TEXT NOT NULL,
  project_title TEXT,
  leaderboard_place TEXT,
  leaderboard_rank INTEGER,
  certificate_code TEXT NOT NULL UNIQUE,
  verification_hash TEXT NOT NULL,
  issue_date DATE NOT NULL,
  email_sent_at TIMESTAMPTZ,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- ROW-LEVEL SECURITY (RLS) POLICIES
-- =============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.milestone_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rubric_dimensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.judge_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;

-- Profiles: owners can view and update only their own profile
CREATE POLICY "profiles_own_read" ON public.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "profiles_own_update" ON public.profiles FOR UPDATE USING (auth.uid() = id);

-- Subscriptions: user can view their own subscriptions
CREATE POLICY "subscriptions_own_read" ON public.subscriptions FOR SELECT USING (auth.uid() = user_id);

-- Events: public catalog readable for student portal; write access restricted to owner
CREATE POLICY "events_public_read" ON public.events FOR SELECT USING (TRUE);
CREATE POLICY "events_owner_write" ON public.events FOR ALL USING (auth.uid() = owner_id);

-- Helper check: is caller owner or assigned staff for an event
CREATE OR REPLACE FUNCTION public.is_event_manager(target_event_id TEXT)
RETURNS BOOLEAN
LANGUAGE SQL
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.events e WHERE e.id = target_event_id AND e.owner_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM public.event_staff s WHERE s.event_id = target_event_id AND s.user_id = auth.uid()
  );
$$;

-- Teams: event managers can view/update; public student portal inserts new registrations
CREATE POLICY "teams_manager_all" ON public.teams FOR ALL USING (public.is_event_manager(event_id));
CREATE POLICY "teams_public_register" ON public.teams FOR INSERT WITH CHECK (TRUE);

-- Submissions, Rubrics, Judge Scores, Templates: manager/staff access
CREATE POLICY "submissions_manager_all" ON public.milestone_submissions FOR ALL USING (public.is_event_manager(event_id));
CREATE POLICY "rubrics_manager_all" ON public.rubric_dimensions FOR ALL USING (public.is_event_manager(event_id));
CREATE POLICY "scores_manager_all" ON public.judge_scores FOR ALL USING (public.is_event_manager(event_id));
CREATE POLICY "templates_public_verify_read" ON public.certificate_templates FOR SELECT USING (TRUE);
CREATE POLICY "templates_manager_write" ON public.certificate_templates FOR ALL USING (public.is_event_manager(event_id));

-- Certificates: public verification lookup by code, manager write access
CREATE POLICY "certificates_public_verify_read" ON public.certificates FOR SELECT USING (TRUE);
CREATE POLICY "certificates_manager_write" ON public.certificates FOR ALL USING (public.is_event_manager(event_id));
