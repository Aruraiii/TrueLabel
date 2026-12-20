import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import * as dotenv from 'dotenv';
import * as pg from 'pg';
import { User } from '../areas/identity/models/user.entity';
import { FoodProduct } from '../areas/food-catalog/models/food-product.entity';
import { Ingredient } from '../areas/food-catalog/models/ingredient.entity';
import { NutritionFact } from '../areas/food-catalog/models/nutrition-fact.entity';
import { ScoringConfig } from '../areas/food-catalog/models/scoring-config.entity';
import { FoodScoreSnapshot } from '../areas/food-catalog/models/food-score-snapshot.entity';
import { FoodProductVersion } from '../areas/food-catalog/models/food-product-version.entity';
import { PreferenceProfile } from '../areas/personal-food/models/preference-profile.entity';
import { WatchlistItem } from '../areas/personal-food/models/watchlist-item.entity';
import { FoodScanHistory } from '../areas/personal-food/models/food-scan-history.entity';
import { Notification } from '../areas/personal-food/models/notification.entity';
import { FoodSafetyDocument } from '../areas/food-safety/models/food-safety-document.entity';
import { ManufacturerLicence } from '../areas/food-safety/models/manufacturer-licence.entity';
import { FoodBatch } from '../areas/food-safety/models/food-batch.entity';
import { FoodAlert } from '../areas/food-safety/models/food-alert.entity';
import { FoodReview } from '../areas/community/models/food-review.entity';
import { ModerationAction } from '../areas/community/models/moderation-action.entity';
import { FoodReport } from '../areas/community/models/food-report.entity';
import { ReportEvidence } from '../areas/community/models/report-evidence.entity';
import { FoodRule } from '../areas/admin/models/food-rule.entity';
import { DietTemplate } from '../areas/diet/models/diet-template.entity';
import { DietPlan } from '../areas/diet/models/diet-plan.entity';
import { DietPlanItem } from '../areas/diet/models/diet-plan-item.entity';
import { BlogPost } from '../areas/content/models/blog-post.entity';
import { BlogCategory } from '../areas/content/models/blog-category.entity';

import { CommunityPost, PostComment, PostReaction, CommunityContentFlag } from '../areas/community/models/community-post.entity';

dotenv.config();

let pgUtcConfigured = false;

export function parsePostgresTimestampAsUtc(value: string): Date {
  const normalized = value.trim().replace(' ', 'T');
  if (/(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(normalized)) {
    return new Date(normalized);
  }
  return new Date(`${normalized}Z`);
}

function configurePostgresUtcTimestamps(): void {
  if (pgUtcConfigured) return;
  pgUtcConfigured = true;
  pg.defaults.parseInputDatesAsUTC = true;
  pg.types.setTypeParser(1114, parsePostgresTimestampAsUtc);
}

const ALL_ENTITIES = [
  User,
  FoodProduct,
  Ingredient,
  NutritionFact,
  ScoringConfig,
  FoodScoreSnapshot,
  FoodProductVersion,
  PreferenceProfile,
  WatchlistItem,
  FoodScanHistory,
  Notification,
  FoodSafetyDocument,
  ManufacturerLicence,
  FoodBatch,
  FoodAlert,
  FoodReview,
  FoodReport, ModerationAction,
  ReportEvidence,
  CommunityPost, PostComment, PostReaction, CommunityContentFlag,
  FoodRule,
  DietTemplate,
  DietPlan,
  DietPlanItem,
  BlogPost,
  BlogCategory,
];

export const getDatabaseConfig = (): TypeOrmModuleOptions => {
  if (process.env.DB_TYPE === 'sqlite' || process.env.DB_TYPE === 'sqljs') {
    return {
      type: 'sqljs',
      autoSave: process.env.NODE_ENV !== 'test',
      location: process.env.DB_DATABASE || 'truelabel_dev.sqlite',
      entities: ALL_ENTITIES,
      autoLoadEntities: true,
      synchronize: true,
    };
  }

  const databaseUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
  const isPostgres = process.env.DB_TYPE === 'postgres' || Boolean(databaseUrl);

  if (isPostgres) {
    configurePostgresUtcTimestamps();
  }

  const useSync =
    process.env.DB_SYNC === 'true' ||
    (process.env.NODE_ENV !== 'production' && process.env.DB_SYNC !== 'false');
  const poolMax = Number(process.env.DB_POOL_MAX) || 20;

  // Supabase / PostgreSQL Cloud Database — Single Source of Truth
  if (isPostgres && databaseUrl) {
    return {
      type: 'postgres',
      url: databaseUrl,
      ssl: process.env.DB_SSL === 'false' ? false : { rejectUnauthorized: false },
      entities: ALL_ENTITIES,
      autoLoadEntities: true,
      synchronize: useSync, // Disabled automatically in production unless DB_SYNC=true; use database/migrations/
      extra: {
        max: poolMax,
        connectionTimeoutMillis: 10000,
      },
    };
  }

  if (isPostgres) {
    return {
      type: 'postgres',
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '5432', 10),
      username: process.env.DB_USERNAME || 'postgres',
      password: process.env.DB_PASSWORD || 'postgres',
      database: process.env.DB_NAME || 'postgres',
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
      entities: ALL_ENTITIES,
      autoLoadEntities: true,
      synchronize: useSync,
      extra: {
        max: poolMax,
        connectionTimeoutMillis: 10000,
      },
    };
  }

  // Fallback: sql.js WebAssembly SQLite (offline local test harness only when no DATABASE_URL is set)
  return {
    type: 'sqljs',
    autoSave: process.env.NODE_ENV !== 'test',
    location: process.env.DB_DATABASE || 'truelabel_dev.sqlite',
    entities: ALL_ENTITIES,
    autoLoadEntities: true,
    synchronize: true,
  };
};
