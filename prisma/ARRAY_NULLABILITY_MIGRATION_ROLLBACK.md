# Workspace array nullability rollback procedure

This procedure is for the forward-only migration
`20261202120000_enforce_workspace_array_not_null` only. Do not edit or delete
that migration after it has been applied. Prisma Migrate has no down-migration
command; a rollback must be a new, separately reviewed and authorized
forward migration so every environment keeps the same history.

## Decision and prerequisites

Use this rollback only if the Owner approves restoring nullable database
columns. First inspect application behavior and all environments. The Prisma
schema continues to model these fields as non-optional scalar lists, so dropping
the database constraints deliberately reintroduces a database/schema mismatch
and the possibility of NULL arrays. This is not a routine deployment rollback.

The prepared migration makes no data rewrites and preserves the existing empty
array defaults. Therefore, reverting its schema effect does not require
restoring data written by that migration. A database backup is still the only
recovery path for unrelated data loss, corruption, or other changes made after
the backup waiver; dropping NOT NULL cannot restore such data.

## Owner-authorized forward rollback migration SQL

Create a new timestamped migration directory only after separate Owner
authorization. Use the following SQL as its contents and verify the new
migration checksum before deployment:

```sql
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

ALTER TABLE "public"."WorkspaceFinanceEvent"
  ALTER COLUMN "changedFields" DROP NOT NULL;

ALTER TABLE "public"."NutritionProfile"
  ALTER COLUMN "dietaryPreferences" DROP NOT NULL,
  ALTER COLUMN "culturalPreferences" DROP NOT NULL,
  ALTER COLUMN "allergies" DROP NOT NULL,
  ALTER COLUMN "intolerances" DROP NOT NULL,
  ALTER COLUMN "healthCircumstances" DROP NOT NULL;

ALTER TABLE "public"."NutritionFood"
  ALTER COLUMN "allergens" DROP NOT NULL,
  ALTER COLUMN "ingredients" DROP NOT NULL;

ALTER TABLE "public"."NutritionEvent"
  ALTER COLUMN "changedFields" DROP NOT NULL;

DO $rollback_verification$
DECLARE
  expected_column RECORD;
  column_is_not_null BOOLEAN;
BEGIN
  FOR expected_column IN
    SELECT *
    FROM (VALUES
      ('WorkspaceFinanceEvent', 'changedFields'),
      ('NutritionProfile', 'dietaryPreferences'),
      ('NutritionProfile', 'culturalPreferences'),
      ('NutritionProfile', 'allergies'),
      ('NutritionProfile', 'intolerances'),
      ('NutritionProfile', 'healthCircumstances'),
      ('NutritionFood', 'allergens'),
      ('NutritionFood', 'ingredients'),
      ('NutritionEvent', 'changedFields')
    ) AS expected(table_name, column_name)
  LOOP
    SELECT attribute.attnotnull
      INTO column_is_not_null
      FROM pg_catalog.pg_attribute AS attribute
      JOIN pg_catalog.pg_class AS relation
        ON relation.oid = attribute.attrelid
      JOIN pg_catalog.pg_namespace AS namespace
        ON namespace.oid = relation.relnamespace
     WHERE namespace.nspname = 'public'
       AND relation.relname = expected_column.table_name
       AND relation.relkind IN ('r', 'p')
       AND attribute.attname = expected_column.column_name
       AND attribute.attnum > 0
       AND NOT attribute.attisdropped;

    IF NOT FOUND OR column_is_not_null THEN
      RAISE EXCEPTION 'Rollback verification failed for public.%.%',
        expected_column.table_name, expected_column.column_name;
    END IF;
  END LOOP;
END;
$rollback_verification$;

COMMIT;
```

The rollback retains each column's empty-array default. Do not manually update
`_prisma_migrations`; record the rollback as a new migration and deploy it
through the approved release procedure.
