-- Feature F21: Formulation & Label Change Tracking
-- Feature N6: Health & Food Blog/Vlog
-- Idempotent PostgreSQL / Supabase migration

CREATE TABLE IF NOT EXISTS food_product_versions (
  id SERIAL PRIMARY KEY,
  "productId" INTEGER NOT NULL REFERENCES food_products(id) ON DELETE CASCADE,
  "versionNumber" INTEGER NOT NULL,
  "changeSummary" TEXT NULL,
  "ingredientsJson" TEXT NOT NULL,
  "nutritionFactsJson" TEXT NOT NULL,
  "dietaryTagsJson" TEXT NULL,
  "servingSize" DOUBLE PRECISION NOT NULL DEFAULT 100,
  "servingUnit" VARCHAR(20) NOT NULL DEFAULT 'g',
  "qualityScore" DOUBLE PRECISION NULL,
  "scoreSnapshotId" INTEGER NULL,
  "changedById" INTEGER NULL,
  "changedByName" VARCHAR(150) NULL,
  "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_food_product_versions_product_version UNIQUE ("productId", "versionNumber")
);

CREATE INDEX IF NOT EXISTS idx_food_product_versions_product_id
  ON food_product_versions ("productId");

CREATE TABLE IF NOT EXISTS blog_categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  slug VARCHAR(120) NOT NULL UNIQUE,
  description TEXT NULL,
  "createdAt" TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS blog_posts (
  id SERIAL PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  slug VARCHAR(220) NOT NULL UNIQUE,
  summary TEXT NOT NULL,
  body TEXT NOT NULL,
  "postType" VARCHAR(20) NOT NULL DEFAULT 'article',
  "rawVideoUrl" TEXT NULL,
  "embedUrl" TEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  "scheduledAt" TIMESTAMP NULL,
  "publishedAt" TIMESTAMP NULL,
  "authorId" INTEGER NOT NULL,
  "authorName" VARCHAR(150) NOT NULL,
  "categoryId" INTEGER NULL REFERENCES blog_categories(id) ON DELETE SET NULL,
  "relatedProductIds" TEXT NULL,
  "viewCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_blog_posts_status ON blog_posts (status);
CREATE INDEX IF NOT EXISTS idx_blog_posts_scheduled_at ON blog_posts ("scheduledAt");
CREATE INDEX IF NOT EXISTS idx_blog_posts_published_at ON blog_posts ("publishedAt");
CREATE INDEX IF NOT EXISTS idx_blog_posts_category_id ON blog_posts ("categoryId");
