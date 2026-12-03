-- TrueLabel Performance & Trigram Search Indexes (PostgreSQL / Supabase)
-- Safe to run repeatedly (idempotent IF NOT EXISTS guards).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. Precomputed F04 score breakdown read-model column (eliminates recompute-on-GET)
ALTER TABLE food_products
  ADD COLUMN IF NOT EXISTS "scoreBreakdownJson" TEXT NULL;

-- 2. Scan history timezone-safe epoch column
ALTER TABLE food_scan_history
  ADD COLUMN IF NOT EXISTS "checkedAtEpoch" DOUBLE PRECISION NULL;

-- 3. Trigram GIN indexes for fast substring LIKE/ILIKE search on catalog & rules
CREATE INDEX IF NOT EXISTS idx_food_products_name_trgm
  ON food_products USING gin (LOWER(name) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_food_products_brand_trgm
  ON food_products USING gin (LOWER(brand) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_food_rules_name_trgm
  ON food_rules USING gin (LOWER(name) gin_trgm_ops);

-- 4. Composite B-tree indexes for hot filtered/sorted queries
CREATE INDEX IF NOT EXISTS idx_food_products_status_cat_score
  ON food_products (status, category, "qualityScore" DESC);

CREATE INDEX IF NOT EXISTS idx_food_score_snapshots_prod_latest
  ON food_score_snapshots ("productId", "createdAt" DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_food_reviews_prod_vis_created
  ON food_reviews ("productId", visibility, "createdAt" DESC);

CREATE INDEX IF NOT EXISTS idx_food_reports_prod_status
  ON food_reports ("productId", status, "createdAt" DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read_created
  ON notifications ("userId", "isRead", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS idx_scan_history_user_checked
  ON food_scan_history ("userId", "checkedAt" DESC, id DESC);
