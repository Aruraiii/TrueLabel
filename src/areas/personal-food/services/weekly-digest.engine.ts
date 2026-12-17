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

    const sorted = [...qualifying].sort((a, b) => {
      const aExpiry = a.type === 'cert_expiry' ? 1 : 0;
      const bExpiry = b.type === 'cert_expiry' ? 1 : 0;
      if (aExpiry !== bExpiry) return aExpiry - bExpiry;
      const bTs = new Date(b.createdAt).getTime();
      const aTs = new Date(a.createdAt).getTime();
      if (bTs !== aTs) return bTs - aTs;
      return (b.id || 0) - (a.id || 0);
    });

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
    }

    for (const ev of sorted) {
      if (highlights.length < 5 && ev.title && !highlights.includes(ev.title)) {
        highlights.push(ev.title);
      }
    }

    const formatCount = (n: number, singular: string, plural: string): string =>
      `${n} ${n === 1 ? singular : plural}`;

    const parts: string[] = [];
    if (counts.recallsAndStatus > 0) {
      parts.push(formatCount(counts.recallsAndStatus, 'recall or status alert', 'recall or status alerts'));
    }
    if (counts.scoreChanges > 0) {
      parts.push(formatCount(counts.scoreChanges, 'score update', 'score updates'));
    }
    if (counts.labelChanges > 0) {
      parts.push(formatCount(counts.labelChanges, 'label change', 'label changes'));
    }
    if (counts.certExpiries > 0) {
      parts.push(formatCount(counts.certExpiries, 'certification expiry notice', 'certification expiry notices'));
    }

    const formattedBreakdown =
      parts.length <= 1
        ? parts[0] || ''
        : parts.length === 2
          ? `${parts[0]} and ${parts[1]}`
          : `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`;

    const weekBucket = windowEnd.toISOString().slice(0, 10);
    return {
      userId,
      windowStartIso: windowStart.toISOString().slice(0, 10),
      windowEndIso: weekBucket,
      totalEvents: qualifying.length,
      counts,
      highestSeverity,
      headline: `Weekly Watchlist Digest: ${formatCount(qualifying.length, 'update', 'updates')} (${weekBucket})`,
      summaryText: `Over the past 7 days, your watched foods recorded ${formattedBreakdown}.`,
      highlights,
      sourceRef: `weekly_digest:${userId}:${weekBucket}`,
    };
  }
}
