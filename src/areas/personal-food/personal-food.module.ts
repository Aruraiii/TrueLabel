// Features F16 & F20: Food Preference Profile, Watchlist, Scan History, and Change Alerts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PreferenceProfile } from './models/preference-profile.entity';
import { WatchlistItem } from './models/watchlist-item.entity';
import { FoodScanHistory } from './models/food-scan-history.entity';
import { Notification } from './models/notification.entity';
import { FoodProduct } from '../food-catalog/models/food-product.entity';
import { Ingredient } from '../food-catalog/models/ingredient.entity';
import { NutritionFact } from '../food-catalog/models/nutrition-fact.entity';
import { FoodSafetyDocument } from '../food-safety/models/food-safety-document.entity';
import { PreferenceService } from './services/preference.service';
import { PreferenceController } from './controllers/preference.controller';
import { WatchlistController } from './controllers/watchlist.controller';
import { ConflictEvaluatorService } from './services/conflict-evaluator.service';
import { MetabolicCalculatorService } from './services/metabolic-calculator.service';
import { CompatibilityCheckerService } from './services/compatibility-checker.service';
import { RecommendationEngine } from './services/recommendation.engine';
import { RecommendationService } from './services/recommendation.service';
import { WatchAlertEngine } from './services/watch-alert.engine';
import { WeeklyDigestEngine } from './services/weekly-digest.engine';
import { WatchlistService } from './services/watchlist.service';
import { ScanHistoryService } from './services/scan-history.service';
import { NotificationService } from './services/notification.service';
import { OneSignalPushService } from './services/onesignal-push.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PreferenceProfile,
      WatchlistItem,
      FoodScanHistory,
      Notification,
      FoodProduct,
      Ingredient,
      NutritionFact,
      FoodSafetyDocument,
    ]),
  ],
  controllers: [PreferenceController, WatchlistController],
  providers: [
    PreferenceService,
    ConflictEvaluatorService,
    MetabolicCalculatorService,
    CompatibilityCheckerService,
    RecommendationEngine,
    RecommendationService,
    WatchAlertEngine,
    WeeklyDigestEngine,
    WatchlistService,
    ScanHistoryService,
    NotificationService,
    OneSignalPushService,
  ],
  exports: [
    PreferenceService,
    ConflictEvaluatorService,
    MetabolicCalculatorService,
    CompatibilityCheckerService,
    RecommendationEngine,
    RecommendationService,
    WatchAlertEngine,
    WeeklyDigestEngine,
    WatchlistService,
    ScanHistoryService,
    NotificationService,
    OneSignalPushService,
  ],
})
export class PersonalFoodModule {}
