// Feature F20: Pure Weekly Digest Engine Unit Tests
import { WeeklyDigestEngine } from './weekly-digest.engine';

describe('WeeklyDigestEngine (Pure Domain Unit Tests)', () => {
  let engine: WeeklyDigestEngine;

  beforeEach(() => {
    engine = new WeeklyDigestEngine();
  });

  it('should return null when weekly digest is disabled (Arrange-Act-Assert)', () => {
    // Arrange
    const refDate = new Date('2026-12-03T12:00:00Z');
    const events = [
      {
        id: 1,
        productId: 5,
        type: 'score_change' as const,
        severity: 'info' as const,
        title: 'Quality score increased: Oat Drink',
        createdAt: new Date('2026-12-02T10:00:00Z'),
      },
    ];

    // Act
    const result = engine.buildWeeklyDigest(1, false, events, refDate);

    // Assert
    expect(result).toBeNull();
  });

  it('should return null for empty weeks so nothing is sent', () => {
    // Arrange
    const refDate = new Date('2026-12-03T12:00:00Z');
    const oldOrDigestEvents = [
      {
        id: 1,
        productId: 5,
        type: 'score_change' as const,
        severity: 'info' as const,
        title: 'Old change',
        createdAt: new Date('2026-11-15T10:00:00Z'),
      },
      {
        id: 2,
        productId: null,
        type: 'weekly_digest' as const,
        severity: 'info' as const,
        title: 'Previous digest',
        createdAt: new Date('2026-12-01T10:00:00Z'),
      },
    ];

    // Act
    const result = engine.buildWeeklyDigest(1, true, oldOrDigestEvents, refDate);

    // Assert
    expect(result).toBeNull();
  });

  it('should summarize qualifying events inside the 7-day window', () => {
    // Arrange
    const refDate = new Date('2026-12-03T12:00:00Z');
    const events = [
      {
        id: 10,
        productId: 4,
        type: 'score_change' as const,
        severity: 'info' as const,
        title: 'Quality score increased: Oat Milk',
        createdAt: new Date('2026-12-02T09:00:00Z'),
      },
      {
        id: 11,
        productId: 8,
        type: 'cert_expiry' as const,
        severity: 'warning' as const,
        title: 'Certification expiry alert: Greek Yogurt',
        createdAt: new Date('2026-12-01T09:00:00Z'),
      },
      {
        id: 12,
        productId: 9,
        type: 'product_status' as const,
        severity: 'critical' as const,
        title: 'Safety ban alert: Crispy Chips',
        createdAt: new Date('2026-11-30T09:00:00Z'),
      },
    ];

    // Act
    const result = engine.buildWeeklyDigest(7, true, events, refDate);

    // Assert
    expect(result).not.toBeNull();
    expect(result?.totalEvents).toBe(3);
    expect(result?.highestSeverity).toBe('critical');
    expect(result?.counts).toEqual({
      scoreChanges: 1,
      labelChanges: 0,
      recallsAndStatus: 1,
      certExpiries: 1,
    });
    expect(result?.sourceRef).toBe('weekly_digest:7:2026-12-03');
    expect(result?.highlights).toHaveLength(3);
    expect(result?.headline).toBe('Weekly Watchlist Digest: 3 updates (2026-12-03)');
    expect(result?.summaryText).toContain(
      '1 recall or status alert, 1 score update, and 1 certification expiry notice.',
    );
  });
});
