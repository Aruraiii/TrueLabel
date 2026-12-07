-- N5 community portal. Review and apply on a development database first.
BEGIN;
CREATE TABLE IF NOT EXISTS community_posts (
  id SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  "productId" INTEGER REFERENCES food_products(id) ON DELETE SET NULL,
  kind VARCHAR(20) NOT NULL CHECK (kind IN ('experience','question')),
  title VARCHAR(150) NOT NULL,
  body TEXT NOT NULL,
  tags VARCHAR(300) NOT NULL DEFAULT '',
  "photoData" TEXT,
  "photoMime" VARCHAR(30),
  resolved BOOLEAN NOT NULL DEFAULT FALSE,
  visibility VARCHAR(20) NOT NULL DEFAULT 'visible' CHECK (visibility IN ('visible','hidden')),
  "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_community_posts_visibility ON community_posts(visibility);
CREATE TABLE IF NOT EXISTS community_comments (
  id SERIAL PRIMARY KEY,
  "postId" INTEGER NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  "parentCommentId" INTEGER NULL REFERENCES community_comments(id) ON DELETE CASCADE,
  "userId" INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  visibility VARCHAR(20) NOT NULL DEFAULT 'visible' CHECK (visibility IN ('visible','hidden')),
  "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE community_comments ADD COLUMN IF NOT EXISTS "parentCommentId" INTEGER NULL REFERENCES community_comments(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_community_comments_post ON community_comments("postId");
CREATE INDEX IF NOT EXISTS idx_community_comments_parent ON community_comments("parentCommentId");
CREATE TABLE IF NOT EXISTS community_reactions (
  id SERIAL PRIMARY KEY,
  "postId" INTEGER NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  "userId" INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("postId", "userId")
);
CREATE TABLE IF NOT EXISTS community_content_flags (
  id SERIAL PRIMARY KEY,
  "postId" INTEGER NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  "commentKey" INTEGER NOT NULL DEFAULT 0,
  "userId" INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason VARCHAR(500) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("postId", "commentKey", "userId")
);
COMMIT;
