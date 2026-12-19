// Feature F08: Food recall and safety alerts (Pure Domain Engine — Zero DB Dependencies)
import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import {
  FoodAlert,
  FoodAlertSeverity,
  FoodAlertType,
} from '../models/food-alert.entity';
import { NotificationSeverity } from '../../personal-food/models/notification.entity';

export interface AffectedDateValidationResult {
  valid: boolean;
  error?: string;
}

export interface FormattedFoodAlert extends FoodAlert {
  isOpen: boolean;
  isClosed: boolean;
  isRecall: boolean;
  isAdvisory: boolean;
  isCritical: boolean;
  isWarning: boolean;
  isInfo: boolean;
  showMedicalHelp: boolean;
  typeLabel: string;
  severityLabel: string;
  statusLabel: string;
  issuedAtFormatted: string;
  closedAtFormatted: string | null;
  affectedWindowLabel: string | null;
  containerAccentClass: string;
  badgeClass: string;
  statusBadgeClass: string;
}

export interface WatcherAlertPayload {
  productId: number;
  type: 'recall_alert';
  severity: NotificationSeverity;
  title: string;
  message: string;
  linkUrl: string;
  sourceRef: string;
}

const SEVERITY_RANK: Record<FoodAlertSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

@Injectable()
export class RecallAlertEngine {
  /**
   * Generate a unique, human-readable alert reference code (e.g. RCL-20261219-A4F2).
   */
  generateReferenceCode(
    alertType: FoodAlertType,
    referenceDate: Date = new Date(),
    randomHex?: string,
  ): string {
    const prefix = alertType === 'recall' ? 'RCL' : 'ADV';
    const y = referenceDate.getUTCFullYear();
    const m = String(referenceDate.getUTCMonth() + 1).padStart(2, '0');
    const d = String(referenceDate.getUTCDate()).padStart(2, '0');
    const suffix = (randomHex || crypto.randomBytes(2).toString('hex')).toUpperCase().slice(0, 4);
    return `${prefix}-${y}${m}${d}-${suffix}`;
  }

  /**
   * Strictly parse a YYYY-MM-DD calendar date without silent JS date rollover.
   */
  parseStrictIsoDate(dateStr?: string | null): Date | null {
    if (!dateStr || typeof dateStr !== 'string') return null;
    const trimmed = dateStr.trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
      return null;
    }

    const utc = new Date(Date.UTC(year, month - 1, day));
    if (
      utc.getUTCFullYear() !== year ||
      utc.getUTCMonth() !== month - 1 ||
      utc.getUTCDate() !== day
    ) {
      return null;
    }
    return utc;
  }

  /**
   * Validate optional affected manufacturing/production date range.
   */
  validateAffectedDates(
    startDate?: string | null,
    endDate?: string | null,
  ): AffectedDateValidationResult {
    const cleanStart = startDate?.trim() || null;
    const cleanEnd = endDate?.trim() || null;

    let parsedStart: Date | null = null;
    if (cleanStart) {
      parsedStart = this.parseStrictIsoDate(cleanStart);
      if (!parsedStart) {
        return {
          valid: false,
          error: 'Affected start date is invalid. Use YYYY-MM-DD format.',
        };
      }
    }

    let parsedEnd: Date | null = null;
    if (cleanEnd) {
      parsedEnd = this.parseStrictIsoDate(cleanEnd);
      if (!parsedEnd) {
        return {
          valid: false,
          error: 'Affected end date is invalid. Use YYYY-MM-DD format.',
        };
      }
    }

    if (parsedStart && parsedEnd && parsedEnd.getTime() < parsedStart.getTime()) {
      return {
        valid: false,
        error: 'Affected end date cannot be earlier than the start date.',
      };
    }

    return { valid: true };
  }

  /**
   * Normalize optional batch code for matching across F07 and F08.
   */
  normalizeBatchCode(code?: string | null): string | null {
    if (!code || !code.trim()) return null;
    return code.trim().toUpperCase();
  }

  /**
   * Default plain-language consumer guidance when the inspector leaves guidance blank.
   */
  buildDefaultGuidance(alertType: FoodAlertType, severity: FoodAlertSeverity): string {
    if (alertType === 'recall' && severity === 'critical') {
      return 'Do not consume this product or batch. Return or safely discard it immediately. If you have already eaten it and feel unwell, seek medical help promptly.';
    }
    if (alertType === 'recall') {
      return 'Stop using affected units and return them to the place of purchase for a refund or safe disposal. Contact a healthcare professional if you experience adverse symptoms.';
    }
    return 'Check the package lot code and printed dates carefully before consuming. Follow any updated storage or allergen instructions from the issuing inspector.';
  }

  /**
   * Map alert fields into a standardized F20 watcher notification payload.
   */
  buildWatcherNotificationPayload(alert: FoodAlert): WatcherAlertPayload {
    const scopeParts: string[] = [];
    if (alert.batchCode) scopeParts.push(`Batch ${alert.batchCode}`);
    if (alert.affectedStartDate && alert.affectedEndDate) {
      scopeParts.push(`dates ${alert.affectedStartDate} to ${alert.affectedEndDate}`);
    } else if (alert.affectedStartDate) {
      scopeParts.push(`from ${alert.affectedStartDate}`);
    } else if (alert.affectedEndDate) {
      scopeParts.push(`through ${alert.affectedEndDate}`);
    }
    const scopeSuffix = scopeParts.length > 0 ? ` (${scopeParts.join(', ')})` : '';
    const actionLabel = alert.alertType === 'recall' ? 'Food recall issued' : 'Safety advisory issued';

    return {
      productId: alert.productId,
      type: 'recall_alert',
      severity: alert.severity,
      title: `${actionLabel}: ${alert.productName}`,
      message: `${alert.title}${scopeSuffix}. Reason: ${alert.reason}`,
      linkUrl: `/safety/alerts?q=${encodeURIComponent(alert.referenceCode)}`,
      sourceRef: `food_alert:${alert.referenceCode}:open`,
    };
  }

  /**
   * Sort alerts by severity (critical -> warning -> info) then newest issuedAt first.
   */
  sortByPriority(alerts: FoodAlert[]): FoodAlert[] {
    return [...alerts].sort((a, b) => {
      const rankDiff = (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9);
      if (rankDiff !== 0) return rankDiff;
      const timeA = a.issuedAt ? new Date(a.issuedAt).getTime() : 0;
      const timeB = b.issuedAt ? new Date(b.issuedAt).getTime() : 0;
      return timeB - timeA;
    });
  }

  /**
   * Format a FoodAlert entity into pure presentation flags for Handlebars templates.
   */
  formatAlertForView(alert: FoodAlert): FormattedFoodAlert {
    const isOpen = alert.status === 'open';
    const isClosed = alert.status === 'closed';
    const isRecall = alert.alertType === 'recall';
    const isAdvisory = alert.alertType === 'advisory';
    const isCritical = alert.severity === 'critical';
    const isWarning = alert.severity === 'warning';
    const isInfo = alert.severity === 'info';

    const severityLabel = isCritical
      ? 'Class I Critical'
      : isWarning
        ? 'Class II Warning'
        : 'Advisory Notice';

    const typeLabel = isRecall ? 'Recall' : 'Advisory';
    const statusLabel = isOpen ? 'Open' : 'Closed';

    let affectedWindowLabel: string | null = null;
    const startStr = alert.affectedStartDate ? String(alert.affectedStartDate).slice(0, 10) : null;
    const endStr = alert.affectedEndDate ? String(alert.affectedEndDate).slice(0, 10) : null;
    if (startStr && endStr) {
      affectedWindowLabel = `${startStr} to ${endStr}`;
    } else if (startStr) {
      affectedWindowLabel = `From ${startStr}`;
    } else if (endStr) {
      affectedWindowLabel = `Through ${endStr}`;
    }

    let containerAccentClass = 'border-l-slate-400 dark:border-l-slate-600';
    let badgeClass =
      'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800';

    if (isClosed) {
      containerAccentClass = 'border-l-emerald-700 dark:border-l-emerald-600';
    } else if (isCritical) {
      containerAccentClass = 'border-l-rose-700 dark:border-l-rose-600';
      badgeClass =
        'bg-rose-700 dark:bg-rose-700 text-white border-rose-800 dark:border-rose-600';
    } else if (isWarning) {
      containerAccentClass = 'border-l-amber-600 dark:border-l-amber-500';
      badgeClass =
        'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-700';
    } else {
      containerAccentClass = 'border-l-blue-700 dark:border-l-blue-500';
    }

    const statusBadgeClass = isOpen
      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 border-slate-900 dark:border-slate-100'
      : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';

    return {
      ...alert,
      affectedStartDate: startStr,
      affectedEndDate: endStr,
      isOpen,
      isClosed,
      isRecall,
      isAdvisory,
      isCritical,
      isWarning,
      isInfo,
      showMedicalHelp: isOpen && (isCritical || isRecall),
      typeLabel,
      severityLabel,
      statusLabel,
      issuedAtFormatted: this.formatTimestamp(alert.issuedAt),
      closedAtFormatted: alert.closedAt ? this.formatTimestamp(alert.closedAt) : null,
      affectedWindowLabel,
      containerAccentClass,
      badgeClass,
      statusBadgeClass,
    };
  }

  private formatTimestamp(value: Date | string | null | undefined): string {
    if (!value) return 'Unknown date';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return 'Unknown date';
    return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  }
}
