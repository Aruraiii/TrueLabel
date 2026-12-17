/**
 * Feature F21: Formulation and label change tracking
 * Pure zero-DB domain engine computing ingredient, allergen, additive, nutrition label,
 * dietary tag, and score diffs between two FoodProductVersion snapshots.
 */

export interface VersionIngredientSnapshot {
  name: string;
  isAllergen?: boolean;
  allergenType?: string | null;
  additiveCode?: string | null;
  hazardLevel?: string | null;
  analysisStatus?: string | null;
}

export interface VersionNutritionSnapshot {
  nutrient: string;
  amountPer100g: number;
  unit: string;
}

export interface VersionSnapshotInput {
  versionNumber: number;
  changeSummary?: string | null;
  ingredients: VersionIngredientSnapshot[];
  nutritionFacts: VersionNutritionSnapshot[];
  dietaryTags: string[];
  servingSize: number;
  servingUnit: string;
  qualityScore: number | null;
  createdAt?: Date | string;
}

export interface IngredientDiffItem {
  name: string;
  isAllergen: boolean;
  allergenType: string | null;
  additiveCode: string | null;
  hazardLevel: string;
  isFlaggedAdditive: boolean;
  statusNote: string | null;
}

export type NutritionDiffStatus = 'added' | 'removed' | 'increased' | 'decreased' | 'unchanged';

export interface NutritionDiffItem {
  nutrient: string;
  unit: string;
  previousAmount: number | null;
  currentAmount: number | null;
  delta: number | null;
  deltaFormatted: string;
  status: NutritionDiffStatus;
}

export interface FormulationDiffReport {
  fromVersion: number;
  toVersion: number;
  addedIngredients: IngredientDiffItem[];
  removedIngredients: IngredientDiffItem[];
  unchangedIngredients: IngredientDiffItem[];
  newAllergens: IngredientDiffItem[];
  newFlaggedAdditives: IngredientDiffItem[];
  nutritionDiffs: NutritionDiffItem[];
  addedDietaryTags: string[];
  removedDietaryTags: string[];
  servingChanged: boolean;
  previousServingLabel: string;
  currentServingLabel: string;
  previousScore: number | null;
  currentScore: number | null;
  scoreDelta: number | null;
  hasMaterialChanges: boolean;
}

export class FormulationDiffEngine {
  /**
   * Compare two formulation snapshots (from -> to) and highlight new allergens,
   * newly flagged additives, removed ingredients, and nutrition label deltas.
   */
  diffVersions(
    previous: VersionSnapshotInput,
    current: VersionSnapshotInput,
  ): FormulationDiffReport {
    const prevIngMap = new Map<string, VersionIngredientSnapshot>();
    for (const ing of previous.ingredients || []) {
      const key = this.normalizeKey(ing.name);
      if (key && !prevIngMap.has(key)) {
        prevIngMap.set(key, ing);
      }
    }

    const currIngMap = new Map<string, VersionIngredientSnapshot>();
    for (const ing of current.ingredients || []) {
      const key = this.normalizeKey(ing.name);
      if (key && !currIngMap.has(key)) {
        currIngMap.set(key, ing);
      }
    }

    const addedIngredients: IngredientDiffItem[] = [];
    const removedIngredients: IngredientDiffItem[] = [];
    const unchangedIngredients: IngredientDiffItem[] = [];
    const newAllergens: IngredientDiffItem[] = [];
    const newFlaggedAdditives: IngredientDiffItem[] = [];

    for (const [key, currIng] of currIngMap.entries()) {
      const prevIng = prevIngMap.get(key);
      const item = this.toIngredientDiffItem(currIng);

      if (!prevIng) {
        addedIngredients.push(item);
        if (item.isAllergen) {
          newAllergens.push(item);
        }
        if (item.isFlaggedAdditive) {
          newFlaggedAdditives.push(item);
        }
      } else {
        const prevItem = this.toIngredientDiffItem(prevIng);
        const becameAllergen = !prevItem.isAllergen && item.isAllergen;
        const becameFlagged = !prevItem.isFlaggedAdditive && item.isFlaggedAdditive;

        if (becameAllergen) {
          newAllergens.push({
            ...item,
            statusNote: 'Newly classified as allergen',
          });
        }
        if (becameFlagged) {
          newFlaggedAdditives.push({
            ...item,
            statusNote: 'Newly flagged additive',
          });
        }

        unchangedIngredients.push({
          ...item,
          statusNote:
            becameAllergen || becameFlagged
              ? 'Classification updated under food rules'
              : null,
        });
      }
    }

    for (const [key, prevIng] of prevIngMap.entries()) {
      if (!currIngMap.has(key)) {
        removedIngredients.push(this.toIngredientDiffItem(prevIng));
      }
    }

    const nutritionDiffs = this.diffNutrition(
      previous.nutritionFacts || [],
      current.nutritionFacts || [],
    );

    const prevTags = new Set(
      (previous.dietaryTags || []).map((t) => t.trim()).filter(Boolean),
    );
    const currTags = new Set(
      (current.dietaryTags || []).map((t) => t.trim()).filter(Boolean),
    );

    const addedDietaryTags = Array.from(currTags).filter((t) => !prevTags.has(t));
    const removedDietaryTags = Array.from(prevTags).filter((t) => !currTags.has(t));

    const previousServingLabel = `${previous.servingSize}${previous.servingUnit || 'g'}`;
    const currentServingLabel = `${current.servingSize}${current.servingUnit || 'g'}`;
    const servingChanged =
      Number(previous.servingSize) !== Number(current.servingSize) ||
      (previous.servingUnit || 'g') !== (current.servingUnit || 'g');

    const previousScore =
      previous.qualityScore !== null && previous.qualityScore !== undefined
        ? Math.round(Number(previous.qualityScore))
        : null;
    const currentScore =
      current.qualityScore !== null && current.qualityScore !== undefined
        ? Math.round(Number(current.qualityScore))
        : null;
    const scoreDelta =
      previousScore !== null && currentScore !== null
        ? currentScore - previousScore
        : null;

    const hasMaterialChanges =
      addedIngredients.length > 0 ||
      removedIngredients.length > 0 ||
      newAllergens.length > 0 ||
      newFlaggedAdditives.length > 0 ||
      nutritionDiffs.some((d) => d.status !== 'unchanged') ||
      addedDietaryTags.length > 0 ||
      removedDietaryTags.length > 0 ||
      servingChanged;

    return {
      fromVersion: previous.versionNumber,
      toVersion: current.versionNumber,
      addedIngredients,
      removedIngredients,
      unchangedIngredients,
      newAllergens,
      newFlaggedAdditives,
      nutritionDiffs,
      addedDietaryTags,
      removedDietaryTags,
      servingChanged,
      previousServingLabel,
      currentServingLabel,
      previousScore,
      currentScore,
      scoreDelta,
      hasMaterialChanges,
    };
  }

  private diffNutrition(
    previousFacts: VersionNutritionSnapshot[],
    currentFacts: VersionNutritionSnapshot[],
  ): NutritionDiffItem[] {
    const prevMap = new Map<string, VersionNutritionSnapshot>();
    for (const fact of previousFacts) {
      const key = this.normalizeKey(fact.nutrient);
      if (key && !prevMap.has(key)) prevMap.set(key, fact);
    }

    const currMap = new Map<string, VersionNutritionSnapshot>();
    for (const fact of currentFacts) {
      const key = this.normalizeKey(fact.nutrient);
      if (key && !currMap.has(key)) currMap.set(key, fact);
    }

    const allKeys = new Set<string>([...prevMap.keys(), ...currMap.keys()]);
    const diffs: NutritionDiffItem[] = [];

    for (const key of allKeys) {
      const prev = prevMap.get(key);
      const curr = currMap.get(key);
      const nutrient = curr?.nutrient || prev?.nutrient || key;
      const unit = curr?.unit || prev?.unit || 'g';

      if (!prev && curr) {
        const val = this.round2(Number(curr.amountPer100g));
        diffs.push({
          nutrient,
          unit,
          previousAmount: null,
          currentAmount: val,
          delta: val,
          deltaFormatted: `+${val} ${unit} (new)`,
          status: 'added',
        });
        continue;
      }

      if (prev && !curr) {
        const val = this.round2(Number(prev.amountPer100g));
        diffs.push({
          nutrient,
          unit,
          previousAmount: val,
          currentAmount: null,
          delta: -val,
          deltaFormatted: `-${val} ${unit} (removed)`,
          status: 'removed',
        });
        continue;
      }

      if (prev && curr) {
        const prevVal = this.round2(Number(prev.amountPer100g));
        const currVal = this.round2(Number(curr.amountPer100g));
        const delta = this.round2(currVal - prevVal);
        let status: NutritionDiffStatus = 'unchanged';
        let deltaFormatted = 'No change';
        if (delta > 0.001) {
          status = 'increased';
          deltaFormatted = `+${delta} ${unit}`;
        } else if (delta < -0.001) {
          status = 'decreased';
          deltaFormatted = `${delta} ${unit}`;
        }

        diffs.push({
          nutrient,
          unit,
          previousAmount: prevVal,
          currentAmount: currVal,
          delta,
          deltaFormatted,
          status,
        });
      }
    }

    return diffs;
  }

  private toIngredientDiffItem(ing: VersionIngredientSnapshot): IngredientDiffItem {
    const hazardLevel = String(ing.hazardLevel || 'safe').toLowerCase();
    const isAllergen = Boolean(ing.isAllergen || ing.allergenType);
    const isFlaggedAdditive =
      hazardLevel === 'warning' ||
      hazardLevel === 'hazardous' ||
      hazardLevel === 'caution' ||
      Boolean(ing.additiveCode && hazardLevel !== 'safe');

    return {
      name: ing.name,
      isAllergen,
      allergenType: ing.allergenType || null,
      additiveCode: ing.additiveCode || null,
      hazardLevel,
      isFlaggedAdditive,
      statusNote: null,
    };
  }

  private normalizeKey(value: string): string {
    return String(value || '').trim().toLowerCase();
  }

  private round2(num: number): number {
    return Math.round(num * 100) / 100;
  }
}
