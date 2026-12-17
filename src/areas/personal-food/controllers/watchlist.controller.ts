// Feature F20: Watchlist, Scan History, and Change Alerts Controller
import {
  Body,
  Controller,
  Get,
  Optional,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Render,
  Req,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthenticatedGuard } from '../../../common/guards/authenticated.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { WatchlistService } from '../services/watchlist.service';
import { ScanHistoryService } from '../services/scan-history.service';
import { NotificationService } from '../services/notification.service';
import { PreferenceService } from '../services/preference.service';
import { OneSignalPushService } from '../services/onesignal-push.service';
import {
  SearchHistoryDto,
  SearchNotificationsDto,
  SearchWatchlistDto,
  ToggleWatchlistDto,
  UpdateWatchPrefsDto,
} from '../models/dto/watchlist-query.dto';

const CHECK_TYPE_LABELS: Record<string, string> = {
  barcode_lookup: 'Barcode scan',
  batch_check: 'Batch check',
};

const RESULT_STATUS_META: Record<string, { label: string; badgeClass: string }> = {
  safe: {
    label: 'Clear',
    badgeClass:
      'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  caution: {
    label: 'Caution',
    badgeClass:
      'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
  critical_allergen: {
    label: 'Allergen alert',
    badgeClass:
      'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800',
  },
  banned: {
    label: 'Banned',
    badgeClass:
      'bg-rose-950 text-rose-100 border-rose-700',
  },
  not_found: {
    label: 'Not found',
    badgeClass:
      'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  },
};

const NOTIFICATION_TYPE_LABELS: Record<string, string> = {
  score_change: 'Score change',
  label_change: 'Label update',
  recall_alert: 'Recall alert',
  cert_expiry: 'Certificate expiry',
  product_status: 'Status update',
  weekly_digest: 'Weekly digest',
};

@Controller('personal')
@UseGuards(AuthenticatedGuard, RolesGuard)
@Roles('consumer', 'admin')
export class WatchlistController {
  constructor(
    private readonly watchlistService: WatchlistService,
    private readonly scanHistoryService: ScanHistoryService,
    private readonly notificationService: NotificationService,
    private readonly preferenceService: PreferenceService,
    @Optional() private readonly oneSignalPush?: OneSignalPushService,
  ) {}

  private resolveSafeRedirect(redirectTo: string | undefined, fallback: string): string {
    if (!redirectTo || !redirectTo.startsWith('/') || redirectTo.startsWith('//')) {
      return fallback;
    }
    return redirectTo;
  }

  private wantsJson(req: Request): boolean {
    const accept = String(req?.headers?.accept || '');
    const xRequested = String(req?.headers?.['x-requested-with'] || '');
    return accept.includes('application/json') || xRequested.toLowerCase() === 'xmlhttprequest';
  }

  private parseTimestamp(
    dateVal: Date | number | string | null | undefined,
  ): Date | null {
    if (dateVal === null || dateVal === undefined || dateVal === '') return null;
    let d: Date;
    if (typeof dateVal === 'number') {
      d = new Date(dateVal);
    } else if (typeof dateVal === 'string') {
      const trimmed = dateVal.trim();
      if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(trimmed)) {
        d = new Date(`${trimmed.replace(' ', 'T')}Z`);
      } else {
        d = new Date(trimmed);
      }
    } else {
      d = new Date(dateVal);
    }
    return Number.isNaN(d.getTime()) ? null : d;
  }

  private toIsoTimestamp(
    dateVal: Date | number | string | null | undefined,
  ): string | null {
    const d = this.parseTimestamp(dateVal);
    return d ? d.toISOString() : null;
  }

  private formatTimestamp(
    dateVal: Date | number | string | null | undefined,
  ): string {
    const d = this.parseTimestamp(dateVal);
    if (!d) return 'Unknown';
    return new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(d);
  }

  /**
   * Watchlist management view (paginated)
   */
  @Get('watchlist')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @Render('areas/personal-food/views/watchlist')
  async getWatchlist(
    @Query() query: SearchWatchlistDto,
    @Req() req: Request,
    @Query('saved') saved?: string,
  ) {
    const userId = req.session.user.id;
    const [watchlist, profile, unreadCount] = await Promise.all([
      this.watchlistService.getUserWatchlist(userId, query),
      this.preferenceService.findOrCreate(userId),
      this.notificationService.getUnreadCount(userId),
    ]);

    return {
      title: 'Food Watchlist — TrueLabel',
      activeNav: 'watchlist',
      user: req.session.user,
      items: watchlist.items,
      total: watchlist.total,
      page: watchlist.page,
      totalPages: watchlist.totalPages,
      itemName: 'watched foods',
      query: query.q || '',
      selectedMuted: query.muted && query.muted !== 'all' ? query.muted : '',
      weeklyDigestEnabled: Boolean(profile.weeklyDigestEnabled),
      pushConfigured: Boolean(this.oneSignalPush?.isConfigured()),
      unreadCount,
      savedMessage:
        saved === 'mute'
          ? 'Watchlist mute setting updated.'
          : saved === 'prefs'
            ? 'Alert preferences saved.'
            : saved === 'removed'
              ? 'Food removed from your watchlist.'
              : saved === 'push_test_sent'
                ? 'Test push notification dispatched via OneSignal.'
                : saved === 'push_test_skipped'
                  ? 'OneSignal push keys are not configured on the server yet.'
                  : saved === 'push_test_failed'
                    ? 'Could not dispatch test push notification via OneSignal.'
                    : null,
    };
  }

  /**
   * Toggle watch state on a product from catalog detail or watchlist page
   */
  @Post('watchlist/toggle')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async toggleWatch(
    @Body() dto: ToggleWatchlistDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const result = await this.watchlistService.toggleWatch(
      req.session.user.id,
      dto.productId,
    );
    if (this.wantsJson(req)) {
      return res.json({ ok: true, ...result });
    }
    const target = this.resolveSafeRedirect(dto.redirectTo, '/personal/watchlist');
    const sep = target.includes('?') ? '&' : '?';
    const msg = encodeURIComponent(
      result.watching
        ? `Added "${result.productName}" to your watchlist.`
        : `Removed "${result.productName}" from your watchlist.`,
    );
    return res.redirect(`${target}${sep}success=${msg}`);
  }

  /**
   * Mute or unmute notifications for a watched item
   */
  @Post('watchlist/:id/mute')
  async toggleMute(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const updated = await this.watchlistService.toggleMute(req.session.user.id, id);
    if (this.wantsJson(req)) {
      return res.json({ ok: true, id: updated.id, isMuted: updated.isMuted });
    }
    return res.redirect('/personal/watchlist?saved=mute');
  }

  /**
   * Update per-event alert toggles for a watched item
   */
  @Post('watchlist/:id/prefs')
  async updateWatchPrefs(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: Record<string, any>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const dto: UpdateWatchPrefsDto = {
      notifyScoreChange: Boolean(body.notifyScoreChange),
      notifyLabelChange: Boolean(body.notifyLabelChange),
      notifyRecall: Boolean(body.notifyRecall),
      notifyCertExpiry: Boolean(body.notifyCertExpiry),
    };
    await this.watchlistService.updatePreferences(req.session.user.id, id, dto);
    return res.redirect('/personal/watchlist?saved=prefs');
  }

  /**
   * Remove a watched food item
   */
  @Post('watchlist/:id/remove')
  async removeWatchItem(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.watchlistService.removeItem(req.session.user.id, id);
    return res.redirect('/personal/watchlist?saved=removed');
  }

  /**
   * Scan & Check History view (paginated)
   */
  @Get('history')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @Render('areas/personal-food/views/history')
  async getScanHistory(
    @Query() query: SearchHistoryDto,
    @Req() req: Request,
    @Query('saved') saved?: string,
  ) {
    const userId = req.session.user.id;
    const [history, unreadCount] = await Promise.all([
      this.scanHistoryService.getUserHistory(userId, query),
      this.notificationService.getUnreadCount(userId),
    ]);

    const items = history.items.map((entry) => {
      const meta = RESULT_STATUS_META[entry.resultStatus] || RESULT_STATUS_META.safe;
      const timestampSource =
        entry.checkedAtEpoch !== undefined && entry.checkedAtEpoch !== null
          ? Number(entry.checkedAtEpoch)
          : entry.checkedAt;
      return {
        ...entry,
        checkTypeLabel: CHECK_TYPE_LABELS[entry.checkType] || 'Food check',
        statusLabel: meta.label,
        statusBadgeClass: meta.badgeClass,
        checkedAtIso: this.toIsoTimestamp(timestampSource),
        checkedAtFormatted: this.formatTimestamp(timestampSource),
      };
    });

    return {
      title: 'Scan & Check History — TrueLabel',
      activeNav: 'history',
      user: req.session.user,
      items,
      total: history.total,
      page: history.page,
      totalPages: history.totalPages,
      itemName: 'food checks',
      query: query.q || '',
      selectedCheckType:
        query.checkType && query.checkType !== 'all' ? query.checkType : '',
      selectedResultStatus:
        query.resultStatus && query.resultStatus !== 'all' ? query.resultStatus : '',
      unreadCount,
      savedMessage: saved === 'deleted' ? 'History record removed.' : null,
    };
  }

  /**
   * Delete a scan history entry
   */
  @Post('history/:id/delete')
  async deleteHistoryEntry(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.scanHistoryService.deleteEntry(req.session.user.id, id);
    return res.redirect('/personal/history?saved=deleted');
  }

  /**
   * Change Alerts & Weekly Digest Inbox view (paginated)
   */
  @Get('notifications')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @Render('areas/personal-food/views/notifications')
  async getNotifications(
    @Query() query: SearchNotificationsDto,
    @Req() req: Request,
    @Query('saved') saved?: string,
    @Query('digest') digest?: string,
  ) {
    const userId = req.session.user.id;
    await this.notificationService.syncExpiryAlertsForUser(userId);

    const [inbox, profile] = await Promise.all([
      this.notificationService.getUserNotifications(userId, query),
      this.preferenceService.findOrCreate(userId),
    ]);

    const items = inbox.items.map((n) => ({
      ...n,
      typeLabel: NOTIFICATION_TYPE_LABELS[n.type] || n.type,
      createdAtIso: this.toIsoTimestamp(n.createdAt),
      createdAtFormatted: this.formatTimestamp(n.createdAt),
    }));

    const digestFeedback =
      digest === 'sent'
        ? 'Weekly digest generated from the last 7 days of watchlist activity.'
        : digest === 'empty_week'
          ? 'No watched-food alerts occurred in the past 7 days — empty weeks send nothing.'
          : digest === 'disabled'
            ? 'Weekly digest is currently disabled in your Dietary Profile.'
            : digest === 'already_sent'
              ? 'Today’s weekly digest is already up to date — no new alerts have arrived since it ran.'
              : null;

    return {
      title: 'Watchlist Alerts & Weekly Digest — TrueLabel',
      activeNav: 'notifications',
      user: req.session.user,
      items,
      total: inbox.total,
      unreadCount: inbox.unreadCount,
      page: inbox.page,
      totalPages: inbox.totalPages,
      itemName: 'notifications',
      selectedNotifFilter: query.filter && query.filter !== 'all' ? query.filter : '',
      currentFilter: { type: query.type || 'all' },
      weeklyDigestEnabled: Boolean(profile.weeklyDigestEnabled),
      pushConfigured: Boolean(this.oneSignalPush?.isConfigured()),
      lastDigestIso: profile.lastDigestSentAt
        ? this.toIsoTimestamp(profile.lastDigestSentAt)
        : null,
      lastDigestFormatted: profile.lastDigestSentAt
        ? this.formatTimestamp(profile.lastDigestSentAt)
        : null,
      savedMessage:
        saved === 'read_all'
          ? 'All notifications marked as read.'
          : saved === 'push_test_sent'
            ? 'Test push notification dispatched via OneSignal.'
            : saved === 'push_test_skipped'
              ? 'OneSignal push keys are not configured on the server yet.'
              : saved === 'push_test_failed'
                ? 'Could not dispatch test push notification via OneSignal.'
                : null,
      digestFeedback,
      digestFeedbackEmpty: digest === 'empty_week' || digest === 'disabled',
    };
  }

  /**
   * Mark a single notification as read
   */
  @Post('notifications/:id/read')
  async markRead(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const notif = await this.notificationService.markRead(req.session.user.id, id);
    if (this.wantsJson(req)) {
      return res.json({ ok: true, id: notif.id, isRead: notif.isRead });
    }
    return res.redirect('/personal/notifications');
  }

  /**
   * Mark all notifications as read
   */
  @Post('notifications/read-all')
  async markAllRead(@Req() req: Request, @Res() res: Response) {
    await this.notificationService.markAllRead(req.session.user.id);
    if (this.wantsJson(req)) {
      return res.json({ ok: true, unreadCount: 0 });
    }
    return res.redirect('/personal/notifications?saved=read_all');
  }

  /**
   * Run / preview the optional weekly digest on demand
   */
  @Post('notifications/digest-preview')
  async triggerDigestPreview(@Req() req: Request, @Res() res: Response) {
    const result = await this.notificationService.generateWeeklyDigestForUser(
      req.session.user.id,
    );
    return res.redirect(`/personal/notifications?digest=${result.reason}`);
  }

  /**
   * Send an on-demand OneSignal push notification to verify browser push delivery
   */
  @Post('push/test')
  async sendTestPush(
    @Body() body: Record<string, any>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const result = this.oneSignalPush
      ? await this.oneSignalPush.sendTestNotification(req.session.user.id)
      : {
          attempted: 0,
          sent: 0,
          skipped: true as const,
          reason: 'not_configured' as const,
        };

    if (this.wantsJson(req)) {
      return res.json({
        ok: result.sent > 0,
        ...result,
      });
    }

    const target = this.resolveSafeRedirect(body?.redirectTo, '/personal/watchlist');
    const sep = target.includes('?') ? '&' : '?';
    const flag =
      result.sent > 0
        ? 'push_test_sent'
        : result.skipped
          ? 'push_test_skipped'
          : 'push_test_failed';
    return res.redirect(`${target}${sep}saved=${flag}`);
  }
}
