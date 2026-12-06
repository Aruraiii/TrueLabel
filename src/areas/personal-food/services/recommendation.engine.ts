// Feature F17: Pure Better-Fit Food Recommendation Engine (Zero DB Dependencies)
import { Injectable } from '@nestjs/common';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { PreferenceProfile } from '../models/preference-profile.entity';
import { ConflictEvaluatorService } from './conflict-evaluator.service';
import {
  CompatibilityCheckerService,
  CompatibilityReport,
} from './compatibility-checker.service';

export interface RecommendedAlternative {
  product: FoodProduct;
  scoreDelta: number;
  scoreDeltaLabel: string;
  compatibilityVerdict: CompatibilityReport['overallVerdict'];
  compatibilityLabel: string;
  rankingReasons: string[];
  hasNutritionAdvisory: boolean;
  advisoryNotes: string[];
}

export interface RecommendationEvaluationSummary {
  targetProduct: FoodProduct;
  sameCategoryOnly: string;
  alternatives: RecommendedAlternative[];
  totalConsideredInCategory: number;
  rejectedCrossCategoryCount: number;
  filteredOutConflictCount: number;
  lowerOrEqualScoreSkippedCount: number;
}

/**
 * Pure domain engine for Feature F17: Better-Fit Food Recommendations.
 * Enforces strict same-category filtering, excludes profile allergen/dietary conflicts,
 * ranks higher-scoring alternatives, and produces transparent ranking explanations.
 */
@Injectable()
export class RecommendationEngine {
  private readonly conflictEvaluator = new ConflictEvaluatorService();
  private readonly compatibilityChecker = new CompatibilityCheckerService();

  rankAlternatives(
    targetProduct: FoodProduct,
    candidates: FoodProduct[],
    profile: PreferenceProfile | null,
    options: { requireHigherScore?: boolean } = {},
  ): RecommendationEvaluationSummary {
    const requireHigherScore = options.requireHigherScore !== false;
    const targetScore = Number(targetProduct.qualityScore) || 0;
    const targetCategory = (targetProduct.category || '').trim();

    let totalConsideredInCategory = 0;
    let rejectedCrossCategoryCount = 0;
    let filteredOutConflictCount = 0;
    let lowerOrEqualScoreSkippedCount = 0;

    const scoredCandidates: Array<{
      item: RecommendedAlternative;
      rankKey: number;
    }> = [];

    for (const candidate of candidates) {
      if (!candidate || candidate.id === targetProduct.id) {
        continue;
      }

      if ((candidate.category || '').trim() !== targetCategory) {
        rejectedCrossCategoryCount++;
        continue;
      }

      if (candidate.status !== 'active') {
        continue;
      }

      totalConsideredInCategory++;

      const conflict = this.conflictEvaluator.evaluateProductConflict(profile, candidate);
      if (conflict.hasAllergenConflict || conflict.hasDietaryConflict) {
        filteredOutConflictCount++;
        continue;
      }

      const candidateScore = Number(candidate.qualityScore) || 0;
      const scoreDelta = Math.round(candidateScore - targetScore);
      if (requireHigherScore && scoreDelta <= 0) {
        lowerOrEqualScoreSkippedCount++;
        continue;
      }

      const compatibility = this.compatibilityChecker.checkProductCompatibility(
        profile,
        candidate,
        'per_serving',
      );
      if (compatibility.hasTagInconsistency) {
        filteredOutConflictCount++;
        continue;
      }

      const advisoryNotes = conflict.conflicts
        .filter((c) => c.category === 'nutrition')
        .map((c) => c.description);

      const rankingReasons = this.buildRankingReasons(
        targetProduct,
        candidate,
        scoreDelta,
        profile,
        conflict.profileConfigured,
        compatibility,
      );

      // Rank priority: cleaner verdict first, then higher quality score
      const verdictPriority =
        compatibility.overallVerdict === 'compatible'
          ? 3000
          : compatibility.overallVerdict === 'unverified'
            ? 2000
            : 1000;
      const rankKey = verdictPriority + candidateScore * 10 + (scoreDelta > 0 ? 500 : 0);

      scoredCandidates.push({
        rankKey,
        item: {
          product: candidate,
          scoreDelta,
          scoreDeltaLabel:
            scoreDelta > 0 ? `+${scoreDelta} pts` : scoreDelta === 0 ? 'Same score' : `${scoreDelta} pts`,
          compatibilityVerdict: compatibility.overallVerdict,
          compatibilityLabel: compatibility.verdictLabel,
          rankingReasons,
          hasNutritionAdvisory: advisoryNotes.length > 0,
          advisoryNotes,
        },
      });
    }

    scoredCandidates.sort((a, b) => {
      if (b.rankKey !== a.rankKey) return b.rankKey - a.rankKey;
      return (Number(b.item.product.qualityScore) || 0) - (Number(a.item.product.qualityScore) || 0);
    });

    return {
      targetProduct,
      sameCategoryOnly: targetCategory,
      alternatives: scoredCandidates.map((entry) => entry.item),
      totalConsideredInCategory,
      rejectedCrossCategoryCount,
      filteredOutConflictCount,
      lowerOrEqualScoreSkippedCount,
    };
  }

  private buildRankingReasons(
    target: FoodProduct,
    candidate: FoodProduct,
    scoreDelta: number,
    profile: PreferenceProfile | null,
    profileConfigured: boolean,
    compatibility: CompatibilityReport,
  ): string[] {
    const reasons: string[] = [];

    if (scoreDelta > 0) {
      reasons.push(
        `+${scoreDelta} pts Food Quality Score (${Math.round(candidate.qualityScore)}/100 vs ${Math.round(target.qualityScore)}/100)`,
      );
    } else {
      reasons.push(
        `Score ${Math.round(candidate.qualityScore)}/100 in same category (${candidate.category})`,
      );
    }

    if (profileConfigured && profile) {
      if (profile.allergies && profile.allergies.length > 0) {
        reasons.push(`Clear of declared allergens (${profile.allergies.join(', ')})`);
      }
      if (profile.dietaryPreferences && profile.dietaryPreferences.length > 0) {
        reasons.push(`Matches ${profile.dietaryPreferences.join(', ')} rules`);
      }
    } else {
      reasons.push(`Same category (${candidate.category}) verified active alternative`);
    }

    // Highlight concrete nutrient improvements per serving when both products record them
    const sugarDiff = this.compareNutrientPerServing(target, candidate, ['sugar', 'sugars']);
    if (sugarDiff && sugarDiff.cand < sugarDiff.targ && sugarDiff.targ - sugarDiff.cand >= 1) {
      reasons.push(
        `Lower sugar: ${sugarDiff.cand.toFixed(1)}g vs ${sugarDiff.targ.toFixed(1)}g per serving`,
      );
    }

    const sodiumDiff = this.compareNutrientPerServing(target, candidate, ['salt', 'sodium']);
    if (sodiumDiff && sodiumDiff.cand < sodiumDiff.targ && sodiumDiff.targ - sodiumDiff.cand >= 0.05) {
      reasons.push(
        `Lower salt/sodium: ${sodiumDiff.cand.toFixed(2)}g vs ${sodiumDiff.targ.toFixed(2)}g per serving`,
      );
    }

    const fiberDiff = this.compareNutrientPerServing(target, candidate, ['fiber', 'fibre']);
    if (fiberDiff && fiberDiff.cand > fiberDiff.targ && fiberDiff.cand - fiberDiff.targ >= 0.5) {
      reasons.push(
        `Higher fiber: ${fiberDiff.cand.toFixed(1)}g vs ${fiberDiff.targ.toFixed(1)}g per serving`,
      );
    }

    if (compatibility.overallVerdict === 'compatible') {
      reasons.push('Passes all active nutrition & label tag checks');
    }

    return reasons;
  }

  private compareNutrientPerServing(
    target: FoodProduct,
    candidate: FoodProduct,
    aliases: string[],
  ): { targ: number; cand: number } | null {
    const tVal = this.getServingValue(target, aliases);
    const cVal = this.getServingValue(candidate, aliases);
    if (tVal === null || cVal === null) return null;
    return { targ: tVal, cand: cVal };
  }

  private getServingValue(product: FoodProduct, aliases: string[]): number | null {
    const facts = product.nutritionFacts || [];
    const fact = facts.find((f) =>
      aliases.some((a) => (f.nutrient || '').toLowerCase().includes(a)),
    );
    if (!fact) return null;
    if (fact.amountPerServing !== null && fact.amountPerServing !== undefined) {
      return Number(fact.amountPerServing);
    }
    if (fact.amountPer100g !== null && fact.amountPer100g !== undefined) {
      const size = Number(product.servingSize) || 100;
      return (Number(fact.amountPer100g) * size) / 100;
    }
    return null;
  }
}
