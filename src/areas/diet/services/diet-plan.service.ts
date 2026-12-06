// Feature N4: Overall Diet Plan Generator Orchestrator
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DietTemplate, DietGoalType } from '../models/diet-template.entity';
import { DietPlan, DietPlanStatus } from '../models/diet-plan.entity';
import { DietPlanItem } from '../models/diet-plan-item.entity';
import {
  GenerateDietPlanDto,
  QueryDietPlansDto,
} from '../models/dto/diet-plan.dto';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { Ingredient } from '../../food-catalog/models/ingredient.entity';
import { NutritionFact } from '../../food-catalog/models/nutrition-fact.entity';
import { PreferenceService } from '../../personal-food/services/preference.service';
import {
  DietEligibilityResult,
  DietGeneratorEngine,
  SWAP_CALORIE_TOLERANCE_PCT,
  SwapValidationResult,
} from './diet-generator.engine';

export interface PaginatedDietPlansResult {
  items: DietPlan[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface SwapCandidateOption {
  product: FoodProduct;
  validation: SwapValidationResult;
}

@Injectable()
export class DietPlanService {
  private readonly fallbackEngine = new DietGeneratorEngine();

  constructor(
    @InjectRepository(DietTemplate)
    private readonly templateRepo: Repository<DietTemplate>,
    @InjectRepository(DietPlan)
    private readonly planRepo: Repository<DietPlan>,
    @InjectRepository(DietPlanItem)
    private readonly itemRepo: Repository<DietPlanItem>,
    @InjectRepository(FoodProduct)
    private readonly productRepo: Repository<FoodProduct>,
    @InjectRepository(Ingredient)
    private readonly ingredientRepo: Repository<Ingredient>,
    @InjectRepository(NutritionFact)
    private readonly nutritionRepo: Repository<NutritionFact>,
    private readonly preferenceService: PreferenceService,
    @Optional() private readonly engine?: DietGeneratorEngine,
  ) {}

  private get generatorEngine(): DietGeneratorEngine {
    return this.engine || this.fallbackEngine;
  }

  async getActiveOverallTemplates(): Promise<DietTemplate[]> {
    return this.templateRepo.find({
      where: {
        templateType: 'overall_weekly',
        isActive: true,
        reviewStatus: 'approved',
      },
      order: { id: 'ASC' },
    });
  }

  async previewEligibility(
    userId: number,
    goal: DietGoalType = 'maintenance',
    templateId?: number,
    customCalorieAdjustment?: number,
  ): Promise<DietEligibilityResult> {
    const [profile, template] = await Promise.all([
      this.preferenceService.findOrCreate(userId),
      templateId ? this.templateRepo.findOne({ where: { id: templateId } }) : Promise.resolve(null),
    ]);
    return this.generatorEngine.evaluateEligibility(
      profile,
      goal,
      template,
      customCalorieAdjustment,
    );
  }

  async getUserPlans(
    userId: number,
    query: QueryDietPlansDto = {},
  ): Promise<PaginatedDietPlansResult> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(20, Math.max(1, Number(query.limit) || 6));
    const where: any = { userId };
    if (query.status && query.status !== 'all') {
      where.status = query.status as DietPlanStatus;
    }

    const [items, total] = await this.planRepo.findAndCount({
      where,
      select: [
        'id',
        'userId',
        'templateId',
        'planType',
        'goal',
        'bmr',
        'tdee',
        'targetCalories',
        'targetProteinGrams',
        'targetCarbsGrams',
        'targetFatGrams',
        'startDate',
        'endDate',
        'status',
        'adherencePercentage',
        'createdAt',
      ],
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      items,
      total,
      page: Math.min(page, totalPages),
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    };
  }

  async generateWeeklyPlan(
    userId: number,
    dto: GenerateDietPlanDto,
  ): Promise<DietPlan> {
    const [profile, templates, catalogProducts] = await Promise.all([
      this.preferenceService.findOrCreate(userId),
      this.getActiveOverallTemplates(),
      this.loadActiveHydratedProducts(),
    ]);

    const template = dto.templateId
      ? templates.find((t) => t.id === dto.templateId) || null
      : templates.find((t) => t.goalType === dto.goal) || null;

    const eligibility = this.generatorEngine.evaluateEligibility(
      profile,
      dto.goal,
      template,
      dto.customCalorieAdjustment,
    );

    if (!eligibility.eligible || !eligibility.targetCalories || !eligibility.bmr || !eligibility.tdee) {
      throw new BadRequestException(
        eligibility.blockedReason || 'Unable to generate diet plan for current metrics.',
      );
    }

    const itemSpecs = this.generatorEngine.generateWeeklySchedule(
      eligibility,
      profile,
      catalogProducts,
    );

    const startDateStr =
      dto.startDate && /^\d{4}-\d{2}-\d{2}$/.test(dto.startDate)
        ? dto.startDate
        : new Date().toISOString().slice(0, 10);
    const startObj = new Date(`${startDateStr}T00:00:00Z`);
    const endObj = new Date(startObj.getTime() + 6 * 24 * 60 * 60 * 1000);
    const endDateStr = endObj.toISOString().slice(0, 10);

    const planEntity = this.planRepo.create({
      userId,
      templateId: template?.id ?? null,
      planType: 'overall_weekly',
      goal: dto.goal,
      bmr: eligibility.bmr,
      tdee: eligibility.tdee,
      targetCalories: eligibility.targetCalories,
      targetProteinGrams: eligibility.targetProteinGrams,
      targetCarbsGrams: eligibility.targetCarbsGrams,
      targetFatGrams: eligibility.targetFatGrams,
      formulaDescription: eligibility.formulaDescription || '',
      startDate: startDateStr,
      endDate: endDateStr,
      status: 'active',
      adherencePercentage: 0,
      adherenceSource: 'meal_checkoff',
    });

    const savedPlan = await this.planRepo.save(planEntity);
    const itemEntities = itemSpecs.map((spec) =>
      this.itemRepo.create({
        ...spec,
        dietPlanId: savedPlan.id,
        isSwapped: false,
        originalProductId: null,
        originalProductName: null,
        isCompleted: false,
        completedAt: null,
      }),
    );

    savedPlan.items = await this.itemRepo.save(itemEntities);
    return savedPlan;
  }

  async getPlanDetail(planId: number, userId: number): Promise<DietPlan> {
    const plan = await this.planRepo.findOne({
      where: { id: planId },
      relations: ['items'],
    });
    if (!plan) {
      throw new NotFoundException(`Diet plan #${planId} was not found.`);
    }
    if (plan.userId !== userId) {
      throw new ForbiddenException(
        'Diet plans are private and may only be accessed by their owner.',
      );
    }

    const slotOrder: Record<string, number> = {
      breakfast: 1,
      lunch: 2,
      dinner: 3,
      snack: 4,
    };
    plan.items = (plan.items || []).sort((a, b) => {
      if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
      return (slotOrder[a.mealSlot] || 9) - (slotOrder[b.mealSlot] || 9);
    });

    return plan;
  }

  async getSwapCandidates(
    planId: number,
    itemId: number,
    userId: number,
    page: number = 1,
    limit: number = 8,
  ): Promise<{
    plan: DietPlan;
    currentItem: DietPlanItem;
    tolerancePct: number;
    candidates: SwapCandidateOption[];
    total: number;
    page: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  }> {
    const plan = await this.getPlanDetail(planId, userId);
    const currentItem = (plan.items || []).find((i) => i.id === itemId);
    if (!currentItem) {
      throw new NotFoundException(`Meal item #${itemId} not found in plan #${planId}.`);
    }

    const [profile, catalogProducts] = await Promise.all([
      this.preferenceService.findOrCreate(userId),
      this.loadActiveHydratedProducts(),
    ]);

    const dayItems = (plan.items || []).filter(
      (i) => i.dayOfWeek === currentItem.dayOfWeek,
    );

    const eligibleOptions: SwapCandidateOption[] = [];
    for (const prod of catalogProducts) {
      if (prod.id === currentItem.productId) continue;
      const validation = this.generatorEngine.validateMealSwap({
        currentItem,
        candidateProduct: prod,
        dayItems,
        dailyTargetCalories: plan.targetCalories,
        profile,
      });
      if (validation.allowed) {
        eligibleOptions.push({ product: prod, validation });
      }
    }

    const cleanPage = Math.max(1, Number(page) || 1);
    const cleanLimit = Math.min(20, Math.max(1, Number(limit) || 8));
    const total = eligibleOptions.length;
    const totalPages = Math.max(1, Math.ceil(total / cleanLimit));
    const clampedPage = Math.min(cleanPage, totalPages);
    const paged = eligibleOptions.slice(
      (clampedPage - 1) * cleanLimit,
      clampedPage * cleanLimit,
    );

    return {
      plan,
      currentItem,
      tolerancePct: SWAP_CALORIE_TOLERANCE_PCT,
      candidates: paged,
      total,
      page: clampedPage,
      totalPages,
      hasNextPage: clampedPage < totalPages,
      hasPrevPage: clampedPage > 1,
    };
  }

  async swapMealItem(
    planId: number,
    itemId: number,
    newProductId: number,
    userId: number,
  ): Promise<DietPlanItem> {
    const plan = await this.getPlanDetail(planId, userId);
    const currentItem = (plan.items || []).find((i) => i.id === itemId);
    if (!currentItem) {
      throw new NotFoundException(`Meal item #${itemId} not found in plan #${planId}.`);
    }

    const [profile, products] = await Promise.all([
      this.preferenceService.findOrCreate(userId),
      this.loadActiveHydratedProducts([newProductId]),
    ]);

    const candidateProduct = products.find((p) => p.id === newProductId);
    if (!candidateProduct) {
      throw new NotFoundException(`Replacement food #${newProductId} not found or inactive.`);
    }

    const dayItems = (plan.items || []).filter(
      (i) => i.dayOfWeek === currentItem.dayOfWeek,
    );

    const validation = this.generatorEngine.validateMealSwap({
      currentItem,
      candidateProduct,
      dayItems,
      dailyTargetCalories: plan.targetCalories,
      profile,
    });

    if (!validation.allowed) {
      throw new BadRequestException(validation.reason);
    }

    if (!currentItem.isSwapped) {
      currentItem.originalProductId = currentItem.productId;
      currentItem.originalProductName = currentItem.productNameSnapshot;
    }

    currentItem.isSwapped = true;
    currentItem.productId = candidateProduct.id;
    currentItem.productNameSnapshot = candidateProduct.name;
    currentItem.productCategorySnapshot = candidateProduct.category;
    currentItem.portionGrams = validation.scaledPortionGrams;
    currentItem.servingUnit = candidateProduct.servingUnit || 'g';
    currentItem.calories = validation.calories;
    currentItem.proteinGrams = validation.proteinGrams;
    currentItem.carbsGrams = validation.carbsGrams;
    currentItem.fatGrams = validation.fatGrams;

    return this.itemRepo.save(currentItem);
  }

  async toggleItemCompletion(
    planId: number,
    itemId: number,
    userId: number,
  ): Promise<{ item: DietPlanItem; adherencePercentage: number }> {
    const plan = await this.getPlanDetail(planId, userId);
    const item = (plan.items || []).find((i) => i.id === itemId);
    if (!item) {
      throw new NotFoundException(`Meal item #${itemId} not found in plan #${planId}.`);
    }

    item.isCompleted = !item.isCompleted;
    item.completedAt = item.isCompleted ? new Date().toISOString() : null;
    await this.itemRepo.save(item);

    const adherencePercentage = this.generatorEngine.computeAdherencePercentage(plan.items);
    plan.adherencePercentage = adherencePercentage;
    await this.planRepo.update(plan.id, { adherencePercentage });

    return { item, adherencePercentage };
  }

  async archivePlan(planId: number, userId: number): Promise<void> {
    const plan = await this.getPlanDetail(planId, userId);
    await this.planRepo.update(plan.id, { status: 'archived' });
  }

  private async loadActiveHydratedProducts(onlyIds?: number[]): Promise<FoodProduct[]> {
    const where: any = { status: 'active' };
    if (onlyIds && onlyIds.length > 0) {
      where.id = In(onlyIds);
    }
    const products = await this.productRepo.find({
      where,
      order: { qualityScore: 'DESC' },
      take: 60,
    });
    if (products.length === 0) return [];

    const ids = products.map((p) => p.id);
    const [ingredients, nutritionFacts] = await Promise.all([
      this.ingredientRepo.find({
        where: { product: { id: In(ids) } } as any,
        relations: ['product'],
      }),
      this.nutritionRepo.find({
        where: { product: { id: In(ids) } } as any,
        relations: ['product'],
      }),
    ]);

    const ingMap = new Map<number, Ingredient[]>();
    for (const ing of ingredients) {
      const pid = typeof ing.product === 'number' ? ing.product : ing.product?.id;
      if (!pid) continue;
      if (!ingMap.has(pid)) ingMap.set(pid, []);
      ingMap.get(pid)!.push(ing);
    }

    const nutMap = new Map<number, NutritionFact[]>();
    for (const nf of nutritionFacts) {
      const pid = typeof nf.product === 'number' ? nf.product : nf.product?.id;
      if (!pid) continue;
      if (!nutMap.has(pid)) nutMap.set(pid, []);
      nutMap.get(pid)!.push(nf);
    }

    return products.map((p) => {
      p.ingredients = ingMap.get(p.id) || [];
      p.nutritionFacts = nutMap.get(p.id) || [];
      return p;
    });
  }
}
