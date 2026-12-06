// Feature N4: DietGeneratorEngine Unit Tests
import { DietGeneratorEngine } from './diet-generator.engine';
import { PreferenceProfile } from '../../personal-food/models/preference-profile.entity';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';

describe('DietGeneratorEngine (Unit Tests - N4)', () => {
  let engine: DietGeneratorEngine;

  const adultProfile: PreferenceProfile = {
    id: 1,
    userId: 5,
    allergies: ['Peanut'],
    dietaryPreferences: ['Dairy-Free'],
    dislikedIngredients: [],
    calorieGoal: null,
    maxSugarPerServing: null,
    maxSodiumPerServing: null,
    minProteinPerServing: null,
    age: 26,
    gender: 'male',
    heightCm: 175,
    weightKg: 70,
    activityLevel: 'moderate',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const makeSafeFood = (id: number, name: string, category: string, kcalPer100 = 200): FoodProduct =>
    ({
      id,
      name,
      brand: 'TrueBrand',
      category,
      status: 'active',
      qualityScore: 85,
      servingSize: 100,
      servingUnit: 'g',
      dietaryTags: ['Dairy-Free', 'Vegan'],
      ingredients: [{ name: 'Whole Oats', isAllergen: false, hazardLevel: 'safe', analysisStatus: 'matched' }],
      nutritionFacts: [
        { nutrient: 'Energy', amountPer100g: kcalPer100, amountPerServing: kcalPer100, unit: 'kcal' },
        { nutrient: 'Protein', amountPer100g: 10, amountPerServing: 10, unit: 'g' },
        { nutrient: 'Carbohydrates', amountPer100g: 30, amountPerServing: 30, unit: 'g' },
        { nutrient: 'Fat', amountPer100g: 4, amountPerServing: 4, unit: 'g' },
      ],
    }) as unknown as FoodProduct;

  beforeEach(() => {
    engine = new DietGeneratorEngine();
  });

  it('blocks underage (<18) users with a professional-consult advisory', () => {
    const minorProfile = { ...adultProfile, age: 16 };

    const res = engine.evaluateEligibility(minorProfile, 'maintenance');

    expect(res.eligible).toBe(false);
    expect(res.isUnderage).toBe(true);
    expect(res.requiresProfessionalConsult).toBe(true);
    expect(res.blockedReason).toContain('Consult a healthcare professional');
  });

  it('blocks extreme calorie deficit below clinical safe floor', () => {
    const lightUser = { ...adultProfile, age: 40, gender: 'female' as const, heightCm: 155, weightKg: 48, activityLevel: 'sedentary' as const };

    const res = engine.evaluateEligibility(lightUser, 'weight_loss', null, -800);

    expect(res.eligible).toBe(false);
    expect(res.isExtremeGoal).toBe(true);
    expect(res.requiresProfessionalConsult).toBe(true);
    expect(res.blockedReason).toContain('Consult a healthcare professional');
  });

  it('generates 28-slot weekly schedule using only conflict-free active catalog foods', () => {
    const eligibility = engine.evaluateEligibility(adultProfile, 'maintenance');
    expect(eligibility.eligible).toBe(true);

    const peanutButter = {
      ...makeSafeFood(1, 'Crunchy Peanut Butter', 'Pantry'),
      ingredients: [{ name: 'Roasted Peanuts', isAllergen: true, allergenType: 'Peanut', hazardLevel: 'safe', analysisStatus: 'matched' }],
    } as unknown as FoodProduct;
    const cowsMilk = {
      ...makeSafeFood(2, 'Full Cream Dairy Milk', 'Dairy & Plant Milks'),
      dietaryTags: [],
      ingredients: [{ name: 'Whole Milk', isAllergen: true, allergenType: 'Milk', hazardLevel: 'safe', analysisStatus: 'matched' }],
    } as unknown as FoodProduct;
    const oatMeal = makeSafeFood(3, 'Rolled Oats', 'Cereals & Oats', 375);
    const pasta = makeSafeFood(4, 'Durum Wheat Pasta', 'Grains & Pasta', 350);

    const schedule = engine.generateWeeklySchedule(eligibility, adultProfile, [
      peanutButter,
      cowsMilk,
      oatMeal,
      pasta,
    ]);

    expect(schedule).toHaveLength(28);
    expect(schedule.some((s) => s.productId === 1 || s.productId === 2)).toBe(false);
    expect(schedule.every((s) => s.productId === 3 || s.productId === 4)).toBe(true);
  });

  it('validates meal swap tolerance (±15%) and blocks conflicting swap foods', () => {
    const safeSwap = makeSafeFood(10, 'Quinoa Salad', 'Packaged Meals', 200);
    const conflictSwap = {
      ...makeSafeFood(11, 'Peanut Energy Bar', 'Snacks', 250),
      ingredients: [{ name: 'Peanuts', isAllergen: true, allergenType: 'Peanut', hazardLevel: 'safe', analysisStatus: 'matched' }],
    } as unknown as FoodProduct;

    const conflictCheck = engine.validateMealSwap({
      currentItem: { id: 1, calories: 700 },
      candidateProduct: conflictSwap,
      dayItems: [{ id: 1, calories: 700 }, { id: 2, calories: 1500 }],
      dailyTargetCalories: 2200,
      profile: adultProfile,
    });
    expect(conflictCheck.allowed).toBe(false);
    expect(conflictCheck.reason).toContain('conflicts');

    // Valid swap close to target
    const validCheck = engine.validateMealSwap({
      currentItem: { id: 1, calories: 700 },
      candidateProduct: safeSwap,
      dayItems: [{ id: 1, calories: 700 }, { id: 2, calories: 1500 }],
      dailyTargetCalories: 2200,
      profile: adultProfile,
    });
    expect(validCheck.allowed).toBe(true);
    expect(validCheck.deltaPercentFromTarget).toBeLessThanOrEqual(15);

    // Off-target day (exceeds ±15% tolerance even with scaled portion)
    const extremeLowTarget = engine.validateMealSwap({
      currentItem: { id: 1, calories: 900 },
      candidateProduct: safeSwap, // max 450g * 200 kcal/100g = 900 kcal, but say desired is 100 kcal vs 50 kcal target
      dayItems: [{ id: 1, calories: 900 }, { id: 2, calories: 1900 }],
      dailyTargetCalories: 2000, // other=1900 + min ~80 = > 2000; wait 1900+900=2800 (40% delta)
      profile: adultProfile,
    });
    expect(extremeLowTarget.allowed).toBe(false);
    expect(extremeLowTarget.reason).toContain('±15%');
  });

  it('computes meal adherence percentage cleanly and supports N1 intake log hook', () => {
    const items = [
      { productId: 3, isCompleted: true },
      { productId: 4, isCompleted: false },
      { productId: 5, isCompleted: false },
      { productId: 6, isCompleted: true },
    ];

    expect(engine.computeAdherencePercentage(items)).toBe(50);
    expect(engine.reconcileAdherenceWithIntakeLogs(items, [4])).toBe(75);
  });
});
