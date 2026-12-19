import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  Req,
  Res,
  Render,
  UseGuards,
  UsePipes,
  ValidationPipe,
  ParseIntPipe,
  ForbiddenException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { CatalogService } from '../services/catalog.service';
import { buildScoreMeterViewModel } from '../services/score-presentation.helper';
import { IngredientAnalyzerService } from '../services/ingredient-analyzer.service';
import { FoodScoreBreakdown, FoodScoreService, ScoreHistoryViewItem } from '../services/food-score.service';
import { ProductVersionService } from '../services/product-version.service';
import { PreferenceService } from '../../personal-food/services/preference.service';
import {
  CompatibilityBasis,
  CompatibilityCheckerService,
} from '../../personal-food/services/compatibility-checker.service';
import { RecommendationService } from '../../personal-food/services/recommendation.service';
import { WatchlistService } from '../../personal-food/services/watchlist.service';
import { ScanHistoryService } from '../../personal-food/services/scan-history.service';
import { ScanResultStatus } from '../../personal-food/models/food-scan-history.entity';
import { DocumentService } from '../../food-safety/services/document.service';
import { RecallService } from '../../food-safety/services/recall.service';
import { ReviewService } from '../../community/services/review.service';
import { CreateFoodProductDto } from '../models/dto/create-food-product.dto';
import { SearchFoodProductDto } from '../models/dto/search-food-product.dto';
import { BanFoodProductDto } from '../models/dto/ban-food-product.dto';
import { BarcodeOcrParser } from '../services/barcode-ocr-parser';
import { AuthenticatedGuard } from '../../../common/guards/authenticated.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';

@Controller('catalog')
export class FoodCatalogController {
  private _fallbackAnalyzer?: IngredientAnalyzerService;

  constructor(
    private readonly catalogService: CatalogService,
    private readonly preferenceService: PreferenceService,
    private readonly documentService: DocumentService,
    @Optional() private readonly reviewService?: ReviewService,
    @Optional() private readonly ingredientAnalyzer?: IngredientAnalyzerService,
    @Optional() private readonly foodScoreService?: FoodScoreService,
    @Optional() private readonly watchlistService?: WatchlistService,
    @Optional() private readonly scanHistoryService?: ScanHistoryService,
    @Optional() private readonly compatibilityChecker?: CompatibilityCheckerService,
    @Optional() private readonly recommendationService?: RecommendationService,
    @Optional() private readonly productVersionService?: ProductVersionService,
    @Optional() private readonly recallService?: RecallService,
  ) {}

  private get analyzer(): IngredientAnalyzerService {
    if (this.ingredientAnalyzer) return this.ingredientAnalyzer;
    if (!this._fallbackAnalyzer) {
      this._fallbackAnalyzer = new IngredientAnalyzerService();
    }
    return this._fallbackAnalyzer;
  }

  /**
   * Build nutrient lookup map for `_nutrition_facts_form` partial, optionally
   * overlaying submitted POST form values so validation failures retain user input.
   */
  private buildNutritionMap(
    nutritionFacts: Array<{ nutrient: string; amountPer100g: number }> = [],
    submittedBody?: Record<string, any>,
  ): Record<string, number | string> {
    const map: Record<string, number | string> = {};
    (nutritionFacts || []).forEach((n) => {
      map[n.nutrient] = n.amountPer100g;
      if (n.nutrient === 'Saturated Fat') map.SaturatedFat = n.amountPer100g;
    });

    if (submittedBody) {
      const formFieldPairs: Array<[string, string]> = [
        ['nutrition_energy', 'Energy'],
        ['nutrition_fat', 'Fat'],
        ['nutrition_saturatedFat', 'SaturatedFat'],
        ['nutrition_carbohydrates', 'Carbohydrates'],
        ['nutrition_sugars', 'Sugars'],
        ['nutrition_fiber', 'Fiber'],
        ['nutrition_protein', 'Protein'],
        ['nutrition_salt', 'Salt'],
      ];
      for (const [field, key] of formFieldPairs) {
        if (submittedBody[field] !== undefined && submittedBody[field] !== '') {
          map[key] = submittedBody[field];
        }
      }
    }

    return map;
  }

  /**
   * Extracts custom / optional micronutrient rows (excluding the 8 core statutory fields)
   * for pre-populating edit forms or preserving dynamic rows after validation errors.
   */
  private buildExtraNutritionRows(
    nutritionFacts: Array<{ nutrient: string; amountPer100g: number; unit?: string }> = [],
    submittedBody?: Record<string, any>,
  ): Array<{ nutrient: string; amountPer100g: number | string; unit: string }> {
    const coreKeys = new Set([
      'energy',
      'fat',
      'total fat',
      'saturated fat',
      'carbohydrates',
      'sugars',
      'sugar',
      'fiber',
      'dietary fiber',
      'protein',
      'salt',
    ]);

    if (
      submittedBody &&
      (submittedBody.extraNutritionName !== undefined ||
        submittedBody['extraNutritionName[]'] !== undefined)
    ) {
      const toArr = (v: any): any[] =>
        Array.isArray(v) ? v : v !== undefined && v !== null ? [v] : [];
      const names = toArr(
        submittedBody.extraNutritionName ?? submittedBody['extraNutritionName[]'],
      );
      const amounts = toArr(
        submittedBody.extraNutritionAmount ?? submittedBody['extraNutritionAmount[]'],
      );
      const units = toArr(
        submittedBody.extraNutritionUnit ?? submittedBody['extraNutritionUnit[]'],
      );
      const rows: Array<{ nutrient: string; amountPer100g: number | string; unit: string }> = [];
      for (let i = 0; i < names.length; i++) {
        const nutrient = String(names[i] ?? '').trim();
        if (!nutrient || coreKeys.has(nutrient.toLowerCase())) continue;
        rows.push({
          nutrient,
          amountPer100g: amounts[i] ?? '',
          unit: String(units[i] ?? 'mg').trim() || 'mg',
        });
      }
      return rows;
    }

    return (nutritionFacts || [])
      .filter((n) => !coreKeys.has(String(n.nutrient || '').trim().toLowerCase()))
      .map((n) => ({
        nutrient: n.nutrient,
        amountPer100g: n.amountPer100g,
        unit: n.unit || 'mg',
      }));
  }

  /**
   * Catalog Discovery: Search, filter by category/tag, score breakdown
   */
  @Get()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @Render('areas/food-catalog/views/index')
  async getCatalog(@Query() searchDto: SearchFoodProductDto, @Req() req: Request) {
    const filterOptionsPromise = this.catalogService.getFilterOptions();
    const userProfilePromise =
      req.session?.user && req.session.user.role === 'consumer'
        ? this.preferenceService.findByUserId(req.session.user.id)
        : Promise.resolve(null);

    let items: any[] = [];
    let total = 0;
    let page = Math.max(1, searchDto.page || 1);
    let totalPages = 1;
    let filterOptions: { categories: string[]; dietaryTags: string[] };
    let userProfile: any = null;
    let annotatedItems: any[] = [];

    if (searchDto.safety) {
      const [resolvedFilters, resolvedProfile] = await Promise.all([
        filterOptionsPromise,
        userProfilePromise,
      ]);

      filterOptions = resolvedFilters;
      userProfile = resolvedProfile;

      if (userProfile && req.session?.user?.id) {
        const loadAllActive = async () =>
          typeof (this.catalogService as any).loadAllActiveCatalogProducts === 'function'
            ? (this.catalogService as any).loadAllActiveCatalogProducts()
            : (await this.catalogService.searchAndFilter({ limit: 50 })).items;

        if (typeof (this.preferenceService as any).getConsumerSafetySummary === 'function') {
          const summary = await (this.preferenceService as any).getConsumerSafetySummary(
            req.session.user.id,
            loadAllActive,
            userProfile,
          );
          const targetIds: number[] =
            searchDto.safety === 'safe'
              ? summary.safeProductIds
              : summary.flaggedProductIds;

          const catalogResult = await this.catalogService.searchAndFilter(searchDto, {
            productIds: targetIds,
          });
          items = catalogResult.items;
          total = catalogResult.total;
          page = catalogResult.page;
          totalPages = catalogResult.totalPages;
          annotatedItems = items.map((prod) => ({
            ...prod,
            userConflict: this.preferenceService.evaluateProductConflict(userProfile, prod),
            scoreMeter: buildScoreMeterViewModel(prod.qualityScore, prod.status),
          }));
        } else {
          const firstPage = await this.catalogService.searchAndFilter({
            ...searchDto,
            page: 1,
            limit: 50,
          });
          const allItems = [...firstPage.items];
          const evaluated = allItems.map((prod) => ({
            ...prod,
            userConflict: this.preferenceService.evaluateProductConflict(userProfile, prod),
            scoreMeter: buildScoreMeterViewModel(prod.qualityScore, prod.status),
          }));
          const matching = evaluated.filter((item) =>
            searchDto.safety === 'safe'
              ? Boolean(item.userConflict?.isSafeForUser)
              : Boolean(
                  item.userConflict &&
                    (item.userConflict.hasAllergenConflict ||
                      item.userConflict.hasDietaryConflict ||
                      !item.userConflict.isSafeForUser),
                ),
          );
          const pageSize = Math.max(1, Math.min(50, searchDto.limit || 12));
          total = matching.length;
          totalPages = Math.max(1, Math.ceil(total / pageSize));
          page = Math.min(page, totalPages);
          const startIdx = (page - 1) * pageSize;
          annotatedItems = matching.slice(startIdx, startIdx + pageSize);
        }
      } else {
        total = 0;
        page = 1;
        totalPages = 1;
        annotatedItems = [];
      }
    } else {
      const [catalogResult, resolvedFilters, resolvedProfile] = await Promise.all([
        this.catalogService.searchAndFilter(searchDto),
        filterOptionsPromise,
        userProfilePromise,
      ]);

      items = catalogResult.items;
      total = catalogResult.total;
      page = catalogResult.page;
      totalPages = catalogResult.totalPages;
      filterOptions = resolvedFilters;
      userProfile = resolvedProfile;

      annotatedItems = items.map((prod) => {
        const conflict = userProfile
          ? this.preferenceService.evaluateProductConflict(userProfile, prod)
          : null;
        return {
          ...prod,
          userConflict: conflict,
          scoreMeter: buildScoreMeterViewModel(prod.qualityScore, prod.status),
        };
      });
    }

    const normalizedMinScore =
      searchDto.minScore !== undefined &&
      searchDto.minScore !== null &&
      String(searchDto.minScore).trim() !== '' &&
      Number.isFinite(Number(searchDto.minScore)) &&
      Number(searchDto.minScore) > 0
        ? Number(searchDto.minScore)
        : '';

    const normalizedSort =
      searchDto.sort && searchDto.sort !== 'newest' ? searchDto.sort : '';

    return {
      title: 'Food Catalog & Transparency Score — TrueLabel',
      activeNav: 'catalog',
      products: annotatedItems,
      total,
      page,
      totalPages,
      query: searchDto.q || '',
      selectedCategory: searchDto.category || '',
      selectedTag: searchDto.tag || '',
      selectedSafety: searchDto.safety || '',
      minScore: normalizedMinScore,
      currentSort: normalizedSort,
      categories: filterOptions.categories,
      dietaryTags: filterOptions.dietaryTags,
      user: req.session?.user || null,
      userProfile,
    };
  }

  /**
   * Manufacturer View: Product Creation Form
   * F06 Gate: Manufacturer must have at least one approved safety document.
   */
  @Get('manage/create')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('manufacturer', 'admin')
  @Render('areas/food-catalog/views/create')
  async getCreateForm(
    @Req() req: Request,
    @Query('barcode') barcode?: string,
  ) {
    const user = req.session?.user;

    // Admins bypass the licence gate
    if (user?.role === 'manufacturer') {
      const isApproved = await this.documentService.hasApprovedDocument(user.id);
      if (!isApproved) {
        return {
          title: 'Submit Food to Catalog — TrueLabel',
          activeNav: 'catalog',
          user,
          licenceBlocked: true,
          error:
            'Your account is not yet approved. Please submit a safety document and wait for an Inspector to approve it before listing food products.',
          categories: [],
          dietaryTags: [],
          barcode: '',
        };
      }
    }

    const filterOptions = await this.catalogService.getFilterOptions();
    return {
      title: 'Submit Food to Catalog — TrueLabel',
      activeNav: 'catalog',
      categories: filterOptions.categories,
      dietaryTags: filterOptions.dietaryTags,
      subCategoriesJson: JSON.stringify(filterOptions.subCategoriesByCategory || {}),
      barcode: barcode ? barcode.trim() : '',
      user,
    };
  }

  /**
   * Process Product Creation Form
   * F06 Gate: Manufacturer must have at least one approved safety document.
   */
  @Post('manage/create')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('manufacturer', 'admin')
  @UsePipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      exceptionFactory: (errors) => {
        const messages = errors
          .map((e) => Object.values(e.constraints || {}).join(', '))
          .filter(Boolean);
        return new BadRequestException(
          messages.length > 0 ? messages.join('. ') : 'Validation failed for food product submission',
        );
      },
    }),
  )
  async handleCreate(
    @Body() dto: CreateFoodProductDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const user = req.session.user;

      // Admins bypass the licence gate
      if (user?.role === 'manufacturer') {
        const isApproved = await this.documentService.hasApprovedDocument(user.id);
        if (!isApproved) {
          const filterOptions = await this.catalogService.getFilterOptions();
          return res.status(403).render('areas/food-catalog/views/create', {
            title: 'Submit Food to Catalog — TrueLabel',
            activeNav: 'catalog',
            user,
            licenceBlocked: true,
            error:
              'Your account is not yet approved. Please submit a safety document and wait for an Inspector to approve it before listing food products.',
            categories: filterOptions.categories,
            dietaryTags: filterOptions.dietaryTags,
            subCategoriesJson: JSON.stringify(filterOptions.subCategoriesByCategory || {}),
            barcode: dto.barcode || '',
            productData: dto,
          });
        }
      }

      const body = req.body || {};

      // Delegate nutrition & raw ingredient parsing to pure F03 analyzer service
      if (!dto.nutritionFacts || dto.nutritionFacts.length === 0) {
        dto.nutritionFacts = this.analyzer.buildNutritionFactsFromForm(body);
      }
      if (!dto.ingredients || dto.ingredients.length === 0) {
        dto.ingredients = this.analyzer.parseRawIngredients(
          body.rawIngredients,
          [],
          dto.category,
        ).map((item) => ({
          name: item.name,
          isAllergen: item.isAllergen,
          allergenType: item.allergenType || undefined,
          additiveCode: item.additiveCode || undefined,
          hazardLevel: item.hazardLevel,
        }));
      }

      const product = await this.catalogService.create(dto, user.id);
      return res.redirect(`/catalog/product/${product.id}`);
    } catch (err) {
      const filterOptions = await this.catalogService.getFilterOptions();
      const body = req.body || {};
      const nutritionMap = this.buildNutritionMap([], body);
      const extraNutritionRows = this.buildExtraNutritionRows([], body);
      return res.status(400).render('areas/food-catalog/views/create', {
        title: 'Submit Food to Catalog — TrueLabel',
        activeNav: 'catalog',
        error: err.message || 'Failed to register product',
        productData: dto,
        nutritionMap,
        extraNutritionRows,
        categories: filterOptions.categories,
        dietaryTags: filterOptions.dietaryTags,
        subCategoriesJson: JSON.stringify(filterOptions.subCategoriesByCategory || {}),
        user: req.session?.user,
      });
    }
  }

  /**
   * Alias: POST /catalog/manage -> maps to handleCreate
   */
  @Post('manage')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('manufacturer', 'admin')
  @UsePipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      exceptionFactory: (errors) => {
        const messages = errors
          .map((e) => Object.values(e.constraints || {}).join(', '))
          .filter(Boolean);
        return new BadRequestException(
          messages.length > 0 ? messages.join('. ') : 'Validation failed for food product submission',
        );
      },
    }),
  )
  async handleCreateAlias(
    @Body() dto: CreateFoodProductDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return this.handleCreate(dto, req, res);
  }

  /**
   * Public Camera + OCR Barcode Scanner Page (Feature F01 & F24)
   * Accessible to anyone (guests and all authenticated roles).
   */
  @Get('scan')
  @Render('areas/food-catalog/views/scan')
  async getScanPage(
    @Req() req: Request,
    @Query('barcode') barcode?: string,
    @Query('error') error?: string,
  ) {
    const sampleProducts =
      typeof this.catalogService.getSampleScanBarcodes === 'function'
        ? await this.catalogService.getSampleScanBarcodes(4)
        : [];

    return {
      title: 'Barcode Camera Scanner (OCR) — TrueLabel',
      activeNav: 'scan',
      sampleProducts,
      initialBarcode: BarcodeOcrParser.normalizeBarcode(barcode),
      error: error ? decodeURIComponent(error) : null,
      user: req.session?.user || null,
    };
  }

  /**
   * Progressive Enhancement Fallback: Manual/Scanner form redirect to /catalog/barcode/:barcode
   */
  @Get('scan/lookup')
  async lookupBarcodeRedirect(
    @Res() res: Response,
    @Query('barcode') barcode?: string,
  ) {
    const cleanBarcode = BarcodeOcrParser.normalizeBarcode(barcode);
    if (!cleanBarcode) {
      return res.redirect(
        `/catalog/scan?error=${encodeURIComponent('Enter or scan a barcode number to look up a food product.')}`,
      );
    }
    return res.redirect(`/catalog/barcode/${encodeURIComponent(cleanBarcode)}`);
  }

  /**
   * Public JSON Barcode Lookup API for live camera OCR scanner
   */
  @Get('api/barcode/:barcode')
  async apiLookupBarcode(
    @Param('barcode') barcode: string,
    @Req() req: Request,
    @Query('record') record?: string,
  ) {
    const cleanBarcode = BarcodeOcrParser.normalizeBarcode(barcode);
    if (!cleanBarcode) {
      return {
        found: false,
        barcode: '',
        scannedBarcode: '',
        gs1Valid: false,
        format: 'NUMERIC',
        product: null,
        userConflict: null,
        detailUrl: null,
        lookupUrl: null,
        catalogSearchUrl: '/catalog',
      };
    }

    const product =
      typeof this.catalogService.findByBarcodeWithFallback === 'function'
        ? await this.catalogService.findByBarcodeWithFallback(cleanBarcode)
        : await this.catalogService.findByBarcode(cleanBarcode);

    const consumerUser =
      req.session?.user?.role === 'consumer' ? req.session.user : null;

    let userConflict = null;
    if (product && consumerUser) {
      const userProfile = await this.preferenceService.findByUserId(consumerUser.id);
      if (userProfile) {
        userConflict = this.preferenceService.evaluateProductConflict(userProfile, product);
      }
    }

    if (record === '1' && consumerUser && this.scanHistoryService) {
      await this.recordBarcodeLookupScan(
        consumerUser.id,
        product,
        userConflict,
        cleanBarcode,
      );
    }

    const resolvedBarcode = product ? product.barcode : cleanBarcode;
    return {
      found: Boolean(product),
      barcode: resolvedBarcode,
      scannedBarcode: cleanBarcode,
      gs1Valid: BarcodeOcrParser.isValidGs1CheckDigit(cleanBarcode),
      format: BarcodeOcrParser.detectFormat(cleanBarcode),
      product: product
        ? {
            id: product.id,
            name: product.name,
            brand: product.brand,
            category: product.category,
            barcode: product.barcode,
            status: product.status,
            qualityScore: product.qualityScore,
            servingSize: product.servingSize,
            servingUnit: product.servingUnit,
            dietaryTags: product.dietaryTags || [],
            banReason: product.banReason || null,
            ingredientCount: (product.ingredients || []).length,
          }
        : null,
      userConflict,
      detailUrl: product ? `/catalog/product/${product.id}` : null,
      lookupUrl: `/catalog/barcode/${encodeURIComponent(resolvedBarcode)}`,
      catalogSearchUrl: `/catalog?q=${encodeURIComponent(resolvedBarcode)}`,
    };
  }

  private evaluateBarcodeScanOutcome(
    product: any,
    conflictEvaluation: any,
  ): { resultStatus: ScanResultStatus; summaryText: string } {
    if (product.status === 'banned') {
      return {
        resultStatus: 'banned',
        summaryText: `Barcode lookup flagged regulatory ban (${product.banReason || 'quarantined'}).`,
      };
    }
    if (conflictEvaluation?.hasAllergenConflict) {
      return {
        resultStatus: 'critical_allergen',
        summaryText: `Critical allergen match: ${(conflictEvaluation.matchedAllergies || []).join(', ')}.`,
      };
    }
    if (
      conflictEvaluation?.hasDietaryConflict ||
      conflictEvaluation?.hasNutritionWarning
    ) {
      return {
        resultStatus: 'caution',
        summaryText: `${conflictEvaluation.conflicts.length} dietary or nutrition warning(s) flagged.`,
      };
    }
    if (conflictEvaluation?.profileConfigured) {
      return {
        resultStatus: 'safe',
        summaryText: `Barcode lookup matched ${product.name} (${product.qualityScore}/100); clear against saved profile.`,
      };
    }
    return {
      resultStatus: 'safe',
      summaryText: `Barcode lookup matched ${product.name} (${product.qualityScore}/100).`,
    };
  }

  private async recordBarcodeLookupScan(
    userId: number,
    product: any,
    conflictEvaluation: any,
    rawBarcode: string,
  ): Promise<void> {
    if (!this.scanHistoryService) return;

    if (product) {
      const { resultStatus, summaryText } = this.evaluateBarcodeScanOutcome(
        product,
        conflictEvaluation,
      );
      await this.scanHistoryService.recordScan({
        userId,
        productId: product.id,
        barcode: product.barcode,
        productName: product.name,
        productBrand: product.brand,
        checkType: 'barcode_lookup',
        resultStatus,
        qualityScoreSnapshot: product.qualityScore ?? null,
        summaryText,
      });
      return;
    }

    await this.scanHistoryService.recordScan({
      userId,
      productId: null,
      barcode: rawBarcode,
      productName: 'Unregistered barcode lookup',
      productBrand: null,
      checkType: 'barcode_lookup',
      resultStatus: 'not_found',
      qualityScoreSnapshot: null,
      summaryText: `No food record matched barcode "${rawBarcode}".`,
    });
  }

  /**
   * Barcode Search: Direct lookup or Request-to-Add page
   */
  @Get('barcode/:barcode')
  async searchBarcode(
    @Param('barcode') barcode: string,
    @Res() res: Response,
    @Req() req: Request,
  ) {
    const cleanBarcode = BarcodeOcrParser.normalizeBarcode(barcode) || barcode.trim();
    let product = await this.catalogService.findByBarcode(cleanBarcode);
    if (!product && typeof this.catalogService.findByBarcodeWithFallback === 'function') {
      product = await this.catalogService.findByBarcodeWithFallback(cleanBarcode);
    }
    const consumerUser =
      req.session?.user?.role === 'consumer' ? req.session.user : null;

    if (product) {
      if (consumerUser && this.scanHistoryService) {
        const userProfile = await this.preferenceService.findByUserId(consumerUser.id);
        const conflictEvaluation = userProfile
          ? this.preferenceService.evaluateProductConflict(userProfile, product)
          : null;
        await this.recordBarcodeLookupScan(
          consumerUser.id,
          product,
          conflictEvaluation,
          cleanBarcode,
        );
      }
      return res.redirect(`/catalog/product/${product.id}`);
    }

    if (consumerUser && this.scanHistoryService) {
      await this.recordBarcodeLookupScan(
        consumerUser.id,
        null,
        null,
        barcode.trim(),
      );
    }

    return res.render('areas/food-catalog/views/not-found', {
      title: 'Barcode Not Found — TrueLabel',
      activeNav: 'catalog',
      barcode,
      user: req.session?.user || null,
    });
  }

  /**
   * Product Details: Ingredients, Rule-Based Analysis (F03), Explainable Score (F04), Nutrition Facts
   */
  @Get('product/:id')
  @Render('areas/food-catalog/views/detail')
  async getProductDetail(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Query('success') success?: string,
    @Query('error') error?: string,
    @Query('basis') basis?: string,
  ) {
    const product = await this.catalogService.findById(id);
    const isConsumer = req.session?.user?.role === 'consumer';
    const userId = req.session?.user?.id;
    const cleanBasis: CompatibilityBasis = basis === 'per_100g' ? 'per_100g' : 'per_serving';

    // Parallelize independent domain lookups for sub-50ms dossier rendering
    const [
      ingredientAnalysis,
      scoreSync,
      reviewSummary,
      userProfile,
      watchState,
      openAlerts,
    ] = await Promise.all([
      typeof this.catalogService.analyzeProductIngredients === 'function'
        ? this.catalogService.analyzeProductIngredients(product)
        : Promise.resolve(
            this.analyzer.buildProductAnalysisReport(
              product.ingredients || [],
              [],
              product.category,
            ),
          ),
      this.foodScoreService
        ? typeof this.foodScoreService.getCachedOrEvaluateBreakdown === 'function'
          ? this.foodScoreService.getCachedOrEvaluateBreakdown(product)
          : this.foodScoreService.evaluateAndSyncProduct(product, {
              trigger: 'signal_sync',
            })
        : Promise.resolve(null),
      this.reviewService
        ? this.reviewService.getProductSummary(id)
        : Promise.resolve({
            reviewCount: 0,
            averageRating: null,
            dimensionAverages: [],
            recentReviews: [],
          }),
      isConsumer && userId
        ? this.preferenceService.findByUserId(userId)
        : Promise.resolve(null),
      isConsumer && userId && this.watchlistService
        ? this.watchlistService.getWatchStateForProduct(userId, product.id)
        : Promise.resolve({ isWatching: false, itemId: null, isMuted: false }),
      this.recallService
        ? this.recallService.getOpenAlertsForProduct(product.id).catch(() => [])
        : Promise.resolve([]),
    ]);

    const allergens = ingredientAnalysis.allergens;
    const additives = ingredientAnalysis.additives;
    const scoreBreakdown: FoodScoreBreakdown | null = scoreSync?.breakdown ?? null;
    const scoreHistory: ScoreHistoryViewItem[] = scoreSync?.history ?? [];
    const scoringConfig: any = scoreSync?.config ?? null;

    // Personal Allergen & Dietary Conflict Evaluation (Feature F16 - Consumer only)
    let conflictEvaluation = null;
    if (isConsumer && userId) {
      conflictEvaluation = this.preferenceService.evaluateProductConflict(
        userProfile,
        product,
      );
    }

    // Feature F18: Dual-Basis Nutrition & Dietary Compatibility Checker
    const compatibilityReport = this.compatibilityChecker
      ? this.compatibilityChecker.checkProductCompatibility(
          userProfile,
          product,
          cleanBasis,
        )
      : typeof this.preferenceService.checkProductCompatibility === 'function'
        ? this.preferenceService.checkProductCompatibility(userProfile, product, cleanBasis)
        : null;

    const betterFitAlternatives = this.recommendationService
      ? await this.recommendationService
          .getQuickAlternativesForProduct(product, userProfile, 3)
          .catch(() => null)
      : null;

    const scoreMeter = buildScoreMeterViewModel(
      scoreBreakdown?.totalScore ?? product.qualityScore,
      product.status,
    );

    const versionCount = this.productVersionService
      ? await this.productVersionService.countVersions(product.id).catch(() => 0)
      : 0;

    return {
      title: `${product.name} (${product.brand}) — TrueLabel`,
      activeNav: 'catalog',
      product,
      ingredientAnalysis,
      scoreBreakdown,
      scoreMeter,
      scoreHistory,
      versionCount,
      scoringConfig,
      allergens,
      additives,
      conflictEvaluation,
      compatibilityReport,
      compatibilityBasis: cleanBasis,
      isPer100gBasis: cleanBasis === 'per_100g',
      betterFitAlternatives,
      userProfile,
      watchState,
      openAlerts,
      reviewSummary,
      isOwner:
        req.session?.user?.role === 'admin' ||
        (req.session?.user?.role === 'manufacturer' &&
          req.session?.user?.id === product.manufacturerId),
      user: req.session?.user || null,
      offlineSnapshotJson: JSON.stringify({
        id: product.id,
        name: product.name,
        brand: product.brand,
        barcode: product.barcode,
        qualityScore: scoreBreakdown?.totalScore ?? product.qualityScore,
        status: product.status,
      }).replace(/</g, '\\u003c'),
      success: success ? decodeURIComponent(success) : null,
      error: error ? decodeURIComponent(error) : null,
    };
  }

  /**
   * Feature F21: Formulation & Label Version History + Diff Viewer
   */
  @Get('product/:id/versions')
  @Render('areas/food-catalog/views/versions')
  async getVersionHistory(
    @Param('id', ParseIntPipe) id: number,
    @Query('from') fromParam: string | undefined,
    @Query('to') toParam: string | undefined,
    @Query('page') pageParam: string | undefined,
    @Req() req: Request,
  ) {
    const product = await this.catalogService.findById(id);
    if (this.productVersionService) {
      await this.productVersionService.ensureBaselineVersion(product);
    }

    const page = Math.max(1, Number(pageParam) || 1);
    const fromVersion = fromParam ? Number(fromParam) : undefined;
    const toVersion = toParam ? Number(toParam) : undefined;

    const [versions, versionNumbers, comparison] = this.productVersionService
      ? await Promise.all([
          this.productVersionService.getVersionHistory(id, page, 10),
          this.productVersionService.getVersionNumbers(id),
          this.productVersionService.compareVersions(id, fromVersion, toVersion),
        ])
      : [
          {
            items: [],
            total: 0,
            page: 1,
            limit: 10,
            totalPages: 1,
            hasNextPage: false,
            hasPrevPage: false,
          },
          [],
          null,
        ];

    const startItem = versions.total === 0 ? 0 : (versions.page - 1) * versions.limit + 1;
    const endItem = Math.min(versions.total, versions.page * versions.limit);

    return {
      title: `Formulation history: ${product.name} — TrueLabel`,
      activeNav: 'catalog',
      product,
      versions: versions.items,
      versionNumbers,
      comparison,
      selectedFrom: comparison?.fromItem.versionNumber ?? null,
      selectedTo: comparison?.toItem.versionNumber ?? null,
      pagination: {
        ...versions,
        startItem,
        endItem,
        prevPage: versions.page - 1,
        nextPage: versions.page + 1,
      },
      user: req.session?.user || null,
    };
  }

  /**
   * Manufacturer View: Product Edit Form
   */
  @Get('manage/:id/edit')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('manufacturer', 'admin')
  @Render('areas/food-catalog/views/edit')
  async getEditForm(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ) {
    const product = await this.catalogService.findById(id);
    const user = req.session?.user;

    // Strict Object-Level Authorization: Manufacturers may only access their own product edit form
    if (user?.role === 'manufacturer' && product.manufacturerId !== user.id) {
      throw new ForbiddenException(
        'Manufacturers are only permitted to edit their own food products',
      );
    }

    const filterOptions = await this.catalogService.getFilterOptions();
    const nutritionMap = this.buildNutritionMap(product.nutritionFacts || []);
    const extraNutritionRows = this.buildExtraNutritionRows(product.nutritionFacts || []);
    const rawIngredients = (product.ingredients || []).map((i) => i.name).join(', ');

    return {
      title: `Edit ${product.name} — TrueLabel`,
      activeNav: 'catalog',
      product,
      nutritionMap,
      extraNutritionRows,
      rawIngredients,
      categories: filterOptions.categories,
      dietaryTags: filterOptions.dietaryTags,
      subCategoriesJson: JSON.stringify(filterOptions.subCategoriesByCategory || {}),
      user,
    };
  }

  /**
   * Process Product Edit Form
   */
  @Post('manage/:id/edit')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('manufacturer', 'admin')
  async handleEdit(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: Partial<CreateFoodProductDto>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const body = req.body || {};
      if (body.servingSize !== undefined && String(body.servingSize).trim() !== '') {
        const parsedServing = Number(body.servingSize);
        if (Number.isFinite(parsedServing) && parsedServing > 0) {
          dto.servingSize = parsedServing;
        }
      }
      if (typeof body.dietaryTags === 'string') {
        dto.dietaryTags = body.dietaryTags
          .split(',')
          .map((tag: string) => tag.trim())
          .filter(Boolean);
      }
      if (
        body.nutrition_energy !== undefined ||
        body.extraNutritionName !== undefined ||
        body['extraNutritionName[]'] !== undefined
      ) {
        dto.nutritionFacts = this.analyzer.buildNutritionFactsFromForm(body);
      }
      if (body.rawIngredients !== undefined) {
        dto.ingredients = this.analyzer.parseRawIngredients(
          body.rawIngredients,
          [],
          dto.category || body.category,
        ).map((item) => ({
          name: item.name,
          isAllergen: item.isAllergen,
          allergenType: item.allergenType || undefined,
          additiveCode: item.additiveCode || undefined,
          hazardLevel: item.hazardLevel,
        }));
      }
      await this.catalogService.update(id, dto, req.session.user);
      return res.redirect(`/catalog/product/${id}`);
    } catch (err) {
      const product = await this.catalogService.findById(id);
      const filterOptions = await this.catalogService.getFilterOptions();
      const body = req.body || {};
      const nutritionMap = this.buildNutritionMap(product.nutritionFacts || [], body);
      const extraNutritionRows = this.buildExtraNutritionRows(
        product.nutritionFacts || [],
        body,
      );
      const rawIngredients =
        body.rawIngredients !== undefined
          ? body.rawIngredients
          : (product.ingredients || []).map((i) => i.name).join(', ');
      const statusCode = err instanceof ForbiddenException ? 403 : 400;

      const preservedProduct = {
        ...product,
        name: body.name ?? product.name,
        brand: body.brand ?? product.brand,
        category: body.category ?? product.category,
        subCategory: body.subCategory !== undefined ? body.subCategory : product.subCategory,
        barcode: body.barcode ?? product.barcode,
        description: body.description !== undefined ? body.description : product.description,
        servingSize: body.servingSize || product.servingSize,
        servingUnit: body.servingUnit || product.servingUnit,
      };

      return res.status(statusCode).render('areas/food-catalog/views/edit', {
        title: `Edit ${product.name} — TrueLabel`,
        activeNav: 'catalog',
        error: err.message || 'Failed to update product',
        product: preservedProduct,
        nutritionMap,
        extraNutritionRows,
        rawIngredients,
        dietaryTagsRaw: typeof body.dietaryTags === 'string' ? body.dietaryTags : undefined,
        categories: filterOptions.categories,
        dietaryTags: filterOptions.dietaryTags,
        subCategoriesJson: JSON.stringify(filterOptions.subCategoriesByCategory || {}),
        user: req.session?.user,
      });
    }
  }

  /**
   * Process Product Archive
   */
  @Post('manage/:id/archive')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('manufacturer', 'admin')
  async handleArchive(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.catalogService.archive(id, req.session.user);
    return res.redirect('/catalog');
  }

  /**
   * Process Product Ban (Feature F01: Administrative Regulatory Governance)
   */
  @Post('manage/:id/ban')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('admin')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async handleBan(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: BanFoodProductDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const product = await this.catalogService.ban(id, dto.reason, req.session.user);
      return res.redirect(
        `/catalog/product/${id}?success=${encodeURIComponent(`Product "${product.name}" has been placed under regulatory ban.`)}`,
      );
    } catch (err: any) {
      return res.redirect(
        `/catalog/product/${id}?error=${encodeURIComponent(err.message || 'Failed to ban food product')}`,
      );
    }
  }

  /**
   * Process Product Reinstatement / Unban (Feature F01: Administrative Regulatory Governance)
   */
  @Post('manage/:id/unban')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('admin')
  async handleUnban(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const product = await this.catalogService.unban(id, req.session.user);
      return res.redirect(
        `/catalog/product/${id}?success=${encodeURIComponent(`Product "${product.name}" has been reinstated to active status.`)}`,
      );
    } catch (err: any) {
      return res.redirect(
        `/catalog/product/${id}?error=${encodeURIComponent(err.message || 'Failed to reinstate product')}`,
      );
    }
  }

  /**
   * Process Permanent Product Deletion (Feature F01: Administrative Regulatory Governance)
   */
  @Post('manage/:id/delete')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('admin')
  async handleDelete(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      await this.catalogService.delete(id, req.session.user);
      return res.redirect(
        `/dashboard/admin?tab=catalog&success=${encodeURIComponent(`Product #${id} has been permanently deleted from the catalog.`)}`,
      );
    } catch (err: any) {
      return res.redirect(
        `/dashboard/admin?tab=catalog&error=${encodeURIComponent(err.message || 'Failed to delete food product')}`,
      );
    }
  }
}
