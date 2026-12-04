import { ExecutionContext } from '@nestjs/common';
import { of } from 'rxjs';
import { CacheHeadersInterceptor } from './cache-headers.interceptor';

describe('CacheHeadersInterceptor (Unit Tests)', () => {
  let interceptor: CacheHeadersInterceptor;

  beforeEach(() => {
    interceptor = new CacheHeadersInterceptor();
  });

  const makeContext = (
    method: string,
    path: string,
    sessionUser: any = null,
    existingHeader?: string,
  ) => {
    const headers: Record<string, string> = {};
    if (existingHeader) headers['Cache-Control'] = existingHeader;

    const req: any = {
      method,
      path,
      session: sessionUser ? { user: sessionUser } : {},
    };
    const res: any = {
      getHeader: jest.fn((name: string) => headers[name]),
      setHeader: jest.fn((name: string, val: string) => {
        headers[name] = val;
      }),
    };

    const ctx: Partial<ExecutionContext> = {
      switchToHttp: () =>
        ({
          getRequest: () => req,
          getResponse: () => res,
        }) as any,
    };

    return { ctx: ctx as ExecutionContext, res };
  };

  it('should set public stale-while-revalidate header and Vary: Cookie for guest catalog GET requests', () => {
    const { ctx, res } = makeContext('GET', '/catalog');
    interceptor.intercept(ctx, { handle: () => of('ok') });
    expect(res.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'public, max-age=30, stale-while-revalidate=120',
    );
    expect(res.setHeader).toHaveBeenCalledWith('Vary', 'Cookie');
  });

  it('should require revalidation on guest home GET / so persona switches and logins take effect immediately', () => {
    const { ctx, res } = makeContext('GET', '/');
    interceptor.intercept(ctx, { handle: () => of('ok') });
    expect(res.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'public, no-cache, must-revalidate',
    );
    expect(res.setHeader).toHaveBeenCalledWith('Vary', 'Cookie');
  });

  it('should enforce private no-store header for authenticated users and personal routes', () => {
    const { ctx, res } = makeContext('GET', '/personal/watchlist', {
      id: 5,
      role: 'consumer',
    });
    interceptor.intercept(ctx, { handle: () => of('ok') });
    expect(res.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'private, no-store, no-cache, must-revalidate',
    );
  });

  it('should preserve explicit Cache-Control header already set by controller', () => {
    const { ctx, res } = makeContext(
      'GET',
      '/community/reports/1/evidence',
      { id: 1, role: 'inspector' },
      'private, no-store',
    );
    interceptor.intercept(ctx, { handle: () => of('ok') });
    expect(res.setHeader).not.toHaveBeenCalled();
  });
});
