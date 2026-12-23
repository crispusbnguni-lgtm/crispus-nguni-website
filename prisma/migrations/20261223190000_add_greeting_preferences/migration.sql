ALTER TABLE "User"
  ADD COLUMN "greetingPreferences" JSONB,
  ADD COLUMN "greetingPreferencesRevision" INTEGER NOT NULL DEFAULT 0;
