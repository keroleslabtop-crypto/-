CREATE TABLE IF NOT EXISTS public.christmas_admin_config (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  config_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.christmas_admin_config ENABLE ROW LEVEL SECURITY;
