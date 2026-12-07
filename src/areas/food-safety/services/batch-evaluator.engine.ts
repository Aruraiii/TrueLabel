// Feature F07: Batch, manufacturing date, and expiry checker (Pure Domain Engine — Zero DB Dependencies)
import { Injectable } from '@nestjs/common';
import { FoodBatch } from '../models/food-batch.entity';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { ScanResultStatus } from '../../personal-food/models/food-scan-history.entity';

export type BatchVerdict =
  | 'valid'
  | 'expired'
  | 'recalled'
  | 'suspicious'
  | 'cannot_confirm';

export interface BatchCheckSignal {
  label: string;
  detail: string;
  tone: 'emerald' | 'amber' | 'rose' | 'slate';
}

export interface DateValidationResult {
  valid: boolean;
  error?: string;
  parsedMfg: Date | null;
  parsedExp: Date | null;
}

export interface BatchEvaluationInput {
  batchCode: string;
  productBarcode?: string;
  manufacturingDate?: string;
  expiryDate?: string;
}

export interface BatchEvaluationResult {
  batchCode: string;
  verdict: BatchVerdict;
  verdictLabel: string;
  headline: string;
  explanation: string;
  guidance: string;
  isMedicalAdvisory: boolean;
  isRegistered: boolean;
  isExpired: boolean;
  isExpiringSoon: boolean;
  daysRemaining: number | null;
  daysExpired: number | null;
  shelfLifeElapsedPct: number | null;
  officialManufacturingDate: string | null;
  officialExpiryDate: string | null;
  enteredManufacturingDate: string | null;
  enteredExpiryDate: string | null;
  hasDateMismatch: boolean;
  hasBarcodeMismatch: boolean;
  relatedReportCount: number;
  signals: BatchCheckSignal[];
  scanResultStatus: ScanResultStatus;
  scanSummaryText: string;
  matchedBatch: FoodBatch | null;
  linkedProduct: Pick<FoodProduct, 'id' | 'name' | 'brand' | 'barcode' | 'status' | 'qualityScore'> | null;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const EXPIRING_SOON_DAYS = 14;
const REPORT_CLUSTER_THRESHOLD = 2;

@Injectable()
export class BatchEvaluatorEngine {
  /**
   * Normalize batch code for consistent lookup and storage.
   */
  normalizeBatchCode(code: string): string {
    return String(code || '').trim().toUpperCase();
  }

  /**
   * Strictly parse a YYYY-MM-DD calendar date without silent JS date rollover (e.g. rejects 2026-02-30).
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

    const utcDate = new Date(Date.UTC(year, month - 1, day));
    if (
      utcDate.getUTCFullYear() !== year ||
      utcDate.getUTCMonth() !== month - 1 ||
      utcDate.getUTCDate() !== day
    ) {
      return null;
    }

    return utcDate;
  }

  /**
   * Return UTC midnight for a reference date.
   */
  toUtcDay(date: Date = new Date()): Date {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  }

  /**
   * Validate consumer-entered or manufacturer-registered manufacturing and expiry dates.
   */
  validateDates(
    manufacturingDate?: string,
    expiryDate?: string,
    options: { requireBoth?: boolean; referenceDate?: Date } = {},
  ): DateValidationResult {
    const todayUtc = this.toUtcDay(options.referenceDate || new Date());

    if (options.requireBoth && (!manufacturingDate || !expiryDate)) {
      return {
        valid: false,
        error: 'Both manufacturing date and expiry date are required.',
        parsedMfg: null,
        parsedExp: null,
      };
    }

    let parsedMfg: Date | null = null;
    if (manufacturingDate && manufacturingDate.trim()) {
      parsedMfg = this.parseStrictIsoDate(manufacturingDate);
      if (!parsedMfg) {
        return {
          valid: false,
          error: 'Manufacturing date is invalid. Enter a real calendar date in YYYY-MM-DD format.',
          parsedMfg: null,
          parsedExp: null,
        };
      }
      if (parsedMfg.getTime() > todayUtc.getTime()) {
        return {
          valid: false,
          error: 'Manufacturing date cannot be in the future.',
          parsedMfg: null,
          parsedExp: null,
        };
      }
    }

    let parsedExp: Date | null = null;
    if (expiryDate && expiryDate.trim()) {
      parsedExp = this.parseStrictIsoDate(expiryDate);
      if (!parsedExp) {
        return {
          valid: false,
          error: 'Expiry date is invalid. Enter a real calendar date in YYYY-MM-DD format.',
          parsedMfg,
          parsedExp: null,
        };
      }
    }

    if (parsedMfg && parsedExp && parsedExp.getTime() < parsedMfg.getTime()) {
      return {
        valid: false,
        error: 'Expiry date cannot be earlier than the manufacturing date.',
        parsedMfg,
        parsedExp,
      };
    }

    return {
      valid: true,
      parsedMfg,
      parsedExp,
    };
  }

  /**
   * Compute shelf-life elapsed percentage (0–100) for visual timeline rendering.
   */
  computeShelfLifeElapsedPct(
    mfgDate: Date | null,
    expDate: Date | null,
    todayUtc: Date,
  ): number | null {
    if (!mfgDate || !expDate) return null;
    const totalSpan = expDate.getTime() - mfgDate.getTime();
    if (totalSpan <= 0) return 100;
    const elapsed = todayUtc.getTime() - mfgDate.getTime();
    const pct = Math.round((elapsed / totalSpan) * 100);
    return Math.max(0, Math.min(100, pct));
  }

  /**
   * Map F07 batch verdict to FoodScanHistory ScanResultStatus for F20 history tracking.
   */
  toScanResultStatus(verdict: BatchVerdict): ScanResultStatus {
    switch (verdict) {
      case 'valid':
        return 'safe';
      case 'recalled':
        return 'banned';
      case 'expired':
      case 'suspicious':
        return 'caution';
      case 'cannot_confirm':
      default:
        return 'not_found';
    }
  }

  /**
   * Core F07 evaluation algorithm: evaluates batch authenticity, date integrity,
   * expiry standing, safety flags, and community complaint clusters.
   */
  evaluateBatch(
    input: BatchEvaluationInput,
    matchedBatch: FoodBatch | null,
    linkedProduct: Pick<FoodProduct, 'id' | 'name' | 'brand' | 'barcode' | 'status' | 'qualityScore'> | null,
    relatedReportCount: number = 0,
    referenceDate: Date = new Date(),
  ): BatchEvaluationResult {
    const batchCode = this.normalizeBatchCode(input.batchCode);
    const todayUtc = this.toUtcDay(referenceDate);
    const enteredMfgStr = input.manufacturingDate?.trim() || null;
    const enteredExpStr = input.expiryDate?.trim() || null;
    const enteredMfg = this.parseStrictIsoDate(enteredMfgStr);
    const enteredExp = this.parseStrictIsoDate(enteredExpStr);

    const officialMfgStr = matchedBatch ? String(matchedBatch.manufacturingDate).slice(0, 10) : null;
    const officialExpStr = matchedBatch ? String(matchedBatch.expiryDate).slice(0, 10) : null;
    const officialMfg = this.parseStrictIsoDate(officialMfgStr);
    const officialExp = this.parseStrictIsoDate(officialExpStr);

    const effectiveMfg = officialMfg || enteredMfg;
    const effectiveExp = officialExp || enteredExp;

    const daysRemaining = effectiveExp
      ? Math.round((effectiveExp.getTime() - todayUtc.getTime()) / MS_PER_DAY)
      : null;

    const enteredExpDaysRemaining = enteredExp
      ? Math.round((enteredExp.getTime() - todayUtc.getTime()) / MS_PER_DAY)
      : null;

    const isOfficialExpired = daysRemaining !== null && daysRemaining < 0;
    const isEnteredExpired = enteredExpDaysRemaining !== null && enteredExpDaysRemaining < 0;
    const isExpired = isOfficialExpired || isEnteredExpired;

    const effectiveDaysRemaining =
      isEnteredExpired && (!isOfficialExpired || (enteredExpDaysRemaining as number) < (daysRemaining as number))
        ? enteredExpDaysRemaining
        : daysRemaining;

    const daysExpired =
      effectiveDaysRemaining !== null && effectiveDaysRemaining < 0
        ? Math.abs(effectiveDaysRemaining)
        : null;

    const isExpiringSoon =
      !isExpired &&
      effectiveDaysRemaining !== null &&
      effectiveDaysRemaining >= 0 &&
      effectiveDaysRemaining <= EXPIRING_SOON_DAYS;

    const shelfLifeElapsedPct = this.computeShelfLifeElapsedPct(effectiveMfg, effectiveExp, todayUtc);

    const hasDateMismatch = Boolean(
      matchedBatch &&
        ((enteredMfgStr && officialMfgStr && enteredMfgStr !== officialMfgStr) ||
          (enteredExpStr && officialExpStr && enteredExpStr !== officialExpStr)),
    );

    const normalizedInputBarcode = input.productBarcode?.trim() || null;
    const hasBarcodeMismatch = Boolean(
      matchedBatch &&
        normalizedInputBarcode &&
        matchedBatch.productBarcode &&
        normalizedInputBarcode !== matchedBatch.productBarcode,
    );

    const signals: BatchCheckSignal[] = [];

    if (matchedBatch) {
      signals.push({
        label: 'Registry match',
        detail: `Lot ${batchCode} is registered for ${matchedBatch.productName}${matchedBatch.facilityLocation ? ` (${matchedBatch.facilityLocation})` : ''}.`,
        tone: 'emerald',
      });
    } else {
      signals.push({
        label: 'Registry lookup',
        detail: `No manufacturer record was found for batch code ${batchCode}.`,
        tone: 'slate',
      });
    }

    if (hasDateMismatch && matchedBatch) {
      signals.push({
        label: 'Date discrepancy',
        detail: `Printed dates differ from the official record (MFG ${officialMfgStr}, EXP ${officialExpStr}).`,
        tone: 'rose',
      });
    }

    if (hasBarcodeMismatch && matchedBatch) {
      signals.push({
        label: 'Product mismatch',
        detail: `Entered barcode ${normalizedInputBarcode} does not match the product registered to this lot (${matchedBatch.productBarcode}).`,
        tone: 'rose',
      });
    }

    if (relatedReportCount >= REPORT_CLUSTER_THRESHOLD) {
      signals.push({
        label: 'Safety report cluster',
        detail: `${relatedReportCount} consumer safety reports reference batch ${batchCode}.`,
        tone: 'amber',
      });
    } else if (relatedReportCount === 1) {
      signals.push({
        label: 'Consumer report logged',
        detail: `1 consumer report references batch ${batchCode}.`,
        tone: 'slate',
      });
    }

    if (isExpired && daysExpired !== null) {
      signals.push({
        label: 'Expiry check',
        detail: `Expired ${daysExpired} day${daysExpired === 1 ? '' : 's'} ago (${enteredExpStr && isEnteredExpired ? enteredExpStr : officialExpStr}).`,
        tone: 'rose',
      });
    } else if (isExpiringSoon && effectiveDaysRemaining !== null) {
      signals.push({
        label: 'Shelf-life window',
        detail: `Expires in ${effectiveDaysRemaining} day${effectiveDaysRemaining === 1 ? '' : 's'} (${effectiveExp ? (officialExpStr || enteredExpStr) : ''}).`,
        tone: 'amber',
      });
    } else if (effectiveDaysRemaining !== null) {
      signals.push({
        label: 'Shelf-life window',
        detail: `${effectiveDaysRemaining} days remaining before ${officialExpStr || enteredExpStr}.`,
        tone: 'emerald',
      });
    }

    let verdict: BatchVerdict;
    let verdictLabel: string;
    let headline: string;
    let explanation: string;
    let guidance: string;
    let isMedicalAdvisory = false;

    const isRecalled =
      matchedBatch?.flaggedStatus === 'recalled' || linkedProduct?.status === 'banned';
    const isSuspicious =
      matchedBatch?.flaggedStatus === 'suspicious' ||
      hasDateMismatch ||
      hasBarcodeMismatch ||
      relatedReportCount >= REPORT_CLUSTER_THRESHOLD;

    if (isRecalled) {
      verdict = 'recalled';
      verdictLabel = 'Recalled';
      isMedicalAdvisory = true;
      headline = 'Do not consume this batch';
      explanation =
        matchedBatch?.flagReason ||
        (linkedProduct?.status === 'banned'
          ? `The associated product (${linkedProduct.name}) is currently banned from circulation.`
          : `Batch ${batchCode} has been placed under an active food safety recall.`);
      guidance =
        'Stop using this product immediately and return or discard it safely. If you already consumed food from this batch and feel unwell, seek medical help promptly.';
      signals.unshift({
        label: 'Active recall flag',
        detail: explanation,
        tone: 'rose',
      });
    } else if (isSuspicious) {
      verdict = 'suspicious';
      verdictLabel = 'Suspicious';
      headline = 'Batch flagged as suspicious';
      if (hasDateMismatch) {
        explanation = `The dates printed on your package do not match the manufacturer's official record for ${batchCode} (MFG ${officialMfgStr}, EXP ${officialExpStr}). This can indicate relabelling or counterfeit packaging.`;
      } else if (hasBarcodeMismatch) {
        explanation = `Batch ${batchCode} belongs to ${matchedBatch?.productName} (${matchedBatch?.productBarcode}), not barcode ${normalizedInputBarcode}.`;
      } else if (matchedBatch?.flagReason) {
        explanation = matchedBatch.flagReason;
      } else {
        explanation = `Multiple consumer safety complaints (${relatedReportCount} reports) have been filed against batch ${batchCode}.`;
      }
      guidance =
        'Do not consume until verified. Inspect the seal and printed stamp carefully, and file a counterfeit or spoilage report if the package appears altered.';
    } else if (isExpired) {
      verdict = 'expired';
      verdictLabel = 'Expired';
      headline = `Batch expired ${daysExpired} day${daysExpired === 1 ? '' : 's'} ago`;
      explanation = matchedBatch
        ? `Official batch ${batchCode} for ${matchedBatch.productName} passed its expiry date (${officialExpStr}).`
        : `Batch ${batchCode} is not in the manufacturer registry, and the printed expiry date (${enteredExpStr}) has already passed.`;
      guidance =
        'Do not consume expired perishable or safety-sensitive foods. Return unopened expired goods to the retailer and report repeated shelf violations.';
    } else if (matchedBatch) {
      verdict = 'valid';
      verdictLabel = 'Valid';
      headline = isExpiringSoon
        ? `Valid batch — expires in ${effectiveDaysRemaining} day${effectiveDaysRemaining === 1 ? '' : 's'}`
        : 'Batch verified and within shelf life';
      explanation = `Lot ${batchCode} matches ${matchedBatch.productName} manufactured on ${officialMfgStr} and valid through ${officialExpStr}. No recalls or safety anomalies are recorded.`;
      guidance = isExpiringSoon
        ? 'Check seal integrity and storage temperature before consuming, as this batch is nearing its expiry date.'
        : 'Package dates align with the registered lot record. Always check physical seal integrity and storage conditions before eating.';
    } else {
      verdict = 'cannot_confirm';
      verdictLabel = 'Cannot confirm';
      headline = 'Batch code not found in registry';
      explanation = enteredExpStr
        ? `No official manufacturer lot record exists for ${batchCode}. The entered expiry date (${enteredExpStr}) has not passed, but batch authenticity cannot be confirmed.`
        : `No official manufacturer lot record exists for ${batchCode}. TrueLabel cannot confirm its manufacturing date, expiry standing, or recall clearance.`;
      guidance =
        'Double-check the lot code printed near the cap, seam, or neck of the package. If the label looks smudged or altered, submit a community safety report.';
    }

    const scanResultStatus = this.toScanResultStatus(verdict);
    const productLabel =
      matchedBatch?.productName || linkedProduct?.name || `Batch ${batchCode}`;
    const scanSummaryText = `Batch ${batchCode} (${productLabel}): ${verdictLabel} — ${explanation}`;

    return {
      batchCode,
      verdict,
      verdictLabel,
      headline,
      explanation,
      guidance,
      isMedicalAdvisory,
      isRegistered: Boolean(matchedBatch),
      isExpired,
      isExpiringSoon,
      daysRemaining: effectiveDaysRemaining,
      daysExpired,
      shelfLifeElapsedPct,
      officialManufacturingDate: officialMfgStr,
      officialExpiryDate: officialExpStr,
      enteredManufacturingDate: enteredMfgStr,
      enteredExpiryDate: enteredExpStr,
      hasDateMismatch,
      hasBarcodeMismatch,
      relatedReportCount,
      signals,
      scanResultStatus,
      scanSummaryText,
      matchedBatch,
      linkedProduct,
    };
  }
}
