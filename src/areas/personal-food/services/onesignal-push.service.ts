// Feature F20: Watchlist Push Notifications (OneSignal REST API Integration)
import { Injectable, Logger } from '@nestjs/common';
import {
  NotificationSeverity,
  WatchNotificationType,
} from '../models/notification.entity';

export interface WatchlistPushInput {
  title: string;
  message: string;
  type: WatchNotificationType | 'push_test';
  severity: NotificationSeverity;
  productId?: number | null;
  linkUrl?: string | null;
  sourceRef?: string | null;
}

export interface OneSignalPushResult {
  attempted: number;
  sent: number;
  skipped: boolean;
  reason?: 'not_configured' | 'no_recipients' | 'partial_error' | 'request_failed';
  notificationIds?: string[];
  error?: string;
}

const DEFAULT_ONESIGNAL_API_URL = 'https://api.onesignal.com/notifications';
const MAX_ALIASES_PER_REQUEST = 2000;
const REQUEST_TIMEOUT_MS = 5000;

@Injectable()
export class OneSignalPushService {
  private readonly logger = new Logger(OneSignalPushService.name);

  private get appId(): string {
    return (process.env.ONESIGNAL_APP_ID || '').trim();
  }

  private get restApiKey(): string {
    return (process.env.ONESIGNAL_REST_API_KEY || '').trim();
  }

  private get apiUrl(): string {
    const custom = (process.env.ONESIGNAL_API_URL || '').trim();
    return custom || DEFAULT_ONESIGNAL_API_URL;
  }

  private get appBaseUrl(): string {
    return (process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
  }

  /**
   * Returns true only when both OneSignal App ID and REST API key are configured.
   */
  isConfigured(): boolean {
    return Boolean(this.appId && this.restApiKey);
  }

  /**
   * Public App ID safe to expose to the browser Web SDK (never exposes REST API key).
   */
  getPublicAppId(): string | null {
    return this.appId || null;
  }

  /**
   * Deterministic OneSignal external_id matching client-side OneSignal.login().
   */
  buildExternalId(userId: number): string {
    return `truelabel_user_${userId}`;
  }

  /**
   * Resolve a safe absolute web_url when APP_BASE_URL is configured; otherwise undefined
   * because OneSignal rejects relative paths in web_url.
   */
  resolveWebUrl(linkUrl?: string | null): string | undefined {
    const base = this.appBaseUrl;
    if (!base || !/^https?:\/\//i.test(base)) {
      return undefined;
    }
    const safePath =
      linkUrl && linkUrl.startsWith('/') && !linkUrl.startsWith('//')
        ? linkUrl
        : '/personal/notifications';
    return `${base}${safePath}`;
  }

  /**
   * Build a compliant OneSignal REST API v1 notification payload targeting external_id aliases.
   */
  buildPayload(
    externalIds: string[],
    input: WatchlistPushInput,
  ): Record<string, any> {
    const safeLinkUrl =
      input.linkUrl && input.linkUrl.startsWith('/') && !input.linkUrl.startsWith('//')
        ? input.linkUrl
        : '/personal/notifications';

    const payload: Record<string, any> = {
      app_id: this.appId,
      target_channel: 'push',
      include_aliases: {
        external_id: externalIds,
      },
      headings: {
        en: input.title.slice(0, 200),
      },
      contents: {
        en: input.message.slice(0, 1000),
      },
      data: {
        type: input.type,
        severity: input.severity,
        productId: input.productId ?? null,
        linkUrl: safeLinkUrl,
        sourceRef: input.sourceRef ?? null,
      },
    };

    const webUrl = this.resolveWebUrl(safeLinkUrl);
    if (webUrl) {
      payload.web_url = webUrl;
    }

    if (input.sourceRef) {
      const sanitizedTopic = input.sourceRef.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      if (sanitizedTopic) {
        payload.web_push_topic = sanitizedTopic;
      }
    }

    if (input.severity === 'critical') {
      payload.priority = 10;
    }

    return payload;
  }

  /**
   * Dispatch a Web Push notification to one or more TrueLabel users via OneSignal REST API.
   * Non-fatal by design: logs failures and returns structured status without throwing.
   */
  async sendToUsers(
    userIds: number[],
    input: WatchlistPushInput,
  ): Promise<OneSignalPushResult> {
    if (!this.isConfigured()) {
      return {
        attempted: 0,
        sent: 0,
        skipped: true,
        reason: 'not_configured',
      };
    }

    const uniqueUserIds = Array.from(
      new Set(userIds.filter((id) => Number.isInteger(id) && id > 0)),
    );
    if (uniqueUserIds.length === 0) {
      return {
        attempted: 0,
        sent: 0,
        skipped: true,
        reason: 'no_recipients',
      };
    }

    const externalIds = uniqueUserIds.map((id) => this.buildExternalId(id));
    const chunks = this.chunkArray(externalIds, MAX_ALIASES_PER_REQUEST);

    let sent = 0;
    const notificationIds: string[] = [];
    const errors: string[] = [];

    for (const chunk of chunks) {
      const result = await this.dispatchBatch(chunk, input);
      if (result.ok) {
        sent += chunk.length;
        if (result.id) notificationIds.push(result.id);
      } else if (result.error) {
        errors.push(result.error);
      }
    }

    if (errors.length > 0) {
      return {
        attempted: uniqueUserIds.length,
        sent,
        skipped: false,
        reason: sent > 0 ? 'partial_error' : 'request_failed',
        notificationIds,
        error: errors.join('; '),
      };
    }

    return {
      attempted: uniqueUserIds.length,
      sent,
      skipped: false,
      notificationIds,
    };
  }

  /**
   * Send an on-demand test push notification to verify the user's OneSignal browser subscription.
   */
  async sendTestNotification(userId: number): Promise<OneSignalPushResult> {
    return this.sendToUsers([userId], {
      title: 'TrueLabel watchlist push active',
      message:
        'Browser push alerts are connected. You will receive real-time notices for watched food score shifts, label edits, and bans.',
      type: 'push_test',
      severity: 'info',
      linkUrl: '/personal/watchlist',
      sourceRef: `push_test_${userId}_${Date.now()}`,
    });
  }

  private async dispatchBatch(
    externalIds: string[],
    input: WatchlistPushInput,
  ): Promise<{ ok: boolean; id?: string; error?: string }> {
    const payload = this.buildPayload(externalIds, input);
    try {
      const response = await fetch(this.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Key ${this.restApiKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      const bodyText = await response.text().catch(() => '');
      let parsed: any = null;
      try {
        parsed = bodyText ? JSON.parse(bodyText) : null;
      } catch {
        parsed = null;
      }

      if (!response.ok) {
        const errMsg =
          (parsed && Array.isArray(parsed.errors) && parsed.errors.join(', ')) ||
          `HTTP ${response.status}`;
        this.logger.warn(`OneSignal API returned error (${errMsg})`);
        return { ok: false, error: errMsg };
      }

      return { ok: true, id: parsed?.id ? String(parsed.id) : undefined };
    } catch (err: any) {
      const msg = err?.message || 'Unknown network error';
      this.logger.warn(`OneSignal push dispatch failed: ${msg}`);
      return { ok: false, error: msg };
    }
  }

  private chunkArray<T>(items: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < items.length; i += size) {
      chunks.push(items.slice(i, i + size));
    }
    return chunks;
  }
}
