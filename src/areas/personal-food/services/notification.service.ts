// Feature F20: Watchlist, Scan History, and Change Alerts Orchestrator
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Like, MoreThanOrEqual, Repository } from 'typeorm';
import { OnEvent } from '@nestjs/event-emitter';
import { AppCacheService } from '../../../common/cache/app-cache.service';
import { DOMAIN_EVENTS } from '../../../common/events/domain-events';
import {
  Notification,
  NotificationSeverity,
  WatchNotificationType,
} from '../models/notification.entity';
import { WatchlistItem } from '../models/watchlist-item.entity';
import { PreferenceProfile } from '../models/preference-profile.entity';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { FoodSafetyDocument } from '../../food-safety/models/food-safety-document.entity';
import { SearchNotificationsDto } from '../models/dto/watchlist-query.dto';
import { WatchAlertEngine } from './watch-alert.engine';
import {
  WeeklyDigestEngine,
  WeeklyDigestPayload,
} from './weekly-digest.engine';
import { OneSignalPushService } from './onesignal-push.service';

export interface ProductChangeNotificationEvent {
  productId: number;
  type: WatchNotificationType;
  severity: NotificationSeverity;
  title: string;
  message: string;
  linkUrl?: string;
  sourceRef?: string;
}

export interface PaginatedNotificationsResult {
  items: Notification[];
  total: number;
  unreadCount: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface WeeklyDigestRunResult {
  generated: boolean;
  reason: 'sent' | 'disabled' | 'empty_week' | 'already_sent';
  payload: WeeklyDigestPayload | null;
  notification: Notification | null;
}

@Injectable()
export class NotificationService {
  private _fallbackAlertEngine?: WatchAlertEngine;
  private _fallbackDigestEngine?: WeeklyDigestEngine;
  private readonly syncInFlight = new Map<number, Promise<number>>();

  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepo: Repository<Notification>,
    @InjectRepository(WatchlistItem)
    private readonly watchlistRepo: Repository<WatchlistItem>,
    @InjectRepository(PreferenceProfile)
    private readonly profileRepo: Repository<PreferenceProfile>,
    @InjectRepository(FoodProduct)
    private readonly productRepo: Repository<FoodProduct>,
    @InjectRepository(FoodSafetyDocument)
    private readonly documentRepo: Repository<FoodSafetyDocument>,
    @Optional() private readonly watchAlertEngine?: WatchAlertEngine,
    @Optional() private readonly weeklyDigestEngine?: WeeklyDigestEngine,
    @Optional() private readonly cache?: AppCacheService,
    @Optional() private readonly oneSignalPush?: OneSignalPushService,
  ) {}

  private get alertEngine(): WatchAlertEngine {
    if (!this.watchAlertEngine && !this._fallbackAlertEngine) {
      this._fallbackAlertEngine = new WatchAlertEngine();
    }
    return this.watchAlertEngine || this._fallbackAlertEngine!;
  }

  private get digestEngine(): WeeklyDigestEngine {
    if (!this.weeklyDigestEngine && !this._fallbackDigestEngine) {
      this._fallbackDigestEngine = new WeeklyDigestEngine();
    }
    return this.weeklyDigestEngine || this._fallbackDigestEngine!;
  }

  /**
   * DB-level paginated notifications inbox for a consumer + unread badge counter.
   */
  async getUserNotifications(
    userId: number,
    dto: SearchNotificationsDto = {},
  ): Promise<PaginatedNotificationsResult> {
    const page = Math.max(1, Number(dto.page) || 1);
    const limit = Math.max(1, Math.min(50, Number(dto.limit) || 12));
    const skip = (page - 1) * limit;

    const qb = this.notificationRepo
      .createQueryBuilder('notif')
      .where('notif.userId = :userId', { userId });

    if (dto.filter === 'unread') {
      qb.andWhere('notif.isRead = :isRead', { isRead: false });
    } else if (dto.filter === 'read') {
      qb.andWhere('notif.isRead = :isRead', { isRead: true });
    }

    if (dto.type && dto.type !== 'all') {
      qb.andWhere('notif.type = :type', { type: dto.type });
    }

    qb.orderBy('notif.createdAt', 'DESC').addOrderBy('notif.id', 'DESC').skip(skip).take(limit);

    const [[items, total], unreadCount] = await Promise.all([
      qb.getManyAndCount(),
      this.getUnreadCount(userId),
    ]);

    const totalPages = Math.ceil(total / limit) || 1;
    return {
      items,
      total,
      unreadCount,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    };
  }

  /**
   * Lightweight unread count for navbar & dashboard telemetry.
   */
  async getUnreadCount(userId: number): Promise<number> {
    return this.notificationRepo.count({
      where: { userId, isRead: false },
    });
  }

  /**
   * Mark a single notification as read (owner-only).
   */
  async markRead(userId: number, notificationId: number): Promise<Notification> {
    const notif = await this.notificationRepo.findOne({
      where: { id: notificationId },
    });
    if (!notif) {
      throw new NotFoundException(`Notification #${notificationId} was not found`);
    }
    if (notif.userId !== userId) {
      throw new ForbiddenException('You can only modify your own notifications');
    }

    if (!notif.isRead) {
      notif.isRead = true;
      return this.notificationRepo.save(notif);
    }
    return notif;
  }

  /**
   * Mark all unread notifications for the user as read.
   */
  async markAllRead(userId: number): Promise<void> {
    await this.notificationRepo.update(
      { userId, isRead: false },
      { isRead: true },
    );
  }

  /**
   * Deliver a change alert to all unmuted watchers of `event.productId`
   * who have opted in to `event.type`. Deduplicates on `sourceRef`.
   */
  async notifyWatchersOfProductChange(
    event: ProductChangeNotificationEvent,
  ): Promise<number> {
    const watchers = await this.watchlistRepo.find({
      where: { productId: event.productId, isMuted: false },
    });

    const eligibleWatchers = watchers.filter((w) =>
      this.alertEngine.shouldDeliverToWatcher(w, event.type),
    );

    if (eligibleWatchers.length === 0) {
      return 0;
    }

    let alreadyNotifiedUserIds = new Set<number>();
    if (event.sourceRef) {
      const existing = await this.notificationRepo.find({
        where: { sourceRef: event.sourceRef },
        select: ['userId'],
      });
      alreadyNotifiedUserIds = new Set(existing.map((e) => e.userId));
    }

    const toCreate = eligibleWatchers
      .filter((w) => !alreadyNotifiedUserIds.has(w.userId))
      .map((w) =>
        this.notificationRepo.create({
          userId: w.userId,
          productId: event.productId,
          type: event.type,
          severity: event.severity,
          title: event.title,
          message: event.message,
          linkUrl: event.linkUrl || `/catalog/product/${event.productId}`,
          isRead: false,
          sourceRef: event.sourceRef || null,
        }),
      );

    if (toCreate.length === 0) {
      return 0;
    }

    await this.notificationRepo.save(toCreate);
    if (this.oneSignalPush) {
      await this.oneSignalPush.sendToUsers(
        toCreate.map((n) => n.userId),
        {
          title: event.title,
          message: event.message,
          type: event.type,
          severity: event.severity,
          productId: event.productId,
          linkUrl: event.linkUrl || `/catalog/product/${event.productId}`,
          sourceRef: event.sourceRef || null,
        },
      );
    }
    return toCreate.length;
  }

  /**
   * Evaluate F06 approved safety documents for watched products' manufacturers
   * and persist deduplicated `cert_expiry` notifications when expiring within 30 days or expired.
   */
  async syncExpiryAlertsForUser(
    userId: number,
    referenceDate: Date = new Date(),
  ): Promise<number> {
    if (this.cache) {
      const recentlySynced = await this.cache.get<boolean>(
        `notif:expiry-synced:${userId}`,
      );
      if (recentlySynced) {
        return 0;
      }
    }

    const existingSync = this.syncInFlight.get(userId);
    if (existingSync) {
      return existingSync;
    }

    const work = this.executeExpirySyncForUser(userId, referenceDate)
      .then(async (count) => {
        if (this.cache) {
          await this.cache.set(`notif:expiry-synced:${userId}`, true, 5 * 60_000);
        }
        return count;
      })
      .finally(() => {
        this.syncInFlight.delete(userId);
      });
    this.syncInFlight.set(userId, work);
    return work;
  }

  @OnEvent(DOMAIN_EVENTS.DOCUMENT_CHANGED)
  async clearExpirySyncCooldown(): Promise<void> {
    if (this.cache) {
      await this.cache.delByPrefix('notif:expiry-synced:');
    }
  }

  private async executeExpirySyncForUser(
    userId: number,
    referenceDate: Date = new Date(),
  ): Promise<number> {
    const watchers = await this.watchlistRepo.find({
      where: { userId, isMuted: false, notifyCertExpiry: true },
    });
    if (watchers.length === 0) return 0;

    const productIds = watchers.map((w) => w.productId);
    const products = await this.productRepo.find({
      where: { id: In(productIds) },
      select: ['id', 'name', 'manufacturerId'],
    });
    if (products.length === 0) return 0;

    const manufacturerIds = Array.from(
      new Set(products.map((p) => p.manufacturerId).filter((id) => Number.isFinite(id))),
    );
    if (manufacturerIds.length === 0) return 0;

    const docs = await this.documentRepo.find({
      where: { manufacturerId: In(manufacturerIds), status: 'approved' },
      select: [
        'id',
        'manufacturerId',
        'documentType',
        'certificateNumber',
        'issuer',
        'expiryDate',
        'status',
      ],
    });
    if (docs.length === 0) return 0;

    const signals = this.alertEngine.evaluateDocumentExpiries(docs, referenceDate, 30);
    if (signals.length === 0) return 0;

    // Group signals by manufacturer so each watched product receives at most one consolidated alert
    const signalsByMfg = new Map<number, typeof signals>();
    for (const sig of signals) {
      const list = signalsByMfg.get(sig.manufacturerId) || [];
      list.push(sig);
      signalsByMfg.set(sig.manufacturerId, list);
    }

    const candidateRefs: string[] = [];
    const candidatePayloads: Array<{
      productId: number;
      title: string;
      sourceRef: string;
      severity: NotificationSeverity;
      message: string;
    }> = [];

    for (const prod of products) {
      const mfgSignals = signalsByMfg.get(prod.manufacturerId) || [];
      const summary = this.alertEngine.summarizeProductExpirySignals(
        userId,
        prod.id,
        prod.name,
        mfgSignals,
      );
      if (!summary) continue;

      candidateRefs.push(summary.sourceRef);
      candidatePayloads.push({
        productId: prod.id,
        title: summary.title,
        sourceRef: summary.sourceRef,
        severity: summary.severity,
        message: summary.message,
      });
    }

    if (candidateRefs.length === 0) return 0;

    // Clean up legacy ungrouped per-document expiry alerts for this user
    if (typeof this.notificationRepo.delete === 'function') {
      await this.notificationRepo.delete({
        userId,
        sourceRef: Like('doc_expiry:%'),
      });
    }

    const existing = await this.notificationRepo.find({
      where: { sourceRef: In(candidateRefs) },
      select: ['sourceRef'],
    });
    const existingSet = new Set(existing.map((e) => e.sourceRef).filter(Boolean));

    const toSave = candidatePayloads
      .filter((c) => !existingSet.has(c.sourceRef))
      .map((c) =>
        this.notificationRepo.create({
          userId,
          productId: c.productId,
          type: 'cert_expiry',
          severity: c.severity,
          title: c.title,
          message: c.message,
          linkUrl: `/catalog/product/${c.productId}`,
          isRead: false,
          sourceRef: c.sourceRef,
          createdAt: new Date(),
        }),
      );

    if (toSave.length === 0) return 0;

    await this.notificationRepo.save(toSave);
    if (this.oneSignalPush) {
      if (toSave.length === 1) {
        const single = toSave[0];
        await this.oneSignalPush.sendToUsers([userId], {
          title: single.title,
          message: single.message,
          type: 'cert_expiry',
          severity: single.severity,
          productId: single.productId,
          linkUrl: single.linkUrl,
          sourceRef: single.sourceRef,
        });
      } else {
        const hasCritical = toSave.some((n) => n.severity === 'critical');
        await this.oneSignalPush.sendToUsers([userId], {
          title: `${toSave.length} watched foods have certificate expiry alerts`,
          message: `Manufacturer safety certificates for ${toSave.length} watched foods require attention.`,
          type: 'cert_expiry',
          severity: hasCritical ? 'critical' : 'warning',
          linkUrl: '/personal/notifications?type=cert_expiry',
          sourceRef: `cert_expiry_batch_${userId}_${toSave.length}`,
        });
      }
    }
    return toSave.length;
  }

  private async recordLastDigestSent(
    profile: PreferenceProfile,
    userId: number,
    referenceDate: Date,
  ): Promise<void> {
    profile.lastDigestSentAt = referenceDate;
    await this.profileRepo.save(profile);
    if (this.cache && typeof this.cache.del === 'function') {
      await this.cache.del(`preference:profile:${userId}`);
    }
  }

  /**
   * Generate an optional weekly watchlist digest for `userId`.
   * Enforces F20 invariant: disabled profiles or empty weeks (0 events) generate/send nothing.
   */
  async generateWeeklyDigestForUser(
    userId: number,
    referenceDate: Date = new Date(),
  ): Promise<WeeklyDigestRunResult> {
    const profile = await this.profileRepo.findOne({ where: { userId } });
    if (!profile || !profile.weeklyDigestEnabled) {
      return {
        generated: false,
        reason: 'disabled',
        payload: null,
        notification: null,
      };
    }

    const sevenDaysAgo = new Date(referenceDate.getTime() - 7 * 24 * 60 * 60 * 1000);
    const recentEvents = await this.notificationRepo.find({
      where: {
        userId,
        createdAt: MoreThanOrEqual(sevenDaysAgo),
      },
      order: { createdAt: 'DESC' },
    });

    const payload = this.digestEngine.buildWeeklyDigest(
      userId,
      profile.weeklyDigestEnabled,
      recentEvents,
      referenceDate,
    );

    if (!payload) {
      return {
        generated: false,
        reason: 'empty_week',
        payload: null,
        notification: null,
      };
    }

    const highlightsSummary =
      payload.highlights.length > 0
        ? ` Highlights: ${payload.highlights.join('; ')}.`
        : '';
    const fullMessage = `${payload.summaryText}${highlightsSummary}`;

    const existingDigest = await this.notificationRepo.findOne({
      where: { userId, sourceRef: payload.sourceRef },
    });
    if (existingDigest) {
      const unchanged =
        existingDigest.title === payload.headline &&
        existingDigest.message === fullMessage &&
        existingDigest.severity === payload.highestSeverity;
      if (unchanged) {
        return {
          generated: false,
          reason: 'already_sent',
          payload,
          notification: existingDigest,
        };
      }

      existingDigest.title = payload.headline;
      existingDigest.message = fullMessage;
      existingDigest.severity = payload.highestSeverity;
      existingDigest.isRead = false;
      existingDigest.createdAt = referenceDate;
      const updated = await this.notificationRepo.save(existingDigest);

      await this.recordLastDigestSent(profile, userId, referenceDate);

      return {
        generated: true,
        reason: 'sent',
        payload,
        notification: updated,
      };
    }

    const notification = await this.notificationRepo.save(
      this.notificationRepo.create({
        userId,
        productId: null,
        type: 'weekly_digest',
        severity: payload.highestSeverity,
        title: payload.headline,
        message: fullMessage,
        linkUrl: '/personal/notifications',
        isRead: false,
        sourceRef: payload.sourceRef,
      }),
    );

    await this.recordLastDigestSent(profile, userId, referenceDate);

    if (this.oneSignalPush) {
      await this.oneSignalPush.sendToUsers([userId], {
        title: payload.headline,
        message: `${payload.summaryText}${highlightsSummary}`,
        type: 'weekly_digest',
        severity: payload.highestSeverity,
        linkUrl: '/personal/notifications',
        sourceRef: payload.sourceRef,
      });
    }

    return {
      generated: true,
      reason: 'sent',
      payload,
      notification,
    };
  }
}
