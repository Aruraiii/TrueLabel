// Feature F17: RecommendationService Unit Tests
import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { RecommendationService } from './recommendation.service';
import { RecommendationEngine } from './recommendation.engine';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { Ingredient } from '../../food-catalog/models/ingredient.entity';
import { NutritionFact } from '../../food-catalog/models/nutrition-fact.entity';

describe('RecommendationService (Unit Tests - F17)', () => {
  let service: RecommendationService;
  let productRepo: any;
  let ingredientRepo: any;
  let nutritionRepo: any;

  const targetProduct = {
    id: 10,
    name: 'Classic Cola',
    brand: 'ColaCo',
    category: 'Beverages',
    barcode: '1111111111111',
    status: 'active',
    qualityScore: 42,
    servingSize: 250,
    servingUnit: 'ml',
    dietaryTags: [],
  } as unknown as FoodProduct;

  const altProduct = {
    id: 11,
    name: 'Pure Green Tea',
    brand: 'Twinings',
    category: 'Beverages',
    barcode: '2222222222222',
    status: 'active',
    qualityScore: 91,
    servingSize: 250,
    servingUnit: 'ml',
    dietaryTags: ['Vegan'],
  } as unknown as FoodProduct;

  beforeEach(async () => {
    const mockQb: any = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([altProduct]),
      getOne: jest.fn().mockResolvedValue(targetProduct),
    };

    const childQb: any = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      loadAllRelationIds: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };

    productRepo = {
      find: jest.fn().mockResolvedValue([targetProduct, altProduct]),
      findOne: jest.fn().mockResolvedValue(targetProduct),
      createQueryBuilder: jest.fn().mockReturnValue(mockQb),
    };

    ingredientRepo = {
      find: jest.fn().mockResolvedValue([
        { name: 'Water', isAllergen: false, hazardLevel: 'safe', analysisStatus: 'matched', product: 11 },
      ]),
      createQueryBuilder: jest.fn().mockReturnValue(childQb),
    };

    nutritionRepo = {
      find: jest.fn().mockResolvedValue([]),
      createQueryBuilder: jest.fn().mockReturnValue(childQb),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RecommendationService,
        RecommendationEngine,
        { provide: getRepositoryToken(FoodProduct), useValue: productRepo },
        { provide: getRepositoryToken(Ingredient), useValue: ingredientRepo },
        { provide: getRepositoryToken(NutritionFact), useValue: nutritionRepo },
      ],
    }).compile();

    service = module.get<RecommendationService>(RecommendationService);
  });

  it('throws NotFoundException when target productId does not exist', async () => {
    productRepo.findOne.mockResolvedValue(null);

    await expect(
      service.getRecommendations({ productId: 999, profile: null }),
    ).rejects.toThrow(NotFoundException);
  });

  it('returns paginated same-category better-fit alternatives with explanations', async () => {
    const res = await service.getRecommendations({
      productId: 10,
      profile: null,
      page: 1,
      limit: 6,
    });

    expect(res).not.toBeNull();
    expect(res!.sameCategoryOnly).toBe('Beverages');
    expect(res!.items).toHaveLength(1);
    expect(res!.items[0].product.id).toBe(11);
    expect(res!.items[0].scoreDelta).toBe(49);
    expect(res!.totalPages).toBe(1);
  });
});
