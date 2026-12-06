import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { Request, Response } from 'express';

const PRIVATE_PATH_PREFIXES = [
  '/personal',
  '/diet',
  '/dashboard',
  '/admin',
  '/community/reports',
  '/auth',
  '/safety/documents/upload',
];

/**
 * Applies HTTP Cache-Control headers matching TrueLabel's Cache & Storage Policy:
 * - Authenticated users or private/health routes: strict `private, no-store`
 * - Public guest catalog & informational GET routes: short `public, max-age=30, stale-while-revalidate=120`
 */
@Injectable()
export class CacheHeadersInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    if (req && res && typeof res.setHeader === 'function') {
      const hasExplicitHeader =
        typeof res.getHeader === 'function' && Boolean(res.getHeader('Cache-Control'));

      if (!hasExplicitHeader) {
        const method = (req.method || 'GET').toUpperCase();
        const path = req.path || req.url || '/';
        const isAuthenticated = Boolean(req.session?.user);
        const isPrivatePath = PRIVATE_PATH_PREFIXES.some((prefix) =>
          path.startsWith(prefix),
        );

        if (method !== 'GET' || isAuthenticated || isPrivatePath) {
          res.setHeader(
            'Cache-Control',
            'private, no-store, no-cache, must-revalidate',
          );
        } else if (path === '/') {
          // Home page reflects session persona & navbar state; always revalidate on navigation
          res.setHeader('Cache-Control', 'public, no-cache, must-revalidate');
          res.setHeader('Vary', 'Cookie');
        } else {
          res.setHeader(
            'Cache-Control',
            'public, max-age=30, stale-while-revalidate=120',
          );
          res.setHeader('Vary', 'Cookie');
        }
      }
    }

    return next.handle();
  }
}
