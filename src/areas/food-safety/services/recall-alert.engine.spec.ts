// Feature F08: Food recall and safety alerts (RecallAlertEngine Unit Tests)
import { RecallAlertEngine } from './recall-alert.engine';
import { FoodAlert } from '../models/food-alert.entity';

describe('RecallAlertEngine (Feature F08 Unit Tests)', () => {
  let engine: RecallAlertEngine;

  beforeEach(() => {
    engine = new RecallAlertEngine();
  });

  const makeAlert = (overrides: Partial<FoodAlert> = {}): FoodAlert =>
    ({
      id: 1,
      referenceCode: 'RCL-20261219-ABCD',
      productId: 10,
      productName: 'Silk Almond Milk',
      productBrand: 'Silk',
      productBarcode: '025293000988',
      batchId: 5,
      batchCode: 'SLK-2026-10R',
      alertType: 'recall',
      severity: 'critical',
      status: 'open',
      title: 'Possible undeclared milk cross-contact',
      reason: 'Trace dairy protein found on filling line B3.',
      guidance: 'Do not drink affected cartons. Seek medical help if unwell.',
      affectedStartDate: '2026-10-01',
      affectedEndDate: '2026-10-05',
      sourceReportRef: 'TL-20261118-001',
      issuedById: 3,
      issuedByName: 'Dr. Marcus Vance',
      issuedAt: new Date('2026-12-19T09:15:00.000Z'),
      closedById: null,
      closedByName: null,
      closedAt: null,
      closureNote: null,
      watchersNotifiedCount: 4,
      createdAt: new Date('2026-12-19T09:15:00.000Z'),
      updatedAt: new Date('2026-12-19T09:15:00.000Z'),
      ...overrides,
    }) as FoodAlert;

  describe('generateReferenceCode', () => {
    it('generates RCL prefix for recalls and ADV prefix for advisories', () => {
      // Arrange
      const refDate = new Date('2026-12-19T00:00:00.000Z');

      // Act
      const recallCode = engine.generateReferenceCode('recall', refDate, 'a4f2');
      const advisoryCode = engine.generateReferenceCode('advisory', refDate, '9b1e');

      // Assert
      expect(recallCode).toBe('RCL-20261219-A4F2');
      expect(advisoryCode).toBe('ADV-20261219-9B1E');
    });
  });

  describe('parseStrictIsoDate and validateAffectedDates', () => {
    it('rejects impossible calendar dates such as 2026-02-30 without rollover', () => {
      expect(engine.parseStrictIsoDate('2026-02-30')).toBeNull();
      expect(engine.parseStrictIsoDate('2026-13-01')).toBeNull();
      expect(engine.parseStrictIsoDate('not-a-date')).toBeNull();
      expect(engine.parseStrictIsoDate('2026-10-05')).toEqual(new Date('2026-10-05T00:00:00.000Z'));
    });

    it('validates optional affected date ranges and rejects end before start', () => {
      expect(engine.validateAffectedDates(null, null)).toEqual({ valid: true });
      expect(engine.validateAffectedDates('2026-10-01', '2026-10-05')).toEqual({ valid: true });
      expect(engine.validateAffectedDates('2026-10-01', null)).toEqual({ valid: true });

      const invalidStart = engine.validateAffectedDates('2026-02-30', '2026-03-02');
      expect(invalidStart.valid).toBe(false);
      expect(invalidStart.error).toContain('start date');

      const invalidEnd = engine.validateAffectedDates('2026-10-01', '2026-09-31');
      expect(invalidEnd.valid).toBe(false);
      expect(invalidEnd.error).toContain('end date');

      const reversed = engine.validateAffectedDates('2026-10-10', '2026-10-05');
      expect(reversed.valid).toBe(false);
      expect(reversed.error).toContain('earlier');
    });
  });

  describe('normalizeBatchCode', () => {
    it('trims and uppercases non-empty batch codes and returns null for blanks', () => {
      expect(engine.normalizeBatchCode('  slk-2026-10r ')).toBe('SLK-2026-10R');
      expect(engine.normalizeBatchCode('   ')).toBeNull();
      expect(engine.normalizeBatchCode(null)).toBeNull();
    });
  });

  describe('buildDefaultGuidance', () => {
    it('includes medical help guidance for recalls', () => {
      const criticalRecall = engine.buildDefaultGuidance('recall', 'critical');
      const warningRecall = engine.buildDefaultGuidance('recall', 'warning');
      const advisory = engine.buildDefaultGuidance('advisory', 'info');

      expect(criticalRecall).toContain('medical help');
      expect(warningRecall).toContain('healthcare professional');
      expect(advisory).toContain('lot code');
    });
  });

  describe('buildWatcherNotificationPayload', () => {
    it('builds standardized F20 notification payload including batch and date scope', () => {
      const alert = makeAlert();

      const payload = engine.buildWatcherNotificationPayload(alert);

      expect(payload).toEqual({
        productId: 10,
        type: 'recall_alert',
        severity: 'critical',
        title: 'Food recall issued: Silk Almond Milk',
        message:
          'Possible undeclared milk cross-contact (Batch SLK-2026-10R, dates 2026-10-01 to 2026-10-05). Reason: Trace dairy protein found on filling line B3.',
        linkUrl: '/safety/alerts?q=RCL-20261219-ABCD',
        sourceRef: 'food_alert:RCL-20261219-ABCD:open',
      });
    });

    it('handles advisory without batch code or end date', () => {
      const alert = makeAlert({
        referenceCode: 'ADV-20261219-1111',
        alertType: 'advisory',
        severity: 'info',
        batchCode: null,
        affectedStartDate: '2026-12-01',
        affectedEndDate: null,
      });

      const payload = engine.buildWatcherNotificationPayload(alert);

      expect(payload.title).toContain('Safety advisory issued');
      expect(payload.message).toContain('(from 2026-12-01)');
      expect(payload.severity).toBe('info');
    });
  });

  describe('sortByPriority', () => {
    it('sorts critical before warning before info, and newer issuedAt first within same severity', () => {
      const olderCritical = makeAlert({
        id: 1,
        severity: 'critical',
        issuedAt: new Date('2026-12-01T00:00:00.000Z'),
      });
      const newerCritical = makeAlert({
        id: 2,
        severity: 'critical',
        issuedAt: new Date('2026-12-10T00:00:00.000Z'),
      });
      const warning = makeAlert({
        id: 3,
        severity: 'warning',
        issuedAt: new Date('2026-12-15T00:00:00.000Z'),
      });
      const info = makeAlert({
        id: 4,
        severity: 'info',
        issuedAt: new Date('2026-12-18T00:00:00.000Z'),
      });

      const sorted = engine.sortByPriority([info, olderCritical, warning, newerCritical]);

      expect(sorted.map((a) => a.id)).toEqual([2, 1, 3, 4]);
    });
  });

  describe('formatAlertForView', () => {
    it('formats open critical recall with medical help flag and rose accent', () => {
      const view = engine.formatAlertForView(makeAlert());

      expect(view.isOpen).toBe(true);
      expect(view.isClosed).toBe(false);
      expect(view.showMedicalHelp).toBe(true);
      expect(view.severityLabel).toBe('Class I Critical');
      expect(view.typeLabel).toBe('Recall');
      expect(view.statusLabel).toBe('Open');
      expect(view.affectedWindowLabel).toBe('2026-10-01 to 2026-10-05');
      expect(view.containerAccentClass).toContain('border-l-rose-700');
      expect(view.issuedAtFormatted).toBe('2026-12-19 09:15 UTC');
      expect(view.closedAtFormatted).toBeNull();
    });

    it('formats closed alert preserving audit metadata and suppressing medical help banner', () => {
      const view = engine.formatAlertForView(
        makeAlert({
          status: 'closed',
          closedByName: 'Dr. Ananya Sen',
          closedAt: new Date('2026-12-22T14:30:00.000Z'),
          closureNote: 'Verified line cleaning and negative dairy swab re-test.',
          affectedStartDate: null,
          affectedEndDate: '2026-10-12',
        }),
      );

      expect(view.isClosed).toBe(true);
      expect(view.isOpen).toBe(false);
      expect(view.showMedicalHelp).toBe(false);
      expect(view.statusLabel).toBe('Closed');
      expect(view.affectedWindowLabel).toBe('Through 2026-10-12');
      expect(view.containerAccentClass).toContain('border-l-emerald-700');
      expect(view.closedAtFormatted).toBe('2026-12-22 14:30 UTC');
    });

    it('formats open warning and info advisories with distinct severities and accents', () => {
      const warningView = engine.formatAlertForView(
        makeAlert({
          alertType: 'advisory',
          severity: 'warning',
          affectedStartDate: '2026-11-01',
          affectedEndDate: null,
        }),
      );
      const infoView = engine.formatAlertForView(
        makeAlert({
          alertType: 'advisory',
          severity: 'info',
          affectedStartDate: null,
          affectedEndDate: null,
        }),
      );

      expect(warningView.severityLabel).toBe('Class II Warning');
      expect(warningView.containerAccentClass).toContain('border-l-amber-600');
      expect(warningView.showMedicalHelp).toBe(false);
      expect(warningView.affectedWindowLabel).toBe('From 2026-11-01');

      expect(infoView.severityLabel).toBe('Advisory Notice');
      expect(infoView.containerAccentClass).toContain('border-l-blue-700');
      expect(infoView.affectedWindowLabel).toBeNull();
    });
  });
});
