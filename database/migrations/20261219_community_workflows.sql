-- F12 / F14. Apply on PostgreSQL before deploying with DB_SYNC disabled.
BEGIN;
ALTER TABLE food_reports ADD COLUMN IF NOT EXISTS "inspectorId" integer,
  ADD COLUMN IF NOT EXISTS history text;
ALTER TABLE community_content_flags ALTER COLUMN "postId" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "reviewId" integer REFERENCES food_reviews(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS community_review_reporter
  ON community_content_flags ("reviewId", "userId");
CREATE TABLE IF NOT EXISTS moderation_actions (
  id serial PRIMARY KEY,
  "adminId" integer NOT NULL,
  "targetId" integer NOT NULL,
  target varchar(12) NOT NULL,
  action varchar(12) NOT NULL,
  reason varchar(300) NOT NULL,
  "flagId" integer,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
COMMIT;
