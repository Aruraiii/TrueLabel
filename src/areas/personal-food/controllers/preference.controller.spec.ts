// Feature F16: Food Preference & Allergen Profile
import { Test, TestingModule } from '@nestjs/testing';
import { PreferenceController } from './preference.controller';
import { PreferenceService } from '../services/preference.service';
import { RecommendationService } from '../services/recommendation.service';
import { UpdatePreferenceProfileDto } from '../models/dto/update-preference-profile.dto';

describe('PreferenceController (Unit Tests)', () => {
  let controller: PreferenceController;
  let service: jest.Mocked<PreferenceService>;
  let recommendationService: any;

  const mockProfile = {
    id: 1,
    userId: 5,
    allergies: ['Peanut'],
    dietaryPreferences: ['Vegan'],
    dislikedIngredients: [],
    calorieGoal: 2000,
    maxSugarPerServing: null,
    maxSodiumPerServing: null,
    minProteinPerServing: null,
    age: null,
    gender: null,
    heightCm: null,
    weightKg: null,
    activityLevel: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    const mockService = {
      findOrCreate: jest.fn(),
      updateProfile: jest.fn(),
      findByUserId: jest.fn(),
      evaluateProductConflict: jest.fn(),
      listCatalogProductsForCompatibility: jest.fn().mockResolvedValue([
        { id: 10, name: 'Cola', brand: 'Co', category: 'Beverages', qualityScore: 40 },
      ]),
      loadProductForCompatibility: jest.fn().mockResolvedValue({
        id: 10,
        name: 'Cola',
        brand: 'Co',
        category: 'Beverages',
      }),
      checkProductCompatibility: jest.fn().mockReturnValue({
        overallVerdict: 'compatible',
        verdictLabel: 'Compatible with Targets',
        nutrientRows: [],
      }),
      calculateMetabolicPlan: jest.fn().mockReturnValue({
        isCalculated: false,
        bmr: null,
        tdee: null,
        missingMetrics: ['age', 'gender', 'height', 'weight', 'activity level'],
      }),
    };

    recommendationService = {
      listCatalogProductsForSelection: jest.fn().mockResolvedValue([
        { id: 10, name: 'Cola', brand: 'Co', category: 'Beverages', qualityScore: 40 },
      ]),
      searchCatalogProductsForPicker: jest.fn().mockResolvedValue([
        { id: 10, name: 'Cola', brand: 'Co', category: 'Beverages', qualityScore: 40 },
      ]),
      loadHydratedProductById: jest.fn().mockResolvedValue({
        id: 10,
        name: 'Cola',
        brand: 'Co',
        category: 'Beverages',
      }),
      getRecommendations: jest.fn().mockResolvedValue({
        targetProduct: { id: 10, name: 'Cola', category: 'Beverages' },
        sameCategoryOnly: 'Beverages',
        items: [],
        total: 0,
        page: 1,
        totalPages: 1,
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [PreferenceController],
      providers: [
        {
          provide: PreferenceService,
          useValue: mockService,
        },
        {
          provide: RecommendationService,
          useValue: recommendationService,
        },
      ],
    }).compile();

    controller = module.get<PreferenceController>(PreferenceController);
    service = module.get(PreferenceService);
  });

  describe('getProfile', () => {
    it('should return view model with user profile and standard options (Arrange-Act-Assert)', async () => {
      // Arrange
      service.findOrCreate.mockResolvedValue(mockProfile as any);
      const req: any = {
        session: {
          user: { id: 5, name: 'Alice', email: 'alice@test.com', role: 'consumer' },
        },
      };

      // Act
      const result = await controller.getProfile(req, 'true');

      // Assert
      expect(result).toBeDefined();
      expect(result.profile).toEqual(mockProfile);
      expect(result.saved).toBe(true);
      expect(result.standardAllergens).toContain('Peanut');
      expect(result.standardDiets).toContain('Vegan');
      expect(service.findOrCreate).toHaveBeenCalledWith(5);
    });

    it('should redirect non-consumer roles to their role dashboard', async () => {
      const req: any = {
        session: {
          user: { id: 10, name: 'PRAN', email: 'pran@test.com', role: 'manufacturer' },
        },
      };
      const res: any = { redirect: jest.fn() };

      await controller.getProfile(req, undefined, res);

      expect(res.redirect).toHaveBeenCalledWith('/dashboard/manufacturer');
      expect(service.findOrCreate).not.toHaveBeenCalled();
    });
  });

  describe('updateProfile', () => {
    it('should delegate update to PreferenceService and redirect', async () => {
      // Arrange
      service.updateProfile.mockResolvedValue(mockProfile as any);
      const req: any = {
        session: {
          user: { id: 5, name: 'Alice', email: 'alice@test.com', role: 'consumer' },
        },
        body: {
          allergies: ['Peanut', 'Milk'],
          dietaryPreferences: ['Vegan'],
        },
      };
      const res: any = {
        redirect: jest.fn(),
      };
      const dto: UpdatePreferenceProfileDto = {
        allergies: ['Peanut', 'Milk'],
        dietaryPreferences: ['Vegan'],
        calorieGoal: 2100,
      };

      // Act
      await controller.updateProfile(dto, req, res);

      // Assert
      expect(service.updateProfile).toHaveBeenCalledWith(5, {
        ...dto,
        weeklyDigestEnabled: false,
      });
      expect(res.redirect).toHaveBeenCalledWith('/personal/profile?saved=true');
    });

    it('should normalize weeklyDigestEnabled to true when checkbox is submitted', async () => {
      // Arrange
      service.updateProfile.mockResolvedValue(mockProfile as any);
      const req: any = {
        session: {
          user: { id: 5, name: 'Alice', email: 'alice@test.com', role: 'consumer' },
        },
        body: {
          weeklyDigestEnabled: 'true',
        },
      };
      const res: any = { redirect: jest.fn() };
      const dto: UpdatePreferenceProfileDto = { calorieGoal: 2000 };

      // Act
      await controller.updateProfile(dto, req, res);

      // Assert
      expect(service.updateProfile).toHaveBeenCalledWith(5, {
        ...dto,
        allergies: [],
        dietaryPreferences: [],
        weeklyDigestEnabled: true,
      });
      expect(res.redirect).toHaveBeenCalledWith('/personal/profile?saved=true');
    });

    it('should re-render profile view with error if service throws', async () => {
      // Arrange
      service.updateProfile.mockRejectedValue(new Error('Database write error'));
      service.findOrCreate.mockResolvedValue(mockProfile as any);
      const req: any = {
        session: {
          user: { id: 5, name: 'Alice', email: 'alice@test.com', role: 'consumer' },
        },
        body: {},
      };
      const res: any = {
        render: jest.fn(),
      };
      const dto: UpdatePreferenceProfileDto = {
        calorieGoal: 2100,
      };

      // Act
      await controller.updateProfile(dto, req, res);

      // Assert
      expect(res.render).toHaveBeenCalledWith(
        'areas/personal-food/views/profile',
        expect.objectContaining({
          error: 'Database write error',
        }),
      );
    });
  });

  describe('Feature F18: getCompatibilityChecker', () => {
    it('evaluates compatibility on requested per_100g basis', async () => {
      service.findOrCreate.mockResolvedValue(mockProfile as any);
      const req: any = { session: { user: { id: 5, role: 'consumer' } } };

      const vm = await controller.getCompatibilityChecker(req, '10', 'per_100g');

      expect(vm.activeNav).toBe('compatibility');
      expect(vm.isPer100g).toBe(true);
      expect(service.checkProductCompatibility).toHaveBeenCalledWith(
        mockProfile,
        expect.objectContaining({ id: 10 }),
        'per_100g',
      );
    });

    it('getRecommendations queries RecommendationService and enforces same-category pagination', async () => {
      service.findOrCreate.mockResolvedValue(mockProfile as any);
      const req: any = { session: { user: { id: 5, role: 'consumer' } } };

      const vm = await controller.getRecommendations(req, '10', undefined, '1');

      expect(vm.activeNav).toBe('recommendations');
      expect(recommendationService.getRecommendations).toHaveBeenCalledWith(
        expect.objectContaining({ productId: 10, page: 1, limit: 6 }),
      );
      expect(vm.result?.sameCategoryOnly).toBe('Beverages');
    });

    it('getRecommendations resolves by search query q without forcing default starter productId', async () => {
      service.findOrCreate.mockResolvedValue(mockProfile as any);
      const req: any = { session: { user: { id: 5, role: 'consumer' } } };

      const vm = await controller.getRecommendations(req, undefined, 'Cola', '1');

      expect(recommendationService.getRecommendations).toHaveBeenCalledWith(
        expect.objectContaining({ productId: undefined, q: 'Cola', page: 1, limit: 6 }),
      );
      expect(vm.searchQuery).toBe('Cola');
    });

    it('searchRecommendationFoods returns bounded DB search matches for combobox', async () => {
      const result = await controller.searchRecommendationFoods('Cola', '10');

      expect(recommendationService.searchCatalogProductsForPicker).toHaveBeenCalledWith('Cola', 10);
      expect(result.query).toBe('Cola');
      expect(result.items).toHaveLength(1);
    });
  });
});

