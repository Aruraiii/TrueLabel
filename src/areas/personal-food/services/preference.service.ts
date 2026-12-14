// Feature F16: Food Preference & Allergen Profile Orchestrator
import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AppCacheService } from '../../../common/cache/app-cache.service';
import { DOMAIN_EVENTS } from '../../../common/events/domain-events';
import { PreferenceProfile } from '../models/preference-profile.entity';
import { UpdatePreferenceProfileDto } from '../models/dto/update-preference-profile.dto';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { Ingredient } from '../../food-catalog/models/ingredient.entity';
import { NutritionFact } from '../../food-catalog/models/nutrition-fact.entity';
import {
  ConflictEvaluatorService,
  ConflictEvaluationResult,
  ConflictItem,
  STANDARD_ALLERGENS,
  STANDARD_DIETS,
} from './conflict-evaluator.service';
import {
  MetabolicCalculatorService,
  MetabolicProfileResult,
  MacroSplit,
  DailyCeilings,
  ACTIVITY_MULTIPLIERS,
} from './metabolic-calculator.service';
import {
  CompatibilityBasis,
  CompatibilityCheckerService,
  CompatibilityReport,
} from './compatibility-checker.service';

// Re-export domain contracts & constants for backward compatibility across all callers
export {
  ConflictItem,
  ConflictEvaluationResult,
  STANDARD_ALLERGENS,
  STANDARD_DIETS,
} from './conflict-evaluator.service';
export {
  MacroSplit,
  DailyCeilings,
  MetabolicProfileResult,
  ACTIVITY_MULTIPLIERS,
} from './metabolic-calculator.service';
export {
  CompatibilityBasis,
  CompatibilityReport,
} from './compatibility-checker.service';

export interface ConsumerSafetySummary {
  safeCount: number;
  flaggedCount: number;
  screenedCount: number;
  safeProductIds: number[];
  flaggedProductIds: number[];
  computedAt: string;
}

const CONSUMER_SAFETY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const PROFILE_CACHE_TTL_MS = 10 * 60 * 1000;
const CATALOG_READ_CACHE_TTL_MS = 5 * 60 * 1000;

@Injectable()
export class PreferenceService {
  private _fallbackCompatibilityChecker?: CompatibilityCheckerService;

  constructor(
    @InjectRepository(PreferenceProfile)
    private readonly profileRepo: Repository<PreferenceProfile>,
    private readonly conflictEvaluator: ConflictEvaluatorService,
    private readonly metabolicCalculator: MetabolicCalculatorService,
    @Optional() private readonly compatibilityChecker?: CompatibilityCheckerService,
    @Optional() @InjectRepository(FoodProduct) private readonly productRepo?: Repository<FoodProduct>,
    @Optional() @InjectRepository(Ingredient) private readonly ingredientRepo?: Repository<Ingredient>,
    @Optional() @InjectRepository(NutritionFact) private readonly nutritionRepo?: Repository<NutritionFact>,
    @Optional() private readonly cache?: AppCacheService,
    @Optional() private readonly eventEmitter?: EventEmitter2,
  ) {}

  /**
   * Find profile by user ID (cached in L1/L2, invalidated on PREFERENCE_CHANGED)
   */
  async findByUserId(userId: number): Promise<PreferenceProfile | null> {
    const loader = () => this.profileRepo.findOne({ where: { userId } });
    if (this.cache) {
      return this.cache.getOrSet(
        `preference:profile:${userId}`,
        PROFILE_CACHE_TTL_MS,
        loader,
      );
    }
    return loader();
  }

  /**
   * Find or initialize a default profile for user
   */
  async findOrCreate(userId: number): Promise<PreferenceProfile> {
    let profile = await this.findByUserId(userId);
    if (!profile) {
      profile = this.profileRepo.create({
        userId,
        allergies: [],
        dietaryPreferences: [],
        dislikedIngredients: [],
        calorieGoal: null,
        maxSugarPerServing: null,
        maxSodiumPerServing: null,
        minProteinPerServing: null,
        maxSaturatedFatPerServing: null,
        minFiberPerServing: null,
      });
      profile = await this.profileRepo.save(profile);
      if (this.cache && typeof this.cache.set === 'function') {
        await this.cache.set(`preference:profile:${userId}`, profile, PROFILE_CACHE_TTL_MS);
      }
    }
    return profile;
  }

  /**
   * Update or create user's preference and allergen profile
   */
  async updateProfile(
    userId: number,
    dto: UpdatePreferenceProfileDto,
  ): Promise<PreferenceProfile> {
    let profile = await this.profileRepo.findOne({ where: { userId } });
    if (!profile) {
      profile = await this.findOrCreate(userId);
    }

    if (dto.allergies !== undefined) {
      profile.allergies = dto.allergies || [];
    }
    if (dto.dietaryPreferences !== undefined) {
      profile.dietaryPreferences = dto.dietaryPreferences || [];
    }
    if (dto.dislikedIngredients !== undefined) {
      profile.dislikedIngredients = dto.dislikedIngredients || [];
    }
    if (dto.calorieGoal !== undefined) {
      profile.calorieGoal =
        dto.calorieGoal !== null && dto.calorieGoal !== undefined ? Number(dto.calorieGoal) : null;
    }
    if (dto.maxSugarPerServing !== undefined) {
      profile.maxSugarPerServing =
        dto.maxSugarPerServing !== null && dto.maxSugarPerServing !== undefined
          ? Number(dto.maxSugarPerServing)
          : null;
    }
    if (dto.maxSodiumPerServing !== undefined) {
      profile.maxSodiumPerServing =
        dto.maxSodiumPerServing !== null && dto.maxSodiumPerServing !== undefined
          ? Number(dto.maxSodiumPerServing)
          : null;
    }
    if (dto.minProteinPerServing !== undefined) {
      profile.minProteinPerServing =
        dto.minProteinPerServing !== null && dto.minProteinPerServing !== undefined
          ? Number(dto.minProteinPerServing)
          : null;
    }
    if (dto.maxSaturatedFatPerServing !== undefined) {
      profile.maxSaturatedFatPerServing =
        dto.maxSaturatedFatPerServing !== null && dto.maxSaturatedFatPerServing !== undefined
          ? Number(dto.maxSaturatedFatPerServing)
          : null;
    }
    if (dto.minFiberPerServing !== undefined) {
      profile.minFiberPerServing =
        dto.minFiberPerServing !== null && dto.minFiberPerServing !== undefined
          ? Number(dto.minFiberPerServing)
          : null;
    }
    if (dto.age !== undefined) {
      profile.age = dto.age !== null && dto.age !== undefined ? Number(dto.age) : null;
    }
    if (dto.gender !== undefined) {
      profile.gender = (dto.gender || null) as any;
    }
    if (dto.heightCm !== undefined) {
      profile.heightCm =
        dto.heightCm !== null && dto.heightCm !== undefined ? Number(dto.heightCm) : null;
    }
    if (dto.weightKg !== undefined) {
      profile.weightKg =
        dto.weightKg !== null && dto.weightKg !== undefined ? Number(dto.weightKg) : null;
    }
    if (dto.activityLevel !== undefined) {
      profile.activityLevel = (dto.activityLevel || null) as any;
    }
    if (dto.weeklyDigestEnabled !== undefined) {
      profile.weeklyDigestEnabled = Boolean(dto.weeklyDigestEnabled);
    }

    const saved = await this.profileRepo.save(profile);
    if (this.cache) {
      await Promise.all([
        this.cache.del(`consumer:safety:${userId}`),
        this.cache.del(`preference:profile:${userId}`),
      ]);
    }
    if (this.eventEmitter) {
      this.eventEmitter.emit(DOMAIN_EVENTS.PREFERENCE_CHANGED, { userId });
    }
    return saved;
  }

  /**
   * Evaluate a food product against user's health & allergen profile.
   * Delegates evaluation directly to ConflictEvaluatorService.
   */
  evaluateProductConflict(
    profile: PreferenceProfile | null,
    product: FoodProduct,
  ): ConflictEvaluationResult {
    return this.conflictEvaluator.evaluateProductConflict(profile, product);
  }

  /**
   * Compute or read cached (24h TTL, event-invalidated) consumer Safe vs Flagged summary.
   * Zero recomputation across visits until profile, catalog products, or food rules change.
   */
  async getConsumerSafetySummary(
    userId: number,
    loadActiveProductsFn: () => Promise<FoodProduct[]>,
    preloadedProfile?: PreferenceProfile | null,
  ): Promise<ConsumerSafetySummary> {
    const compute = async (): Promise<ConsumerSafetySummary> => {
      const profile =
        preloadedProfile !== undefined
          ? preloadedProfile
          : await this.findByUserId(userId);
      const products = await loadActiveProductsFn();
      const safeProductIds: number[] = [];
      const flaggedProductIds: number[] = [];

      for (const product of products || []) {
        const conflict = this.evaluateProductConflict(profile, product);
        const isFlagged = Boolean(
          conflict &&
            (conflict.hasAllergenConflict ||
              conflict.hasDietaryConflict ||
              !conflict.isSafeForUser),
        );
        if (isFlagged) {
          flaggedProductIds.push(product.id);
        } else {
          safeProductIds.push(product.id);
        }
      }

      return {
        safeCount: safeProductIds.length,
        flaggedCount: flaggedProductIds.length,
        screenedCount: (products || []).length,
        safeProductIds,
        flaggedProductIds,
        computedAt: new Date().toISOString(),
      };
    };

    const cacheKey = `consumer:safety:${userId}`;
    if (this.cache) {
      return this.cache.getOrSet(cacheKey, CONSUMER_SAFETY_CACHE_TTL_MS, compute);
    }
    return compute();
  }

  /**
   * Feature N4 Preparation: Mifflin-St Jeor Metabolic Calculation Engine.
   * Delegates calculation directly to MetabolicCalculatorService.
   */
  calculateMetabolicPlan(profile: PreferenceProfile | null): MetabolicProfileResult {
    return this.metabolicCalculator.calculateMetabolicPlan(profile);
  }

  /**
   * Feature F18: Nutrition & Dietary Compatibility Checker.
   * Delegates dual-basis evaluation and label tag audits to CompatibilityCheckerService.
   */
  checkProductCompatibility(
    profile: PreferenceProfile | null,
    product: FoodProduct,
    basis: CompatibilityBasis = 'per_serving',
  ): CompatibilityReport {
    if (!this.compatibilityChecker && !this._fallbackCompatibilityChecker) {
      this._fallbackCompatibilityChecker = new CompatibilityCheckerService();
    }
    const checker = this.compatibilityChecker || this._fallbackCompatibilityChecker!;
    return checker.checkProductCompatibility(profile, product, basis);
  }

  /**
   * Compact starter list of active catalog products for F18 compatibility quick-picks.
   */
  async listCatalogProductsForCompatibility(
    limit: number = 6,
  ): Promise<
    Array<Pick<FoodProduct, 'id' | 'name' | 'brand' | 'category' | 'qualityScore' | 'barcode'>>
  > {
    if (!this.productRepo) return [];
    const safeLimit = Math.min(20, Math.max(1, Number(limit) || 6));
    const loader = () =>
      this.productRepo!.find({
        where: { status: 'active' },
        select: ['id', 'name', 'brand', 'category', 'qualityScore', 'barcode'],
        order: { qualityScore: 'ASC', name: 'ASC' },
        take: safeLimit,
      });
    if (this.cache) {
      return this.cache.getOrSet(
        `catalog:starter-picks:${safeLimit}`,
        CATALOG_READ_CACHE_TTL_MS,
        loader,
      );
    }
    return loader();
  }

  /**
   * Scalable SQL search for the F18 compatibility food combobox.
   */
  async searchCatalogProductsForCompatibility(
    q?: string,
    limit: number = 10,
  ): Promise<
    Array<Pick<FoodProduct, 'id' | 'name' | 'brand' | 'category' | 'qualityScore' | 'barcode'>>
  > {
    if (!this.productRepo) return [];
    const safeLimit = Math.min(20, Math.max(1, Number(limit) || 10));
    const trimmed = (q || '').trim();
    if (!trimmed) {
      return this.listCatalogProductsForCompatibility(safeLimit);
    }

    const term = `%${trimmed.toLowerCase()}%`;
    const barcodeTerm = `%${trimmed}%`;

    return this.productRepo
      .createQueryBuilder('p')
      .select(['p.id', 'p.name', 'p.brand', 'p.category', 'p.qualityScore', 'p.barcode'])
      .where('p.status = :status', { status: 'active' })
      .andWhere(
        '(LOWER(p.name) LIKE :term OR LOWER(p.brand) LIKE :term OR LOWER(p.category) LIKE :term OR p.barcode LIKE :barcodeTerm)',
        { term, barcodeTerm },
      )
      .orderBy('p.qualityScore', 'ASC')
      .addOrderBy('p.name', 'ASC')
      .take(safeLimit)
      .getMany();
  }

  /**
   * Hydrate single catalog product with ingredients & nutrition facts for F18 evaluation.
   * Reuses shared `product:dossier:<id>` cache entry with CatalogService & RecommendationService.
   */
  async loadProductForCompatibility(id: number): Promise<FoodProduct | null> {
    if (!this.productRepo) return null;
    const loader = async (): Promise<FoodProduct | null> => {
      const product = await this.productRepo!.findOne({ where: { id } });
      if (!product) return null;
      const [ingredients, nutritionFacts] = await Promise.all([
        this.ingredientRepo
          ? this.ingredientRepo.find({ where: { product: { id } } as any })
          : Promise.resolve([]),
        this.nutritionRepo
          ? this.nutritionRepo.find({ where: { product: { id } } as any })
          : Promise.resolve([]),
      ]);
      product.ingredients = ingredients;
      product.nutritionFacts = nutritionFacts;
      return product;
    };
    if (this.cache) {
      return this.cache.getOrSet(`product:dossier:${id}`, CATALOG_READ_CACHE_TTL_MS, loader);
    }
    return loader();
  }
}
