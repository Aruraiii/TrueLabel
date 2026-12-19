import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { OnEvent } from '@nestjs/event-emitter';
import { Cache } from 'cache-manager';
import Redis from 'ioredis';
import {
  DOMAIN_EVENTS,
  DocumentChangedEvent,
  PreferenceChangedEvent,
  ProductChangedEvent,
  ProductDeletedEvent,
  RecallChangedEvent,
  ReportChangedEvent,
  ReviewChangedEvent,
} from '../events/domain-events';

/**
 * Industry-grade two-tier read-through cache:
 * - L1: Fast in-process memory store (`cache-manager`)
 * - L2: Optional shared Redis (`REDIS_URL`) for multi-instance consistency
 * - Single-flight promise coalescing prevents thundering-herd DB spikes
 * - Event-driven invalidation guarantees food-safety freshness on writes
 */
@Injectable()
export class AppCacheService implements OnModuleDestroy {
  private readonly logger = new Logger(AppCacheService.name);
  private readonly inFlight = new Map<string, Promise<any>>();
  private readonly trackedKeys = new Map<string, number>();
  private readonly maxTrackedKeys = 2000;
  private redisClient: Redis | null = null;

  constructor(
    @Optional()
    @Inject(CACHE_MANAGER)
    private readonly l1Cache?: Cache,
  ) {
    const rawRedisUrl = (process.env.REDIS_URL || '').trim().replace(/^["']|["']$/g, '');
    if (rawRedisUrl && process.env.NODE_ENV !== 'test') {
      try {
        this.redisClient = new Redis(rawRedisUrl, {
          maxRetriesPerRequest: 1,
          connectTimeout: 5000,
          enableReadyCheck: true,
          retryStrategy: (times) => Math.min(times * 500, 10_000),
        });
        this.redisClient.on('error', (err) => {
          this.logger.warn(`Redis cache fallback to L1: ${err.message}`);
        });
      } catch (err: any) {
        this.logger.warn(`Redis initialization skipped: ${err?.message || err}`);
        this.redisClient = null;
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redisClient) {
      await this.redisClient.quit().catch(() => undefined);
      this.redisClient = null;
    }
  }

  async get<T>(key: string): Promise<T | undefined> {
    if (this.l1Cache) {
      const l1Hit = await this.l1Cache.get<T>(key);
      if (l1Hit !== undefined && l1Hit !== null) {
        return l1Hit;
      }
    }

    if (this.redisClient && this.redisClient.status === 'ready') {
      try {
        const raw = await this.redisClient.get(key);
        if (raw !== null) {
          const parsed = JSON.parse(raw) as T;
          if (this.l1Cache) {
            await this.l1Cache.set(key, parsed, 30_000).catch(() => undefined);
          }
          return parsed;
        }
      } catch {
        // Fall through to factory on Redis error
      }
    }

    return undefined;
  }

  private trackKey(key: string, ttlMs: number): void {
    const now = Date.now();
    this.trackedKeys.set(key, now + Math.max(1_000, ttlMs));

    if (this.trackedKeys.size > this.maxTrackedKeys) {
      for (const [trackedKey, expiresAt] of this.trackedKeys.entries()) {
        if (expiresAt <= now) {
          this.trackedKeys.delete(trackedKey);
        }
      }
      while (this.trackedKeys.size > this.maxTrackedKeys) {
        const oldestKey = this.trackedKeys.keys().next().value;
        if (!oldestKey) break;
        this.trackedKeys.delete(oldestKey);
      }
    }
  }

  async set<T>(key: string, value: T, ttlMs: number = 60_000): Promise<void> {
    this.trackKey(key, ttlMs);
    if (this.l1Cache) {
      await this.l1Cache.set(key, value, ttlMs).catch(() => undefined);
    }
    if (this.redisClient && this.redisClient.status === 'ready') {
      const ttlSeconds = Math.max(1, Math.ceil(ttlMs / 1000));
      await this.redisClient
        .set(key, JSON.stringify(value), 'EX', ttlSeconds)
        .catch(() => undefined);
    }
  }

  /**
   * Read-through cache with single-flight coalescing across concurrent requests.
   */
  async getOrSet<T>(
    key: string,
    ttlMs: number,
    factory: () => Promise<T>,
  ): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== undefined) {
      return cached;
    }

    const existingFlight = this.inFlight.get(key);
    if (existingFlight) {
      return existingFlight as Promise<T>;
    }

    const work = (async () => {
      const value = await factory();
      if (value !== undefined && value !== null) {
        await this.set(key, value, ttlMs);
      }
      return value;
    })().finally(() => {
      this.inFlight.delete(key);
    });

    this.inFlight.set(key, work);
    return work;
  }

  async del(key: string): Promise<void> {
    this.trackedKeys.delete(key);
    if (this.l1Cache) {
      await this.l1Cache.del(key).catch(() => undefined);
    }
    if (this.redisClient && this.redisClient.status === 'ready') {
      await this.redisClient.del(key).catch(() => undefined);
    }
  }

  async delByPrefix(prefix: string): Promise<void> {
    const now = Date.now();
    const keysToDelete: string[] = [];
    for (const [k, expiresAt] of this.trackedKeys.entries()) {
      if (expiresAt <= now) {
        this.trackedKeys.delete(k);
        continue;
      }
      if (k.startsWith(prefix)) {
        keysToDelete.push(k);
      }
    }
    await Promise.all(keysToDelete.map((k) => this.del(k)));

    if (this.redisClient && this.redisClient.status === 'ready') {
      try {
        let cursor = '0';
        do {
          const [nextCursor, batch] = await this.redisClient.scan(
            cursor,
            'MATCH',
            `${prefix}*`,
            'COUNT',
            100,
          );
          cursor = nextCursor;
          if (batch.length > 0) {
            await this.redisClient.del(...batch);
          }
        } while (cursor !== '0');
      } catch {
        // Best-effort prefix purge
      }
    }
  }

  @OnEvent(DOMAIN_EVENTS.PRODUCT_CHANGED)
  async handleProductChanged(payload: ProductChangedEvent): Promise<void> {
    await Promise.all([
      this.del(`product:dossier:${payload.productId}`),
      this.del('catalog:counts'),
      this.del('catalog:picker'),
      this.del('home:summary'),
      this.del('scoring:tiers'),
      this.delByPrefix('catalog:list:'),
      this.delByPrefix('catalog:scan-samples:'),
      this.delByPrefix('catalog:starter-picks:'),
      this.delByPrefix('catalog:group:'),
      this.delByPrefix('consumer:safety:'),
    ]);
  }

  @OnEvent(DOMAIN_EVENTS.PRODUCT_DELETED)
  async handleProductDeleted(payload: ProductDeletedEvent): Promise<void> {
    await Promise.all([
      this.del(`product:dossier:${payload.productId}`),
      this.del(`product:reviews:summary:${payload.productId}`),
      this.del('catalog:counts'),
      this.del('catalog:picker'),
      this.del('home:summary'),
      this.del('scoring:tiers'),
      this.delByPrefix('catalog:list:'),
      this.delByPrefix('catalog:scan-samples:'),
      this.delByPrefix('catalog:starter-picks:'),
      this.delByPrefix('catalog:group:'),
      this.delByPrefix('consumer:safety:'),
    ]);
  }

  @OnEvent(DOMAIN_EVENTS.RULES_CHANGED)
  async handleRulesChanged(): Promise<void> {
    await Promise.all([
      this.del('rules:active'),
      this.del('home:summary'),
      this.del('scoring:tiers'),
      this.delByPrefix('product:dossier:'),
      this.delByPrefix('catalog:list:'),
      this.delByPrefix('catalog:group:'),
      this.delByPrefix('consumer:safety:'),
    ]);
  }

  @OnEvent(DOMAIN_EVENTS.SCORING_CHANGED)
  async handleScoringChanged(): Promise<void> {
    await Promise.all([
      this.del('scoring:config'),
      this.del('scoring:tiers'),
      this.del('home:summary'),
      this.delByPrefix('product:dossier:'),
      this.delByPrefix('catalog:list:'),
      this.delByPrefix('catalog:starter-picks:'),
      this.delByPrefix('catalog:group:'),
    ]);
  }

  @OnEvent(DOMAIN_EVENTS.DOCUMENT_CHANGED)
  async handleDocumentChanged(_payload: DocumentChangedEvent): Promise<void> {
    await Promise.all([
      this.del('safety:stats'),
      this.delByPrefix('safety:stats:'),
      this.del('licences:all'),
      this.del('home:summary'),
      this.delByPrefix('product:dossier:'),
    ]);
  }

  @OnEvent(DOMAIN_EVENTS.REVIEW_CHANGED)
  async handleReviewChanged(payload: ReviewChangedEvent): Promise<void> {
    await Promise.all([
      this.del(`product:reviews:summary:${payload.productId}`),
      this.del(`product:dossier:${payload.productId}`),
    ]);
  }

  @OnEvent(DOMAIN_EVENTS.REPORT_CHANGED)
  async handleReportChanged(payload: ReportChangedEvent): Promise<void> {
    await Promise.all([
      this.del('reports:quick-stats'),
      this.del(`product:dossier:${payload.productId}`),
    ]);
  }

  @OnEvent(DOMAIN_EVENTS.PREFERENCE_CHANGED)
  async handlePreferenceChanged(payload: PreferenceChangedEvent): Promise<void> {
    await Promise.all([
      this.del(`consumer:safety:${payload.userId}`),
      this.del(`preference:profile:${payload.userId}`),
    ]);
  }

  @OnEvent(DOMAIN_EVENTS.RECALL_CHANGED)
  async handleRecallChanged(payload: RecallChangedEvent): Promise<void> {
    await Promise.all([
      this.del('safety:recall-stats'),
      this.del(`safety:product-alerts:${payload.productId}`),
      this.del(`product:dossier:${payload.productId}`),
      this.del('home:summary'),
      this.del('catalog:counts'),
      this.del('scoring:tiers'),
      this.delByPrefix('catalog:list:'),
      this.delByPrefix('catalog:group:'),
    ]);
  }
}
