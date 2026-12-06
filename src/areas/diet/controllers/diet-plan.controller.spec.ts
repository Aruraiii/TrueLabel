// Feature N4: DietPlanController Unit Tests
import { Test, TestingModule } from '@nestjs/testing';
import { DietPlanController } from './diet-plan.controller';
import { DietPlanService } from '../services/diet-plan.service';

describe('DietPlanController (Unit Tests - N4)', () => {
  let controller: DietPlanController;
  let service: any;

  beforeEach(async () => {
    service = {
      getActiveOverallTemplates: jest.fn().mockResolvedValue([]),
      previewEligibility: jest.fn().mockResolvedValue({
        eligible: true,
        requiresProfessionalConsult: false,
        bmr: 1700,
        tdee: 2500,
      }),
      getUserPlans: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        page: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      }),
      generateWeeklyPlan: jest.fn().mockResolvedValue({ id: 12 }),
      getPlanDetail: jest.fn().mockResolvedValue({
        id: 12,
        userId: 5,
        goal: 'maintenance',
        items: [
          { id: 1, dayOfWeek: 1, mealSlot: 'breakfast', calories: 500 },
          { id: 2, dayOfWeek: 2, mealSlot: 'lunch', calories: 700 },
        ],
      }),
      getSwapCandidates: jest.fn().mockResolvedValue({
        plan: { id: 12 },
        currentItem: { id: 1, mealSlot: 'breakfast', productNameSnapshot: 'Oats' },
        tolerancePct: 15,
        candidates: [],
        total: 0,
        page: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      }),
      swapMealItem: jest.fn().mockResolvedValue({ id: 1, dayOfWeek: 1, productNameSnapshot: 'Chia Oats' }),
      toggleItemCompletion: jest.fn().mockResolvedValue({
        item: { id: 1, dayOfWeek: 1, isCompleted: true },
        adherencePercentage: 25,
      }),
      archivePlan: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DietPlanController],
      providers: [{ provide: DietPlanService, useValue: service }],
    }).compile();

    controller = module.get<DietPlanController>(DietPlanController);
  });

  it('getPlansHome loads templates, eligibility, and paginated user plans', async () => {
    const req: any = { session: { user: { id: 5, role: 'consumer' } } };

    const vm = await controller.getPlansHome(req, {});

    expect(service.previewEligibility).toHaveBeenCalledWith(5, 'maintenance');
    expect(service.getUserPlans).toHaveBeenCalledWith(5, {});
    expect(vm.activeNav).toBe('diet');
  });

  it('generatePlan redirects to generated plan dossier or returns error message', async () => {
    const req: any = { session: { user: { id: 5, role: 'consumer' } } };
    const res: any = { redirect: jest.fn() };

    await controller.generatePlan({ goal: 'maintenance' }, req, res);

    expect(service.generateWeeklyPlan).toHaveBeenCalledWith(5, { goal: 'maintenance' });
    expect(res.redirect).toHaveBeenCalledWith(expect.stringMatching(/^\/diet\/plans\/12\?success=/));
  });

  it('toggleMealCompleted updates completion and redirects back to the same day tab', async () => {
    const req: any = { session: { user: { id: 5, role: 'consumer' } } };
    const res: any = { redirect: jest.fn() };

    await controller.toggleMealCompleted(12, 1, req, res);

    expect(service.toggleItemCompletion).toHaveBeenCalledWith(12, 1, 5);
    expect(res.redirect).toHaveBeenCalledWith(expect.stringMatching(/^\/diet\/plans\/12\?day=1&success=/));
  });
});
