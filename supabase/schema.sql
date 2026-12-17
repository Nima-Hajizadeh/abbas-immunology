-- =============================================================================
-- Abbas Immunology PWA — Supabase PostgreSQL Schema with Row-Level Security
-- Run this SQL once in Supabase SQL Editor, then configure VITE_SUPABASE_URL
-- and VITE_SUPABASE_ANON_KEY in your build environment.
-- =============================================================================

-- 1. QBank Attempts & Wrong Bank
CREATE TABLE IF NOT EXISTS public.qbank_attempts (
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question_id   TEXT NOT NULL,
  chapter_code  TEXT NOT NULL,
  is_correct    BOOLEAN NOT NULL DEFAULT FALSE,
  in_wrong_bank BOOLEAN NOT NULL DEFAULT FALSE,
  payload       JSONB NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_qbank_attempts_user_updated
  ON public.qbank_attempts (user_id, updated_at DESC);

-- 2. FSRS Smart Review Cards
CREATE TABLE IF NOT EXISTS public.fsrs_cards (
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  card_id       TEXT NOT NULL,
  chapter_code  TEXT NOT NULL,
  due_at        TIMESTAMPTZ NOT NULL,
  payload       JSONB NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, card_id)
);

CREATE INDEX IF NOT EXISTS idx_fsrs_cards_user_due
  ON public.fsrs_cards (user_id, due_at ASC);

-- 3. Study Progress (Scroll positions & Pomodoro logs)
CREATE TABLE IF NOT EXISTS public.study_progress (
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  progress_id   TEXT NOT NULL,
  kind          TEXT NOT NULL,
  payload       JSONB NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, progress_id)
);

-- 4. Chapter Highlights & Personal Annotations
CREATE TABLE IF NOT EXISTS public.annotations (
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  annotation_id TEXT NOT NULL,
  chapter_code  TEXT NOT NULL,
  block_id      TEXT NOT NULL,
  payload       JSONB NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, annotation_id)
);

CREATE INDEX IF NOT EXISTS idx_annotations_user_chapter
  ON public.annotations (user_id, chapter_code);

-- 4b. Smart Chapter Bookmarks
CREATE TABLE IF NOT EXISTS public.bookmarks (
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bookmark_id   TEXT NOT NULL,
  chapter_code  TEXT NOT NULL,
  heading_id    TEXT NOT NULL,
  payload       JSONB NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, bookmark_id)
);

CREATE INDEX IF NOT EXISTS idx_bookmarks_user_chapter
  ON public.bookmarks (user_id, chapter_code);

-- 4c. Per-User Appearance & Study Preferences
CREATE TABLE IF NOT EXISTS public.user_prefs (
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pref_key      TEXT NOT NULL,
  payload       JSONB NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, pref_key)
);

-- 5. Keepalive Health Table (for scheduled ping anti-pause job)
CREATE TABLE IF NOT EXISTS public.health_ping (
  id         INTEGER PRIMARY KEY DEFAULT 1,
  pinged_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.health_ping (id, pinged_at)
VALUES (1, NOW())
ON CONFLICT (id) DO NOTHING;

-- =============================================================================
-- Row-Level Security (RLS) Policies — Strict Per-User Isolation
-- =============================================================================
ALTER TABLE public.qbank_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fsrs_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.annotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.health_ping ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "qbank_attempts_owner_all" ON public.qbank_attempts;
CREATE POLICY "qbank_attempts_owner_all"
  ON public.qbank_attempts
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "fsrs_cards_owner_all" ON public.fsrs_cards;
CREATE POLICY "fsrs_cards_owner_all"
  ON public.fsrs_cards
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "study_progress_owner_all" ON public.study_progress;
CREATE POLICY "study_progress_owner_all"
  ON public.study_progress
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "annotations_owner_all" ON public.annotations;
CREATE POLICY "annotations_owner_all"
  ON public.annotations
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "bookmarks_owner_all" ON public.bookmarks;
CREATE POLICY "bookmarks_owner_all"
  ON public.bookmarks
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_prefs_owner_all" ON public.user_prefs;
CREATE POLICY "user_prefs_owner_all"
  ON public.user_prefs
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "health_ping_anon_read" ON public.health_ping;
CREATE POLICY "health_ping_anon_read"
  ON public.health_ping
  FOR SELECT
  USING (true);
