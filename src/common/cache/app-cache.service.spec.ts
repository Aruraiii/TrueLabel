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

  it('handleRulesChanged should purge active rules and all cached product dossiers', async () => {
    // Arrange
    await service.set('rules:active', [{ id: 1 }], 60_000);
    await service.set('product:dossier:12', { id: 12 }, 60_000);

    // Act
    await service.handleRulesChanged();

    // Assert
    expect(await service.get('rules:active')).toBeUndefined();
    expect(await service.get('product:dossier:12')).toBeUndefined();
    expect(DOMAIN_EVENTS.RULES_CHANGED).toBe('truelabel.rules.changed');
  });
});
