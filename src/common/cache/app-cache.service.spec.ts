import { Test, TestingModule } from '@nestjs/testing';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { AppCacheService } from './app-cache.service';
import { DOMAIN_EVENTS } from '../events/domain-events';

describe('AppCacheService (Unit Tests)', () => {
  let service: AppCacheService;
  let storeMap: Map<string, any>;
  let mockCache: any;

  beforeEach(async () => {
    storeMap = new Map<string, any>();
    mockCache = {
      get: jest.fn(async (key: string) => storeMap.get(key)),
      set: jest.fn(async (key: string, val: any) => {
        storeMap.set(key, val);
      }),
      del: jest.fn(async (key: string) => {
        storeMap.delete(key);
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AppCacheService,
        { provide: CACHE_MANAGER, useValue: mockCache },
      ],
    }).compile();

    service = module.get<AppCacheService>(AppCacheService);
  });

  it('getOrSet should coalesce concurrent misses into a single factory invocation', async () => {
    // Arrange
    const factory = jest.fn(async () => {
      await new Promise((r) => setTimeout(r, 15));
      return { score: 91 };
    });

    // Act
    const [a, b, c] = await Promise.all([
      service.getOrSet('product:dossier:1', 60_000, factory),
      service.getOrSet('product:dossier:1', 60_000, factory),
      service.getOrSet('product:dossier:1', 60_000, factory),
    ]);

    // Assert
    expect(factory).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ score: 91 });
    expect(b).toEqual({ score: 91 });
    expect(c).toEqual({ score: 91 });
  });

  it('handleProductChanged should purge dossier, catalog lists, counts, and home summary', async () => {
    // Arrange
    await service.set('product:dossier:5', { id: 5 }, 60_000);
    await service.set('catalog:list:page1', { items: [] }, 60_000);
    await service.set('home:summary', { total: 10 }, 60_000);
    await service.set('product:dossier:99', { id: 99 }, 60_000);

    // Act
    await service.handleProductChanged({ productId: 5, reason: 'ban' });

    // Assert
    expect(await service.get('product:dossier:5')).toBeUndefined();
    expect(await service.get('catalog:list:page1')).toBeUndefined();
    expect(await service.get('home:summary')).toBeUndefined();
    expect(await service.get('product:dossier:99')).toEqual({ id: 99 });
  });

  it('handleRulesChanged should purge active rules, dossiers, and all consumer safety summaries', async () => {
    // Arrange
    await service.set('rules:active', [{ id: 1 }], 60_000);
    await service.set('product:dossier:12', { id: 12 }, 60_000);
    await service.set('consumer:safety:10', { safeCount: 3 }, 60_000);

    // Act
    await service.handleRulesChanged();

    // Assert
    expect(await service.get('rules:active')).toBeUndefined();
    expect(await service.get('product:dossier:12')).toBeUndefined();
    expect(await service.get('consumer:safety:10')).toBeUndefined();
    expect(DOMAIN_EVENTS.RULES_CHANGED).toBe('truelabel.rules.changed');
  });

  it('handlePreferenceChanged should purge only the updated consumer safety and profile cache entries', async () => {
    await service.set('consumer:safety:1', { safeCount: 4, flaggedCount: 1 }, 60_000);
    await service.set('preference:profile:1', { userId: 1, allergies: ['Peanut'] }, 60_000);
    await service.set('consumer:safety:2', { safeCount: 8, flaggedCount: 0 }, 60_000);
    await service.set('preference:profile:2', { userId: 2, allergies: [] }, 60_000);

    await service.handlePreferenceChanged({ userId: 1 });

    expect(await service.get('consumer:safety:1')).toBeUndefined();
    expect(await service.get('preference:profile:1')).toBeUndefined();
    expect(await service.get('consumer:safety:2')).toEqual({ safeCount: 8, flaggedCount: 0 });
    expect(await service.get('preference:profile:2')).toEqual({ userId: 2, allergies: [] });
  });

  it('handleProductChanged purges catalog:scan-samples:*, catalog:starter-picks:*, catalog:group:*, and handleDocumentChanged purges licences:all', async () => {
    await service.set('catalog:scan-samples:6', [{ id: 5 }], 60_000);
    await service.set('catalog:starter-picks:6', [{ id: 5 }], 60_000);
    await service.set('catalog:group:beverages:teas & coffees', [{ id: 5 }], 60_000);
    await service.set('licences:all', [{ id: 1 }], 60_000);

    await service.handleProductChanged({ productId: 5, reason: 'ban' });
    await service.handleDocumentChanged({ documentId: 1, manufacturerId: 2, status: 'approved' });

    expect(await service.get('catalog:scan-samples:6')).toBeUndefined();
    expect(await service.get('catalog:starter-picks:6')).toBeUndefined();
    expect(await service.get('catalog:group:beverages:teas & coffees')).toBeUndefined();
    expect(await service.get('licences:all')).toBeUndefined();
  });

  it('delByPrefix uses non-blocking Redis SCAN instead of KEYS', async () => {
    const scanMock = jest
      .fn()
      .mockResolvedValueOnce(['42', ['catalog:list:p1', 'catalog:list:p2']])
      .mockResolvedValueOnce(['0', ['catalog:list:p3']]);
    const delMock = jest.fn().mockResolvedValue(1);
    const keysMock = jest.fn();
    (service as any).redisClient = {
      status: 'ready',
      scan: scanMock,
      del: delMock,
      keys: keysMock,
    };

    await service.delByPrefix('catalog:list:');

    expect(keysMock).not.toHaveBeenCalled();
    expect(scanMock).toHaveBeenCalledTimes(2);
    expect(scanMock).toHaveBeenNthCalledWith(1, '0', 'MATCH', 'catalog:list:*', 'COUNT', 100);
    expect(scanMock).toHaveBeenNthCalledWith(2, '42', 'MATCH', 'catalog:list:*', 'COUNT', 100);
    expect(delMock).toHaveBeenCalledWith('catalog:list:p1', 'catalog:list:p2');
    expect(delMock).toHaveBeenCalledWith('catalog:list:p3');
  });
});
