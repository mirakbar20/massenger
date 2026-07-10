-- Drop existing constraints on username to allow changes
DO $$
BEGIN
  -- Drop unique constraint if exists
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_username_key') THEN
    ALTER TABLE public.profiles DROP CONSTRAINT profiles_username_key;
  END IF;
  -- Make username nullable
  ALTER TABLE public.profiles ALTER COLUMN username DROP NOT NULL;
END $$;

-- Re-add unique constraint that allows nulls
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_username_unique ON public.profiles (username) WHERE username IS NOT NULL;
