// Feature N4: Pure Weekly Diet Plan Generator Engine (Zero DB Dependencies)
import { Injectable } from '@nestjs/common';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { PreferenceProfile } from '../../personal-food/models/preference-profile.entity';
import { ConflictEvaluatorService } from '../../personal-food/services/conflict-evaluator.service';
import {
  MetabolicCalculatorService,
  MetabolicProfileResult,
} from '../../personal-food/services/metabolic-calculator.service';
import { DietGoalType, DietTemplate } from '../models/diet-template.entity';
import { MealSlotType } from '../models/diet-plan-item.entity';

export const SWAP_CALORIE_TOLERANCE_PCT = 15; // Stated daily tolerance: ±15%

export interface DietEligibilityResult {
  eligible: boolean;
  requiresProfessionalConsult: boolean;
  isUnderage: boolean;
  isExtremeGoal: boolean;
  missingMetrics: string[];
  blockedReason: string | null;
  goal: DietGoalType;
  bmr: number | null;
  tdee: number | null;
  safeFloorCalories: number;
  targetCalories: number | null;
  targetProteinGrams: number;
  targetCarbsGrams: number;
  targetFatGrams: number;
  formulaDescription: string | null;
}

export interface GeneratedMealItemSpec {
  dayOfWeek: number;
  mealSlot: MealSlotType;
  productId: number;
  productNameSnapshot: string;
  productCategorySnapshot: string;
  portionGrams: number;
  servingUnit: string;
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
}

export interface SwapValidationResult {
  allowed: boolean;
  reason: string;
  scaledPortionGrams: number;
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  projectedDailyCalories: number;
  deltaPercentFromTarget: number;
}

const SLOT_RATIOS: Array<{ slot: MealSlotType; share: number }> = [
  { slot: 'breakfast', share: 0.25 },
  { slot: 'lunch', share: 0.35 },
  { slot: 'dinner', share: 0.3 },
  { slot: 'snack', share: 0.1 },
];

const SLOT_CATEGORY_HINTS: Record<MealSlotType, string[]> = {
  breakfast: ['cereals', 'oat', 'dairy', 'milk', 'bakery', 'breakfast'],
  lunch: ['meal', 'grain', 'pasta', 'rice', 'soup', 'pantry'],
  dinner: ['meal', 'grain', 'pasta', 'protein', 'pantry', 'soup'],
  snack: ['snack', 'beverage', 'bar', 'nut', 'fruit', 'chocolate', 'dairy'],
};

/**
 * Pure zero-DB engine for Feature N4: Overall Diet Plan Generator.
 * Enforces Mifflin-St Jeor safety gates, strictly excludes conflicting catalog foods,
 * validates meal swaps within ±15% daily tolerance, and computes adherence.
 */
@Injectable()
export class DietGeneratorEngine {
  private readonly metabolicCalculator = new MetabolicCalculatorService();
  private readonly conflictEvaluator = new ConflictEvaluatorService();

  evaluateEligibility(
    profile: PreferenceProfile | null,
    goal: DietGoalType,
    template?: Partial<DietTemplate> | null,
    customCalorieAdjustment?: number,
  ): DietEligibilityResult {
    const metabolic: MetabolicProfileResult =
      this.metabolicCalculator.calculateMetabolicPlan(profile);
    const gender = String(profile?.gender || 'other').toLowerCase();
    const safeFloorCalories = gender === 'male' ? 1500 : 1200;

    if (!metabolic.isCalculated || !metabolic.bmr || !metabolic.tdee) {
      return {
        eligible: false,
        requiresProfessionalConsult: false,
        isUnderage: false,
        isExtremeGoal: false,
        missingMetrics: metabolic.missingMetrics,
        blockedReason:
          metabolic.advisoryNote ||
          'Complete your age, gender, height, weight, and activity level in your Dietary Profile first.',
        goal,
        bmr: null,
        tdee: null,
        safeFloorCalories,
        targetCalories: null,
        targetProteinGrams: 0,
        targetCarbsGrams: 0,
        targetFatGrams: 0,
        formulaDescription: null,
      };
    }

    if (metabolic.isUnderage || (profile?.age && profile.age < 18)) {
      return {
        eligible: false,
        requiresProfessionalConsult: true,
        isUnderage: true,
        isExtremeGoal: false,
        missingMetrics: [],
        blockedReason:
          'Consult a healthcare professional: automated weekly diet plan generation is disabled for users under 18 years old.',
        goal,
        bmr: metabolic.bmr,
        tdee: metabolic.tdee,
        safeFloorCalories,
        targetCalories: null,
        targetProteinGrams: 0,
        targetCarbsGrams: 0,
        targetFatGrams: 0,
        formulaDescription: metabolic.formulaDescription,
      };
    }

    const defaultAdj =
      goal === 'weight_loss' ? -500 : goal === 'muscle_gain' ? 300 : 0;
    const adjustment =
      customCalorieAdjustment !== undefined && customCalorieAdjustment !== null
        ? Number(customCalorieAdjustment)
        : template?.calorieAdjustment !== undefined
          ? Number(template.calorieAdjustment)
          : defaultAdj;

    const targetCalories = Math.round(metabolic.tdee + adjustment);
    const isExtremeAdjustment = Math.abs(adjustment) > 1000;
    const belowSafeFloor = targetCalories < safeFloorCalories;
    const aboveUpperBound = targetCalories > 4500;

    if (isExtremeAdjustment || belowSafeFloor || aboveUpperBound) {
      return {
        eligible: false,
        requiresProfessionalConsult: true,
        isUnderage: false,
        isExtremeGoal: true,
        missingMetrics: [],
        blockedReason: `Consult a healthcare professional: target intake (${targetCalories} kcal/day) or adjustment (${adjustment} kcal) falls outside safe clinical limits (floor ${safeFloorCalories} kcal/day, max 1000 kcal offset).`,
        goal,
        bmr: metabolic.bmr,
        tdee: metabolic.tdee,
        safeFloorCalories,
        targetCalories,
        targetProteinGrams: 0,
        targetCarbsGrams: 0,
        targetFatGrams: 0,
        formulaDescription: metabolic.formulaDescription,
      };
    }

    const proteinPct = template?.proteinPct ?? (goal === 'maintenance' ? 25 : 30);
    const carbsPct = template?.carbsPct ?? (goal === 'maintenance' ? 50 : 45);
    const fatPct = template?.fatPct ?? 25;

    const targetProteinGrams = Math.round((targetCalories * (proteinPct / 100)) / 4);
    const targetCarbsGrams = Math.round((targetCalories * (carbsPct / 100)) / 4);
    const targetFatGrams = Math.round((targetCalories * (fatPct / 100)) / 9);

    const adjText = adjustment === 0 ? '+0' : adjustment > 0 ? `+${adjustment}` : `${adjustment}`;
    const formulaDescription = `${metabolic.formulaDescription} | Goal offset ${adjText} kcal -> ${targetCalories} kcal/day (${proteinPct}% Protein / ${carbsPct}% Carbs / ${fatPct}% Fat).`;

    return {
      eligible: true,
      requiresProfessionalConsult: false,
      isUnderage: false,
      isExtremeGoal: false,
      missingMetrics: [],
      blockedReason: null,
      goal,
      bmr: metabolic.bmr,
      tdee: metabolic.tdee,
      safeFloorCalories,
      targetCalories,
      targetProteinGrams,
      targetCarbsGrams,
      targetFatGrams,
      formulaDescription,
    };
  }

  /**
   * Filter catalog products to active, conflict-free options matching the consumer's profile.
   */
  filterSafeCatalogFoods(
    profile: PreferenceProfile | null,
    catalogProducts: FoodProduct[],
  ): FoodProduct[] {
    const safeFoods = catalogProducts.filter((product) => {
      if (!product || product.status !== 'active') return false;
      const conflict = this.conflictEvaluator.evaluateProductConflict(profile, product);
      return !conflict.hasAllergenConflict && !conflict.hasDietaryConflict;
    });

    // Prefer nutritionally higher-scoring staples first
    return [...safeFoods].sort(
      (a, b) => (Number(b.qualityScore) || 0) - (Number(a.qualityScore) || 0),
    );
  }

  generateWeeklySchedule(
    eligibility: DietEligibilityResult,
    profile: PreferenceProfile | null,
    catalogProducts: FoodProduct[],
  ): GeneratedMealItemSpec[] {
    if (!eligibility.eligible || !eligibility.targetCalories) {
      throw new Error(eligibility.blockedReason || 'User profile is not eligible for plan generation.');
    }

    const safeFoods = this.filterSafeCatalogFoods(profile, catalogProducts);
    if (safeFoods.length === 0) {
      throw new Error(
        'No conflict-free active catalog foods match your strict allergy/dietary profile. Adjust your catalog or profile restrictions to generate a weekly plan.',
      );
    }

    const pools: Record<MealSlotType, FoodProduct[]> = {
      breakfast: this.pickSlotPool(safeFoods, 'breakfast'),
      lunch: this.pickSlotPool(safeFoods, 'lunch'),
      dinner: this.pickSlotPool(safeFoods, 'dinner'),
      snack: this.pickSlotPool(safeFoods, 'snack'),
    };

    const items: GeneratedMealItemSpec[] = [];

    for (let day = 1; day <= 7; day++) {
      for (let slotIdx = 0; slotIdx < SLOT_RATIOS.length; slotIdx++) {
        const { slot, share } = SLOT_RATIOS[slotIdx];
        const slotPool = pools[slot];
        const chosen = slotPool[(day - 1 + slotIdx) % slotPool.length];
        const desiredCalories = Math.round(eligibility.targetCalories * share);
        const macros = this.scaleProductToCalories(chosen, desiredCalories);

        items.push({
          dayOfWeek: day,
          mealSlot: slot,
          productId: chosen.id,
          productNameSnapshot: chosen.name,
          productCategorySnapshot: chosen.category,
          portionGrams: macros.portionGrams,
          servingUnit: chosen.servingUnit || 'g',
          calories: macros.calories,
          proteinGrams: macros.proteinGrams,
          carbsGrams: macros.carbsGrams,
          fatGrams: macros.fatGrams,
        });
      }
    }

    return items;
  }

  /**
   * Validates whether swapping a meal slot to `candidateProduct` is profile-safe
   * and keeps projected daily total within ±15% of `dailyTargetCalories`.
   */
  validateMealSwap(params: {
    currentItem: { id?: number; calories: number };
    candidateProduct: FoodProduct;
    dayItems: Array<{ id?: number; calories: number }>;
    dailyTargetCalories: number;
    profile: PreferenceProfile | null;
  }): SwapValidationResult {
    const { currentItem, candidateProduct, dayItems, dailyTargetCalories, profile } = params;

    if (!candidateProduct || candidateProduct.status !== 'active') {
      return {
        allowed: false,
        reason: 'Selected product is archived or banned and cannot be placed in a diet plan.',
        scaledPortionGrams: 0,
        calories: 0,
        proteinGrams: 0,
        carbsGrams: 0,
        fatGrams: 0,
        projectedDailyCalories: 0,
        deltaPercentFromTarget: 100,
      };
    }

    const conflict = this.conflictEvaluator.evaluateProductConflict(profile, candidateProduct);
    if (conflict.hasAllergenConflict || conflict.hasDietaryConflict) {
      const reasons = conflict.conflicts.map((c) => c.title).join('; ');
      return {
        allowed: false,
        reason: `Blocked: "${candidateProduct.name}" conflicts with your declared profile (${reasons}).`,
        scaledPortionGrams: 0,
        calories: 0,
        proteinGrams: 0,
        carbsGrams: 0,
        fatGrams: 0,
        projectedDailyCalories: 0,
        deltaPercentFromTarget: 100,
      };
    }

    const scaled = this.scaleProductToCalories(candidateProduct, currentItem.calories);
    const otherDayCalories = dayItems
      .filter((it) => (currentItem.id ? it.id !== currentItem.id : it !== currentItem))
      .reduce((sum, it) => sum + Number(it.calories || 0), 0);

    const projectedDailyCalories = Math.round(otherDayCalories + scaled.calories);
    const deltaPct =
      dailyTargetCalories > 0
        ? Math.round((Math.abs(projectedDailyCalories - dailyTargetCalories) / dailyTargetCalories) * 1000) / 10
        : 0;

    if (deltaPct > SWAP_CALORIE_TOLERANCE_PCT) {
      return {
        allowed: false,
        reason: `Swap rejected: projected daily total (${projectedDailyCalories} kcal) deviates by ${deltaPct}% from ${dailyTargetCalories} kcal target (max ±${SWAP_CALORIE_TOLERANCE_PCT}% allowed).`,
        scaledPortionGrams: scaled.portionGrams,
        calories: scaled.calories,
        proteinGrams: scaled.proteinGrams,
        carbsGrams: scaled.carbsGrams,
        fatGrams: scaled.fatGrams,
        projectedDailyCalories,
        deltaPercentFromTarget: deltaPct,
      };
    }

    return {
      allowed: true,
      reason: `Within ±${SWAP_CALORIE_TOLERANCE_PCT}% daily tolerance (${projectedDailyCalories} kcal vs ${dailyTargetCalories} kcal target, delta ${deltaPct}%).`,
      scaledPortionGrams: scaled.portionGrams,
      calories: scaled.calories,
      proteinGrams: scaled.proteinGrams,
      carbsGrams: scaled.carbsGrams,
      fatGrams: scaled.fatGrams,
      projectedDailyCalories,
      deltaPercentFromTarget: deltaPct,
    };
  }

  /**
   * Computes percentage adherence (0-100) from meal completions.
   */
  computeAdherencePercentage(items: Array<{ isCompleted: boolean }>): number {
    if (!items || items.length === 0) return 0;
    const completed = items.filter((item) => Boolean(item.isCompleted)).length;
    return Math.round((completed / items.length) * 1000) / 10;
  }

  /**
   * Extensible N1 IntakeLog adherence reconciliation hook (ready for Group B N1 integration).
   */
  reconcileAdherenceWithIntakeLogs(
    planItems: Array<{ productId: number | null; isCompleted: boolean }>,
    loggedProductIds: number[],
  ): number {
    if (!planItems || planItems.length === 0) return 0;
    const loggedSet = new Set(loggedProductIds);
    const matchedOrChecked = planItems.filter(
      (item) => item.isCompleted || (item.productId !== null && loggedSet.has(item.productId)),
    ).length;
    return Math.round((matchedOrChecked / planItems.length) * 1000) / 10;
  }

  private pickSlotPool(safeFoods: FoodProduct[], slot: MealSlotType): FoodProduct[] {
    const hints = SLOT_CATEGORY_HINTS[slot];
    const matching = safeFoods.filter((p) => {
      const text = `${p.category} ${p.name}`.toLowerCase();
      return hints.some((h) => text.includes(h));
    });
    return matching.length > 0 ? matching : safeFoods;
  }

  scaleProductToCalories(
    product: FoodProduct,
    desiredCalories: number,
  ): {
    portionGrams: number;
    calories: number;
    proteinGrams: number;
    carbsGrams: number;
    fatGrams: number;
  } {
    const kcalPer100 = this.getNutrientPer100g(product, ['energy', 'calorie']) ?? 150;
    const proteinPer100 = this.getNutrientPer100g(product, ['protein']) ?? 5;
    const carbsPer100 = this.getNutrientPer100g(product, ['carbohydrate', 'carbs']) ?? 18;
    const fatPer100 = this.getNutrientPer100g(product, ['fat']) ?? 3;

    const safeKcal100 = kcalPer100 > 20 ? kcalPer100 : 120;
    const rawPortion = (desiredCalories / safeKcal100) * 100;
    const portionGrams = Math.round(Math.min(450, Math.max(40, rawPortion)));
    const factor = portionGrams / 100;

    return {
      portionGrams,
      calories: Math.round(safeKcal100 * factor),
      proteinGrams: Math.round(proteinPer100 * factor * 10) / 10,
      carbsGrams: Math.round(carbsPer100 * factor * 10) / 10,
      fatGrams: Math.round(fatPer100 * factor * 10) / 10,
    };
  }

  private getNutrientPer100g(product: FoodProduct, aliases: string[]): number | null {
    const facts = product.nutritionFacts || [];
    const fact = facts.find((f) => {
      const lower = (f.nutrient || '').toLowerCase();
      // Exclude saturated fat when looking up total fat unless explicit
      if (aliases.length === 1 && aliases[0] === 'fat' && lower.includes('saturated')) {
        return false;
      }
      return aliases.some((a) => lower === a || lower.includes(a));
    });
    if (!fact || fact.amountPer100g === null || fact.amountPer100g === undefined) {
      return null;
    }
    return Number(fact.amountPer100g);
  }
}
