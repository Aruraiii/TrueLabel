// Feature F07: Curated production batches for expiry, authenticity, recall, and cluster verification
import { SeedBatchDefinition } from './types';

export const SEED_FOOD_BATCHES: SeedBatchDefinition[] = [
  // 1. Valid active batch — Oatly Barista Edition Oat Drink
  {
    batchCode: 'OAT-2026-11A',
    productBarcode: '7394376311482',
    manufacturingDate: '2026-10-15',
    expiryDate: '2027-07-15',
    flaggedStatus: 'active',
    facilityLocation: 'Landskrona Aseptic Plant, Sweden',
    quantityUnits: 12000,
    notes: 'UHT aseptic fill line 2. Verified seal integrity prior to cold-port dispatch.',
  },

  // 2. Valid active batch (expiring soon window) — Aarong Dairy Pure Full Cream Milk
  {
    batchCode: 'AAR-2026-12A',
    productBarcode: '8941159000584',
    manufacturingDate: '2026-12-01',
    expiryDate: '2026-12-16',
    flaggedStatus: 'active',
    facilityLocation: 'Tejgaon Dairy Processing Unit, Dhaka',
    quantityUnits: 8500,
    notes: 'Pasteurized chilled batch. Maintain cold chain at 2-4 C.',
  },

  // 3. Valid active batch — Chobani Non-Fat Plain Greek Yogurt
  {
    batchCode: 'CHB-2026-11C',
    productBarcode: '089470001382',
    manufacturingDate: '2026-11-20',
    expiryDate: '2027-02-20',
    flaggedStatus: 'active',
    facilityLocation: 'Twin Falls Cultured Facility, ID',
    quantityUnits: 6400,
    notes: 'Live probiotic cultures verified >= 10^7 CFU/g at packaging.',
  },

  // 4. Valid active batch — Kikkoman Naturally Brewed Soy Sauce
  {
    batchCode: 'KIK-2026-08B',
    productBarcode: '4901515120152',
    manufacturingDate: '2026-08-01',
    expiryDate: '2028-08-01',
    flaggedStatus: 'active',
    facilityLocation: 'Noda Traditional Brewing Plant, Japan',
    quantityUnits: 15000,
    notes: 'Six-month natural Honjozo fermentation batch.',
  },

  // 5. Valid active batch — Amy's Organic Black Bean Chili
  {
    batchCode: 'AMY-2026-09D',
    productBarcode: '042272005017',
    manufacturingDate: '2026-09-10',
    expiryDate: '2028-03-10',
    flaggedStatus: 'active',
    facilityLocation: 'Santa Rosa Organic Cannery, CA',
    quantityUnits: 9200,
    notes: 'BPA-free lined cans, gluten-free allergen clearance verified.',
  },

  // 6. Expired batch — Barilla Spaghetti No. 5
  {
    batchCode: 'BAR-2024-05E',
    productBarcode: '8076800195057',
    manufacturingDate: '2024-05-01',
    expiryDate: '2026-05-01',
    flaggedStatus: 'active',
    facilityLocation: 'Parma Semolina Mill Line 4, Italy',
    quantityUnits: 18000,
    notes: 'Past best-before window. Should be pulled from retail shelves.',
  },

  // 7. Expired batch — Milk Vita Pasteurized Toned Milk
  {
    batchCode: 'MVT-2026-10E',
    productBarcode: '8941112001146',
    manufacturingDate: '2026-10-01',
    expiryDate: '2026-10-12',
    flaggedStatus: 'active',
    facilityLocation: 'Mirpur Cooperative Dairy Plant, Dhaka',
    quantityUnits: 4200,
    notes: 'Short shelf-life pasteurized milk lot — expired.',
  },

  // 8. Suspicious batch — PRAN Frooto Mango Fruit Drink (links to 3-report cluster in community.seed.ts)
  {
    batchCode: 'BATCH-FRT-2026-09',
    productBarcode: '0831730009403',
    manufacturingDate: '2026-09-05',
    expiryDate: '2027-05-05',
    flaggedStatus: 'suspicious',
    flagReason: 'Multiple consumer reports cited bulging cartons, fermented odor, and mold sediment on lot BATCH-FRT-2026-09. Under inspector laboratory review.',
    flaggedByName: 'Dr. Marcus Vance',
    facilityLocation: 'Narsingdi Beverage Bottling Plant, Bangladesh',
    quantityUnits: 20000,
    notes: 'Automated cluster investigation active across Dhaka retail outlets.',
  },

  // 9. Suspicious batch — Coca-Cola Original Taste (matches report CC-26-4412 in community.seed.ts)
  {
    batchCode: 'CC-26-4412',
    productBarcode: '5449000000996',
    manufacturingDate: '2026-07-12',
    expiryDate: '2027-01-12',
    flaggedStatus: 'suspicious',
    flagReason: 'Reported smudged neck date stamps and misaligned import stickers obscuring nutrition panel.',
    flaggedByName: 'Dr. Ananya Sen',
    facilityLocation: 'Bhaluka Bottling Line 1, Mymensingh',
    quantityUnits: 25000,
    notes: 'Pending label compliance verification at retail distributor.',
  },

  // 10. Recalled batch — Silk Unsweetened Pure Almond Milk (active inspector recall)
  {
    batchCode: 'SLK-2026-10R',
    productBarcode: '025293000988',
    manufacturingDate: '2026-10-02',
    expiryDate: '2027-04-02',
    flaggedStatus: 'recalled',
    flagReason: 'Voluntary Class I Recall: Possible undeclared dairy cross-contact detected on filling valve B3 during routine QA swab.',
    flaggedByName: 'Dr. Marcus Vance',
    facilityLocation: 'North American Plant Beverage Line B3',
    quantityUnits: 7500,
    notes: 'Immediate shelf withdrawal issued. Consumers with milk allergies must not consume.',
  },

  // 11. Recalled batch — PRAN Frooto Mango Fruit Drink (thermal seal failure recall)
  {
    batchCode: 'PRN-2026-08R',
    productBarcode: '0831730009403',
    manufacturingDate: '2026-08-18',
    expiryDate: '2027-02-18',
    flaggedStatus: 'recalled',
    flagReason: 'Statutory Safety Recall: Incomplete thermal pasteurization hold cycle detected on line 4; risk of microbial spoilage.',
    flaggedByName: 'Dr. Ananya Sen',
    facilityLocation: 'Narsingdi Beverage Bottling Plant, Bangladesh',
    quantityUnits: 14000,
    notes: 'Do not consume. Return unopened packs to point of purchase.',
  },

  // 12. Valid active batch — Barilla Spaghetti No. 5 (fresh replacement batch)
  {
    batchCode: 'BAR-2026-11A',
    productBarcode: '8076800195057',
    manufacturingDate: '2026-11-01',
    expiryDate: '2028-11-01',
    flaggedStatus: 'active',
    facilityLocation: 'Parma Semolina Mill Line 2, Italy',
    quantityUnits: 22000,
    notes: 'Verified moisture content < 12.5%; 100% durum wheat semolina.',
  },
];
