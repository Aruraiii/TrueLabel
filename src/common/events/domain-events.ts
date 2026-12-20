// Domain events for synchronous cache invalidation and non-blocking side effects
export const DOMAIN_EVENTS = {
  PRODUCT_CHANGED: 'truelabel.product.changed',
  PRODUCT_DELETED: 'truelabel.product.deleted',
  RULES_CHANGED: 'truelabel.rules.changed',
  SCORING_CHANGED: 'truelabel.scoring.changed',
  DOCUMENT_CHANGED: 'truelabel.document.changed',
  REVIEW_CHANGED: 'truelabel.review.changed',
  REPORT_CONFIRMED: 'truelabel.report.confirmed',
  REPORT_CHANGED: 'truelabel.report.changed',
  PREFERENCE_CHANGED: 'truelabel.preference.changed',
  RECALL_CHANGED: 'truelabel.recall.changed',
} as const;

export interface ProductChangedEvent {
  productId: number;
  reason: 'create' | 'update' | 'archive' | 'ban' | 'unban' | 'score_sync';
}

export interface ProductDeletedEvent {
  productId: number;
}

export interface RulesChangedEvent {
  ruleId?: number;
}

export interface ScoringChangedEvent {
  reason: 'weights_updated' | 'recalculate_all';
}

export interface DocumentChangedEvent {
  documentId: number;
  manufacturerId: number;
  status?: string;
}

export interface ReviewChangedEvent {
  productId: number;
}

export interface ReportChangedEvent {
  productId: number;
  reportId?: number;
}

/**
 * Emitted when a food recall or safety advisory is issued or closed (Feature F08).
 * Listeners: AppCacheService (invalidation), FoodScoreService (rescore), and future N2 (retroactive intake scan).
 */
export interface RecallChangedEvent {
  alertId: number;
  referenceCode: string;
  productId: number;
  batchCode?: string | null;
  alertType: 'recall' | 'advisory';
  severity: 'critical' | 'warning' | 'info';
  status: 'open' | 'closed';
  action: 'issued' | 'closed';
  reason: string;
  affectedStartDate?: string | null;
  affectedEndDate?: string | null;
}

export interface PreferenceChangedEvent {
  userId: number;
}
