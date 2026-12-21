CREATE TABLE IF NOT EXISTS public.christmas_wheel_results (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  day_number INT NOT NULL CHECK (day_number BETWEEN 1 AND 7),
  wheel_slot INT NOT NULL CHECK (wheel_slot BETWEEN 0 AND 6),
  reward_type TEXT NOT NULL,
  reward_message TEXT NOT NULL,
  bonus_amount INT NOT NULL DEFAULT 0,
  unlock_day_number INT CHECK (unlock_day_number BETWEEN 1 AND 7),
  recharge_amount INT NOT NULL DEFAULT 0,
  bonus_claimed BOOLEAN NOT NULL DEFAULT FALSE,
  unlock_used BOOLEAN NOT NULL DEFAULT FALSE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, day_number)
);

ALTER TABLE public.christmas_wheel_results ENABLE ROW LEVEL SECURITY;
