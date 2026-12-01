CREATE TABLE IF NOT EXISTS public.quiz_exam_periods (
  chapter_id integer PRIMARY KEY REFERENCES public.chapters(id) ON DELETE CASCADE,
  opens_at timestamptz,
  closes_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT quiz_exam_periods_valid_range
    CHECK (opens_at IS NULL OR closes_at IS NULL OR opens_at < closes_at)
);

ALTER TABLE public.quiz_exam_periods ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF to_regclass('public.app_settings') IS NOT NULL THEN
    EXECUTE $migration$
      INSERT INTO public.quiz_exam_periods (chapter_id, opens_at, closes_at)
      SELECT
        periods.chapter_key::integer,
        NULLIF(periods.period->>'opens_at', '')::timestamptz,
        NULLIF(periods.period->>'closes_at', '')::timestamptz
      FROM public.app_settings AS settings
      CROSS JOIN LATERAL jsonb_each(settings.setting_value::jsonb) AS periods(chapter_key, period)
      WHERE settings.setting_key = 'quiz_schedules'
        AND periods.chapter_key ~ '^[0-9]+$'
      ON CONFLICT (chapter_id) DO NOTHING
    $migration$;
  END IF;
EXCEPTION WHEN others THEN
  RAISE WARNING 'Could not migrate legacy quiz schedules: %', SQLERRM;
END $$;
