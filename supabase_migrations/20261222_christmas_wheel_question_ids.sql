ALTER TABLE public.christmas_wheel_results
ADD COLUMN IF NOT EXISTS question_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
