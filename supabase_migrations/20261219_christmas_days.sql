-- ================================================================
-- إضافة 7 أيام كريسماس (نسخة 5) - Supabase Migration
-- ================================================================

CREATE TABLE IF NOT EXISTS public.christmas_days (
  day_number INT PRIMARY KEY CHECK (day_number BETWEEN 1 AND 7),
  title TEXT NOT NULL,
  subtitle TEXT,
  text_content TEXT NOT NULL,
  video_url TEXT,
  video_title TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.christmas_questions (
  id BIGSERIAL PRIMARY KEY,
  day_number INT CHECK (day_number IS NULL OR day_number BETWEEN 1 AND 7),
  text TEXT NOT NULL,
  options_json JSONB NOT NULL,
  correct_option_id TEXT NOT NULL,
  points INT NOT NULL DEFAULT 10,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.christmas_user_questions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  day_number INT NOT NULL CHECK (day_number BETWEEN 1 AND 7),
  question_id BIGINT NOT NULL REFERENCES public.christmas_questions(id),
  wheel_slot INT NOT NULL CHECK (wheel_slot BETWEEN 0 AND 6),
  status TEXT NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned', 'in_progress', 'finished')),
  options_order JSONB,
  questions_data_json JSONB,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  selected_option_id TEXT,
  is_correct BOOLEAN,
  points_awarded INT NOT NULL DEFAULT 0,
  UNIQUE (user_id, day_number),
  UNIQUE (user_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_christmas_uq_user_day
  ON public.christmas_user_questions (user_id, day_number);

CREATE TABLE IF NOT EXISTS public.christmas_day_settings (
  day_number INT PRIMARY KEY CHECK (day_number BETWEEN 1 AND 7),
  is_open BOOLEAN NOT NULL DEFAULT FALSE,
  answers_open BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.christmas_admin_log (
  id BIGSERIAL PRIMARY KEY,
  admin_user_id BIGINT,
  admin_username TEXT,
  action TEXT NOT NULL,
  details_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.christmas_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.christmas_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.christmas_user_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.christmas_day_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.christmas_admin_log ENABLE ROW LEVEL SECURITY;

INSERT INTO public.app_settings (setting_key, setting_value)
VALUES
  ('christmas_enabled', 'true'),
  ('christmas_sound_url', '')
ON CONFLICT (setting_key) DO NOTHING;

INSERT INTO public.christmas_day_settings (day_number, is_open, answers_open)
VALUES
  (1, FALSE, TRUE),
  (2, FALSE, TRUE),
  (3, FALSE, TRUE),
  (4, FALSE, TRUE),
  (5, FALSE, TRUE),
  (6, FALSE, TRUE),
  (7, FALSE, TRUE)
ON CONFLICT (day_number) DO NOTHING;
