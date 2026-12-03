import session = require('express-session');
import Redis from 'ioredis';

/**
 * Lightweight CommonJS-safe Redis session store using `ioredis`.
 * Survives server restarts and enables horizontal scaling when `REDIS_URL` is configured.
 */
export class RedisSessionStore extends session.Store {
  private readonly prefix = 'truelabel:sess:';
  private readonly defaultTtlSeconds = 86400;

  constructor(private readonly client: Redis) {
    super();
  }

  private resolveTtlSeconds(sess: session.SessionData): number {
    if (sess?.cookie?.maxAge) {
      return Math.max(1, Math.ceil(sess.cookie.maxAge / 1000));
    }
    return this.defaultTtlSeconds;
  }

  get(
    sid: string,
    callback: (err?: any, session?: session.SessionData | null) => void,
  ): void {
    this.client
      .get(this.prefix + sid)
      .then((raw) => {
        if (!raw) return callback(null, null);
        callback(null, JSON.parse(raw));
      })
      .catch((err) => callback(err));
  }

  set(
    sid: string,
    sess: session.SessionData,
    callback?: (err?: any) => void,
  ): void {
    const ttl = this.resolveTtlSeconds(sess);
    this.client
      .set(this.prefix + sid, JSON.stringify(sess), 'EX', ttl)
      .then(() => callback && callback(null))
      .catch((err) => callback && callback(err));
  }

  destroy(sid: string, callback?: (err?: any) => void): void {
    this.client
      .del(this.prefix + sid)
      .then(() => callback && callback(null))
      .catch((err) => callback && callback(err));
  }

  touch(
    sid: string,
    sess: session.SessionData,
    callback?: (err?: any) => void,
  ): void {
    const ttl = this.resolveTtlSeconds(sess);
    this.client
      .expire(this.prefix + sid, ttl)
      .then(() => callback && callback(null))
      .catch((err) => callback && callback(err));
  }
}
