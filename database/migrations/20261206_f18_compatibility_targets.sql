-- TrueLabel Feature F18 Migration (PostgreSQL / Supabase)
-- Adds extended compatibility nutrient target columns to preference_profiles.
ALTER TABLE preference_profiles
  ADD COLUMN IF NOT EXISTS "maxSaturatedFatPerServing" DOUBLE PRECISION NULL,
  ADD COLUMN IF NOT EXISTS "minFiberPerServing" DOUBLE PRECISION NULL;
