-- Feature F07: Food batches, manufacturing date, and expiry checker
BEGIN;

CREATE TABLE IF NOT EXISTS food_batches (
  id SERIAL PRIMARY KEY,
  "batchCode" VARCHAR(80) NOT NULL UNIQUE,
  "productId" INTEGER REFERENCES food_products(id) ON DELETE SET NULL,
  "manufacturerId" INTEGER NOT NULL DEFAULT 1,
  "productName" VARCHAR(200) NOT NULL,
  "productBrand" VARCHAR(150),
  "productBarcode" VARCHAR(64),
  "manufacturingDate" DATE NOT NULL,
  "expiryDate" DATE NOT NULL,
  "flaggedStatus" VARCHAR(30) NOT NULL DEFAULT 'active' CHECK ("flaggedStatus" IN ('active', 'recalled', 'suspicious')),
  "flagReason" TEXT,
  "flaggedById" INTEGER,
  "flaggedByName" VARCHAR(150),
  "flaggedAt" TIMESTAMP,
  "facilityLocation" VARCHAR(180),
  "quantityUnits" INTEGER,
  notes TEXT,
  "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_food_batches_code ON food_batches("batchCode");
CREATE INDEX IF NOT EXISTS idx_food_batches_product ON food_batches("productId");
CREATE INDEX IF NOT EXISTS idx_food_batches_manufacturer ON food_batches("manufacturerId");
CREATE INDEX IF NOT EXISTS idx_food_batches_barcode ON food_batches("productBarcode");
CREATE INDEX IF NOT EXISTS idx_food_batches_flagged_status ON food_batches("flaggedStatus");
CREATE INDEX IF NOT EXISTS idx_food_batches_expiry ON food_batches("expiryDate");

COMMIT;
