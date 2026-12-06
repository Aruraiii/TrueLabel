// Feature F18: Nutrition & Dietary Compatibility Checker Engine (Zero DB Dependencies)
import { Injectable } from '@nestjs/common';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { NutritionFact } from '../../food-catalog/models/nutrition-fact.entity';
import { PreferenceProfile } from '../models/preference-profile.entity';
import {
  ConflictEvaluatorService,
  ConflictEvaluationResult,
} from './conflict-evaluator.service';

export type CompatibilityBasis = 'per_serving' | 'per_100g';

export type NutrientCheckStatus =
  | 'pass'
  | 'exceeded'
  | 'below_min'
  | 'unknown'
  | 'informational';

export interface NutrientCompatibilityRow {
  nutrientKey: 'energy' | 'sugars' | 'sodium' | 'saturated_fat' | 'fiber' | 'protein';
  label: string;
  unit: string;
  perServingValue: number | null;
  perServingDisplay: string;
  per100gValue: number | null;
  per100gDisplay: string;
  activeValue: number | null;
  activeDisplay: string;
  targetValue: number | null;
  targetLabel: string;
  targetSource: 'user_profile' | 'reference_guide' | 'none';
  direction: 'max' | 'min' | 'info';
  status: NutrientCheckStatus;
  citation: string;
}

export interface IngredientSafetyFlag {
  ingredientName: string;
  status: 'unknown_not_safe' | 'hazard' | 'allergen';
  severity: 'critical' | 'warning' | 'caution';
  explanation: string;
}

export interface DietaryTagAudit {
  tag: string;
  consistent: boolean;
  citation: string;
  conflictingIngredients: string[];
}

export interface CompatibilityReport {
  productId: number;
  productName: string;
  basis: CompatibilityBasis;
  basisLabel: string;
  servingLabel: string;
  servingUnit: string;
  servingSize: number;
  overallVerdict: 'compatible' | 'caution' | 'incompatible' | 'unverified';
  verdictLabel: string;
  verdictSummary: string;
  conflictEvaluation: ConflictEvaluationResult;
  nutrientRows: NutrientCompatibilityRow[];
  exceededCount: number;
  belowMinCount: number;
  unknownNutrientsCount: number;
  ingredientFlags: IngredientSafetyFlag[];
  hasUnknownIngredients: boolean;
  allIngredientsVerified: boolean;
  tagAudits: DietaryTagAudit[];
  hasTagInconsistency: boolean;
  warningsCount: number;
}

interface NutrientDescriptor {
  key: NutrientCompatibilityRow['nutrientKey'];
  label: string;
  defaultUnit: string;
  aliases: string[];
  direction: 'max' | 'min' | 'info';
}

const TRACKED_NUTRIENTS: NutrientDescriptor[] = [
  {
    key: 'energy',
    label: 'Energy',
    defaultUnit: 'kcal',
    aliases: ['energy', 'calorie', 'calories'],
    direction: 'max',
  },
  {
    key: 'sugars',
    label: 'Sugars',
    defaultUnit: 'g',
    aliases: ['sugar', 'sugars'],
    direction: 'max',
  },
  {
    key: 'sodium',
    label: 'Salt / Sodium',
    defaultUnit: 'g',
    aliases: ['salt', 'sodium'],
    direction: 'max',
  },
  {
    key: 'saturated_fat',
    label: 'Saturated Fat',
    defaultUnit: 'g',
    aliases: ['saturated fat', 'sat fat'],
    direction: 'max',
  },
  {
    key: 'fiber',
    label: 'Dietary Fiber',
    defaultUnit: 'g',
    aliases: ['fiber', 'fibre', 'dietary fiber', 'dietary fibre'],
    direction: 'min',
  },
  {
    key: 'protein',
    label: 'Protein',
    defaultUnit: 'g',
    aliases: ['protein'],
    direction: 'min',
  },
];

const REFERENCE_PER_100G: Record<string, { value: number; label: string }> = {
  sugars: { value: 22.5, label: 'WHO high-sugar benchmark (<=22.5g / 100g)' },
  sodium: { value: 1.5, label: 'WHO high-salt benchmark (<=1.5g / 100g)' },
  saturated_fat: { value: 5.0, label: 'WHO high-sat-fat benchmark (<=5.0g / 100g)' },
};

const AMBIGUOUS_INGREDIENT_TERMS = [
  'natural flavor',
  'natural flavour',
  'artificial flavor',
  'artificial flavour',
  'flavoring',
  'flavouring',
  'unspecified',
  'spices',
  'seasoning mix',
  'proprietary',
];

const TAG_INCOMPATIBLE_TERMS: Record<string, string[]> = {
  vegan: [
    'milk',
    'dairy',
    'whey',
    'casein',
    'butter',
    'cheese',
    'yogurt',
    'cream',
    'lactose',
    'ghee',
    'egg',
    'albumin',
    'honey',
    'beeswax',
    'gelatin',
    'beef',
    'chicken',
    'pork',
    'lard',
    'bacon',
    'ham',
    'fish',
    'anchovy',
    'shellfish',
    'shrimp',
    'meat',
  ],
  vegetarian: [
    'beef',
    'chicken',
    'pork',
    'lard',
    'bacon',
    'ham',
    'meat',
    'fish',
    'anchovy',
    'tuna',
    'salmon',
    'shellfish',
    'shrimp',
    'gelatin',
    'rennet',
    'tallow',
  ],
  halal: [
    'pork',
    'bacon',
    'ham',
    'lard',
    'prosciutto',
    'pancetta',
    'swine',
    'pepperoni',
    'alcohol',
    'ethanol',
    'wine',
    'beer',
    'rum',
    'brandy',
    'liqueur',
  ],
  kosher: [
    'pork',
    'bacon',
    'ham',
    'lard',
    'shellfish',
    'shrimp',
    'crab',
    'lobster',
    'oyster',
    'clam',
    'mussel',
  ],
  'gluten-free': [
    'wheat',
    'barley',
    'rye',
    'malt',
    'semolina',
    'spelt',
    'triticale',
    'gluten',
  ],
  'dairy-free': [
    'milk',
    'whey',
    'casein',
    'butter',
    'cheese',
    'yogurt',
    'cream',
    'lactose',
    'ghee',
  ],
};

/**
 * Pure domain engine for Feature F18: Nutrition & Dietary Compatibility Checker.
 * Evaluates per-serving and per-100g/ml nutrition against user/reference targets,
 * preserves explicit `unknown` states for missing metrics or unrecognized ingredients,
 * and audits declared `dietaryTags` against actual ingredients & macros.
 */
@Injectable()
export class CompatibilityCheckerService {
  private readonly conflictEvaluator = new ConflictEvaluatorService();

  checkProductCompatibility(
    profile: PreferenceProfile | null,
    product: FoodProduct,
    basis: CompatibilityBasis = 'per_serving',
  ): CompatibilityReport {
    const cleanBasis: CompatibilityBasis = basis === 'per_100g' ? 'per_100g' : 'per_serving';
    const servingSize = Number(product.servingSize) > 0 ? Number(product.servingSize) : 100;
    const servingUnit = product.servingUnit || 'g';
    const basisLabel =
      cleanBasis === 'per_100g'
        ? `Per 100 ${servingUnit}`
        : `Per Serving (${servingSize} ${servingUnit})`;
    const servingLabel = `${servingSize} ${servingUnit}`;

    const conflictEvaluation = this.conflictEvaluator.evaluateProductConflict(
      profile,
      product,
    );

    const nutrientRows = TRACKED_NUTRIENTS.map((descriptor) =>
      this.evaluateNutrient(descriptor, product, profile, cleanBasis, servingSize, servingUnit),
    );

    const ingredientFlags = this.auditIngredientsSafety(product);
    const hasUnknownIngredients = ingredientFlags.some(
      (f) => f.status === 'unknown_not_safe',
    );
    const allIngredientsVerified = ingredientFlags.length === 0;

    const tagAudits = this.auditDietaryTagConsistency(product);
    const hasTagInconsistency = tagAudits.some((a) => !a.consistent);

    const exceededCount = nutrientRows.filter((r) => r.status === 'exceeded').length;
    const belowMinCount = nutrientRows.filter((r) => r.status === 'below_min').length;
    const unknownNutrientsCount = nutrientRows.filter((r) => r.status === 'unknown').length;
    const warningsCount =
      conflictEvaluation.conflicts.length +
      exceededCount +
      belowMinCount +
      ingredientFlags.length +
      tagAudits.filter((t) => !t.consistent).length;

    const { overallVerdict, verdictLabel, verdictSummary } = this.resolveOverallVerdict({
      product,
      conflictEvaluation,
      exceededCount,
      belowMinCount,
      unknownNutrientsCount,
      hasUnknownIngredients,
      hasTagInconsistency,
      ingredientFlags,
    });

    return {
      productId: product.id,
      productName: product.name,
      basis: cleanBasis,
      basisLabel,
      servingLabel,
      servingUnit,
      servingSize,
      overallVerdict,
      verdictLabel,
      verdictSummary,
      conflictEvaluation,
      nutrientRows,
      exceededCount,
      belowMinCount,
      unknownNutrientsCount,
      ingredientFlags,
      hasUnknownIngredients,
      allIngredientsVerified,
      tagAudits,
      hasTagInconsistency,
      warningsCount,
    };
  }

  /**
   * Audit every declared product dietaryTag against recorded ingredients & nutrition.
   */
  auditDietaryTagConsistency(product: FoodProduct): DietaryTagAudit[] {
    const declaredTags = (product.dietaryTags || [])
      .map((t) => String(t).trim())
      .filter(Boolean);
    if (declaredTags.length === 0) {
      return [];
    }

    const ingredients = product.ingredients || [];
    const results: DietaryTagAudit[] = [];

    for (const rawTag of declaredTags) {
      const normalized = rawTag.toLowerCase();
      const forbiddenTerms = TAG_INCOMPATIBLE_TERMS[normalized];

      if (forbiddenTerms) {
        const conflicting = ingredients
          .filter((ing) => {
            const name = ing.name.toLowerCase();
            return forbiddenTerms.some((term) => name.includes(term));
          })
          .map((ing) => ing.name);

        if (conflicting.length > 0) {
          results.push({
            tag: rawTag,
            consistent: false,
            conflictingIngredients: conflicting,
            citation: `Declared "${rawTag}" tag conflicts with listed ingredient(s): ${conflicting.join(', ')}.`,
          });
        } else {
          results.push({
            tag: rawTag,
            consistent: true,
            conflictingIngredients: [],
            citation:
              ingredients.length > 0
                ? `No contradicting ingredients found for "${rawTag}" claim.`
                : `No ingredients declared to verify "${rawTag}" claim.`,
          });
        }
        continue;
      }

      if (normalized === 'keto' || normalized === 'low-carb') {
        const sugarVal = this.findPerServingNumeric(product, ['sugar', 'sugars']);
        const carbVal = this.findPerServingNumeric(product, ['carbohydrate', 'carbs']);
        if (sugarVal !== null && sugarVal > 5) {
          results.push({
            tag: rawTag,
            consistent: false,
            conflictingIngredients: ['Nutrition Facts (Sugars)'],
            citation: `Declared "${rawTag}" tag conflicts with ${sugarVal.toFixed(1)}g sugar per serving (exceeds <=5g keto threshold).`,
          });
        } else if (carbVal !== null && carbVal > 15) {
          results.push({
            tag: rawTag,
            consistent: false,
            conflictingIngredients: ['Nutrition Facts (Carbohydrates)'],
            citation: `Declared "${rawTag}" tag conflicts with ${carbVal.toFixed(1)}g carbohydrates per serving (exceeds <=15g keto threshold).`,
          });
        } else {
          results.push({
            tag: rawTag,
            consistent: true,
            conflictingIngredients: [],
            citation: `Recorded sugars/carbohydrates align with "${rawTag}" thresholds.`,
          });
        }
        continue;
      }

      results.push({
        tag: rawTag,
        consistent: true,
        conflictingIngredients: [],
        citation: `Declared label claim "${rawTag}" recorded on product dossier.`,
      });
    }

    return results;
  }

  private auditIngredientsSafety(product: FoodProduct): IngredientSafetyFlag[] {
    const flags: IngredientSafetyFlag[] = [];
    const ingredients = product.ingredients || [];

    if (ingredients.length === 0) {
      flags.push({
        ingredientName: 'Ingredient list not provided',
        status: 'unknown_not_safe',
        severity: 'warning',
        explanation:
          'No declared ingredients are on file. Unverified ingredient lists are never treated as safe.',
      });
      return flags;
    }

    for (const ing of ingredients) {
      const lower = (ing.name || '').toLowerCase();
      const isAmbiguous = AMBIGUOUS_INGREDIENT_TERMS.some((term) =>
        lower.includes(term),
      );
      if (ing.analysisStatus === 'unknown' || isAmbiguous) {
        flags.push({
          ingredientName: ing.name,
          status: 'unknown_not_safe',
          severity: 'warning',
          explanation:
            ing.explanation ||
            `"${ing.name}" is unverified or ambiguous in the food rule base and is not treated as safe.`,
        });
        continue;
      }

      if (ing.isAllergen) {
        flags.push({
          ingredientName: ing.name,
          status: 'allergen',
          severity: 'critical',
          explanation:
            ing.explanation ||
            `Declared allergen${ing.allergenType ? ` (${ing.allergenType})` : ''}.`,
        });
        continue;
      }

      if (ing.hazardLevel === 'warning' || ing.hazardLevel === 'caution') {
        flags.push({
          ingredientName: ing.name,
          status: 'hazard',
          severity: ing.hazardLevel === 'warning' ? 'warning' : 'caution',
          explanation:
            ing.explanation ||
            `Flagged additive/ingredient (${ing.hazardLevel}) in food rule analysis.`,
        });
      }
    }

    return flags;
  }

  private evaluateNutrient(
    descriptor: NutrientDescriptor,
    product: FoodProduct,
    profile: PreferenceProfile | null,
    basis: CompatibilityBasis,
    servingSize: number,
    servingUnit: string,
  ): NutrientCompatibilityRow {
    const fact = this.findMatchingFact(product.nutritionFacts || [], descriptor.aliases);
    const { perServingValue, per100gValue, unit } = this.extractValues(
      fact,
      descriptor.defaultUnit,
      servingSize,
    );

    const perServingDisplay =
      perServingValue !== null ? `${this.formatNum(perServingValue)} ${unit}` : 'Unknown';
    const per100gDisplay =
      per100gValue !== null ? `${this.formatNum(per100gValue)} ${unit}` : 'Unknown';
    const activeValue = basis === 'per_100g' ? per100gValue : perServingValue;
    const activeDisplay = basis === 'per_100g' ? per100gDisplay : perServingDisplay;

    const target = this.resolveTarget(
      descriptor.key,
      profile,
      basis,
      servingSize,
      servingUnit,
      unit,
    );

    if (activeValue === null) {
      return {
        nutrientKey: descriptor.key,
        label: descriptor.label,
        unit,
        perServingValue,
        perServingDisplay,
        per100gValue,
        per100gDisplay,
        activeValue: null,
        activeDisplay: 'Unknown',
        targetValue: target.value,
        targetLabel: target.label,
        targetSource: target.source,
        direction: descriptor.direction,
        status: 'unknown',
        citation: `Missing ${descriptor.label} data — marked Unknown (never assumed 0).`,
      };
    }

    if (target.value === null) {
      return {
        nutrientKey: descriptor.key,
        label: descriptor.label,
        unit,
        perServingValue,
        perServingDisplay,
        per100gValue,
        per100gDisplay,
        activeValue,
        activeDisplay,
        targetValue: null,
        targetLabel: target.label,
        targetSource: target.source,
        direction: descriptor.direction,
        status: 'informational',
        citation: `${activeDisplay} recorded (${basis === 'per_100g' ? `per 100${servingUnit}` : `per ${servingSize}${servingUnit} serving`}); no personal threshold set.`,
      };
    }

    let status: NutrientCheckStatus = 'pass';
    let citation = `${activeDisplay} is within ${target.label}.`;

    if (descriptor.direction === 'max' && activeValue > target.value) {
      status = 'exceeded';
      citation = `${activeDisplay} exceeds ${target.label} (${basis === 'per_100g' ? `per 100${servingUnit}` : `per ${servingSize}${servingUnit} serving`}).`;
    } else if (descriptor.direction === 'min' && activeValue < target.value) {
      status = 'below_min';
      citation = `${activeDisplay} is below ${target.label} (${basis === 'per_100g' ? `per 100${servingUnit}` : `per ${servingSize}${servingUnit} serving`}).`;
    }

    return {
      nutrientKey: descriptor.key,
      label: descriptor.label,
      unit,
      perServingValue,
      perServingDisplay,
      per100gValue,
      per100gDisplay,
      activeValue,
      activeDisplay,
      targetValue: target.value,
      targetLabel: target.label,
      targetSource: target.source,
      direction: descriptor.direction,
      status,
      citation,
    };
  }

  private resolveTarget(
    key: NutrientCompatibilityRow['nutrientKey'],
    profile: PreferenceProfile | null,
    basis: CompatibilityBasis,
    servingSize: number,
    servingUnit: string,
    unit: string,
  ): {
    value: number | null;
    label: string;
    source: NutrientCompatibilityRow['targetSource'];
  } {
    const scaleForBasis = (perServingTarget: number): number => {
      if (basis === 'per_serving') return perServingTarget;
      return Math.round(((perServingTarget * 100) / servingSize) * 100) / 100;
    };

    const basisUnitLabel =
      basis === 'per_100g' ? `per 100${servingUnit}` : 'per serving';

    if (key === 'energy' && profile?.calorieGoal && profile.calorieGoal > 0) {
      // Single-food meal reference ceiling: ~35% of user's daily calorie target per serving
      const perServingCap = Math.round(profile.calorieGoal * 0.35);
      const val = scaleForBasis(perServingCap);
      return {
        value: val,
        label: `<=${this.formatNum(val)} kcal ${basisUnitLabel} (35% of ${profile.calorieGoal} kcal daily target)`,
        source: 'user_profile',
      };
    }

    if (key === 'sugars') {
      if (profile?.maxSugarPerServing !== null && profile?.maxSugarPerServing !== undefined) {
        const val = scaleForBasis(Number(profile.maxSugarPerServing));
        return {
          value: val,
          label: `<=${this.formatNum(val)}g ${basisUnitLabel}`,
          source: 'user_profile',
        };
      }
      if (basis === 'per_100g') {
        const ref = REFERENCE_PER_100G.sugars;
        return { value: ref.value, label: ref.label, source: 'reference_guide' };
      }
    }

    if (key === 'sodium') {
      if (profile?.maxSodiumPerServing !== null && profile?.maxSodiumPerServing !== undefined) {
        const rawUserVal = Number(profile.maxSodiumPerServing);
        const scaled = scaleForBasis(unit === 'mg' ? rawUserVal * 1000 : rawUserVal);
        return {
          value: scaled,
          label: `<=${this.formatNum(scaled)}${unit} ${basisUnitLabel}`,
          source: 'user_profile',
        };
      }
      if (basis === 'per_100g') {
        const ref = REFERENCE_PER_100G.sodium;
        const val = unit === 'mg' ? ref.value * 1000 : ref.value;
        return { value: val, label: ref.label, source: 'reference_guide' };
      }
    }

    if (key === 'saturated_fat') {
      if (
        profile?.maxSaturatedFatPerServing !== null &&
        profile?.maxSaturatedFatPerServing !== undefined
      ) {
        const val = scaleForBasis(Number(profile.maxSaturatedFatPerServing));
        return {
          value: val,
          label: `<=${this.formatNum(val)}g ${basisUnitLabel}`,
          source: 'user_profile',
        };
      }
      if (basis === 'per_100g') {
        const ref = REFERENCE_PER_100G.saturated_fat;
        return { value: ref.value, label: ref.label, source: 'reference_guide' };
      }
    }

    if (key === 'fiber') {
      if (profile?.minFiberPerServing !== null && profile?.minFiberPerServing !== undefined) {
        const val = scaleForBasis(Number(profile.minFiberPerServing));
        return {
          value: val,
          label: `>=${this.formatNum(val)}g ${basisUnitLabel}`,
          source: 'user_profile',
        };
      }
    }

    if (key === 'protein') {
      if (profile?.minProteinPerServing !== null && profile?.minProteinPerServing !== undefined) {
        const val = scaleForBasis(Number(profile.minProteinPerServing));
        return {
          value: val,
          label: `>=${this.formatNum(val)}g ${basisUnitLabel}`,
          source: 'user_profile',
        };
      }
    }

    return {
      value: null,
      label: 'No personal threshold set',
      source: 'none',
    };
  }

  private extractValues(
    fact: NutritionFact | undefined,
    defaultUnit: string,
    servingSize: number,
  ): { perServingValue: number | null; per100gValue: number | null; unit: string } {
    if (!fact) {
      return { perServingValue: null, per100gValue: null, unit: defaultUnit };
    }

    const raw100 =
      fact.amountPer100g !== null &&
      fact.amountPer100g !== undefined &&
      !Number.isNaN(Number(fact.amountPer100g))
        ? Number(fact.amountPer100g)
        : null;
    const rawServ =
      fact.amountPerServing !== null &&
      fact.amountPerServing !== undefined &&
      !Number.isNaN(Number(fact.amountPerServing))
        ? Number(fact.amountPerServing)
        : null;

    const per100gValue =
      raw100 !== null
        ? raw100
        : rawServ !== null && servingSize > 0
          ? Math.round(((rawServ * 100) / servingSize) * 100) / 100
          : null;

    const perServingValue =
      rawServ !== null
        ? rawServ
        : raw100 !== null
          ? Math.round(((raw100 * servingSize) / 100) * 100) / 100
          : null;

    return {
      perServingValue,
      per100gValue,
      unit: fact.unit || defaultUnit,
    };
  }

  private findMatchingFact(
    facts: NutritionFact[],
    aliases: string[],
  ): NutritionFact | undefined {
    return facts.find((f) => {
      const lower = (f.nutrient || '').trim().toLowerCase();
      return aliases.some((a) => lower === a || lower.includes(a));
    });
  }

  private findPerServingNumeric(product: FoodProduct, aliases: string[]): number | null {
    const fact = this.findMatchingFact(product.nutritionFacts || [], aliases);
    const { perServingValue } = this.extractValues(
      fact,
      'g',
      Number(product.servingSize) || 100,
    );
    return perServingValue;
  }

  private resolveOverallVerdict(params: {
    product: FoodProduct;
    conflictEvaluation: ConflictEvaluationResult;
    exceededCount: number;
    belowMinCount: number;
    unknownNutrientsCount: number;
    hasUnknownIngredients: boolean;
    hasTagInconsistency: boolean;
    ingredientFlags: IngredientSafetyFlag[];
  }): {
    overallVerdict: CompatibilityReport['overallVerdict'];
    verdictLabel: string;
    verdictSummary: string;
  } {
    if (params.product.status === 'banned') {
      return {
        overallVerdict: 'incompatible',
        verdictLabel: 'Incompatible (Banned)',
        verdictSummary: `Product is currently under statutory ban: ${params.product.banReason || 'quarantined'}.`,
      };
    }

    if (params.conflictEvaluation.hasAllergenConflict || params.conflictEvaluation.hasDietaryConflict) {
      return {
        overallVerdict: 'incompatible',
        verdictLabel: 'Incompatible with Profile',
        verdictSummary: `Conflicts detected against your allergy or dietary profile (${params.conflictEvaluation.conflicts.length} conflict(s)).`,
      };
    }

    if (params.hasTagInconsistency) {
      return {
        overallVerdict: 'incompatible',
        verdictLabel: 'Label Tag Inconsistency',
        verdictSummary:
          'One or more declared dietary tags contradict ingredients or nutrition facts recorded on this product.',
      };
    }

    if (params.exceededCount > 0 || params.belowMinCount > 0) {
      return {
        overallVerdict: 'caution',
        verdictLabel: 'Nutrition Threshold Caution',
        verdictSummary: `${params.exceededCount + params.belowMinCount} nutrient metric(s) fall outside configured targets.`,
      };
    }

    if (params.hasUnknownIngredients || params.unknownNutrientsCount > 0) {
      return {
        overallVerdict: 'unverified',
        verdictLabel: 'Incomplete / Unverified Data',
        verdictSummary:
          'Some ingredients or nutrition values are missing or unclassified — unverified items are not assumed safe.',
      };
    }

    if (params.ingredientFlags.length > 0) {
      return {
        overallVerdict: 'caution',
        verdictLabel: 'Caution (Flagged Ingredients)',
        verdictSummary: `${params.ingredientFlags.length} ingredient caution or additive notice(s) found.`,
      };
    }

    return {
      overallVerdict: 'compatible',
      verdictLabel: 'Compatible with Targets',
      verdictSummary:
        'All recorded nutrients, ingredients, and dietary tags align with your active compatibility rules.',
    };
  }

  private formatNum(val: number): string {
    return Number.isInteger(val) ? String(val) : String(Math.round(val * 100) / 100);
  }
}
