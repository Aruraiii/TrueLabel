import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FoodProduct } from '../models/food-product.entity';
import { FoodProductVersion } from '../models/food-product-version.entity';
import { FoodScoreSnapshot } from '../models/food-score-snapshot.entity';
import {
  FormulationDiffEngine,
  FormulationDiffReport,
  VersionIngredientSnapshot,
  VersionNutritionSnapshot,
  VersionSnapshotInput,
} from './formulation-diff.engine';

export interface ProductVersionViewItem extends VersionSnapshotInput {
  id: number;
  productId: number;
  scoreSnapshotId: number | null;
  changedById: number | null;
  changedByName: string | null;
  createdAt: Date;
  ingredientCount: number;
  allergenCount: number;
  flaggedAdditiveCount: number;
}

export interface PaginatedVersionsResult {
  items: ProductVersionViewItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

@Injectable()
export class ProductVersionService {
  private readonly diffEngine = new FormulationDiffEngine();

  constructor(
    @InjectRepository(FoodProductVersion)
    private readonly versionRepo: Repository<FoodProductVersion>,
    @InjectRepository(FoodProduct)
    private readonly productRepo: Repository<FoodProduct>,
    @InjectRepository(FoodScoreSnapshot)
    private readonly snapshotRepo: Repository<FoodScoreSnapshot>,
  ) {}

  /**
   * Feature F21: Record an immutable formulation & label snapshot for a product.
   */
  async recordVersion(
    product: FoodProduct,
    options?: {
      changedById?: number | null;
      changedByName?: string | null;
      changeSummary?: string | null;
      scoreSnapshotId?: number | null;
    },
  ): Promise<FoodProductVersion> {
    const latest = await this.versionRepo.findOne({
      where: { productId: product.id },
      order: { versionNumber: 'DESC' },
      select: ['id', 'versionNumber'],
    });

    const nextVersionNumber = latest ? latest.versionNumber + 1 : 1;

    const ingredientsPayload: VersionIngredientSnapshot[] = (product.ingredients || []).map(
      (i) => ({
        name: i.name,
        isAllergen: Boolean(i.isAllergen),
        allergenType: i.allergenType || null,
        additiveCode: i.additiveCode || null,
        hazardLevel: i.hazardLevel || 'safe',
        analysisStatus: i.analysisStatus || null,
      }),
    );

    const nutritionPayload: VersionNutritionSnapshot[] = (product.nutritionFacts || []).map(
      (n) => ({
        nutrient: n.nutrient,
        amountPer100g: Number(n.amountPer100g),
        unit: n.unit || 'g',
      }),
    );

    const version = this.versionRepo.create({
      productId: product.id,
      versionNumber: nextVersionNumber,
      changeSummary:
        options?.changeSummary?.trim() ||
        (nextVersionNumber === 1
          ? 'Initial formulation & nutrition label'
          : 'Updated formulation or nutrition label'),
      ingredientsJson: JSON.stringify(ingredientsPayload),
      nutritionFactsJson: JSON.stringify(nutritionPayload),
      dietaryTagsJson: JSON.stringify(product.dietaryTags || []),
      servingSize: Number(product.servingSize) || 100,
      servingUnit: product.servingUnit || 'g',
      qualityScore:
        product.qualityScore !== undefined && product.qualityScore !== null
          ? Number(product.qualityScore)
          : null,
      scoreSnapshotId: options?.scoreSnapshotId ?? null,
      changedById: options?.changedById ?? null,
      changedByName: options?.changedByName ?? null,
    });

    return this.versionRepo.save(version);
  }

  /**
   * Link a newly computed F04 score snapshot to its F21 formulation version
   * without overwriting prior version or score snapshots.
   */
  async updateVersionScore(
    versionId: number,
    qualityScore: number,
    scoreSnapshotId?: number | null,
  ): Promise<void> {
    const patch: Partial<FoodProductVersion> = { qualityScore };
    if (scoreSnapshotId !== undefined && scoreSnapshotId !== null) {
      patch.scoreSnapshotId = scoreSnapshotId;
    }
    await this.versionRepo.update(versionId, patch);
  }

  /**
   * Ensure a pre-existing seeded product has a v1 baseline before recording a v2 edit.
   */
  async ensureBaselineVersion(product: FoodProduct): Promise<FoodProductVersion> {
    const existing = await this.versionRepo.findOne({
      where: { productId: product.id },
      order: { versionNumber: 'DESC' },
    });
    if (existing) return existing;

    return this.recordVersion(product, {
      changeSummary: 'Baseline catalog formulation',
    });
  }

  /**
   * DB-paginated list of formulation versions for a product (newest first).
   */
  async getVersionHistory(
    productId: number,
    page = 1,
    limit = 10,
  ): Promise<PaginatedVersionsResult> {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.max(1, Math.min(50, Number(limit) || 10));
    const skip = (safePage - 1) * safeLimit;

    const [rows, total] = await this.versionRepo.findAndCount({
      where: { productId },
      order: { versionNumber: 'DESC' },
      skip,
      take: safeLimit,
    });

    const totalPages = Math.max(1, Math.ceil(total / safeLimit));

    return {
      items: rows.map((row) => this.toViewItem(row)),
      total,
      page: safePage,
      limit: safeLimit,
      totalPages,
      hasNextPage: safePage < totalPages,
      hasPrevPage: safePage > 1,
    };
  }

  /**
   * Count total recorded versions for a product (lightweight scalar query).
   */
  async countVersions(productId: number): Promise<number> {
    return this.versionRepo.count({ where: { productId } });
  }

  /**
   * Compare two versions of a product (defaults to previous vs latest).
   * Returns null if fewer than 2 versions exist.
   */
  async compareVersions(
    productId: number,
    fromVersionNumber?: number,
    toVersionNumber?: number,
  ): Promise<{
    diff: FormulationDiffReport;
    fromItem: ProductVersionViewItem;
    toItem: ProductVersionViewItem;
  } | null> {
    const allVersions = await this.versionRepo.find({
      where: { productId },
      order: { versionNumber: 'ASC' },
      select: ['id', 'versionNumber'],
    });

    if (allVersions.length < 2) {
      return null;
    }

    const latestNum = allVersions[allVersions.length - 1].versionNumber;
    const prevNum = allVersions[allVersions.length - 2].versionNumber;

    const targetTo = toVersionNumber && allVersions.some((v) => v.versionNumber === toVersionNumber)
      ? toVersionNumber
      : latestNum;
    const targetFrom =
      fromVersionNumber && allVersions.some((v) => v.versionNumber === fromVersionNumber)
        ? fromVersionNumber
        : targetTo === latestNum
          ? prevNum
          : allVersions[0].versionNumber;

    const [fromRow, toRow] = await Promise.all([
      this.versionRepo.findOne({ where: { productId, versionNumber: targetFrom } }),
      this.versionRepo.findOne({ where: { productId, versionNumber: targetTo } }),
    ]);

    if (!fromRow || !toRow) {
      throw new NotFoundException('Requested product version could not be found');
    }

    const fromItem = this.toViewItem(fromRow);
    const toItem = this.toViewItem(toRow);
    const diff = this.diffEngine.diffVersions(fromItem, toItem);

    return { diff, fromItem, toItem };
  }

  /**
   * Fetch all version numbers for selector dropdowns (lightweight scalar query).
   */
  async getVersionNumbers(productId: number): Promise<number[]> {
    const rows = await this.versionRepo.find({
      where: { productId },
      order: { versionNumber: 'DESC' },
      select: ['versionNumber'],
    });
    return rows.map((r) => r.versionNumber);
  }

  /**
   * Fetch score snapshots linked to versions for audit comparison.
   */
  async getProductScoreSnapshots(productId: number, limit = 10): Promise<FoodScoreSnapshot[]> {
    return this.snapshotRepo.find({
      where: { productId },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: limit,
    });
  }

  private toViewItem(row: FoodProductVersion): ProductVersionViewItem {
    const ingredients = this.safeJsonParse<VersionIngredientSnapshot[]>(row.ingredientsJson, []);
    const nutritionFacts = this.safeJsonParse<VersionNutritionSnapshot[]>(row.nutritionFactsJson, []);
    const dietaryTags = this.safeJsonParse<string[]>(row.dietaryTagsJson, []);

    const allergenCount = ingredients.filter(
      (i) => Boolean(i.isAllergen || i.allergenType),
    ).length;
    const flaggedAdditiveCount = ingredients.filter((i) => {
      const h = String(i.hazardLevel || 'safe').toLowerCase();
      return h === 'warning' || h === 'hazardous' || h === 'caution';
    }).length;

    return {
      id: row.id,
      productId: row.productId,
      versionNumber: row.versionNumber,
      changeSummary: row.changeSummary,
      ingredients,
      nutritionFacts,
      dietaryTags,
      servingSize: Number(row.servingSize) || 100,
      servingUnit: row.servingUnit || 'g',
      qualityScore: row.qualityScore !== null ? Number(row.qualityScore) : null,
      scoreSnapshotId: row.scoreSnapshotId ?? null,
      changedById: row.changedById ?? null,
      changedByName: row.changedByName ?? null,
      createdAt: row.createdAt,
      ingredientCount: ingredients.length,
      allergenCount,
      flaggedAdditiveCount,
    };
  }

  private safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
    if (!raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
}
