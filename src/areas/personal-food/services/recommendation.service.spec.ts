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
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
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
    const qb = productRepo.createQueryBuilder();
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
    expect(qb.andWhere).toHaveBeenCalledWith('p.qualityScore > :minScore', { minScore: 42 });
    expect(qb.andWhere).toHaveBeenCalledWith(
      '(p.subCategory IS NULL OR TRIM(p.subCategory) = :emptySub)',
      { emptySub: '' },
    );
    expect(qb.take).not.toHaveBeenCalled();
  });

  it('pushes subCategory and minScore filters into SQL without a 40-item cap', async () => {
    const honeyTarget = {
      ...targetProduct,
      id: 20,
      name: 'Wildflower Honey',
      category: 'Pantry & Condiments',
      subCategory: 'Honey & Sweeteners',
      qualityScore: 70,
    } as unknown as FoodProduct;
    const rawHoneyAlt = {
      ...altProduct,
      id: 21,
      name: 'Organic Raw Honey',
      category: 'Pantry & Condiments',
      subCategory: 'Honey & Sweeteners',
      qualityScore: 86,
    } as unknown as FoodProduct;

    const qb = productRepo.createQueryBuilder();
    productRepo.findOne.mockResolvedValue(honeyTarget);
    qb.getMany.mockResolvedValue([rawHoneyAlt]);

    const res = await service.getRecommendations({
      productId: 20,
      profile: null,
    });

    expect(qb.andWhere).toHaveBeenCalledWith('p.qualityScore > :minScore', { minScore: 70 });
    expect(qb.andWhere).toHaveBeenCalledWith('LOWER(p.subCategory) = LOWER(:subCategory)', {
      subCategory: 'Honey & Sweeteners',
    });
    expect(qb.take).not.toHaveBeenCalled();
    expect(res!.items).toHaveLength(1);
    expect(res!.items[0].product.id).toBe(21);
  });

  it('searchCatalogProductsForPicker pushes search term to SQL with bounded limit', async () => {
    const qb = productRepo.createQueryBuilder();
    qb.getMany.mockResolvedValue([targetProduct]);

    const items = await service.searchCatalogProductsForPicker('Cola', 10);

    expect(items).toEqual([targetProduct]);
    expect(qb.select).toHaveBeenCalledWith([
      'p.id',
      'p.name',
      'p.brand',
      'p.category',
      'p.qualityScore',
      'p.barcode',
    ]);
    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('LOWER(p.name) LIKE :term'),
      { term: '%cola%', barcodeTerm: '%Cola%' },
    );
    expect(qb.take).toHaveBeenCalledWith(10);
  });

  it('searchCatalogProductsForPicker falls back to bounded starter selection when query is empty', async () => {
    const items = await service.searchCatalogProductsForPicker('   ', 6);

    expect(productRepo.find).toHaveBeenCalledWith({
      where: { status: 'active' },
      select: ['id', 'name', 'brand', 'category', 'qualityScore', 'barcode'],
      order: { qualityScore: 'ASC', name: 'ASC' },
      take: 6,
    });
    expect(items).toHaveLength(2);
  });

  it('caches product dossier and category/subCategory candidate group in AppCacheService', async () => {
    const store = new Map<string, any>();
    const mockCache: any = {
      getOrSet: jest.fn(async (key: string, _ttl: number, factory: () => Promise<any>) => {
        if (store.has(key)) return store.get(key);
        const val = await factory();
        store.set(key, val);
        return val;
      }),
    };

    const cachedService = new RecommendationService(
      productRepo,
      ingredientRepo,
      nutritionRepo,
      new RecommendationEngine(),
      mockCache,
    );

    const qb = productRepo.createQueryBuilder();
    qb.getMany.mockResolvedValue([targetProduct, altProduct]);

    const first = await cachedService.getRecommendations({ productId: 10, profile: null });
    const second = await cachedService.getRecommendations({ productId: 10, profile: null });

    expect(first!.items).toHaveLength(1);
    expect(second!.items).toHaveLength(1);
    expect(productRepo.findOne).toHaveBeenCalledTimes(1);
    expect(qb.getMany).toHaveBeenCalledTimes(1);
    expect(store.has('product:dossier:10')).toBe(true);
    expect(store.has('catalog:group:beverages:__none__')).toBe(true);
  });
});
