// Feature F16: Food Preference & Allergen Profile
import {
  Controller,
  Get,
  Post,
  Body,
  Req,
  Res,
  Render,
  UseGuards,
  UsePipes,
  ValidationPipe,
  Query,
  Optional,
} from '@nestjs/common';
import { Request, Response } from 'express';
import {
  PreferenceService,
  STANDARD_ALLERGENS,
  STANDARD_DIETS,
} from '../services/preference.service';
import { CompatibilityBasis } from '../services/compatibility-checker.service';
import { RecommendationService } from '../services/recommendation.service';
import { UpdatePreferenceProfileDto } from '../models/dto/update-preference-profile.dto';
import { AuthenticatedGuard } from '../../../common/guards/authenticated.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';

@Controller('personal')
export class PreferenceController {
  constructor(
    private readonly preferenceService: PreferenceService,
    @Optional() private readonly recommendationService?: RecommendationService,
  ) {}

  /**
   * Render User Dietary & Allergen Profile Form
   * Personal health profile is strictly for Consumers (and Admin override).
   */
  @Get('profile')
  @UseGuards(AuthenticatedGuard)
  @Render('areas/personal-food/views/profile')
  async getProfile(
    @Req() req: Request,
    @Query('saved') saved?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const user = req.session.user;
    if (user.role !== 'consumer' && user.role !== 'admin') {
      if (res && res.redirect) {
        res.redirect(`/dashboard/${user.role}`);
        return;
      }
    }

    const userId = user.id;
    const profile = await this.preferenceService.findOrCreate(userId);
    const metabolicPlan = this.preferenceService.calculateMetabolicPlan(profile);

    return {
      title: 'Dietary Profile & Allergen Preferences — TrueLabel',
      activeNav: 'profile',
      profile,
      metabolicPlan,
      standardAllergens: STANDARD_ALLERGENS,
      standardDiets: STANDARD_DIETS,
      saved: saved === 'true',
      user,
    };
  }

  /**
   * Save / Update Dietary & Allergen Profile
   */
  @Post('profile')
  @UseGuards(AuthenticatedGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async updateProfile(
    @Body() dto: UpdatePreferenceProfileDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const userId = req.session.user.id;
      // In standard HTML form POSTs, unchecking all checkboxes omits the keys from body.
      // Explicitly normalize to empty array when omitted so unchecking can be persisted.
      const normalizedDto: UpdatePreferenceProfileDto = {
        ...dto,
        allergies: req.body.allergies
          ? Array.isArray(req.body.allergies)
            ? req.body.allergies
            : [req.body.allergies]
          : [],
        dietaryPreferences: req.body.dietaryPreferences
          ? Array.isArray(req.body.dietaryPreferences)
            ? req.body.dietaryPreferences
            : [req.body.dietaryPreferences]
          : [],
        weeklyDigestEnabled: Boolean(
          req.body.weeklyDigestEnabled === 'true' ||
            req.body.weeklyDigestEnabled === 'on' ||
            req.body.weeklyDigestEnabled === true,
        ),
      };
      await this.preferenceService.updateProfile(userId, normalizedDto);
      return res.redirect('/personal/profile?saved=true');
    } catch (err) {
      const profile = await this.preferenceService.findOrCreate(req.session.user.id);
      const mergedProfile = { ...profile, ...dto };
      const metabolicPlan = this.preferenceService.calculateMetabolicPlan(mergedProfile as any);
      return res.render('areas/personal-food/views/profile', {
        title: 'Dietary Profile & Allergen Preferences — TrueLabel',
        activeNav: 'profile',
        profile: mergedProfile,
        metabolicPlan,
        standardAllergens: STANDARD_ALLERGENS,
        standardDiets: STANDARD_DIETS,
        error: err.message || 'Failed to update dietary profile preferences',
        user: req.session.user,
      });
    }
  }

  /**
   * Feature F18: Nutrition & Dietary Compatibility Checker
   */
  @Get('compatibility')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('consumer', 'admin')
  @Render('areas/personal-food/views/compatibility')
  async getCompatibilityChecker(
    @Req() req: Request,
    @Query('productId') productId?: string,
    @Query('basis') basis?: string,
  ) {
    const user = req.session.user;
    const cleanBasis: CompatibilityBasis = basis === 'per_100g' ? 'per_100g' : 'per_serving';
    const [profile, pickerProducts] = await Promise.all([
      this.preferenceService.findOrCreate(user.id),
      this.preferenceService.listCatalogProductsForCompatibility(),
    ]);

    const parsedId = productId ? Number(productId) : pickerProducts[0]?.id;
    const product = parsedId
      ? await this.preferenceService.loadProductForCompatibility(parsedId)
      : null;

    const report = product
      ? this.preferenceService.checkProductCompatibility(profile, product, cleanBasis)
      : null;

    return {
      title: 'Nutrition & Dietary Compatibility Checker — TrueLabel',
      activeNav: 'compatibility',
      user,
      profile,
      pickerProducts,
      selectedProductId: product?.id || null,
      product,
      basis: cleanBasis,
      isPer100g: cleanBasis === 'per_100g',
      report,
    };
  }

  /**
   * Live search API for Better-Fit baseline food combobox (scales to 10,000+ catalog foods).
   */
  @Get('recommendations/search')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('consumer', 'admin')
  async searchRecommendationFoods(
    @Query('q') q?: string,
    @Query('limit') limit?: string,
  ) {
    if (!this.recommendationService) {
      return { items: [], query: (q || '').trim() };
    }

    const parsedLimit = Math.min(20, Math.max(1, Number(limit) || 10));
    const items =
      typeof this.recommendationService.searchCatalogProductsForPicker === 'function'
        ? await this.recommendationService.searchCatalogProductsForPicker(q, parsedLimit)
        : await this.recommendationService.listCatalogProductsForSelection();

    return {
      query: (q || '').trim(),
      items,
    };
  }

  /**
   * Feature F17: Same-Category Better-Fit Food Recommendations Page
   */
  @Get('recommendations')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('consumer', 'admin')
  @Render('areas/personal-food/views/recommendations')
  async getRecommendations(
    @Req() req: Request,
    @Query('productId') productId?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
  ) {
    const user = req.session.user;
    const cleanQuery = (q || '').trim();
    const explicitProductId =
      productId && Number.isFinite(Number(productId)) && Number(productId) > 0
        ? Number(productId)
        : undefined;

    const [profile, starterFoods, queryMatches] = await Promise.all([
      this.preferenceService.findOrCreate(user.id),
      this.recommendationService
        ? this.recommendationService.listCatalogProductsForSelection(6)
        : this.preferenceService.listCatalogProductsForCompatibility(),
      cleanQuery &&
      this.recommendationService &&
      typeof this.recommendationService.searchCatalogProductsForPicker === 'function'
        ? this.recommendationService.searchCatalogProductsForPicker(cleanQuery, 5)
        : Promise.resolve([]),
    ]);

    const parsedProductId =
      explicitProductId !== undefined
        ? explicitProductId
        : !cleanQuery && starterFoods.length > 0
          ? starterFoods[0].id
          : undefined;

    const result = this.recommendationService
      ? await this.recommendationService
          .getRecommendations({
            productId: parsedProductId,
            q: cleanQuery || undefined,
            profile,
            page: Number(page) || 1,
            limit: 6,
          })
          .catch(() => null)
      : null;

    const activeTargetId = result?.targetProduct?.id || parsedProductId || null;
    const alternateMatches = (queryMatches || []).filter(
      (item) => item.id !== activeTargetId,
    );

    return {
      title: 'Better-Fit Food Recommendations — TrueLabel',
      activeNav: 'recommendations',
      user,
      profile,
      starterFoods: (starterFoods || []).slice(0, 6),
      alternateMatches,
      selectedProductId: activeTargetId,
      searchQuery: cleanQuery,
      result,
      basePath: '/personal/recommendations',
      queryParams: new URLSearchParams({
        ...(activeTargetId ? { productId: String(activeTargetId) } : {}),
        ...(cleanQuery ? { q: cleanQuery } : {}),
      }).toString(),
    };
  }
}

