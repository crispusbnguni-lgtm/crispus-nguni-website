-- Minimal pre-migration tables for exercising the versioning migration on PostgreSQL.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE TABLE "PortfolioSite" ("id" TEXT PRIMARY KEY, "published" BOOLEAN NOT NULL DEFAULT false);
CREATE TABLE "Service" ("id" TEXT PRIMARY KEY, "title" TEXT, "description" TEXT, "icon" TEXT, "price" TEXT, "link" TEXT, "sortOrder" INTEGER, "portfolioId" TEXT NOT NULL);
CREATE TABLE "Experience" ("id" TEXT PRIMARY KEY, "jobTitle" TEXT, "company" TEXT, "employmentType" TEXT, "location" TEXT, "startDate" TIMESTAMP(3), "endDate" TIMESTAMP(3), "current" BOOLEAN, "description" TEXT, "sortOrder" INTEGER, "portfolioId" TEXT NOT NULL);
CREATE TABLE "Education" ("id" TEXT PRIMARY KEY, "institution" TEXT, "degree" TEXT, "field" TEXT, "location" TEXT, "startDate" TIMESTAMP(3), "endDate" TIMESTAMP(3), "current" BOOLEAN, "description" TEXT, "sortOrder" INTEGER, "portfolioId" TEXT NOT NULL);
CREATE TABLE "Skill" ("id" TEXT PRIMARY KEY, "name" TEXT, "category" TEXT, "level" TEXT, "description" TEXT, "sortOrder" INTEGER, "portfolioId" TEXT NOT NULL);
CREATE TABLE "Project" ("id" TEXT PRIMARY KEY, "title" TEXT, "description" TEXT, "image" TEXT, "link" TEXT, "category" TEXT, "technologies" TEXT, "featured" BOOLEAN, "sortOrder" INTEGER, "portfolioId" TEXT NOT NULL);
CREATE TABLE "Testimonial" ("id" TEXT PRIMARY KEY, "name" TEXT, "role" TEXT, "company" TEXT, "message" TEXT, "image" TEXT, "rating" INTEGER, "featured" BOOLEAN, "sortOrder" INTEGER, "portfolioId" TEXT NOT NULL);
CREATE TABLE "Insight" ("id" TEXT PRIMARY KEY, "title" TEXT, "slug" TEXT, "excerpt" TEXT, "content" TEXT, "coverImage" TEXT, "category" TEXT, "published" BOOLEAN, "featured" BOOLEAN, "publishedAt" TIMESTAMP(3), "sortOrder" INTEGER, "portfolioId" TEXT NOT NULL);
CREATE TABLE "PortfolioEntry" ("id" TEXT PRIMARY KEY, "kind" TEXT, "title" TEXT, "organization" TEXT, "description" TEXT, "date" TIMESTAMP(3), "url" TEXT, "imageUrl" TEXT, "altText" TEXT, "projectId" TEXT, "visible" BOOLEAN, "sortOrder" INTEGER, "portfolioId" TEXT NOT NULL);
CREATE TABLE "PortfolioDailyView" ("portfolioId" TEXT, "day" TEXT, "count" INTEGER);
