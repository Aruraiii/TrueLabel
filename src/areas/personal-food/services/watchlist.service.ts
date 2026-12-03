// Feature F20: Watchlist, Scan History, and Change Alerts Orchestrator
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppCacheService } from '../../../common/cache/app-cache.service';
import { WatchlistItem } from '../models/watchlist-item.entity';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import {
  SearchWatchlistDto,
  UpdateWatchPrefsDto,
} from '../models/dto/watchlist-query.dto';

export interface WatchlistProductSummary {
  id: number;
  name: string;
  brand: string;
  category: string;
  barcode: string;
  qualityScore: number;
  status: string;
  manufacturerId: number;
}

export interface WatchlistRowView {
  id: number;
  userId: number;
  productId: number;
  isMuted: boolean;
  notifyScoreChange: boolean;
  notifyLabelChange: boolean;
  notifyRecall: boolean;
  notifyCertExpiry: boolean;
  createdAt: Date;
  updatedAt: Date;
  product: WatchlistProductSummary;
}

export interface PaginatedWatchlistResult {
  items: WatchlistRowView[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

@Injectable()
export class WatchlistService {
  constructor(
    @InjectRepository(WatchlistItem)
    private readonly watchlistRepo: Repository<WatchlistItem>,
    @InjectRepository(FoodProduct)
    private readonly productRepo: Repository<FoodProduct>,
    @Optional() private readonly cache?: AppCacheService,
  ) {}

  /**
   * DB-level paginated watchlist for a consumer with selective FoodProduct projection.
   */
  async getUserWatchlist(
    userId: number,
    dto: SearchWatchlistDto = {},
  ): Promise<PaginatedWatchlistResult> {
    const page = Math.max(1, Number(dto.page) || 1);
    const limit = Math.max(1, Math.min(50, Number(dto.limit) || 10));
    const skip = (page - 1) * limit;

    const qb = this.watchlistRepo
      .createQueryBuilder('watch')
      .innerJoin(FoodProduct, 'product', 'product.id = watch.productId')
      .where('watch.userId = :userId', { userId });

    if (dto.muted === 'muted') {
      qb.andWhere('watch.isMuted = :isMuted', { isMuted: true });
    } else if (dto.muted === 'active') {
      qb.andWhere('watch.isMuted = :isMuted', { isMuted: false });
    }

    if (dto.q && dto.q.trim()) {
      const q = `%${dto.q.trim().toLowerCase()}%`;
      qb.andWhere(
        '(LOWER(product.name) LIKE :q OR LOWER(product.brand) LIKE :q OR product.barcode LIKE :barcodeQ)',
        { q, barcodeQ: `%${dto.q.trim()}%` },
      );
    }

    const total = await qb.getCount();

    const rows = await qb
      .select([
        'watch.id AS watch_id',
        'watch.userId AS watch_user_id',
        'watch.productId AS watch_product_id',
        'watch.isMuted AS watch_is_muted',
        'watch.notifyScoreChange AS watch_notify_score_change',
        'watch.notifyLabelChange AS watch_notify_label_change',
        'watch.notifyRecall AS watch_notify_recall',
        'watch.notifyCertExpiry AS watch_notify_cert_expiry',
        'watch.createdAt AS watch_created_at',
        'watch.updatedAt AS watch_updated_at',
        'product.id AS product_id',
        'product.name AS product_name',
        'product.brand AS product_brand',
        'product.category AS product_category',
        'product.barcode AS product_barcode',
        'product.qualityScore AS product_quality_score',
        'product.status AS product_status',
        'product.manufacturerId AS product_manufacturer_id',
      ])
      .orderBy('watch.createdAt', 'DESC')
      .offset(skip)
      .limit(limit)
      .getRawMany();

    const toBool = (val: any): boolean =>
      val === true || val === 1 || val === '1' || val === 'true';

    const toNum = (val: any, fallback = 0): number => {
      const n = Number(val);
      return Number.isFinite(n) ? n : fallback;
    };

    const items: WatchlistRowView[] = rows.map((r) => ({
      id: toNum(r.watch_id),
      userId: toNum(r.watch_user_id ?? r.watch_userId),
      productId: toNum(r.watch_product_id ?? r.watch_productId),
      isMuted: toBool(r.watch_is_muted ?? r.watch_isMuted),
      notifyScoreChange: toBool(
        r.watch_notify_score_change ?? r.watch_notifyScoreChange,
      ),
      notifyLabelChange: toBool(
        r.watch_notify_label_change ?? r.watch_notifyLabelChange,
      ),
      notifyRecall: toBool(r.watch_notify_recall ?? r.watch_notifyRecall),
      notifyCertExpiry: toBool(
        r.watch_notify_cert_expiry ?? r.watch_notifyCertExpiry,
      ),
      createdAt: r.watch_created_at ?? r.watch_createdAt,
      updatedAt: r.watch_updated_at ?? r.watch_updatedAt,
      product: {
        id: toNum(r.product_id),
        name: r.product_name,
        brand: r.product_brand,
        category: r.product_category,
        barcode: r.product_barcode,
        qualityScore: toNum(r.product_quality_score ?? r.product_qualityScore),
        status: r.product_status,
        manufacturerId: toNum(
          r.product_manufacturer_id ?? r.product_manufacturerId,
        ),
      },
    }));

    const totalPages = Math.ceil(total / limit) || 1;
    return {
      items,
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    };
  }

  /**
   * Toggle whether a consumer is watching a given food product.
   */
  async toggleWatch(
    userId: number,
    productId: number,
  ): Promise<{ watching: boolean; itemId: number | null; productName: string }> {
    const product = await this.productRepo.findOne({
      where: { id: productId },
      select: ['id', 'name'],
    });
    if (!product) {
      throw new NotFoundException(`Food product #${productId} was not found`);
    }

    const existing = await this.watchlistRepo.findOne({
      where: { userId, productId },
    });

    if (existing) {
      await this.watchlistRepo.delete(existing.id);
      return { watching: false, itemId: null, productName: product.name };
    }

    const created = this.watchlistRepo.create({
      userId,
      productId,
      isMuted: false,
      notifyScoreChange: true,
      notifyLabelChange: true,
      notifyRecall: true,
      notifyCertExpiry: true,
    });
    const saved = await this.watchlistRepo.save(created);
    if (this.cache) {
      await this.cache.del(`notif:expiry-synced:${userId}`);
    }
    return { watching: true, itemId: saved.id, productName: product.name };
  }

  /**
   * Toggle mute status on a consumer's watchlist entry (owner-only).
   */
  async toggleMute(userId: number, itemId: number): Promise<WatchlistItem> {
    const item = await this.watchlistRepo.findOne({ where: { id: itemId } });
    if (!item) {
      throw new NotFoundException(`Watchlist item #${itemId} was not found`);
    }
    if (item.userId !== userId) {
      throw new ForbiddenException('You can only modify your own watchlist items');
    }

    item.isMuted = !item.isMuted;
    return this.watchlistRepo.save(item);
  }

  /**
   * Update per-event notification toggles on a watchlist entry (owner-only).
   */
  async updatePreferences(
    userId: number,
    itemId: number,
    dto: UpdateWatchPrefsDto,
  ): Promise<WatchlistItem> {
    const item = await this.watchlistRepo.findOne({ where: { id: itemId } });
    if (!item) {
      throw new NotFoundException(`Watchlist item #${itemId} was not found`);
    }
    if (item.userId !== userId) {
      throw new ForbiddenException('You can only modify your own watchlist items');
    }

    if (dto.notifyScoreChange !== undefined) {
      item.notifyScoreChange = Boolean(dto.notifyScoreChange);
    }
    if (dto.notifyLabelChange !== undefined) {
      item.notifyLabelChange = Boolean(dto.notifyLabelChange);
    }
    if (dto.notifyRecall !== undefined) {
      item.notifyRecall = Boolean(dto.notifyRecall);
    }
    if (dto.notifyCertExpiry !== undefined) {
      item.notifyCertExpiry = Boolean(dto.notifyCertExpiry);
    }

    return this.watchlistRepo.save(item);
  }

  /**
   * Remove a watchlist entry (owner-only).
   */
  async removeItem(userId: number, itemId: number): Promise<void> {
    const item = await this.watchlistRepo.findOne({ where: { id: itemId } });
    if (!item) {
      throw new NotFoundException(`Watchlist item #${itemId} was not found`);
    }
    if (item.userId !== userId) {
      throw new ForbiddenException('You can only remove your own watchlist items');
    }

    await this.watchlistRepo.delete(itemId);
  }

  /**
   * Lightweight lookup used on product detail pages to show watch/mute state.
   */
  async getWatchStateForProduct(
    userId: number,
    productId: number,
  ): Promise<{ isWatching: boolean; itemId: number | null; isMuted: boolean }> {
    const existing = await this.watchlistRepo.findOne({
      where: { userId, productId },
      select: ['id', 'isMuted'],
    });
    if (!existing) {
      return { isWatching: false, itemId: null, isMuted: false };
    }
    return {
      isWatching: true,
      itemId: existing.id,
      isMuted: Boolean(existing.isMuted),
    };
  }

  /**
   * Lightweight count for Consumer Dashboard telemetry.
   */
  async countUserWatchlist(userId: number): Promise<number> {
    return this.watchlistRepo.count({ where: { userId } });
  }
}
