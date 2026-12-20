import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { CacheModule } from '@nestjs/cache-manager';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { TypeOrmModule } from '@nestjs/typeorm';
import { getDatabaseConfig } from './config/database.config';
import { AppCacheModule } from './common/cache/app-cache.module';
import { CacheHeadersInterceptor } from './common/interceptors/cache-headers.interceptor';
import { IdentityModule } from './areas/identity/identity.module';
import { FoodCatalogModule } from './areas/food-catalog/food-catalog.module';
import { PersonalFoodModule } from './areas/personal-food/personal-food.module';
import { FoodSafetyModule } from './areas/food-safety/food-safety.module';
import { HomeModule } from './areas/home/home.module';
import { SupabaseModule } from './config/supabase.module';
import { SeedService } from './config/seed.service';
import { CommunityModule } from './areas/community/community.module';
import { AdminModule } from './areas/admin/admin.module';
import { FoodReview } from './areas/community/models/food-review.entity';
import { ModerationAction } from './areas/community/models/moderation-action.entity';
import { FoodReport } from './areas/community/models/food-report.entity';
import { ReportEvidence } from './areas/community/models/report-evidence.entity';
import {
  CommunityPost,
  PostComment,
  PostReaction,
  CommunityContentFlag,
} from './areas/community/models/community-post.entity';
import { User } from './areas/identity/models/user.entity';
import { FoodProduct } from './areas/food-catalog/models/food-product.entity';
import { Ingredient } from './areas/food-catalog/models/ingredient.entity';
import { NutritionFact } from './areas/food-catalog/models/nutrition-fact.entity';
import { ScoringConfig } from './areas/food-catalog/models/scoring-config.entity';
import { FoodScoreSnapshot } from './areas/food-catalog/models/food-score-snapshot.entity';
import { FoodProductVersion } from './areas/food-catalog/models/food-product-version.entity';
import { PreferenceProfile } from './areas/personal-food/models/preference-profile.entity';
import { WatchlistItem } from './areas/personal-food/models/watchlist-item.entity';
import { FoodScanHistory } from './areas/personal-food/models/food-scan-history.entity';
import { Notification } from './areas/personal-food/models/notification.entity';
import { FoodSafetyDocument } from './areas/food-safety/models/food-safety-document.entity';
import { ManufacturerLicence } from './areas/food-safety/models/manufacturer-licence.entity';
import { FoodBatch } from './areas/food-safety/models/food-batch.entity';
import { FoodAlert } from './areas/food-safety/models/food-alert.entity';
import { FoodRule } from './areas/admin/models/food-rule.entity';
import { DietModule } from './areas/diet/diet.module';
import { DietTemplate } from './areas/diet/models/diet-template.entity';
import { DietPlan } from './areas/diet/models/diet-plan.entity';
import { DietPlanItem } from './areas/diet/models/diet-plan-item.entity';
import { ContentModule } from './areas/content/content.module';
import { BlogPost } from './areas/content/models/blog-post.entity';
import { BlogCategory } from './areas/content/models/blog-category.entity';

@Module({
  imports: [
    EventEmitterModule.forRoot(),
    CacheModule.register({
      isGlobal: true,
      ttl: 60_000,
      max: 500,
    }),
    AppCacheModule,
    TypeOrmModule.forRoot(getDatabaseConfig()),
    TypeOrmModule.forFeature([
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
      CommunityPost,
      PostComment,
      PostReaction,
      CommunityContentFlag,
      FoodRule,
      DietTemplate,
      DietPlan,
      DietPlanItem,
      BlogPost,
      BlogCategory,
    ]),
    SupabaseModule,
    IdentityModule,
    FoodCatalogModule,
    PersonalFoodModule,
    FoodSafetyModule,
    CommunityModule,
    AdminModule,
    HomeModule,
    DietModule,
    ContentModule,
  ],
  providers: [
    SeedService,
    {
      provide: APP_INTERCEPTOR,
      useClass: CacheHeadersInterceptor,
    },
  ],
})
export class AppModule {}
