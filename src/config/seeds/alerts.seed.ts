// Feature F08: Curated food recall and safety alert seed fixtures
import { SeedFoodAlertDefinition } from './types';

export const SEED_FOOD_ALERTS: SeedFoodAlertDefinition[] = [
  {
    referenceCode: 'RCL-20261120-SLK1',
    productBarcode: '025293000988',
    batchCode: 'SLK-2026-10R',
    alertType: 'recall',
    severity: 'critical',
    status: 'open',
    title: 'Class I recall for possible undeclared milk cross-contact',
    reason:
      'Routine QA swabbing on filling valve B3 detected trace dairy proteins in a lot labeled dairy-free. Consumers with milk allergies risk severe allergic reaction.',
    guidance:
      'Do not consume batch SLK-2026-10R. Return unopened cartons to your retailer or discard safely. If you already consumed it and notice allergic symptoms, seek medical help immediately.',
    affectedStartDate: '2026-10-01',
    affectedEndDate: '2026-10-05',
    issuedByName: 'Dr. Marcus Vance',
    issuedAt: '2026-11-20T09:15:00.000Z',
  },
  {
    referenceCode: 'RCL-20261122-PRN2',
    productBarcode: '0831730009403',
    batchCode: 'PRN-2026-08R',
    alertType: 'recall',
    severity: 'critical',
    status: 'open',
    title: 'Statutory recall for incomplete pasteurization hold cycle',
    reason:
      'Thermal process audit found line 4 pasteurizer dropped below the required hold temperature during production of lot PRN-2026-08R, creating spoilage and microbial risk.',
    guidance:
      'Do not drink affected bottles from batch PRN-2026-08R. Return unopened packs to point of purchase. If you feel unwell after consumption, contact a doctor promptly.',
    affectedStartDate: '2026-08-18',
    affectedEndDate: '2026-08-20',
    sourceReportRef: 'TL-20261118-FRT003C3',
    issuedByName: 'Dr. Ananya Sen',
    issuedAt: '2026-11-22T14:30:00.000Z',
  },
  {
    referenceCode: 'ADV-20261125-CCL3',
    productBarcode: '5449000000996',
    batchCode: 'CC-26-4412',
    alertType: 'advisory',
    severity: 'warning',
    status: 'open',
    title: 'Label compliance advisory for smudged date stamps',
    reason:
      'Retail inspections confirmed secondary import stickers obscuring per-100ml nutrition panels and smudged best-before ink on batch CC-26-4412.',
    guidance:
      'Verify readability of the printed expiry stamp before buying and report unreadable labels through the TrueLabel complaint portal.',
    affectedStartDate: '2026-07-10',
    affectedEndDate: '2026-07-15',
    sourceReportRef: 'TL-20261117-CC003C3',
    issuedByName: 'Dr. Ananya Sen',
    issuedAt: '2026-11-25T11:00:00.000Z',
  },
  {
    referenceCode: 'ADV-20261201-OAT4',
    productBarcode: '7394376311482',
    batchCode: null,
    alertType: 'advisory',
    severity: 'info',
    status: 'open',
    title: 'Cold-storage guidance after carton seal opening',
    reason:
      'Advisory reminder that opened cartons must remain refrigerated below 4 C and be consumed within 5 days to prevent separation and spoilage.',
    guidance:
      'Check carton cap seal intactness at purchase and note the opening date on the side panel.',
    issuedByName: 'Dr. Marcus Vance',
    issuedAt: '2026-12-01T08:00:00.000Z',
  },
  {
    referenceCode: 'RCL-20260910-BAR5',
    productBarcode: '8076800195057',
    batchCode: 'BAR-IT-8821',
    alertType: 'recall',
    severity: 'warning',
    status: 'closed',
    title: 'Outer carton crushing & inner film puncture withdrawal',
    reason:
      'Transit pallet mishandling damaged viewing windows on a subset of Barilla No. 5 boxes from shipment BAR-IT-8821.',
    guidance:
      'Affected retailers removed damaged boxes from sale; undamaged boxes remained safe to cook.',
    affectedStartDate: '2026-09-01',
    affectedEndDate: '2026-09-05',
    sourceReportRef: 'TL-20261118-BAR004D4',
    issuedByName: 'Dr. Marcus Vance',
    issuedAt: '2026-09-10T10:00:00.000Z',
    closedByName: 'Dr. Marcus Vance',
    closedAt: '2026-09-24T16:45:00.000Z',
    closureNote:
      'All affected transit cartons confirmed removed and replaced. Subsequent shipment inspection passed 100% integrity check.',
  },
];
