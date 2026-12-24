-- Additive. Existing published profiles remain unchanged.
ALTER TABLE "PortfolioSite"
  ADD COLUMN "profileDraft" JSONB,
  ADD COLUMN "profileDraftRevision" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "PortfolioEntry" (
  "id" TEXT NOT NULL,
  "portfolioId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "organization" TEXT,
  "description" TEXT,
  "date" TIMESTAMP(3),
  "url" TEXT,
  "imageUrl" TEXT,
  "altText" TEXT,
  "projectId" TEXT,
  "visible" BOOLEAN NOT NULL DEFAULT false,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PortfolioEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PortfolioEntry_portfolioId_kind_sortOrder_idx" ON "PortfolioEntry"("portfolioId", "kind", "sortOrder");
CREATE INDEX "PortfolioEntry_projectId_idx" ON "PortfolioEntry"("projectId");
ALTER TABLE "PortfolioEntry" ADD CONSTRAINT "PortfolioEntry_portfolioId_fkey" FOREIGN KEY ("portfolioId") REFERENCES "PortfolioSite"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PortfolioEntry" ADD CONSTRAINT "PortfolioEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PortfolioSite"
  ADD COLUMN "studioPreferences" JSONB,
  ADD COLUMN "analyticsEnabled" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "PortfolioDailyView" (
  "portfolioId" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "PortfolioDailyView_pkey" PRIMARY KEY ("portfolioId", "day")
);
ALTER TABLE "PortfolioDailyView" ADD CONSTRAINT "PortfolioDailyView_portfolioId_fkey"
  FOREIGN KEY ("portfolioId") REFERENCES "PortfolioSite"("id") ON DELETE CASCADE ON UPDATE CASCADE;
