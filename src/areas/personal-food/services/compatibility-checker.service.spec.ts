// Feature F18: CompatibilityCheckerService Unit Tests
import { CompatibilityCheckerService } from './compatibility-checker.service';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { PreferenceProfile } from '../models/preference-profile.entity';

describe('CompatibilityCheckerService (Unit Tests - F18)', () => {
  let checker: CompatibilityCheckerService;

  const baseProfile: PreferenceProfile = {
    id: 1,
    userId: 5,
    allergies: ['Peanut'],
    dietaryPreferences: ['Vegetarian'],
    dislikedIngredients: ['Palm Oil'],
    calorieGoal: 2000,
    maxSugarPerServing: 8,
    maxSodiumPerServing: 0.5,
    minProteinPerServing: 5,
    maxSaturatedFatPerServing: 3,
    minFiberPerServing: 4,
    age: 28,
    gender: 'male',
    heightCm: 175,
    weightKg: 70,
    activityLevel: 'moderate',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const makeProduct = (overrides: Partial<FoodProduct> = {}): FoodProduct =>
    ({
      id: 10,
      name: 'Whole Grain Oat Cereal',
      brand: 'Quaker',
      category: 'Cereals & Oats',
      barcode: '0030000010204',
      servingSize: 40,
      servingUnit: 'g',
      status: 'active',
      qualityScore: 88,
      manufacturerId: 2,
      dietaryTags: ['Vegetarian', 'Vegan'],
      ingredients: [
        {
          id: 1,
          name: 'Whole Grain Rolled Oats',
          isAllergen: false,
          hazardLevel: 'safe',
          analysisStatus: 'matched',
          explanation: 'Whole grain oat staple',
        } as any,
      ],
      nutritionFacts: [
        { nutrient: 'Energy', amountPer100g: 375, amountPerServing: 150, unit: 'kcal' } as any,
        { nutrient: 'Sugars', amountPer100g: 2.5, amountPerServing: 1, unit: 'g' } as any,
        { nutrient: 'Salt', amountPer100g: 0.05, amountPerServing: 0.02, unit: 'g' } as any,
        { nutrient: 'Saturated Fat', amountPer100g: 2.5, amountPerServing: 1, unit: 'g' } as any,
        { nutrient: 'Dietary Fiber', amountPer100g: 12.5, amountPerServing: 5, unit: 'g' } as any,
        { nutrient: 'Protein', amountPer100g: 15, amountPerServing: 6, unit: 'g' } as any,
      ],
      ...overrides,
    }) as FoodProduct;

  beforeEach(() => {
    checker = new CompatibilityCheckerService();
  });

  it('evaluates compatible product across both per_serving and per_100g with explicit units', () => {
    const product = makeProduct();

    const perServing = checker.checkProductCompatibility(baseProfile, product, 'per_serving');
    const per100g = checker.checkProductCompatibility(baseProfile, product, 'per_100g');

    expect(perServing.overallVerdict).toBe('compatible');
    expect(perServing.basisLabel).toBe('Per Serving (40 g)');
    expect(perServing.exceededCount).toBe(0);
    expect(perServing.belowMinCount).toBe(0);
    expect(per100g.basisLabel).toBe('Per 100 g');
    expect(per100g.nutrientRows.find((r) => r.nutrientKey === 'fiber')?.activeDisplay).toBe('12.5 g');
  });

  it('marks missing nutrient values explicitly as unknown instead of treating them as 0', () => {
    const partialProduct = makeProduct({
      nutritionFacts: [
        { nutrient: 'Energy', amountPer100g: 200, amountPerServing: 80, unit: 'kcal' } as any,
      ],
    });

    const report = checker.checkProductCompatibility(baseProfile, partialProduct, 'per_serving');
    const sugarRow = report.nutrientRows.find((r) => r.nutrientKey === 'sugars');

    expect(sugarRow?.status).toBe('unknown');
    expect(sugarRow?.activeDisplay).toBe('Unknown');
    expect(sugarRow?.citation).toContain('never assumed 0');
    expect(report.unknownNutrientsCount).toBe(5);
    expect(report.overallVerdict).toBe('unverified');
  });

  it('never treats unknown or ambiguous ingredients as safe', () => {
    const mysteryProduct = makeProduct({
      ingredients: [
        {
          id: 99,
          name: 'Natural Flavoring Blend',
          isAllergen: false,
          hazardLevel: 'safe',
          analysisStatus: 'unknown',
        } as any,
      ],
    });

    const report = checker.checkProductCompatibility(baseProfile, mysteryProduct, 'per_serving');

    expect(report.hasUnknownIngredients).toBe(true);
    expect(report.allIngredientsVerified).toBe(false);
    expect(report.ingredientFlags[0].status).toBe('unknown_not_safe');
    expect(report.overallVerdict).toBe('unverified');
  });

  it('detects inconsistent declared dietaryTags against actual ingredients with citations', () => {
    const mislabeledProduct = makeProduct({
      dietaryTags: ['Vegetarian', 'Dairy-Free'],
      ingredients: [
        { id: 1, name: 'Gelatin', isAllergen: false, hazardLevel: 'safe', analysisStatus: 'matched' } as any,
        { id: 2, name: 'Whey Concentrate', isAllergen: true, allergenType: 'Milk', hazardLevel: 'safe', analysisStatus: 'matched' } as any,
      ],
    });

    const report = checker.checkProductCompatibility(null, mislabeledProduct, 'per_serving');

    expect(report.hasTagInconsistency).toBe(true);
    expect(report.overallVerdict).toBe('incompatible');
    expect(report.tagAudits.find((t) => t.tag === 'Vegetarian')?.consistent).toBe(false);
    expect(report.tagAudits.find((t) => t.tag === 'Vegetarian')?.citation).toContain('Gelatin');
    expect(report.tagAudits.find((t) => t.tag === 'Dairy-Free')?.citation).toContain('Whey');
  });

  it('flags exceeded ceiling and below-minimum fiber with concrete recorded values', () => {
    const sugaryLowFiber = makeProduct({
      nutritionFacts: [
        { nutrient: 'Energy', amountPer100g: 450, amountPerServing: 180, unit: 'kcal' } as any,
        { nutrient: 'Sugars', amountPer100g: 40, amountPerServing: 16, unit: 'g' } as any,
        { nutrient: 'Salt', amountPer100g: 0.25, amountPerServing: 0.1, unit: 'g' } as any,
        { nutrient: 'Saturated Fat', amountPer100g: 12.5, amountPerServing: 5, unit: 'g' } as any,
        { nutrient: 'Dietary Fiber', amountPer100g: 2.5, amountPerServing: 1, unit: 'g' } as any,
        { nutrient: 'Protein', amountPer100g: 15, amountPerServing: 6, unit: 'g' } as any,
      ],
    });

    const report = checker.checkProductCompatibility(baseProfile, sugaryLowFiber, 'per_serving');

    expect(report.exceededCount).toBe(2); // Sugars + Sat Fat
    expect(report.belowMinCount).toBe(1); // Fiber
    expect(report.overallVerdict).toBe('caution');
    expect(report.nutrientRows.find((r) => r.nutrientKey === 'sugars')?.citation).toContain('16 g exceeds');
    expect(report.nutrientRows.find((r) => r.nutrientKey === 'fiber')?.citation).toContain('1 g is below');
  });
});
