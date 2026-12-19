-- Feature F08: Food recalls and safety alerts
BEGIN;

CREATE TABLE IF NOT EXISTS food_alerts (
  id SERIAL PRIMARY KEY,
  "referenceCode" VARCHAR(64) NOT NULL UNIQUE,
  "productId" INTEGER NOT NULL REFERENCES food_products(id) ON DELETE CASCADE,
  "productName" VARCHAR(200) NOT NULL,
  "productBrand" VARCHAR(150),
  "productBarcode" VARCHAR(64),
  "batchId" INTEGER,
  "batchCode" VARCHAR(80),
  "alertType" VARCHAR(20) NOT NULL DEFAULT 'recall' CHECK ("alertType" IN ('recall', 'advisory')),
  severity VARCHAR(20) NOT NULL DEFAULT 'warning' CHECK (severity IN ('critical', 'warning', 'info')),
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  title VARCHAR(200) NOT NULL,
  reason TEXT NOT NULL,
  guidance TEXT,
  "affectedStartDate" DATE,
  "affectedEndDate" DATE,
  "sourceReportRef" VARCHAR(64),
  "issuedById" INTEGER NOT NULL,
  "issuedByName" VARCHAR(150) NOT NULL,
  "issuedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedById" INTEGER,
  "closedByName" VARCHAR(150),
  "closedAt" TIMESTAMP,
  "closureNote" TEXT,
  "watchersNotifiedCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_food_alerts_reference ON food_alerts("referenceCode");
CREATE INDEX IF NOT EXISTS idx_food_alerts_product ON food_alerts("productId");
CREATE INDEX IF NOT EXISTS idx_food_alerts_batch_code ON food_alerts("batchCode");
CREATE INDEX IF NOT EXISTS idx_food_alerts_status ON food_alerts(status);
CREATE INDEX IF NOT EXISTS idx_food_alerts_severity ON food_alerts(severity);
CREATE INDEX IF NOT EXISTS idx_food_alerts_issued_at ON food_alerts("issuedAt");

COMMIT;
