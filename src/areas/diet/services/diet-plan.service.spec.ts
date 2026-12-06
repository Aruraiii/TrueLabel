// Feature N4: DietPlanService Unit Tests
import {
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DietPlanService } from './diet-plan.service';
import { DietGeneratorEngine } from './diet-generator.engine';
import { DietTemplate } from '../models/diet-template.entity';
import { DietPlan } from '../models/diet-plan.entity';
import { DietPlanItem } from '../models/diet-plan-item.entity';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { Ingredient } from '../../food-catalog/models/ingredient.entity';
import { NutritionFact } from '../../food-catalog/models/nutrition-fact.entity';
import { PreferenceService } from '../../personal-food/services/preference.service';

describe('DietPlanService (Unit Tests - N4)', () => {
  let service: DietPlanService;
  let templateRepo: any;
  let planRepo: any;
  let itemRepo: any;
  let productRepo: any;
  let ingredientRepo: any;
  let nutritionRepo: any;
  let preferenceService: any;

  const adultProfile = {
    id: 1,
    userId: 5,
    allergies: ['Peanut'],
    dietaryPreferences: [],
    dislikedIngredients: [],
    age: 26,
    gender: 'male',
    heightCm: 175,
    weightKg: 70,
    activityLevel: 'moderate',
  };

  const oatProduct = {
    id: 10,
    name: 'Rolled Oats',
    brand: 'Quaker',
    category: 'Cereals & Oats',
    status: 'active',
    qualityScore: 90,
    servingSize: 100,
    servingUnit: 'g',
    dietaryTags: ['Vegan'],
  };

  beforeEach(async () => {
    templateRepo = {
      find: jest.fn().mockResolvedValue([
        {
          id: 1,
          templateKey: 'overall_maintenance_balanced',
          templateType: 'overall_weekly',
          name: 'Maintenance',
          goalType: 'maintenance',
          calorieAdjustment: 0,
          proteinPct: 25,
          carbsPct: 50,
          fatPct: 25,
          isActive: true,
          reviewStatus: 'approved',
        },
      ]),
      findOne: jest.fn().mockResolvedValue(null),
    };

    planRepo = {
      create: jest.fn((data) => ({ id: 7, ...data })),
      save: jest.fn(async (data) => ({ id: 7, ...data })),
      findOne: jest.fn(),
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    itemRepo = {
      create: jest.fn((data) => data),
      save: jest.fn(async (data) =>
        Array.isArray(data)
          ? data.map((d, idx) => ({ id: idx + 1, ...d }))
          : data,
      ),
    };

    productRepo = {
      find: jest.fn().mockResolvedValue([oatProduct]),
    };

    ingredientRepo = {
      find: jest.fn().mockResolvedValue([
        { name: 'Whole Oats', isAllergen: false, hazardLevel: 'safe', analysisStatus: 'matched', product: { id: 10 } },
      ]),
    };

    nutritionRepo = {
      find: jest.fn().mockResolvedValue([
        { nutrient: 'Energy', amountPer100g: 375, product: { id: 10 } },
        { nutrient: 'Protein', amountPer100g: 13, product: { id: 10 } },
        { nutrient: 'Carbohydrates', amountPer100g: 66, product: { id: 10 } },
        { nutrient: 'Fat', amountPer100g: 7, product: { id: 10 } },
      ]),
    };

    preferenceService = {
      findOrCreate: jest.fn().mockResolvedValue(adultProfile),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DietPlanService,
        DietGeneratorEngine,
        { provide: getRepositoryToken(DietTemplate), useValue: templateRepo },
        { provide: getRepositoryToken(DietPlan), useValue: planRepo },
        { provide: getRepositoryToken(DietPlanItem), useValue: itemRepo },
        { provide: getRepositoryToken(FoodProduct), useValue: productRepo },
        { provide: getRepositoryToken(Ingredient), useValue: ingredientRepo },
        { provide: getRepositoryToken(NutritionFact), useValue: nutritionRepo },
        { provide: PreferenceService, useValue: preferenceService },
      ],
    }).compile();

    service = module.get<DietPlanService>(DietPlanService);
  });

  it('generates and persists a 7-day weekly plan (28 meal items) for eligible user', async () => {
    const plan = await service.generateWeeklyPlan(5, { goal: 'maintenance' });

    expect(planRepo.save).toHaveBeenCalled();
    expect(itemRepo.save).toHaveBeenCalled();
    expect(plan.items).toHaveLength(28);
    expect(plan.userId).toBe(5);
    expect(plan.targetCalories).toBeGreaterThan(2000);
  });

  it('throws BadRequestException with consult notice for underage users', async () => {
    preferenceService.findOrCreate.mockResolvedValue({ ...adultProfile, age: 15 });

    await expect(
      service.generateWeeklyPlan(5, { goal: 'weight_loss' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('enforces strict owner-only privacy via ForbiddenException on getPlanDetail', async () => {
    planRepo.findOne.mockResolvedValue({ id: 7, userId: 99, items: [] });

    await expect(service.getPlanDetail(7, 5)).rejects.toThrow(ForbiddenException);
  });

  it('toggles meal completion and updates plan adherencePercentage', async () => {
    const fakePlan = {
      id: 7,
      userId: 5,
      targetCalories: 2400,
      items: [
        { id: 1, dietPlanId: 7, dayOfWeek: 1, mealSlot: 'breakfast', isCompleted: false, completedAt: null },
        { id: 2, dietPlanId: 7, dayOfWeek: 1, mealSlot: 'lunch', isCompleted: false, completedAt: null },
      ],
    };
    planRepo.findOne.mockResolvedValue(fakePlan);

    const result = await service.toggleItemCompletion(7, 1, 5);

    expect(result.item.isCompleted).toBe(true);
    expect(result.adherencePercentage).toBe(50);
    expect(planRepo.update).toHaveBeenCalledWith(7, { adherencePercentage: 50 });
  });
});
