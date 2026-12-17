import { Test, TestingModule } from '@nestjs/testing';
import { FoodCatalogController } from './food-catalog.controller';
import { CatalogService } from '../services/catalog.service';
import { IngredientAnalyzerService } from '../services/ingredient-analyzer.service';
import { FoodScoreService } from '../services/food-score.service';
import { PreferenceService } from '../../personal-food/services/preference.service';
import { ScanHistoryService } from '../../personal-food/services/scan-history.service';
import { DocumentService } from '../../food-safety/services/document.service';

describe('FoodCatalogController (Unit Tests)', () => {
  let controller: FoodCatalogController;
  let catalogService: jest.Mocked<Partial<CatalogService>>;
  let preferenceService: jest.Mocked<Partial<PreferenceService>>;
  let documentService: jest.Mocked<Partial<DocumentService>>;
  let scanHistoryService: { recordScan: jest.Mock };

  const mockProduct = {
    id: 1,
    name: 'Pure Oat Milk',
    brand: 'OatLand',
    category: 'Dairy & Plant Milks',
    barcode: '8901234567890',
    status: 'active' as const,
    qualityScore: 88,
    manufacturerId: 10,
    servingSize: 200,
    servingUnit: 'ml',
    ingredients: [
      { name: 'Oat Base (Water, Oats 10%)', isAllergen: true, allergenType: 'Gluten', hazardLevel: 'safe' },
    ],
    nutritionFacts: [
      { nutrient: 'Energy', amountPer100g: 59, amountPerServing: 118, unit: 'kcal' },
      { nutrient: 'Saturated Fat', amountPer100g: 0.3, amountPerServing: 0.6, unit: 'g' },
    ],
  };

  beforeEach(async () => {
    catalogService = {
      searchAndFilter: jest.fn(),
      findByBarcode: jest.fn(),
      findByBarcodeWithFallback: jest.fn(),
      getSampleScanBarcodes: jest.fn().mockResolvedValue([mockProduct]),
      findById: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      archive: jest.fn(),
      ban: jest.fn(),
      unban: jest.fn(),
      delete: jest.fn(),
      getFilterOptions: jest.fn().mockResolvedValue({
        categories: ['Dairy & Plant Milks'],
        dietaryTags: ['Vegan'],
      }),
    };

    preferenceService = {
      findByUserId: jest.fn().mockResolvedValue(null),
      evaluateProductConflict: jest.fn().mockReturnValue({
        hasConflicts: false,
        hasAllergenConflict: false,
        hasDietaryConflict: false,
        hasNutritionWarning: false,
        conflicts: [],
        matchedAllergies: [],
        dietaryMismatches: [],
        isSafeForUser: true,
        profileConfigured: false,
      }),
    };

    documentService = {
      hasApprovedDocument: jest.fn().mockResolvedValue(true),
    };

    scanHistoryService = {
      recordScan: jest.fn().mockResolvedValue({ id: 1 }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [FoodCatalogController],
      providers: [
        IngredientAnalyzerService,
        {
          provide: CatalogService,
          useValue: catalogService,
        },
        {
          provide: PreferenceService,
          useValue: preferenceService,
        },
        {
          provide: DocumentService,
          useValue: documentService,
        },
        {
          provide: ScanHistoryService,
          useValue: scanHistoryService,
        },
      ],
    }).compile();

    controller = module.get<FoodCatalogController>(FoodCatalogController);
  });

  describe('getCatalog', () => {
    it('should return catalog view model with products and filters', async () => {
      (catalogService.searchAndFilter as jest.Mock).mockResolvedValue({
        items: [mockProduct],
        total: 1,
        page: 1,
        totalPages: 1,
      });

      const mockReq = { session: { user: null } } as any;
      const result = await controller.getCatalog({}, mockReq);

      expect(result.products).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.title).toContain('Food Catalog');
      expect(result.userProfile).toBeNull();
      expect(result.products[0].userConflict).toBeNull();
      expect(result.minScore).toBe('');
    });

    it('should normalize string minScore query input into numeric ViewModel value for strict eq helper', async () => {
      (catalogService.searchAndFilter as jest.Mock).mockResolvedValue({
        items: [mockProduct],
        total: 1,
        page: 1,
        totalPages: 1,
      });

      const mockReq = { session: { user: null } } as any;
      const result = await controller.getCatalog({ minScore: '80' as any }, mockReq);

      expect(result.minScore).toBe(80);
      expect(typeof result.minScore).toBe('number');
    });

    it('should forward currentSort and scoreMeter view models when sort is requested', async () => {
      (catalogService.searchAndFilter as jest.Mock).mockResolvedValue({
        items: [mockProduct],
        total: 1,
        page: 1,
        totalPages: 1,
      });

      const mockReq = { session: { user: null } } as any;
      const result = await controller.getCatalog({ sort: 'score_desc' }, mockReq);

      expect(catalogService.searchAndFilter).toHaveBeenCalledWith({ sort: 'score_desc' });
      expect(result.currentSort).toBe('score_desc');
      expect(result.products[0].scoreMeter).toBeDefined();
    });

    it('should not evaluate dietary profile for manufacturers in catalog discovery', async () => {
      (catalogService.searchAndFilter as jest.Mock).mockResolvedValue({
        items: [mockProduct],
        total: 1,
        page: 1,
        totalPages: 1,
      });

      const mockReq = { session: { user: { id: 10, role: 'manufacturer' } } } as any;
      const result = await controller.getCatalog({}, mockReq);

      expect(preferenceService.findByUserId).not.toHaveBeenCalled();
      expect(result.userProfile).toBeNull();
      expect(result.products[0].userConflict).toBeNull();
    });

    it('should evaluate dietary profile for consumers in catalog discovery', async () => {
      (catalogService.searchAndFilter as jest.Mock).mockResolvedValue({
        items: [mockProduct],
        total: 1,
        page: 1,
        totalPages: 1,
      });
      (preferenceService.findByUserId as jest.Mock).mockResolvedValue({ id: 1, allergies: [] });

      const mockReq = { session: { user: { id: 5, role: 'consumer' } } } as any;
      const result = await controller.getCatalog({}, mockReq);

      expect(preferenceService.findByUserId).toHaveBeenCalledWith(5);
      expect(preferenceService.evaluateProductConflict).toHaveBeenCalled();
      expect(result.userProfile).toBeDefined();
      expect(result.products[0].userConflict).toBeDefined();
    });

    it('should filter products cleanly when safety=safe or safety=flagged is requested by a consumer', async () => {
      const safeProd = { ...mockProduct, id: 1, name: 'Oat Milk' };
      const flaggedProd = { ...mockProduct, id: 2, name: 'Peanut Butter' };
      (catalogService.searchAndFilter as jest.Mock).mockResolvedValue({
        items: [safeProd, flaggedProd],
        total: 2,
        page: 1,
        totalPages: 1,
      });
      (preferenceService.findByUserId as jest.Mock).mockResolvedValue({
        id: 1,
        allergies: ['Peanut'],
        dietaryPreferences: [],
      });
      (preferenceService.evaluateProductConflict as jest.Mock).mockImplementation((_p, prod) =>
        prod.id === 1
          ? { isSafeForUser: true, hasAllergenConflict: false, hasDietaryConflict: false, profileConfigured: true }
          : { isSafeForUser: false, hasAllergenConflict: true, hasDietaryConflict: false, profileConfigured: true },
      );

      const mockReq = { session: { user: { id: 5, role: 'consumer' } } } as any;

      const safeRes = await controller.getCatalog({ safety: 'safe' }, mockReq);
      expect(safeRes.total).toBe(1);
      expect(safeRes.products.map((p: any) => p.name)).toEqual(['Oat Milk']);
      expect(safeRes.selectedSafety).toBe('safe');

      const flaggedRes = await controller.getCatalog({ safety: 'flagged' }, mockReq);
      expect(flaggedRes.total).toBe(1);
      expect(flaggedRes.products.map((p: any) => p.name)).toEqual(['Peanut Butter']);
      expect(flaggedRes.selectedSafety).toBe('flagged');
    });
  });

  describe('searchBarcode', () => {
    it('should redirect to product page if barcode exists', async () => {
      (catalogService.findByBarcode as jest.Mock).mockResolvedValue(mockProduct);

      const mockRes = { redirect: jest.fn(), render: jest.fn() } as any;
      const mockReq = { session: {} } as any;

      await controller.searchBarcode('8901234567890', mockRes, mockReq);
      expect(mockRes.redirect).toHaveBeenCalledWith('/catalog/product/1');
    });

    it('should render not-found page if barcode does not exist', async () => {
      (catalogService.findByBarcode as jest.Mock).mockResolvedValue(null);

      const mockRes = { redirect: jest.fn(), render: jest.fn() } as any;
      const mockReq = { session: {} } as any;

      await controller.searchBarcode('999999999', mockRes, mockReq);
      expect(mockRes.render).toHaveBeenCalledWith(
        'areas/food-catalog/views/not-found',
        expect.objectContaining({ barcode: '999999999' }),
      );
    });
  });

  describe('getProductDetail', () => {
    it('should return product details with allergen, additive, and F03 ingredientAnalysis groupings for manufacturers', async () => {
      const productWithIngr = {
        ...mockProduct,
        ingredients: [
          { name: 'Peanut Paste', isAllergen: true, allergenType: 'Peanut', analysisStatus: 'matched', hazardLevel: 'warning' },
          { name: 'Caramel Color', additiveCode: 'E150d', analysisStatus: 'matched', hazardLevel: 'caution' },
          { name: 'Mystery Gum', analysisStatus: 'unknown', hazardLevel: 'caution' },
        ],
      };
      (catalogService.findById as jest.Mock).mockResolvedValue(productWithIngr as any);

      const mockReq = { session: { user: { id: 10, role: 'manufacturer' } } } as any;
      const result = await controller.getProductDetail(1, mockReq);

      expect(result.product.name).toBe('Pure Oat Milk');
      expect(result.scoreMeter).toBeDefined();
      expect(result.scoreMeter.tierIndex).toBe(5);
      expect(result.allergens).toHaveLength(1);
      expect(result.additives).toHaveLength(1);
      expect(result.ingredientAnalysis).toBeDefined();
      expect(result.ingredientAnalysis.recognizedIngredients).toHaveLength(2);
      expect(result.ingredientAnalysis.unknownIngredients).toHaveLength(1);
      expect(result.isOwner).toBe(true);
      expect(result.conflictEvaluation).toBeNull();
      expect(result.userProfile).toBeNull();
      expect(preferenceService.findByUserId).not.toHaveBeenCalled();
    });

    it('should delegate F03 analysis to catalogService.analyzeProductIngredients when available', async () => {
      const mockReport = {
        totalCount: 1,
        recognizedIngredients: [{ name: 'Whole Oats', isSafe: true, isUnknown: false }],
        unknownIngredients: [],
        allergens: [],
        additives: [],
        counts: { total: 1, recognized: 1, unknown: 0, safe: 1, caution: 0, warning: 0, allergens: 0, additives: 0, coveragePercent: 100 },
        hasUnknownIngredients: false,
        hasWarnings: false,
        hasCautions: false,
        categoryNotes: [],
      };
      catalogService.analyzeProductIngredients = jest.fn().mockResolvedValue(mockReport as any);
      (catalogService.findById as jest.Mock).mockResolvedValue(mockProduct as any);

      const mockReq = { session: { user: null } } as any;
      const result = await controller.getProductDetail(1, mockReq);

      expect(catalogService.analyzeProductIngredients).toHaveBeenCalledWith(mockProduct);
      expect(result.ingredientAnalysis).toEqual(mockReport);
    });

    it('should delegate F04 scoreBreakdown & snapshot history to FoodScoreService when wired', async () => {
      const mockScoreSync = {
        breakdown: {
          totalScore: 87,
          rawWeightedScore: 87.2,
          isProvisional: true,
          components: [{ key: 'ingredient', score: 95, weight: 35 }],
        },
        history: [{ id: 1, totalScore: 87, triggerLabel: 'Catalog seed baseline' }],
        config: { ingredientWeight: 35, nutritionWeight: 30, verificationWeight: 15, recallWeight: 10, communityWeight: 10 },
      };
      const mockFoodScoreService = {
        evaluateAndSyncProduct: jest.fn().mockResolvedValue(mockScoreSync),
      };

      const wiredModule: TestingModule = await Test.createTestingModule({
        controllers: [FoodCatalogController],
        providers: [
          IngredientAnalyzerService,
          { provide: CatalogService, useValue: catalogService },
          { provide: PreferenceService, useValue: preferenceService },
          { provide: DocumentService, useValue: documentService },
          { provide: FoodScoreService, useValue: mockFoodScoreService },
        ],
      }).compile();
      const wiredController = wiredModule.get<FoodCatalogController>(FoodCatalogController);

      (catalogService.findById as jest.Mock).mockResolvedValue(mockProduct as any);
      const mockReq = { session: { user: null } } as any;
      const result = await wiredController.getProductDetail(1, mockReq);

      expect(mockFoodScoreService.evaluateAndSyncProduct).toHaveBeenCalledWith(mockProduct, {
        trigger: 'signal_sync',
      });
      expect(result.scoreBreakdown).toEqual(mockScoreSync.breakdown);
      expect(result.scoreHistory).toEqual(mockScoreSync.history);
      expect(result.scoringConfig).toEqual(mockScoreSync.config);
    });

    it('should evaluate personal dietary conflict for consumer users on product detail', async () => {
      (catalogService.findById as jest.Mock).mockResolvedValue(mockProduct as any);
      (preferenceService.findByUserId as jest.Mock).mockResolvedValue({ id: 5, allergies: ['Peanut'] });

      const mockReq = { session: { user: { id: 5, role: 'consumer' } } } as any;
      const result = await controller.getProductDetail(1, mockReq);

      expect(result.conflictEvaluation).toBeDefined();
      expect(result.userProfile).toBeDefined();
      expect(preferenceService.findByUserId).toHaveBeenCalledWith(5);
      expect(preferenceService.evaluateProductConflict).toHaveBeenCalled();
    });
  });

  describe('getEditForm & handleEdit (BOLA / Form Preservation)', () => {
    it('should allow the product owner to access the edit form', async () => {
      (catalogService.findById as jest.Mock).mockResolvedValue(mockProduct as any);
      const mockReq = { session: { user: { id: 10, role: 'manufacturer' } } } as any;

      const result = await controller.getEditForm(1, mockReq);
      expect(result.product.id).toBe(1);
      expect(result.nutritionMap.Energy).toBe(59);
      expect(result.rawIngredients).toContain('Oat Base');
    });

    it('should throw ForbiddenException if another manufacturer attempts to access edit form', async () => {
      (catalogService.findById as jest.Mock).mockResolvedValue(mockProduct as any);
      const mockReq = { session: { user: { id: 99, role: 'manufacturer' } } } as any;

      await expect(controller.getEditForm(1, mockReq)).rejects.toThrow();
    });

    it('should allow an administrator to access edit form for any product', async () => {
      (catalogService.findById as jest.Mock).mockResolvedValue(mockProduct as any);
      const mockReq = { session: { user: { id: 99, role: 'admin' } } } as any;

      const result = await controller.getEditForm(1, mockReq);
      expect(result.product.id).toBe(1);
    });

    it('handleEdit error path should return HTTP 400 and preserve activeNav, nutritionMap, and rawIngredients', async () => {
      (catalogService.update as jest.Mock).mockRejectedValue(
        new Error('Barcode "999" is already assigned to another food'),
      );
      (catalogService.findById as jest.Mock).mockResolvedValue(mockProduct as any);

      const mockReq = {
        session: { user: { id: 10, role: 'manufacturer' } },
        body: {
          name: 'Updated Oat Milk',
          barcode: '999',
          nutrition_energy: '75',
          extraNutritionName: ['Vitamin D'],
          extraNutritionAmount: ['1.8'],
          extraNutritionUnit: ['mcg'],
          rawIngredients: 'Water, Whole Oats, Sea Salt',
        },
      } as any;
      const mockRes = { redirect: jest.fn(), render: jest.fn(), status: jest.fn().mockReturnThis() } as any;

      await controller.handleEdit(1, { name: 'Updated Oat Milk', barcode: '999' }, mockReq, mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.render).toHaveBeenCalledWith(
        'areas/food-catalog/views/edit',
        expect.objectContaining({
          activeNav: 'catalog',
          error: expect.stringContaining('already assigned'),
          rawIngredients: 'Water, Whole Oats, Sea Salt',
          nutritionMap: expect.objectContaining({ Energy: '75' }),
          extraNutritionRows: [{ nutrient: 'Vitamin D', amountPer100g: '1.8', unit: 'mcg' }],
          product: expect.objectContaining({ id: 1, name: 'Updated Oat Milk', barcode: '999' }),
        }),
      );
    });

    it('getEditForm extracts non-core nutritionFacts into extraNutritionRows', async () => {
      (catalogService.findById as jest.Mock).mockResolvedValue({
        ...mockProduct,
        nutritionFacts: [
          ...mockProduct.nutritionFacts,
          { nutrient: 'Calcium', amountPer100g: 120, amountPerServing: 240, unit: 'mg' },
        ],
      } as any);
      const mockReq = { session: { user: { id: 10, role: 'manufacturer' } } } as any;

      const result = await controller.getEditForm(1, mockReq);
      expect(result.extraNutritionRows).toEqual([
        { nutrient: 'Calcium', amountPer100g: 120, unit: 'mg' },
      ]);
    });
  });

  describe('getCreateForm & handleCreate (F06 Safety Accreditation Gating)', () => {
    it('should block a manufacturer without approved safety document from create form', async () => {
      (documentService.hasApprovedDocument as jest.Mock).mockResolvedValue(false);
      const mockReq = { session: { user: { id: 25, role: 'manufacturer' } } } as any;

      const result = await controller.getCreateForm(mockReq);
      expect(result.licenceBlocked).toBe(true);
      expect(result.error).toContain('not yet approved');
    });

    it('should allow a manufacturer with approved safety document to open create form', async () => {
      (documentService.hasApprovedDocument as jest.Mock).mockResolvedValue(true);
      const mockReq = { session: { user: { id: 25, role: 'manufacturer' } } } as any;

      const result = await controller.getCreateForm(mockReq);
      expect(result.licenceBlocked).toBeUndefined();
      expect(result.categories).toBeDefined();
    });

    it('should allow an admin to open create form without safety document check', async () => {
      const mockReq = { session: { user: { id: 1, role: 'admin' } } } as any;

      const result = await controller.getCreateForm(mockReq);
      expect(documentService.hasApprovedDocument).not.toHaveBeenCalled();
      expect(result.categories).toBeDefined();
    });

    it('should reject food registration if manufacturer has no approved documents', async () => {
      (documentService.hasApprovedDocument as jest.Mock).mockResolvedValue(false);
      const mockReq = { session: { user: { id: 25, role: 'manufacturer' } } } as any;
      const mockRes = { redirect: jest.fn(), render: jest.fn(), status: jest.fn().mockReturnThis() } as any;

      await controller.handleCreate({ name: 'Test', barcode: '123' } as any, mockReq, mockRes);
      expect(mockRes.status).toHaveBeenCalledWith(403);
      expect(mockRes.render).toHaveBeenCalledWith(
        'areas/food-catalog/views/create',
        expect.objectContaining({
          licenceBlocked: true,
          error: expect.stringContaining('not yet approved'),
        }),
      );
    });

    it('should successfully register product and redirect when manufacturer is approved', async () => {
      (documentService.hasApprovedDocument as jest.Mock).mockResolvedValue(true);
      (catalogService.create as jest.Mock).mockResolvedValue({ id: 42 } as any);
      const mockReq = { session: { user: { id: 25, role: 'manufacturer' } } } as any;
      const mockRes = { redirect: jest.fn(), render: jest.fn(), status: jest.fn().mockReturnThis() } as any;

      await controller.handleCreate({ name: 'Test', barcode: '123' } as any, mockReq, mockRes);
      expect(mockRes.redirect).toHaveBeenCalledWith('/catalog/product/42');
    });

    it('should map nutrition facts and parsed ingredients from form submission', async () => {
      (documentService.hasApprovedDocument as jest.Mock).mockResolvedValue(true);
      (catalogService.create as jest.Mock).mockImplementation((dto) => Promise.resolve({ id: 88, ...dto }));
      const mockReq = {
        session: { user: { id: 25, role: 'manufacturer' } },
        body: {
          servingSize: '200',
          nutrition_energy: '120',
          nutrition_fat: '4.5',
          rawIngredients: 'Whole Cow Milk, Cocoa Powder, Soy Lecithin (E322), Salt',
        },
      } as any;
      const mockRes = { redirect: jest.fn(), render: jest.fn(), status: jest.fn().mockReturnThis() } as any;

      const dto = { name: 'Chocolate Drink', barcode: '88888888' } as any;
      await controller.handleCreate(dto, mockReq, mockRes);

      expect(catalogService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Chocolate Drink',
          nutritionFacts: expect.arrayContaining([
            expect.objectContaining({ nutrient: 'Energy', amountPer100g: 120, amountPerServing: 240, unit: 'kcal' }),
            expect.objectContaining({ nutrient: 'Fat', amountPer100g: 4.5, amountPerServing: 9, unit: 'g' }),
          ]),
          ingredients: expect.arrayContaining([
            expect.objectContaining({ name: 'Whole Cow Milk', isAllergen: true, allergenType: 'Milk' }),
            expect.objectContaining({ name: 'Soy Lecithin (E322)', isAllergen: true, allergenType: 'Soy', additiveCode: 'E322' }),
          ]),
        }),
        25,
      );
      expect(mockRes.redirect).toHaveBeenCalledWith('/catalog/product/88');
    });

    it('should render create view with error when service throws a ConflictException for duplicate barcode', async () => {
      (documentService.hasApprovedDocument as jest.Mock).mockResolvedValue(true);
      (catalogService.create as jest.Mock).mockRejectedValue(
        new Error('A food product with barcode "123" already exists in the catalog'),
      );
      const mockReq = { session: { user: { id: 25, role: 'manufacturer' } } } as any;
      const mockRes = { redirect: jest.fn(), render: jest.fn(), status: jest.fn().mockReturnThis() } as any;

      const dto = { name: 'Duplicate Item', barcode: '123' } as any;
      await controller.handleCreate(dto, mockReq, mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.render).toHaveBeenCalledWith(
        'areas/food-catalog/views/create',
        expect.objectContaining({
          error: expect.stringContaining('already exists'),
          productData: dto,
        }),
      );
    });

    it('should route handleCreateAlias to handleCreate seamlessly', async () => {
      (documentService.hasApprovedDocument as jest.Mock).mockResolvedValue(true);
      (catalogService.create as jest.Mock).mockResolvedValue({ id: 99 } as any);
      const mockReq = { session: { user: { id: 25, role: 'manufacturer' } } } as any;
      const mockRes = { redirect: jest.fn(), render: jest.fn(), status: jest.fn().mockReturnThis() } as any;

      await controller.handleCreateAlias({ name: 'Alias Test', barcode: '555' } as any, mockReq, mockRes);
      expect(mockRes.redirect).toHaveBeenCalledWith('/catalog/product/99');
    });
  });

  describe('Administrative Food Governance Actions (Feature F01)', () => {
    it('handleBan should call catalogService.ban and redirect to product detail with success message', async () => {
      (catalogService.ban as jest.Mock).mockResolvedValue({ id: 1, name: 'Pure Oat Milk' } as any);
      const mockReq = { session: { user: { id: 99, role: 'admin' } } } as any;
      const mockRes = { redirect: jest.fn() } as any;

      await controller.handleBan(1, { reason: 'Undeclared peanut traces' }, mockReq, mockRes);

      expect(catalogService.ban).toHaveBeenCalledWith(1, 'Undeclared peanut traces', mockReq.session.user);
      expect(mockRes.redirect).toHaveBeenCalledWith(
        expect.stringContaining('/catalog/product/1?success='),
      );
    });

    it('handleUnban should call catalogService.unban and redirect with success message', async () => {
      (catalogService.unban as jest.Mock).mockResolvedValue({ id: 1, name: 'Pure Oat Milk' } as any);
      const mockReq = { session: { user: { id: 99, role: 'admin' } } } as any;
      const mockRes = { redirect: jest.fn() } as any;

      await controller.handleUnban(1, mockReq, mockRes);

      expect(catalogService.unban).toHaveBeenCalledWith(1, mockReq.session.user);
      expect(mockRes.redirect).toHaveBeenCalledWith(
        expect.stringContaining('/catalog/product/1?success='),
      );
    });

    it('handleDelete should call catalogService.delete and redirect to admin catalog dashboard', async () => {
      (catalogService.delete as jest.Mock).mockResolvedValue(undefined);
      const mockReq = { session: { user: { id: 99, role: 'admin' } } } as any;
      const mockRes = { redirect: jest.fn() } as any;

      await controller.handleDelete(1, mockReq, mockRes);

      expect(catalogService.delete).toHaveBeenCalledWith(1, mockReq.session.user);
      expect(mockRes.redirect).toHaveBeenCalledWith(
        expect.stringContaining('/dashboard/admin?tab=catalog&success='),
      );
    });
  });

  describe('Barcode Camera OCR Scanner Routes (Public Access)', () => {
    it('getScanPage should render scan view for unauthenticated guests with sample barcodes', async () => {
      const mockReq = { session: {} } as any;
      const result = await controller.getScanPage(mockReq, '7394376311482');

      expect(result.activeNav).toBe('scan');
      expect(result.initialBarcode).toBe('7394376311482');
      expect(result.sampleProducts).toHaveLength(1);
      expect(result.user).toBeNull();
    });

    it('lookupBarcodeRedirect should redirect to /catalog/barcode/:barcode when barcode is present', async () => {
      const mockRes = { redirect: jest.fn() } as any;

      await controller.lookupBarcodeRedirect(mockRes, ' 739-4376311482 ');

      expect(mockRes.redirect).toHaveBeenCalledWith('/catalog/barcode/7394376311482');
    });

    it('lookupBarcodeRedirect should redirect back to /catalog/scan with error when barcode is empty', async () => {
      const mockRes = { redirect: jest.fn() } as any;

      await controller.lookupBarcodeRedirect(mockRes, '   ');

      expect(mockRes.redirect).toHaveBeenCalledWith(
        expect.stringContaining('/catalog/scan?error='),
      );
    });

    it('apiLookupBarcode should return product dossier summary and URLs when barcode exists', async () => {
      (catalogService.findByBarcodeWithFallback as jest.Mock).mockResolvedValue(mockProduct);
      const mockReq = { session: { user: { id: 5, role: 'consumer' } } } as any;
      (preferenceService.findByUserId as jest.Mock).mockResolvedValue({ id: 1, allergies: [] });

      const result = await controller.apiLookupBarcode('8901234567890', mockReq);

      expect(result.found).toBe(true);
      expect(result.product?.name).toBe('Pure Oat Milk');
      expect(result.detailUrl).toBe('/catalog/product/1');
      expect(result.lookupUrl).toBe('/catalog/barcode/8901234567890');
      expect(preferenceService.findByUserId).toHaveBeenCalledWith(5);
    });

    it('apiLookupBarcode should return found=false and search fallback URLs when barcode does not exist', async () => {
      (catalogService.findByBarcodeWithFallback as jest.Mock).mockResolvedValue(null);
      const mockReq = { session: {} } as any;

      const result = await controller.apiLookupBarcode('9999999999999', mockReq);

      expect(result.found).toBe(false);
      expect(result.product).toBeNull();
      expect(result.detailUrl).toBeNull();
      expect(result.lookupUrl).toBe('/catalog/barcode/9999999999999');
      expect(result.catalogSearchUrl).toBe('/catalog?q=9999999999999');
    });

    it('apiLookupBarcode should record barcode_lookup with profile conflict only when record=1', async () => {
      (catalogService.findByBarcodeWithFallback as jest.Mock).mockResolvedValue(mockProduct);
      const mockReq = { session: { user: { id: 5, role: 'consumer' } } } as any;
      (preferenceService.findByUserId as jest.Mock).mockResolvedValue({ id: 1, allergies: [] });
      (preferenceService.evaluateProductConflict as jest.Mock).mockReturnValue({
        hasConflicts: true,
        hasAllergenConflict: false,
        hasDietaryConflict: true,
        hasNutritionWarning: false,
        conflicts: [{ type: 'dietary' }, { type: 'nutrition' }],
        matchedAllergies: [],
        dietaryMismatches: ['Vegan'],
        isSafeForUser: false,
        profileConfigured: true,
      });

      await controller.apiLookupBarcode('8901234567890', mockReq);
      expect(scanHistoryService.recordScan).not.toHaveBeenCalled();

      await controller.apiLookupBarcode('8901234567890', mockReq, '1');
      expect(scanHistoryService.recordScan).toHaveBeenCalledTimes(1);
      expect(scanHistoryService.recordScan).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 5,
          productId: 1,
          barcode: '8901234567890',
          checkType: 'barcode_lookup',
          resultStatus: 'caution',
          summaryText: '2 dietary or nutrition warning(s) flagged.',
        }),
      );
    });

    it('searchBarcode should evaluate consumer conflict before recording barcode_lookup and redirecting', async () => {
      (catalogService.findByBarcode as jest.Mock).mockResolvedValue(mockProduct);
      (preferenceService.findByUserId as jest.Mock).mockResolvedValue({ id: 1, allergies: [] });
      (preferenceService.evaluateProductConflict as jest.Mock).mockReturnValue({
        hasConflicts: true,
        hasAllergenConflict: false,
        hasDietaryConflict: true,
        hasNutritionWarning: false,
        conflicts: [{ type: 'dietary' }, { type: 'nutrition' }],
        matchedAllergies: [],
        dietaryMismatches: [],
        isSafeForUser: false,
        profileConfigured: true,
      });
      const mockReq = { session: { user: { id: 5, role: 'consumer' } } } as any;
      const mockRes = { redirect: jest.fn(), render: jest.fn() } as any;

      await controller.searchBarcode('8901234567890', mockRes, mockReq);

      expect(scanHistoryService.recordScan).toHaveBeenCalledTimes(1);
      expect(scanHistoryService.recordScan).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 5,
          productId: 1,
          checkType: 'barcode_lookup',
          resultStatus: 'caution',
          summaryText: '2 dietary or nutrition warning(s) flagged.',
        }),
      );
      expect(mockRes.redirect).toHaveBeenCalledWith('/catalog/product/1');
    });

    it('getProductDetail should not record scan history on passive product views', async () => {
      (catalogService.findById as jest.Mock).mockResolvedValue(mockProduct);
      (preferenceService.findByUserId as jest.Mock).mockResolvedValue({ id: 1, allergies: [] });
      const mockReq = { session: { user: { id: 5, role: 'consumer' } } } as any;

      await controller.getProductDetail(1, mockReq);

      expect(scanHistoryService.recordScan).not.toHaveBeenCalled();
    });
  });
});
