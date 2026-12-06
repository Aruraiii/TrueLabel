-- TrueLabel Feature N4 Migration (PostgreSQL / Supabase)
-- Creates diet_templates, diet_plans, and diet_plan_items tables. Safe to re-run (IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS diet_templates (
  id SERIAL PRIMARY KEY,
  "templateKey" VARCHAR(80) NOT NULL UNIQUE,
  "templateType" VARCHAR(30) NOT NULL DEFAULT 'overall_weekly',
  name VARCHAR(150) NOT NULL,
  "goalType" VARCHAR(30) NOT NULL DEFAULT 'maintenance',
  description TEXT NOT NULL,
  "calorieAdjustment" INTEGER NOT NULL DEFAULT 0,
  "proteinPct" INTEGER NOT NULL DEFAULT 25,
  "carbsPct" INTEGER NOT NULL DEFAULT 50,
  "fatPct" INTEGER NOT NULL DEFAULT 25,
  "sourceCitation" VARCHAR(255) NOT NULL,
  "reviewStatus" VARCHAR(30) NOT NULL DEFAULT 'approved',
  "reviewedByRole" VARCHAR(50) NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS diet_plans (
  id SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL,
  "templateId" INTEGER NULL,
  "planType" VARCHAR(30) NOT NULL DEFAULT 'overall_weekly',
  goal VARCHAR(30) NOT NULL DEFAULT 'maintenance',
  bmr INTEGER NOT NULL,
  tdee INTEGER NOT NULL,
  "targetCalories" INTEGER NOT NULL,
  "targetProteinGrams" INTEGER NOT NULL,
  "targetCarbsGrams" INTEGER NOT NULL,
  "targetFatGrams" INTEGER NOT NULL,
  "formulaDescription" TEXT NOT NULL,
  "startDate" VARCHAR(20) NOT NULL,
  "endDate" VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  "adherencePercentage" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "adherenceSource" VARCHAR(30) NOT NULL DEFAULT 'meal_checkoff',
  "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_diet_plans_user_status
  ON diet_plans ("userId", status, "createdAt" DESC);

CREATE TABLE IF NOT EXISTS diet_plan_items (
  id SERIAL PRIMARY KEY,
  "dietPlanId" INTEGER NOT NULL REFERENCES diet_plans(id) ON DELETE CASCADE,
  "dayOfWeek" INTEGER NOT NULL,
  "mealSlot" VARCHAR(20) NOT NULL,
  "productId" INTEGER NULL,
  "productNameSnapshot" VARCHAR(200) NOT NULL,
  "productCategorySnapshot" VARCHAR(100) NOT NULL,
  "portionGrams" DOUBLE PRECISION NOT NULL,
  "servingUnit" VARCHAR(16) NOT NULL DEFAULT 'g',
  calories DOUBLE PRECISION NOT NULL,
  "proteinGrams" DOUBLE PRECISION NOT NULL,
  "carbsGrams" DOUBLE PRECISION NOT NULL,
  "fatGrams" DOUBLE PRECISION NOT NULL,
  "isSwapped" BOOLEAN NOT NULL DEFAULT FALSE,
  "originalProductId" INTEGER NULL,
  "originalProductName" VARCHAR(200) NULL,
  "isCompleted" BOOLEAN NOT NULL DEFAULT FALSE,
  "completedAt" VARCHAR(40) NULL
);

CREATE INDEX IF NOT EXISTS idx_diet_plan_items_plan_day
  ON diet_plan_items ("dietPlanId", "dayOfWeek");
