import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { ProductVersionService } from './product-version.service';
import { FoodProductVersion } from '../models/food-product-version.entity';
import { FoodProduct } from '../models/food-product.entity';
import { FoodScoreSnapshot } from '../models/food-score-snapshot.entity';

describe('ProductVersionService (Feature F21)', () => {
  let service: ProductVersionService;

  const mockVersionRepo = {
    findOne: jest.fn(),
    find: jest.fn(),
    findAndCount: jest.fn(),
    count: jest.fn(),
    create: jest.fn((data) => ({ id: 10, createdAt: new Date(), ...data })),
    save: jest.fn(async (entity) => ({ id: entity.id ?? 10, ...entity })),
    update: jest.fn(),
  };

  const mockProductRepo = {
    findOne: jest.fn(),
  };

  const mockSnapshotRepo = {
    find: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductVersionService,
        { provide: getRepositoryToken(FoodProductVersion), useValue: mockVersionRepo },
        { provide: getRepositoryToken(FoodProduct), useValue: mockProductRepo },
        { provide: getRepositoryToken(FoodScoreSnapshot), useValue: mockSnapshotRepo },
      ],
    }).compile();

    service = module.get<ProductVersionService>(ProductVersionService);
  });

  const sampleProduct = {
    id: 5,
    name: 'Oat Milk',
    servingSize: 250,
    servingUnit: 'ml',
    qualityScore: 88,
    dietaryTags: ['Vegan', 'Dairy-Free'],
    ingredients: [
      { name: 'Oats', isAllergen: false, hazardLevel: 'safe', analysisStatus: 'matched' },
      { name: 'Water', isAllergen: false, hazardLevel: 'safe', analysisStatus: 'matched' },
    ],
    nutritionFacts: [
      { nutrient: 'Energy', amountPer100g: 46, unit: 'kcal' },
      { nutrient: 'Sugars', amountPer100g: 3.1, unit: 'g' },
    ],
  } as unknown as FoodProduct;

  it('should record version 1 when no prior versions exist', async () => {
    // Arrange
    mockVersionRepo.findOne.mockResolvedValueOnce(null);

    // Act
    const saved = await service.recordVersion(sampleProduct, {
      changedById: 2,
      changedByName: 'Oatly Brand',
      changeSummary: 'Initial formulation',
    });

    // Assert
    expect(saved.versionNumber).toBe(1);
    expect(saved.productId).toBe(5);
    expect(saved.changeSummary).toBe('Initial formulation');
    expect(JSON.parse(saved.ingredientsJson)).toHaveLength(2);
    expect(JSON.parse(saved.nutritionFactsJson)).toHaveLength(2);
    expect(mockVersionRepo.save).toHaveBeenCalledTimes(1);
  });

  it('should increment version number when prior versions exist', async () => {
    // Arrange
    mockVersionRepo.findOne.mockResolvedValueOnce({ id: 1, versionNumber: 2 });

    // Act
    const saved = await service.recordVersion(sampleProduct, {
      changeSummary: 'Reduced sugar',
    });

    // Assert
    expect(saved.versionNumber).toBe(3);
    expect(saved.changeSummary).toBe('Reduced sugar');
  });

  it('should return DB-paginated version history', async () => {
    // Arrange
    mockVersionRepo.findAndCount.mockResolvedValueOnce([
      [
        {
          id: 2,
          productId: 5,
          versionNumber: 2,
          changeSummary: 'v2 edit',
          ingredientsJson: JSON.stringify([{ name: 'Oats', isAllergen: false, hazardLevel: 'safe' }]),
          nutritionFactsJson: JSON.stringify([{ nutrient: 'Energy', amountPer100g: 45, unit: 'kcal' }]),
          dietaryTagsJson: JSON.stringify(['Vegan']),
          servingSize: 250,
          servingUnit: 'ml',
          qualityScore: 90,
          scoreSnapshotId: 22,
          changedById: 2,
          changedByName: 'Admin',
          createdAt: new Date(),
        },
      ],
      12,
    ]);

    // Act
    const result = await service.getVersionHistory(5, 2, 5);

    // Assert
    expect(mockVersionRepo.findAndCount).toHaveBeenCalledWith({
      where: { productId: 5 },
      order: { versionNumber: 'DESC' },
      skip: 5,
      take: 5,
    });
    expect(result.total).toBe(12);
    expect(result.totalPages).toBe(3);
    expect(result.page).toBe(2);
    expect(result.hasPrevPage).toBe(true);
    expect(result.hasNextPage).toBe(true);
    expect(result.items[0].versionNumber).toBe(2);
  });

  it('should return null when comparing versions for a product with fewer than 2 versions', async () => {
    // Arrange
    mockVersionRepo.find.mockResolvedValueOnce([{ id: 1, versionNumber: 1 }]);

    // Act
    const comparison = await service.compareVersions(5);

    // Assert
    expect(comparison).toBeNull();
  });

  it('should compare two versions and surface new allergens and nutrition deltas', async () => {
    // Arrange
    mockVersionRepo.find.mockResolvedValueOnce([
      { id: 1, versionNumber: 1 },
      { id: 2, versionNumber: 2 },
    ]);
    mockVersionRepo.findOne
      .mockResolvedValueOnce({
        id: 1,
        productId: 5,
        versionNumber: 1,
        changeSummary: 'Initial',
        ingredientsJson: JSON.stringify([{ name: 'Oats', isAllergen: false, hazardLevel: 'safe' }]),
        nutritionFactsJson: JSON.stringify([{ nutrient: 'Sugars', amountPer100g: 2.0, unit: 'g' }]),
        dietaryTagsJson: JSON.stringify(['Vegan']),
        servingSize: 250,
        servingUnit: 'ml',
        qualityScore: 90,
        createdAt: new Date(),
      })
      .mockResolvedValueOnce({
        id: 2,
        productId: 5,
        versionNumber: 2,
        changeSummary: 'Added soy lecithin',
        ingredientsJson: JSON.stringify([
          { name: 'Oats', isAllergen: false, hazardLevel: 'safe' },
          { name: 'Soy Lecithin', isAllergen: true, allergenType: 'Soy', additiveCode: 'E322', hazardLevel: 'caution' },
        ]),
        nutritionFactsJson: JSON.stringify([{ nutrient: 'Sugars', amountPer100g: 5.5, unit: 'g' }]),
        dietaryTagsJson: JSON.stringify(['Vegan']),
        servingSize: 250,
        servingUnit: 'ml',
        qualityScore: 81,
        createdAt: new Date(),
      });

    // Act
    const result = await service.compareVersions(5, 1, 2);

    // Assert
    expect(result).not.toBeNull();
    expect(result!.diff.newAllergens).toHaveLength(1);
    expect(result!.diff.newAllergens[0].name).toBe('Soy Lecithin');
    expect(result!.diff.scoreDelta).toBe(-9);
  });

  it('should throw NotFoundException if requested version row disappears', async () => {
    // Arrange
    mockVersionRepo.find.mockResolvedValueOnce([
      { id: 1, versionNumber: 1 },
      { id: 2, versionNumber: 2 },
    ]);
    mockVersionRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    // Act & Assert
    await expect(service.compareVersions(5, 1, 2)).rejects.toThrow(NotFoundException);
  });
});
