// Feature F17: Better-Fit Food Recommendations Orchestrator
import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { Ingredient } from '../../food-catalog/models/ingredient.entity';
import { NutritionFact } from '../../food-catalog/models/nutrition-fact.entity';
import { PreferenceProfile } from '../models/preference-profile.entity';
import { AppCacheService } from '../../../common/cache/app-cache.service';
import {
  RecommendationEngine,
  RecommendedAlternative,
} from './recommendation.engine';

const RECOMMENDATION_CACHE_TTL_MS = 5 * 60 * 1000;

export interface PaginatedRecommendationsResult {
  targetProduct: FoodProduct;
  sameCategoryOnly: string;
  targetSubGroupLabel: string | null;
  items: RecommendedAlternative[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
  filteredOutConflictCount: number;
  filteredOutIncompatibleTypeCount: number;
  lowerOrEqualScoreSkippedCount: number;
  searchQuery?: string;
}

@Injectable()
export class RecommendationService {
  private readonly fallbackEngine = new RecommendationEngine();

  constructor(
    @InjectRepository(FoodProduct)
    private readonly productRepo: Repository<FoodProduct>,
    @InjectRepository(Ingredient)
    private readonly ingredientRepo: Repository<Ingredient>,
    @InjectRepository(NutritionFact)
    private readonly nutritionRepo: Repository<NutritionFact>,
    @Optional() private readonly engine?: RecommendationEngine,
    @Optional() private readonly cache?: AppCacheService,
  ) {}

  private get recommendationEngine(): RecommendationEngine {
    return this.engine || this.fallbackEngine;
  }

  /**
   * Starter list of low-scoring active catalog foods for quick-pick suggestion chips.
   */
  async listCatalogProductsForSelection(
    limit: number = 6,
  ): Promise<
    Array<Pick<FoodProduct, 'id' | 'name' | 'brand' | 'category' | 'qualityScore' | 'barcode'>>
  > {
    const safeLimit = Math.min(12, Math.max(1, Number(limit) || 6));
    const loader = () =>
      this.productRepo.find({
        where: { status: 'active' },
        select: ['id', 'name', 'brand', 'category', 'qualityScore', 'barcode'],
        order: { qualityScore: 'ASC', name: 'ASC' },
        take: safeLimit,
      });
    if (this.cache) {
      return this.cache.getOrSet(
        `catalog:starter-picks:${safeLimit}`,
        RECOMMENDATION_CACHE_TTL_MS,
        loader,
      );
    }
    return loader();
  }

  /**
   * Scalable SQL search for the baseline food combobox (supports 10,000+ catalog foods).
   */
  async searchCatalogProductsForPicker(
    q?: string,
    limit: number = 10,
  ): Promise<
    Array<Pick<FoodProduct, 'id' | 'name' | 'brand' | 'category' | 'qualityScore' | 'barcode'>>
  > {
    const safeLimit = Math.min(20, Math.max(1, Number(limit) || 10));
    const trimmed = (q || '').trim();

    if (!trimmed) {
      return this.listCatalogProductsForSelection(safeLimit);
    }

    const term = `%${trimmed.toLowerCase()}%`;
    const barcodeTerm = `%${trimmed}%`;

    return this.productRepo
      .createQueryBuilder('p')
      .select(['p.id', 'p.name', 'p.brand', 'p.category', 'p.qualityScore', 'p.barcode'])
      .where('p.status = :status', { status: 'active' })
      .andWhere(
        '(LOWER(p.name) LIKE :term OR LOWER(p.brand) LIKE :term OR LOWER(p.category) LIKE :term OR p.barcode LIKE :barcodeTerm)',
        { term, barcodeTerm },
      )
      .orderBy('p.qualityScore', 'ASC')
      .addOrderBy('p.name', 'ASC')
      .take(safeLimit)
      .getMany();
  }

  /**
   * Fast same-category top alternatives for `/catalog/product/:id`.
   */
  async getQuickAlternativesForProduct(
    targetProduct: FoodProduct,
    profile: PreferenceProfile | null,
    limit: number = 3,
  ): Promise<{
    items: RecommendedAlternative[];
    filteredOutConflictCount: number;
    filteredOutIncompatibleTypeCount: number;
    sameCategoryOnly: string;
    targetSubGroupLabel: string | null;
  }> {
    if (!targetProduct || targetProduct.status === 'archived') {
      return {
        items: [],
        filteredOutConflictCount: 0,
        filteredOutIncompatibleTypeCount: 0,
        sameCategoryOnly: targetProduct?.category || '',
        targetSubGroupLabel: null,
      };
    }

    const candidates = await this.loadHydratedCategoryCandidates(targetProduct);

    const evaluated = this.recommendationEngine.rankAlternatives(
      targetProduct,
      candidates,
      profile,
      { requireHigherScore: true },
    );

    return {
      items: evaluated.alternatives.slice(0, Math.max(1, limit)),
      filteredOutConflictCount: evaluated.filteredOutConflictCount,
      filteredOutIncompatibleTypeCount: evaluated.filteredOutIncompatibleTypeCount,
      sameCategoryOnly: evaluated.sameCategoryOnly,
      targetSubGroupLabel: evaluated.targetSubGroupLabel,
    };
  }

  /**
   * Paginated same-category recommendations for `/personal/recommendations`.
   * Allows resolving baseline food either by explicit `productId` or search text `q`.
   */
  async getRecommendations(params: {
    productId?: number;
    q?: string;
    profile: PreferenceProfile | null;
    page?: number;
    limit?: number;
  }): Promise<PaginatedRecommendationsResult | null> {
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.min(24, Math.max(1, Number(params.limit) || 6));

    let targetProduct: FoodProduct | null = null;
    if (params.productId) {
      targetProduct = await this.loadHydratedProductById(params.productId);
    } else if (params.q && params.q.trim()) {
      const term = `%${params.q.trim().toLowerCase()}%`;
      const matched = await this.productRepo
        .createQueryBuilder('p')
        .where('p.status = :status', { status: 'active' })
        .andWhere(
          '(LOWER(p.name) LIKE :term OR LOWER(p.brand) LIKE :term OR LOWER(p.barcode) LIKE :term)',
          { term },
        )
        .orderBy('p.qualityScore', 'ASC')
        .getOne();

      if (matched) {
        targetProduct = await this.loadHydratedProductById(matched.id);
      }
    }

    if (!targetProduct) {
      if (params.productId) {
        throw new NotFoundException(`Product #${params.productId} not found.`);
      }
      return null;
    }

    const candidates = await this.loadHydratedCategoryCandidates(targetProduct);

    const evaluated = this.recommendationEngine.rankAlternatives(
      targetProduct,
      candidates,
      params.profile,
      { requireHigherScore: true },
    );

    const total = evaluated.alternatives.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const clampedPage = Math.min(page, totalPages);
    const offset = (clampedPage - 1) * limit;
    const pagedItems = evaluated.alternatives.slice(offset, offset + limit);

    return {
      targetProduct,
      sameCategoryOnly: evaluated.sameCategoryOnly,
      targetSubGroupLabel: evaluated.targetSubGroupLabel,
      items: pagedItems,
      total,
      page: clampedPage,
      limit,
      totalPages,
      hasNextPage: clampedPage < totalPages,
      hasPrevPage: clampedPage > 1,
      filteredOutConflictCount: evaluated.filteredOutConflictCount,
      filteredOutIncompatibleTypeCount: evaluated.filteredOutIncompatibleTypeCount,
      lowerOrEqualScoreSkippedCount: evaluated.lowerOrEqualScoreSkippedCount,
      searchQuery: params.q?.trim() || undefined,
    };
  }

  async loadHydratedProductById(id: number): Promise<FoodProduct | null> {
    const loader = async (): Promise<FoodProduct | null> => {
      const product = await this.productRepo.findOne({ where: { id } });
      if (!product) return null;
      const [ingredients, nutritionFacts] = await Promise.all([
        this.ingredientRepo.find({ where: { product: { id } } as any }),
        this.nutritionRepo.find({ where: { product: { id } } as any }),
      ]);
      product.ingredients = ingredients;
      product.nutritionFacts = nutritionFacts;
      return product;
    };
    if (this.cache) {
      return this.cache.getOrSet(`product:dossier:${id}`, RECOMMENDATION_CACHE_TTL_MS, loader);
    }
    return loader();
  }

  private async loadHydratedCategoryCandidates(
    targetProduct: Pick<FoodProduct, 'id' | 'category' | 'subCategory' | 'qualityScore'>,
  ): Promise<FoodProduct[]> {
    const targetScore = Number(targetProduct.qualityScore) || 0;
    const targetSubCategory = (targetProduct.subCategory || '').trim();

    if (this.cache) {
      const groupKey = `catalog:group:${(targetProduct.category || '').trim().toLowerCase()}:${targetSubCategory.toLowerCase() || '__none__'}`;
      const groupProducts = await this.cache.getOrSet(
        groupKey,
        RECOMMENDATION_CACHE_TTL_MS,
        async () => {
          const qb = this.productRepo
            .createQueryBuilder('p')
            .where('p.status = :status', { status: 'active' })
            .andWhere('p.category = :category', { category: targetProduct.category });

          if (targetSubCategory) {
            qb.andWhere('LOWER(p.subCategory) = LOWER(:subCategory)', {
              subCategory: targetSubCategory,
            });
          } else {
            qb.andWhere('(p.subCategory IS NULL OR TRIM(p.subCategory) = :emptySub)', {
              emptySub: '',
            });
          }

          const rawProducts = await qb.orderBy('p.qualityScore', 'DESC').getMany();
          return this.hydrateProductsRelations(rawProducts);
        },
      );

      return groupProducts.filter(
        (p) => p.id !== targetProduct.id && (Number(p.qualityScore) || 0) > targetScore,
      );
    }

    const qb = this.productRepo
      .createQueryBuilder('p')
      .where('p.status = :status', { status: 'active' })
      .andWhere('p.category = :category', { category: targetProduct.category })
      .andWhere('p.id != :excludeId', { excludeId: targetProduct.id })
      .andWhere('p.qualityScore > :minScore', { minScore: targetScore });

    if (targetSubCategory) {
      qb.andWhere('LOWER(p.subCategory) = LOWER(:subCategory)', {
        subCategory: targetSubCategory,
      });
    } else {
      qb.andWhere('(p.subCategory IS NULL OR TRIM(p.subCategory) = :emptySub)', {
        emptySub: '',
      });
    }

    const products = await qb.orderBy('p.qualityScore', 'DESC').getMany();
    return this.hydrateProductsRelations(products);
  }

  private async hydrateProductsRelations(products: FoodProduct[]): Promise<FoodProduct[]> {
    if (products.length === 0) return [];

    const ids = products.map((p) => p.id);
    const [ingredients, nutritionFacts] = await Promise.all([
      this.ingredientRepo
        .createQueryBuilder('ing')
        .select(['ing.id', 'ing.name', 'ing.isAllergen', 'ing.allergenType', 'ing.hazardLevel', 'ing.analysisStatus', 'ing.explanation', 'ing.product'])
        .where('ing.productId IN (:...ids)', { ids })
        .loadAllRelationIds({ relations: ['product'] })
        .getMany()
        .catch(() => this.ingredientRepo.find({ where: { product: { id: In(ids) } } as any, relations: ['product'] })),
      this.nutritionRepo
        .createQueryBuilder('nf')
        .select(['nf.id', 'nf.nutrient', 'nf.amountPer100g', 'nf.amountPerServing', 'nf.unit', 'nf.product'])
        .where('nf.productId IN (:...ids)', { ids })
        .loadAllRelationIds({ relations: ['product'] })
        .getMany()
        .catch(() => this.nutritionRepo.find({ where: { product: { id: In(ids) } } as any, relations: ['product'] })),
    ]);

    const ingByProd = new Map<number, Ingredient[]>();
    for (const ing of ingredients) {
      const pid = typeof ing.product === 'number' ? ing.product : ing.product?.id;
      if (!pid) continue;
      if (!ingByProd.has(pid)) ingByProd.set(pid, []);
      ingByProd.get(pid)!.push(ing);
    }

    const nutByProd = new Map<number, NutritionFact[]>();
    for (const nf of nutritionFacts) {
      const pid = typeof nf.product === 'number' ? nf.product : nf.product?.id;
      if (!pid) continue;
      if (!nutByProd.has(pid)) nutByProd.set(pid, []);
      nutByProd.get(pid)!.push(nf);
    }

    return products.map((p) => {
      p.ingredients = ingByProd.get(p.id) || [];
      p.nutritionFacts = nutByProd.get(p.id) || [];
      return p;
    });
  }
}
