-- Published snapshots isolate public pages from editable content rows.
-- These server-managed tables are accessed through the authenticated application.
ALTER TABLE "PortfolioEntry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PortfolioDailyView" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PortfolioSite"
  ADD COLUMN "publishedSnapshot" JSONB,
  ADD COLUMN "contentRevision" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "contentDraftDirty" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "publishedSkillSearch" TEXT,
  ADD COLUMN "publishedEducationSearch" TEXT,
  ADD COLUMN "publishedExperienceSearch" TEXT,
  ADD COLUMN "publishedProjectSearch" TEXT,
  ADD COLUMN "publishedServiceSearch" TEXT,
  ADD COLUMN "publishedTestimonialSearch" TEXT,
  ADD COLUMN "publishedInsightSearch" TEXT;
ALTER TABLE "PortfolioEntry"
  ADD COLUMN "verificationStatus" TEXT NOT NULL DEFAULT 'UNVERIFIED',
  ADD COLUMN "verifiedAt" TIMESTAMP(3);
CREATE TABLE "PortfolioCredentialReview" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "portfolioId" TEXT NOT NULL REFERENCES "PortfolioSite"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "entryId" TEXT NOT NULL, "reviewerId" TEXT NOT NULL,
  "decision" TEXT NOT NULL, "sourceUrl" TEXT NOT NULL, "note" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE "PortfolioCredentialReview" ENABLE ROW LEVEL SECURITY;
CREATE INDEX "PortfolioCredentialReview_portfolioId_entryId_createdAt_idx"
  ON "PortfolioCredentialReview"("portfolioId", "entryId", "createdAt");

CREATE FUNCTION publish_portfolio_content(p_id TEXT, expected_revision INTEGER)
RETURNS BOOLEAN LANGUAGE plpgsql AS $$
DECLARE snapshot JSONB; revision INTEGER;
BEGIN
  SELECT "contentRevision" INTO revision FROM "PortfolioSite" WHERE "id" = p_id FOR UPDATE;
  IF NOT FOUND OR (expected_revision IS NOT NULL AND revision <> expected_revision) THEN RETURN false; END IF;
  SELECT jsonb_build_object(
    'services', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r."id", 'title', r."title", 'description', r."description", 'icon', r."icon", 'price', r."price", 'link', r."link") ORDER BY r."sortOrder", r."id") FROM "Service" r WHERE r."portfolioId" = p_id), '[]'::jsonb),
    'experiences', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r."id", 'jobTitle', r."jobTitle", 'company', r."company", 'employmentType', r."employmentType", 'location', r."location", 'startDate', r."startDate", 'endDate', r."endDate", 'current', r."current", 'description', r."description", 'sortOrder', r."sortOrder") ORDER BY r."sortOrder", r."id") FROM "Experience" r WHERE r."portfolioId" = p_id), '[]'::jsonb),
    'education', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r."id", 'institution', r."institution", 'degree', r."degree", 'field', r."field", 'location', r."location", 'startDate', r."startDate", 'endDate', r."endDate", 'current', r."current", 'description', r."description", 'sortOrder', r."sortOrder") ORDER BY r."sortOrder", r."id") FROM "Education" r WHERE r."portfolioId" = p_id), '[]'::jsonb),
    'skills', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r."id", 'name', r."name", 'category', r."category", 'level', r."level", 'description', r."description", 'sortOrder', r."sortOrder") ORDER BY r."sortOrder", r."id") FROM "Skill" r WHERE r."portfolioId" = p_id), '[]'::jsonb),
    'projects', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r."id", 'title', r."title", 'description', r."description", 'image', r."image", 'link', r."link", 'category', r."category", 'technologies', r."technologies", 'featured', r."featured", 'sortOrder', r."sortOrder") ORDER BY r."sortOrder", r."id") FROM "Project" r WHERE r."portfolioId" = p_id), '[]'::jsonb),
    'testimonials', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r."id", 'name', r."name", 'role', r."role", 'company', r."company", 'message', r."message", 'image', r."image", 'rating', r."rating", 'featured', r."featured", 'sortOrder', r."sortOrder") ORDER BY r."sortOrder", r."id") FROM "Testimonial" r WHERE r."portfolioId" = p_id), '[]'::jsonb),
    'insights', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r."id", 'title', r."title", 'slug', r."slug", 'excerpt', r."excerpt", 'content', r."content", 'coverImage', r."coverImage", 'category', r."category", 'published', r."published", 'featured', r."featured", 'publishedAt', r."publishedAt", 'sortOrder', r."sortOrder") ORDER BY r."featured" DESC, r."sortOrder", r."publishedAt" DESC, r."id") FROM "Insight" r WHERE r."portfolioId" = p_id AND r."published" = true), '[]'::jsonb),
    'additionalEntries', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r."id", 'kind', r."kind", 'title', r."title", 'organization', r."organization", 'description', r."description", 'date', r."date", 'url', r."url", 'imageUrl', r."imageUrl", 'altText', r."altText", 'verificationStatus', r."verificationStatus", 'verifiedAt', r."verifiedAt", 'project', (SELECT jsonb_build_object('title', p."title") FROM "Project" p WHERE p."id" = r."projectId" AND p."portfolioId" = p_id)) ORDER BY r."sortOrder", r."id") FROM "PortfolioEntry" r WHERE r."portfolioId" = p_id AND r."visible" = true), '[]'::jsonb)
  ) INTO snapshot;
  UPDATE "PortfolioSite" SET "publishedSnapshot" = snapshot, "contentDraftDirty" = false,
    "publishedSkillSearch" = (SELECT string_agg(concat_ws(' ', x->>'name', x->>'category', x->>'description'), E'\n') FROM jsonb_array_elements(snapshot->'skills') x),
    "publishedEducationSearch" = (SELECT string_agg(concat_ws(' ', x->>'institution', x->>'degree', x->>'field'), E'\n') FROM jsonb_array_elements(snapshot->'education') x),
    "publishedExperienceSearch" = (SELECT string_agg(concat_ws(' ', x->>'jobTitle', x->>'company', x->>'description'), E'\n') FROM jsonb_array_elements(snapshot->'experiences') x),
    "publishedProjectSearch" = (SELECT string_agg(concat_ws(' ', x->>'title', x->>'description', x->>'category', x->>'technologies'), E'\n') FROM jsonb_array_elements(snapshot->'projects') x),
    "publishedServiceSearch" = (SELECT string_agg(concat_ws(' ', x->>'title', x->>'description'), E'\n') FROM jsonb_array_elements(snapshot->'services') x),
    "publishedTestimonialSearch" = (SELECT string_agg(concat_ws(' ', x->>'name', x->>'role', x->>'company', x->>'message'), E'\n') FROM jsonb_array_elements(snapshot->'testimonials') x),
    "publishedInsightSearch" = (SELECT string_agg(concat_ws(' ', x->>'title', x->>'excerpt', x->>'category', x->>'content'), E'\n') FROM jsonb_array_elements(snapshot->'insights') x)
  WHERE "id" = p_id;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION publish_portfolio_content(TEXT, INTEGER) FROM PUBLIC;

CREATE FUNCTION mark_portfolio_content_draft() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE "PortfolioSite" SET "contentRevision" = "contentRevision" + 1,
      "contentDraftDirty" = "published" OR "contentDraftDirty" WHERE "id" = OLD."portfolioId";
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."portfolioId" IS DISTINCT FROM OLD."portfolioId" THEN
    RAISE EXCEPTION 'Portfolio ownership cannot be changed';
  END IF;
  UPDATE "PortfolioSite" SET "contentRevision" = "contentRevision" + 1,
    "contentDraftDirty" = "published" OR "contentDraftDirty" WHERE "id" = NEW."portfolioId";
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION mark_portfolio_content_draft() FROM PUBLIC;

CREATE TRIGGER "portfolio_content_draft_Service" BEFORE INSERT OR UPDATE OR DELETE ON "Service" FOR EACH ROW EXECUTE FUNCTION mark_portfolio_content_draft();
CREATE TRIGGER "portfolio_content_draft_Experience" BEFORE INSERT OR UPDATE OR DELETE ON "Experience" FOR EACH ROW EXECUTE FUNCTION mark_portfolio_content_draft();
CREATE TRIGGER "portfolio_content_draft_Education" BEFORE INSERT OR UPDATE OR DELETE ON "Education" FOR EACH ROW EXECUTE FUNCTION mark_portfolio_content_draft();
CREATE TRIGGER "portfolio_content_draft_Skill" BEFORE INSERT OR UPDATE OR DELETE ON "Skill" FOR EACH ROW EXECUTE FUNCTION mark_portfolio_content_draft();
CREATE TRIGGER "portfolio_content_draft_Project" BEFORE INSERT OR UPDATE OR DELETE ON "Project" FOR EACH ROW EXECUTE FUNCTION mark_portfolio_content_draft();
CREATE TRIGGER "portfolio_content_draft_Testimonial" BEFORE INSERT OR UPDATE OR DELETE ON "Testimonial" FOR EACH ROW EXECUTE FUNCTION mark_portfolio_content_draft();
CREATE TRIGGER "portfolio_content_draft_Insight" BEFORE INSERT OR UPDATE OR DELETE ON "Insight" FOR EACH ROW EXECUTE FUNCTION mark_portfolio_content_draft();
CREATE TRIGGER "portfolio_content_draft_PortfolioEntry" BEFORE INSERT OR UPDATE OR DELETE ON "PortfolioEntry" FOR EACH ROW EXECUTE FUNCTION mark_portfolio_content_draft();

-- Preserve the currently published version for existing portfolios.
SELECT publish_portfolio_content("id", NULL) FROM "PortfolioSite" WHERE "published" = true;
