// Feature F20: Pure Watch Alert Engine Unit Tests
import { WatchAlertEngine } from './watch-alert.engine';

describe('WatchAlertEngine (Pure Domain Unit Tests)', () => {
  let engine: WatchAlertEngine;

  beforeEach(() => {
    engine = new WatchAlertEngine();
  });

  describe('shouldDeliverToWatcher', () => {
    it('should suppress all notifications when watchlist item is muted (Arrange-Act-Assert)', () => {
      // Arrange
      const item = {
        isMuted: true,
        notifyScoreChange: true,
        notifyLabelChange: true,
        notifyRecall: true,
        notifyCertExpiry: true,
      };

      // Act & Assert
      expect(engine.shouldDeliverToWatcher(item, 'score_change')).toBe(false);
      expect(engine.shouldDeliverToWatcher(item, 'label_change')).toBe(false);
      expect(engine.shouldDeliverToWatcher(item, 'recall_alert')).toBe(false);
      expect(engine.shouldDeliverToWatcher(item, 'cert_expiry')).toBe(false);
    });

    it('should respect per-event toggles when unmuted', () => {
      // Arrange
      const item = {
        isMuted: false,
        notifyScoreChange: true,
        notifyLabelChange: false,
        notifyRecall: true,
        notifyCertExpiry: false,
      };

      // Act & Assert
      expect(engine.shouldDeliverToWatcher(item, 'score_change')).toBe(true);
      expect(engine.shouldDeliverToWatcher(item, 'label_change')).toBe(false);
      expect(engine.shouldDeliverToWatcher(item, 'product_status')).toBe(true);
      expect(engine.shouldDeliverToWatcher(item, 'cert_expiry')).toBe(false);
    });
  });

  describe('evaluateScoreChange', () => {
    it('should ignore negligible or zero score changes', () => {
      // Act
      const noDelta = engine.evaluateScoreChange('Oat Drink', 85, 85.2);
      const noPrev = engine.evaluateScoreChange('Oat Drink', null, 85);

      // Assert
      expect(noDelta.shouldNotify).toBe(false);
      expect(noPrev.shouldNotify).toBe(false);
    });

    it('should emit warning severity for large score drops (>= 10 pts or < 60)', () => {
      // Act
      const result = engine.evaluateScoreChange('Greek Yogurt', 82, 68);

      // Assert
      expect(result.shouldNotify).toBe(true);
      expect(result.delta).toBe(-14);
      expect(result.severity).toBe('warning');
      expect(result.title).toContain('dropped');
    });

    it('should emit info severity for score increases', () => {
      // Act
      const result = engine.evaluateScoreChange('Pure Oat Milk', 78, 88);

      // Assert
      expect(result.shouldNotify).toBe(true);
      expect(result.delta).toBe(10);
      expect(result.severity).toBe('info');
      expect(result.message).toContain('+10 pts');
    });
  });

  describe('evaluateProductStatusChange', () => {
    it('should emit critical alert when product is banned with reason', () => {
      // Act
      const result = engine.evaluateProductStatusChange(
        'Test Snack',
        'banned',
        'Undeclared peanut contaminant',
      );

      // Assert
      expect(result.shouldNotify).toBe(true);
      expect(result.severity).toBe('critical');
      expect(result.message).toContain('Undeclared peanut contaminant');
    });
  });

  describe('evaluateDocumentExpiries', () => {
    it('should flag approved docs expiring within 30 days as warning and expired as critical', () => {
      // Arrange
      const refDate = new Date('2026-12-03T00:00:00Z');
      const docs = [
        {
          id: 1,
          manufacturerId: 10,
          documentType: 'halal',
          certificateNumber: 'HAL-001',
          issuer: 'Islamic Foundation',
          expiryDate: '2026-12-20',
          status: 'approved',
        },
        {
          id: 2,
          manufacturerId: 10,
          documentType: 'iso22000',
          certificateNumber: 'ISO-002',
          issuer: 'SGS',
          expiryDate: '2026-11-28',
          status: 'approved',
        },
        {
          id: 3,
          manufacturerId: 10,
          documentType: 'lab_test',
          certificateNumber: 'LAB-003',
          issuer: 'BSTI',
          expiryDate: '2027-06-01',
          status: 'approved',
        },
        {
          id: 4,
          manufacturerId: 10,
          documentType: 'gmp',
          certificateNumber: 'GMP-004',
          issuer: 'BSTI',
          expiryDate: '2026-12-10',
          status: 'pending',
        },
      ];

      // Act
      const signals = engine.evaluateDocumentExpiries(docs, refDate, 30);

      // Assert
      expect(signals).toHaveLength(2);
      expect(signals[0].sourceId).toBe(1);
      expect(signals[0].severity).toBe('warning');
      expect(signals[0].daysRemaining).toBe(17);
      expect(signals[1].sourceId).toBe(2);
      expect(signals[1].severity).toBe('critical');
      expect(signals[1].daysRemaining).toBe(-5);
    });
  });

  describe('summarizeProductExpirySignals', () => {
    it('should consolidate multiple expiry signals for one product into a single notification', () => {
      // Arrange
      const refDate = new Date('2026-12-03T00:00:00Z');
      const signals = engine.evaluateDocumentExpiries(
        [
          {
            id: 1,
            manufacturerId: 10,
            documentType: 'halal',
            certificateNumber: 'HAL-001',
            issuer: 'Islamic Foundation',
            expiryDate: '2026-02-01',
            status: 'approved',
          },
          {
            id: 2,
            manufacturerId: 10,
            documentType: 'iso22000',
            certificateNumber: 'ISO-002',
            issuer: 'SGS',
            expiryDate: '2026-12-15',
            status: 'approved',
          },
        ],
        refDate,
        30,
      );

      // Act
      const summary = engine.summarizeProductExpirySignals(5, 36, 'Raw Honey', signals);

      // Assert
      expect(summary).not.toBeNull();
      expect(summary?.severity).toBe('critical');
      expect(summary?.sourceRef).toMatch(/^cert_summary:u5:p36:/);
      expect(summary?.message).toContain('2 safety certificates');
      expect(summary?.message).toContain('HAL-001');
      expect(summary?.message).toContain('ISO-002');
    });
  });
});
