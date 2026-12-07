// Feature F07: Batch, manufacturing date, and expiry checker — Pure Engine Unit Tests
import { BatchEvaluatorEngine } from './batch-evaluator.engine';
import { FoodBatch } from '../models/food-batch.entity';

describe('BatchEvaluatorEngine (Unit Tests - F07)', () => {
  let engine: BatchEvaluatorEngine;
  const referenceDate = new Date(Date.UTC(2026, 11, 7)); // 2026-12-07

  const baseBatch: FoodBatch = {
    id: 1,
    batchCode: 'OAT-2026-11A',
    productId: 10,
    manufacturerId: 2,
    productName: 'Barista Edition Oat Drink',
    productBrand: 'Oatly',
    productBarcode: '7394376311482',
    manufacturingDate: '2026-10-15',
    expiryDate: '2027-07-15',
    flaggedStatus: 'active',
    flagReason: null,
    flaggedById: null,
    flaggedByName: null,
    flaggedAt: null,
    facilityLocation: 'Landskrona Plant',
    quantityUnits: 12000,
    notes: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const baseProduct = {
    id: 10,
    name: 'Barista Edition Oat Drink',
    brand: 'Oatly',
    barcode: '7394376311482',
    status: 'active' as const,
    qualityScore: 86,
  };

  beforeEach(() => {
    engine = new BatchEvaluatorEngine();
  });

  describe('parseStrictIsoDate & validateDates', () => {
    it('should accept valid ISO dates where expiry is after manufacturing date', () => {
      // Arrange & Act
      const result = engine.validateDates('2026-10-01', '2027-04-01', { referenceDate });

      // Assert
      expect(result.valid).toBe(true);
      expect(result.parsedMfg).toBeInstanceOf(Date);
      expect(result.parsedExp).toBeInstanceOf(Date);
    });

    it('should reject impossible calendar dates like 2026-02-30 without silent rollover', () => {
      // Arrange & Act
      const result = engine.validateDates('2026-02-30', '2027-01-01', { referenceDate });

      // Assert
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Manufacturing date is invalid');
    });

    it('should reject malformed expiry date strings', () => {
      // Arrange & Act
      const result = engine.validateDates('2026-10-01', 'not-a-date', { referenceDate });

      // Assert
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Expiry date is invalid');
    });

    it('should reject manufacturing date set in the future', () => {
      // Arrange & Act
      const result = engine.validateDates('2026-12-25', '2027-06-01', { referenceDate });

      // Assert
      expect(result.valid).toBe(false);
      expect(result.error).toContain('cannot be in the future');
    });

    it('should reject expiry date earlier than manufacturing date', () => {
      // Arrange & Act
      const result = engine.validateDates('2026-10-15', '2026-09-01', { referenceDate });

      // Assert
      expect(result.valid).toBe(false);
      expect(result.error).toContain('cannot be earlier than the manufacturing date');
    });

    it('should enforce requireBoth option when registering a batch', () => {
      // Arrange & Act
      const result = engine.validateDates('2026-10-01', undefined, {
        requireBoth: true,
        referenceDate,
      });

      // Assert
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Both manufacturing date and expiry date are required');
    });
  });

  describe('evaluateBatch — all 5 F07 verdicts', () => {
    it('should return valid verdict for an active unexpired registered batch', () => {
      // Arrange & Act
      const result = engine.evaluateBatch(
        {
          batchCode: 'oat-2026-11a',
          manufacturingDate: '2026-10-15',
          expiryDate: '2027-07-15',
        },
        baseBatch,
        baseProduct,
        0,
        referenceDate,
      );

      // Assert
      expect(result.batchCode).toBe('OAT-2026-11A');
      expect(result.verdict).toBe('valid');
      expect(result.verdictLabel).toBe('Valid');
      expect(result.isExpired).toBe(false);
      expect(result.daysRemaining).toBeGreaterThan(0);
      expect(result.shelfLifeElapsedPct).toBeGreaterThan(0);
      expect(result.shelfLifeElapsedPct).toBeLessThan(100);
      expect(result.scanResultStatus).toBe('safe');
    });

    it('should flag expiring soon when a valid batch has <= 14 days remaining', () => {
      // Arrange
      const nearExpiryBatch: FoodBatch = {
        ...baseBatch,
        manufacturingDate: '2026-11-20',
        expiryDate: '2026-12-15', // 8 days after 2026-12-07
      };

      // Act
      const result = engine.evaluateBatch(
        { batchCode: nearExpiryBatch.batchCode },
        nearExpiryBatch,
        baseProduct,
        0,
        referenceDate,
      );

      // Assert
      expect(result.verdict).toBe('valid');
      expect(result.isExpiringSoon).toBe(true);
      expect(result.daysRemaining).toBe(8);
    });

    it('should return expired verdict when official batch expiry date has passed', () => {
      // Arrange
      const expiredBatch: FoodBatch = {
        ...baseBatch,
        batchCode: 'BAR-2024-05E',
        manufacturingDate: '2024-05-01',
        expiryDate: '2026-12-01', // 6 days before 2026-12-07
      };

      // Act
      const result = engine.evaluateBatch(
        { batchCode: 'BAR-2024-05E' },
        expiredBatch,
        baseProduct,
        0,
        referenceDate,
      );

      // Assert
      expect(result.verdict).toBe('expired');
      expect(result.verdictLabel).toBe('Expired');
      expect(result.isExpired).toBe(true);
      expect(result.daysExpired).toBe(6);
      expect(result.scanResultStatus).toBe('caution');
    });

    it('should return expired verdict for an unregistered batch when printed expiry date has passed', () => {
      // Arrange & Act
      const result = engine.evaluateBatch(
        {
          batchCode: 'UNREG-OLD-01',
          manufacturingDate: '2025-01-01',
          expiryDate: '2026-11-01',
        },
        null,
        null,
        0,
        referenceDate,
      );

      // Assert
      expect(result.verdict).toBe('expired');
      expect(result.isRegistered).toBe(false);
      expect(result.isExpired).toBe(true);
      expect(result.daysExpired).toBe(36);
    });

    it('should return recalled verdict with medical advisory when batch is flagged recalled', () => {
      // Arrange
      const recalledBatch: FoodBatch = {
        ...baseBatch,
        batchCode: 'SLK-2026-10R',
        flaggedStatus: 'recalled',
        flagReason: 'Undeclared dairy cross-contact on filling line B3.',
      };

      // Act
      const result = engine.evaluateBatch(
        { batchCode: 'SLK-2026-10R' },
        recalledBatch,
        baseProduct,
        0,
        referenceDate,
      );

      // Assert
      expect(result.verdict).toBe('recalled');
      expect(result.verdictLabel).toBe('Recalled');
      expect(result.isMedicalAdvisory).toBe(true);
      expect(result.guidance).toContain('seek medical help');
      expect(result.scanResultStatus).toBe('banned');
    });

    it('should return recalled verdict when associated product is banned', () => {
      // Arrange
      const bannedProduct = { ...baseProduct, status: 'banned' as const };

      // Act
      const result = engine.evaluateBatch(
        { batchCode: baseBatch.batchCode },
        baseBatch,
        bannedProduct,
        0,
        referenceDate,
      );

      // Assert
      expect(result.verdict).toBe('recalled');
      expect(result.isMedicalAdvisory).toBe(true);
    });

    it('should return suspicious verdict when printed dates mismatch official manufacturer record', () => {
      // Arrange & Act
      const result = engine.evaluateBatch(
        {
          batchCode: baseBatch.batchCode,
          manufacturingDate: '2026-10-15',
          expiryDate: '2028-12-31', // Tampered extended expiry!
        },
        baseBatch,
        baseProduct,
        0,
        referenceDate,
      );

      // Assert
      expect(result.verdict).toBe('suspicious');
      expect(result.hasDateMismatch).toBe(true);
      expect(result.explanation).toContain('do not match');
      expect(result.scanResultStatus).toBe('caution');
    });

    it('should return suspicious verdict when entered product barcode conflicts with batch product', () => {
      // Arrange & Act
      const result = engine.evaluateBatch(
        {
          batchCode: baseBatch.batchCode,
          productBarcode: '9999999999999',
        },
        baseBatch,
        baseProduct,
        0,
        referenceDate,
      );

      // Assert
      expect(result.verdict).toBe('suspicious');
      expect(result.hasBarcodeMismatch).toBe(true);
    });

    it('should return suspicious verdict when >= 2 community safety reports cluster on a batch', () => {
      // Arrange & Act
      const result = engine.evaluateBatch(
        { batchCode: 'BATCH-FRT-2026-09' },
        null,
        null,
        3,
        referenceDate,
      );

      // Assert
      expect(result.verdict).toBe('suspicious');
      expect(result.relatedReportCount).toBe(3);
      expect(result.explanation).toContain('3 reports');
    });

    it('should return cannot_confirm verdict when batch is unregistered and not expired or reported', () => {
      // Arrange & Act
      const result = engine.evaluateBatch(
        {
          batchCode: 'UNREG-2026-999',
          expiryDate: '2027-06-01',
        },
        null,
        null,
        0,
        referenceDate,
      );

      // Assert
      expect(result.verdict).toBe('cannot_confirm');
      expect(result.verdictLabel).toBe('Cannot confirm');
      expect(result.isRegistered).toBe(false);
      expect(result.scanResultStatus).toBe('not_found');
    });
  });
});
