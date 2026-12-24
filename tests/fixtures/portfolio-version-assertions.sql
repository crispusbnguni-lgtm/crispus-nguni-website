\set ON_ERROR_STOP on
INSERT INTO "PortfolioSite" ("id", "published") VALUES ('site-a', true), ('site-b', true);
INSERT INTO "Education" ("id", "portfolioId", "institution", "degree", "sortOrder") VALUES ('e1', 'site-a', 'Original University', 'Degree', 0);
INSERT INTO "PortfolioEntry" ("id", "portfolioId", "kind", "title", "visible", "sortOrder") VALUES ('a1', 'site-a', 'AWARD', 'Public award', true, 0), ('a2', 'site-a', 'AWARD', 'Private award', false, 1);
SELECT publish_portfolio_content('site-a', NULL);
DO $$
DECLARE rev INTEGER; snap JSONB;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class WHERE relname IN ('PortfolioEntry', 'PortfolioDailyView', 'PortfolioCredentialReview') AND NOT relrowsecurity) THEN RAISE EXCEPTION 'Row security disabled'; END IF;
  IF has_function_privilege('anon', 'public.publish_portfolio_content(text,integer)', 'EXECUTE') OR has_function_privilege('authenticated', 'public.publish_portfolio_content(text,integer)', 'EXECUTE') THEN RAISE EXCEPTION 'Publishing function exposed to API roles'; END IF;
  SELECT "contentRevision", "publishedSnapshot" INTO rev, snap FROM "PortfolioSite" WHERE id = 'site-a';
  IF snap->'education'->0->>'institution' <> 'Original University' THEN RAISE EXCEPTION 'Initial education missing'; END IF;
  IF jsonb_array_length(snap->'additionalEntries') <> 1 THEN RAISE EXCEPTION 'Private entry leaked'; END IF;
  UPDATE "Education" SET "institution" = 'Draft University' WHERE id = 'e1';
  IF NOT (SELECT "contentDraftDirty" FROM "PortfolioSite" WHERE id = 'site-a') THEN RAISE EXCEPTION 'Draft not marked'; END IF;
  IF (SELECT "publishedSnapshot"->'education'->0->>'institution' FROM "PortfolioSite" WHERE id = 'site-a') <> 'Original University' THEN RAISE EXCEPTION 'Draft changed live content'; END IF;
  IF publish_portfolio_content('site-a', rev) THEN RAISE EXCEPTION 'Stale publication accepted'; END IF;
  SELECT "contentRevision" INTO rev FROM "PortfolioSite" WHERE id = 'site-a';
  IF NOT publish_portfolio_content('site-a', rev) THEN RAISE EXCEPTION 'Publication rejected'; END IF;
  IF (SELECT "publishedEducationSearch" FROM "PortfolioSite" WHERE id = 'site-a') NOT LIKE '%Draft University%' THEN RAISE EXCEPTION 'Search projection stale'; END IF;
  IF (SELECT "publishedSnapshot" IS NOT NULL FROM "PortfolioSite" WHERE id = 'site-b') THEN RAISE EXCEPTION 'Cross-account snapshot changed'; END IF;
END $$;
