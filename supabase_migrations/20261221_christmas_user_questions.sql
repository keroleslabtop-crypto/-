CREATE TABLE IF NOT EXISTS public.christmas_user_questions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  day_number INT NOT NULL CHECK (day_number BETWEEN 1 AND 7),
  question_id BIGINT NOT NULL,
  wheel_slot INT NOT NULL CHECK (wheel_slot BETWEEN 0 AND 6),
  status TEXT NOT NULL DEFAULT 'assigned'
    CHECK (status IN ('assigned', 'in_progress', 'finished')),
  options_order JSONB,
  questions_data_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  selected_option_id TEXT,
  is_correct BOOLEAN,
  points_awarded INT NOT NULL DEFAULT 0,
  UNIQUE (user_id, day_number)
);

ALTER TABLE public.christmas_user_questions
  DROP CONSTRAINT IF EXISTS christmas_user_questions_question_id_fkey;

CREATE INDEX IF NOT EXISTS idx_christmas_user_questions_user_status
  ON public.christmas_user_questions (user_id, status);

ALTER TABLE public.christmas_user_questions ENABLE ROW LEVEL SECURITY;
