// Feature F20: Pure Watchlist Alert Evaluation Engine (Zero DB Dependencies)
import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import { WatchlistItem } from '../models/watchlist-item.entity';
import {
  NotificationSeverity,
  WatchNotificationType,
} from '../models/notification.entity';

export interface ScoreChangeEvaluation {
  shouldNotify: boolean;
  delta: number;
  severity: NotificationSeverity;
  title: string;
  message: string;
}

export interface ProductStatusEvaluation {
  shouldNotify: boolean;
  severity: NotificationSeverity;
  title: string;
  message: string;
}

export interface CertExpirySignal {
  sourceKind: 'document' | 'licence';
  sourceId: number;
  manufacturerId: number;
  identifier: string;
  issuerOrAuthority: string;
  label: string;
  expiryDate: string;
  daysRemaining: number;
  severity: NotificationSeverity;
  sourceRef: string;
  message: string;
}

export interface ExpiryDocInput {
  id: number;
  manufacturerId: number;
  documentType: string;
  certificateNumber: string;
  issuer: string;
  expiryDate: string;
  status: string;
}

export interface ExpiryLicenceInput {
  id: number;
  licenceNumber: string;
  companyName: string;
  authority: string;
  expiryDate: string;
  status: string;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Pure domain engine for F20 change alert evaluation, mute/preference filtering,
 * and certification/licence expiry window inspection. Zero database dependencies.
 */
@Injectable()
export class WatchAlertEngine {
  /**
   * Determine whether a notification of `eventType` should be delivered to a watcher.
   * Muted items suppress all watch alerts.
   */
  shouldDeliverToWatcher(
    item: Pick<
      WatchlistItem,
      | 'isMuted'
      | 'notifyScoreChange'
      | 'notifyLabelChange'
      | 'notifyRecall'
      | 'notifyCertExpiry'
    >,
    eventType: WatchNotificationType,
  ): boolean {
    if (!item || item.isMuted) {
      return false;
    }

    switch (eventType) {
      case 'score_change':
        return Boolean(item.notifyScoreChange);
      case 'label_change':
        return Boolean(item.notifyLabelChange);
      case 'recall_alert':
      case 'product_status':
        return Boolean(item.notifyRecall);
      case 'cert_expiry':
        return Boolean(item.notifyCertExpiry);
      case 'weekly_digest':
        return true;
      default:
        return true;
    }
  }

  /**
   * Evaluate whether a score change warrants a watcher notification.
   */
  evaluateScoreChange(
    productName: string,
    previousScore: number | null | undefined,
    newScore: number,
  ): ScoreChangeEvaluation {
    if (previousScore === null || previousScore === undefined || !Number.isFinite(previousScore)) {
      return {
        shouldNotify: false,
        delta: 0,
        severity: 'info',
        title: '',
        message: '',
      };
    }

    const prevRounded = Math.round(Number(previousScore) * 10) / 10;
    const nextRounded = Math.round(Number(newScore) * 10) / 10;
    const delta = Math.round((nextRounded - prevRounded) * 10) / 10;

    if (Math.abs(delta) < 0.5) {
      return {
        shouldNotify: false,
        delta: 0,
        severity: 'info',
        title: '',
        message: '',
      };
    }

    const direction = delta > 0 ? 'increased' : 'dropped';
    const sign = delta > 0 ? '+' : '';
    const severity: NotificationSeverity =
      delta <= -10 || nextRounded < 60 ? 'warning' : 'info';

    return {
      shouldNotify: true,
      delta,
      severity,
      title: `Quality score ${direction}: ${productName}`,
      message: `Food Quality Score changed from ${prevRounded}/100 to ${nextRounded}/100 (${sign}${delta} pts). Open the food dossier to inspect the updated breakdown.`,
    };
  }

  /**
   * Evaluate product lifecycle transitions (banned, archived, reinstated).
   */
  evaluateProductStatusChange(
    productName: string,
    newStatus: 'active' | 'archived' | 'banned',
    reason?: string | null,
  ): ProductStatusEvaluation {
    if (newStatus === 'banned') {
      const detail = reason && reason.trim() ? ` Reason: ${reason.trim()}` : '';
      return {
        shouldNotify: true,
        severity: 'critical',
        title: `Safety ban alert: ${productName}`,
        message: `${productName} has been placed under regulatory ban and quarantined from discovery.${detail}`,
      };
    }

    if (newStatus === 'archived') {
      return {
        shouldNotify: true,
        severity: 'warning',
        title: `Catalog status updated: ${productName}`,
        message: `${productName} was archived and hidden from active catalog discovery.`,
      };
    }

    return {
      shouldNotify: true,
      severity: 'info',
      title: `Product reinstated: ${productName}`,
      message: `${productName} has been reinstated to active catalog status.`,
    };
  }

  /**
   * Evaluate F06 approved safety documents for expiry within `windowDays` (default 30 days) or already expired.
   */
  evaluateDocumentExpiries(
    documents: ExpiryDocInput[],
    referenceDate: Date = new Date(),
    windowDays: number = 30,
  ): CertExpirySignal[] {
    const signals: CertExpirySignal[] = [];
    const refUtc = this.toUtcMidnight(referenceDate);

    for (const doc of documents || []) {
      if (!doc || doc.status !== 'approved' || !doc.expiryDate) continue;

      const expiryUtc = this.parseIsoDateToUtcMidnight(doc.expiryDate);
      if (expiryUtc === null) continue;

      const daysRemaining = Math.floor((expiryUtc - refUtc) / MS_PER_DAY);
      if (daysRemaining > windowDays) continue;

      const isExpired = daysRemaining < 0;
      const severity: NotificationSeverity = isExpired ? 'critical' : 'warning';
      const timingText = isExpired
        ? `expired ${Math.abs(daysRemaining)} day(s) ago on ${doc.expiryDate}`
        : daysRemaining === 0
          ? `expires today (${doc.expiryDate})`
          : `expires in ${daysRemaining} day(s) on ${doc.expiryDate}`;

      signals.push({
        sourceKind: 'document',
        sourceId: doc.id,
        manufacturerId: doc.manufacturerId,
        identifier: doc.certificateNumber,
        issuerOrAuthority: doc.issuer,
        label: `${doc.documentType.toUpperCase()} (${doc.certificateNumber})`,
        expiryDate: doc.expiryDate,
        daysRemaining,
        severity,
        sourceRef: `doc_expiry:${doc.id}:${doc.expiryDate}:${isExpired ? 'expired' : 'expiring'}`,
        message: `Certificate ${doc.certificateNumber} (${doc.documentType}, issued by ${doc.issuer}) ${timingText}.`,
      });
    }

    return signals;
  }

  /**
   * Evaluate F06 manufacturer licences for expiry within `windowDays` (default 30 days) or expired/suspended.
   */
  evaluateLicenceExpiries(
    licences: Array<ExpiryLicenceInput & { manufacturerId: number }>,
    referenceDate: Date = new Date(),
    windowDays: number = 30,
  ): CertExpirySignal[] {
    const signals: CertExpirySignal[] = [];
    const refUtc = this.toUtcMidnight(referenceDate);

    for (const lic of licences || []) {
      if (!lic || !lic.expiryDate) continue;

      const expiryUtc = this.parseIsoDateToUtcMidnight(lic.expiryDate);
      if (expiryUtc === null) continue;

      const daysRemaining = Math.floor((expiryUtc - refUtc) / MS_PER_DAY);
      const isStatusInvalid = lic.status === 'expired' || lic.status === 'revoked' || lic.status === 'suspended';

      if (!isStatusInvalid && daysRemaining > windowDays) continue;

      const isExpired = daysRemaining < 0 || isStatusInvalid;
      const severity: NotificationSeverity = isExpired ? 'critical' : 'warning';
      const timingText =
        daysRemaining < 0
          ? `expired on ${lic.expiryDate}`
          : daysRemaining === 0
            ? `expires today (${lic.expiryDate})`
            : `expires in ${daysRemaining} day(s) on ${lic.expiryDate}`;

      signals.push({
        sourceKind: 'licence',
        sourceId: lic.id,
        manufacturerId: lic.manufacturerId,
        identifier: lic.licenceNumber,
        issuerOrAuthority: lic.authority,
        label: `Licence ${lic.licenceNumber} (${lic.authority})`,
        expiryDate: lic.expiryDate,
        daysRemaining,
        severity,
        sourceRef: `lic_expiry:${lic.id}:${lic.expiryDate}:${isExpired ? 'expired' : 'expiring'}`,
        message: `Manufacturer licence ${lic.licenceNumber} (${lic.authority}, status: ${lic.status}) ${timingText}.`,
      });
    }

    return signals;
  }

  /**
   * Consolidate multiple certificate expiry signals for a single watched product
   * into one concise notification payload so the user's inbox is never flooded.
   */
  summarizeProductExpirySignals(
    userId: number,
    productId: number,
    productName: string,
    signals: CertExpirySignal[],
  ): {
    sourceRef: string;
    severity: NotificationSeverity;
    title: string;
    message: string;
  } | null {
    if (!signals || signals.length === 0) return null;

    const sorted = [...signals].sort((a, b) => a.sourceId - b.sourceId);
    const hasExpired = sorted.some((s) => s.daysRemaining < 0);
    const severity: NotificationSeverity = hasExpired ? 'critical' : 'warning';

    const fingerprintInput = sorted
      .map((s) => `${s.sourceKind}:${s.sourceId}:${s.expiryDate}:${s.daysRemaining < 0 ? 'exp' : 'soon'}`)
      .join('|');
    const digest = crypto
      .createHash('sha1')
      .update(fingerprintInput)
      .digest('hex')
      .slice(0, 16);

    if (sorted.length === 1) {
      return {
        sourceRef: `cert_summary:u${userId}:p${productId}:${digest}`,
        severity,
        title: `Certification expiry alert: ${productName}`,
        message: sorted[0].message,
      };
    }

    const expiredCount = sorted.filter((s) => s.daysRemaining < 0).length;
    const expiringCount = sorted.length - expiredCount;
    const statusParts: string[] = [];
    if (expiredCount > 0) statusParts.push(`${expiredCount} expired`);
    if (expiringCount > 0) statusParts.push(`${expiringCount} expiring within 30 days`);

    const preview = sorted
      .slice(0, 3)
      .map((s) => `${s.identifier} (${s.daysRemaining < 0 ? `expired ${s.expiryDate}` : `expires ${s.expiryDate}`})`)
      .join('; ');
    const overflow = sorted.length > 3 ? `; +${sorted.length - 3} more` : '';

    return {
      sourceRef: `cert_summary:u${userId}:p${productId}:${digest}`,
      severity,
      title: `Certification expiry alert: ${productName}`,
      message: `${sorted.length} safety certificates linked to this product's manufacturer (${statusParts.join(', ')}): ${preview}${overflow}.`,
    };
  }

  private toUtcMidnight(d: Date): number {
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }

  private parseIsoDateToUtcMidnight(dateStr: string): number | null {
    const parsed = new Date(dateStr);
    if (Number.isNaN(parsed.getTime())) return null;
    return this.toUtcMidnight(parsed);
  }
}
