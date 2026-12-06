// Feature F17: RecommendationEngine Unit Tests
import { RecommendationEngine } from './recommendation.engine';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { PreferenceProfile } from '../models/preference-profile.entity';

describe('RecommendationEngine (Unit Tests - F17)', () => {
  let engine: RecommendationEngine;

  const profile: PreferenceProfile = {
    id: 1,
    userId: 5,
    allergies: ['Peanut'],
    dietaryPreferences: ['Dairy-Free'],
    dislikedIngredients: [],
    calorieGoal: 2000,
    maxSugarPerServing: 12,
    maxSodiumPerServing: null,
    minProteinPerServing: null,
    maxSaturatedFatPerServing: null,
    minFiberPerServing: null,
    age: 26,
    gender: 'male',
    heightCm: 175,
    weightKg: 70,
    activityLevel: 'moderate',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const targetDrink = {
    id: 1,
    name: 'Sugary Mango Drink',
    brand: 'PRAN',
    category: 'Beverages',
    status: 'active',
    qualityScore: 58,
    servingSize: 250,
    servingUnit: 'ml',
    dietaryTags: ['Dairy-Free'],
    ingredients: [{ name: 'Water', isAllergen: false, hazardLevel: 'safe', analysisStatus: 'matched' }],
    nutritionFacts: [
      { nutrient: 'Energy', amountPer100g: 50, amountPerServing: 125, unit: 'kcal' },
      { nutrient: 'Sugars', amountPer100g: 10, amountPerServing: 25, unit: 'g' },
      { nutrient: 'Salt', amountPer100g: 0.2, amountPerServing: 0.5, unit: 'g' },
      { nutrient: 'Saturated Fat', amountPer100g: 0, amountPerServing: 0, unit: 'g' },
      { nutrient: 'Dietary Fiber', amountPer100g: 0, amountPerServing: 0, unit: 'g' },
      { nutrient: 'Protein', amountPer100g: 0, amountPerServing: 0, unit: 'g' },
    ],
  } as unknown as FoodProduct;

  beforeEach(() => {
    engine = new RecommendationEngine();
  });

  it('strictly rejects cross-category products even if they have higher scores', () => {
    const crossCategoryOats = {
      ...targetDrink,
      id: 2,
      name: 'Rolled Oats',
      category: 'Cereals & Oats',
      qualityScore: 95,
    } as FoodProduct;

    const sameCategoryTea = {
      ...targetDrink,
      id: 3,
      name: 'Pure Green Tea',
      category: 'Beverages',
      qualityScore: 92,
      nutritionFacts: [
        { nutrient: 'Energy', amountPer100g: 1, amountPerServing: 2.5, unit: 'kcal' },
        { nutrient: 'Sugars', amountPer100g: 0, amountPerServing: 0, unit: 'g' },
        { nutrient: 'Salt', amountPer100g: 0, amountPerServing: 0, unit: 'g' },
        { nutrient: 'Saturated Fat', amountPer100g: 0, amountPerServing: 0, unit: 'g' },
        { nutrient: 'Dietary Fiber', amountPer100g: 0, amountPerServing: 0, unit: 'g' },
        { nutrient: 'Protein', amountPer100g: 0, amountPerServing: 0, unit: 'g' },
      ],
    } as FoodProduct;

    const result = engine.rankAlternatives(targetDrink, [crossCategoryOats, sameCategoryTea], profile);

    expect(result.rejectedCrossCategoryCount).toBe(1);
    expect(result.alternatives).toHaveLength(1);
    expect(result.alternatives[0].product.id).toBe(3);
  });

  it('filters out conflicting foods (allergen or dietary conflict) and explains why ranking improved', () => {
    const dairyConflictShake = {
      ...targetDrink,
      id: 4,
      name: 'Creamy Whey Shake',
      category: 'Beverages',
      qualityScore: 90,
      dietaryTags: [],
      ingredients: [{ name: 'Whey Concentrate', isAllergen: true, allergenType: 'Milk', hazardLevel: 'safe', analysisStatus: 'matched' }],
    } as unknown as FoodProduct;

    const coconutWater = {
      ...targetDrink,
      id: 5,
      name: 'Pure Coconut Water',
      category: 'Beverages',
      qualityScore: 86,
      dietaryTags: ['Dairy-Free', 'Vegan'],
      nutritionFacts: [
        { nutrient: 'Energy', amountPer100g: 19, amountPerServing: 47, unit: 'kcal' },
        { nutrient: 'Sugars', amountPer100g: 2.5, amountPerServing: 6.25, unit: 'g' },
        { nutrient: 'Salt', amountPer100g: 0.04, amountPerServing: 0.1, unit: 'g' },
        { nutrient: 'Saturated Fat', amountPer100g: 0, amountPerServing: 0, unit: 'g' },
        { nutrient: 'Dietary Fiber', amountPer100g: 0, amountPerServing: 0, unit: 'g' },
        { nutrient: 'Protein', amountPer100g: 0.5, amountPerServing: 1.2, unit: 'g' },
      ],
    } as unknown as FoodProduct;

    const result = engine.rankAlternatives(targetDrink, [dairyConflictShake, coconutWater], profile);

    expect(result.filteredOutConflictCount).toBe(1);
    expect(result.alternatives).toHaveLength(1);
    expect(result.alternatives[0].product.id).toBe(5);
    expect(result.alternatives[0].scoreDelta).toBe(28);
    expect(result.alternatives[0].rankingReasons.join(' ')).toContain('+28 pts');
    expect(result.alternatives[0].rankingReasons.join(' ')).toContain('Clear of declared allergens (Peanut)');
    expect(result.alternatives[0].rankingReasons.join(' ')).toContain('Lower sugar');
  });
});
