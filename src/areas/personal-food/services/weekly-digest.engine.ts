// Feature F20: Pure Weekly Watchlist Digest Builder Engine (Zero DB Dependencies)
import { Injectable } from '@nestjs/common';
import { WatchNotificationType } from '../models/notification.entity';

export interface DigestEventInput {
  id: number;
  productId: number | null;
  type: WatchNotificationType;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  createdAt: Date;
}

export interface DigestCountsByType {
  scoreChanges: number;
  labelChanges: number;
  recallsAndStatus: number;
  certExpiries: number;
}

export interface WeeklyDigestPayload {
  userId: number;
  windowStartIso: string;
  windowEndIso: string;
  totalEvents: number;
  counts: DigestCountsByType;
  highestSeverity: 'info' | 'warning' | 'critical';
  headline: string;
  summaryText: string;
  highlights: string[];
  sourceRef: string;
}

/**
 * Pure domain engine that constructs optional weekly watchlist digests.
 * Enforces the F20 acceptance invariant: empty weeks (0 relevant events) produce `null`
 * and send/emit nothing.
 */
@Injectable()
export class WeeklyDigestEngine {
  /**
   * Build a weekly digest payload for the trailing 7-day window.
   * Returns `null` if disabled or if zero qualifying events occurred in the window.
   */
  buildWeeklyDigest(
    userId: number,
    weeklyDigestEnabled: boolean,
    events: DigestEventInput[],
    referenceDate: Date = new Date(),
  ): WeeklyDigestPayload | null {
    if (!weeklyDigestEnabled) {
      return null;
    }

    const windowEnd = new Date(referenceDate.getTime());
    const windowStart = new Date(referenceDate.getTime() - 7 * 24 * 60 * 60 * 1000);

    // Exclude prior digest notifications themselves so empty weeks do not self-perpetuate
    const qualifying = (events || []).filter((ev) => {
      if (!ev || ev.type === 'weekly_digest') return false;
      const ts = ev.createdAt ? new Date(ev.createdAt).getTime() : NaN;
      if (Number.isNaN(ts)) return false;
      return ts >= windowStart.getTime() && ts <= windowEnd.getTime();
    });

    if (qualifying.length === 0) {
      return null;
    }

    const counts: DigestCountsByType = {
      scoreChanges: 0,
      labelChanges: 0,
      recallsAndStatus: 0,
      certExpiries: 0,
    };

    let highestSeverity: 'info' | 'warning' | 'critical' = 'info';
    const highlights: string[] = [];

    for (const ev of qualifying) {
      if (ev.type === 'score_change') counts.scoreChanges += 1;
      else if (ev.type === 'label_change') counts.labelChanges += 1;
      else if (ev.type === 'recall_alert' || ev.type === 'product_status') {
        counts.recallsAndStatus += 1;
      } else if (ev.type === 'cert_expiry') {
        counts.certExpiries += 1;
      }

      if (ev.severity === 'critical') {
        highestSeverity = 'critical';
      } else if (ev.severity === 'warning' && highestSeverity !== 'critical') {
        highestSeverity = 'warning';
      }

      if (highlights.length < 5 && ev.title && !highlights.includes(ev.title)) {
        highlights.push(ev.title);
      }
    }

    const parts: string[] = [];
    if (counts.recallsAndStatus > 0) {
      parts.push(`${counts.recallsAndStatus} recall/status alert(s)`);
    }
    if (counts.scoreChanges > 0) {
      parts.push(`${counts.scoreChanges} score update(s)`);
    }
    if (counts.labelChanges > 0) {
      parts.push(`${counts.labelChanges} label change(s)`);
    }
    if (counts.certExpiries > 0) {
      parts.push(`${counts.certExpiries} certification expiry notice(s)`);
    }

    const weekBucket = windowEnd.toISOString().slice(0, 10);
    return {
      userId,
      windowStartIso: windowStart.toISOString().slice(0, 10),
      windowEndIso: weekBucket,
      totalEvents: qualifying.length,
      counts,
      highestSeverity,
      headline: `Weekly Watchlist Digest: ${qualifying.length} update(s) (${weekBucket})`,
      summaryText: `Over the past 7 days your watched foods recorded ${parts.join(', ')}.`,
      highlights,
      sourceRef: `weekly_digest:${userId}:${weekBucket}`,
    };
  }
}
