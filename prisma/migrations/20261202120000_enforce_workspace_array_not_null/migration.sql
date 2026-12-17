-- Tighten only the nine Prisma scalar-list columns whose model and application
-- contracts already require arrays. No rows or defaults are rewritten.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

-- Refuse an unexpected schema, default, pre-existing constraint, or NULL row.
-- This check runs inside the transaction. The ALTER statements also validate
-- nullability while holding the required table locks, so a concurrent NULL
-- write cannot slip between this check and the constraint change.
DO $migration_preflight$
DECLARE
  expected_column RECORD;
  column_type OID;
  column_is_not_null BOOLEAN;
  column_default TEXT;
  evaluated_default TEXT[];
  contains_null BOOLEAN;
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
    SELECT attribute.atttypid,
           attribute.attnotnull,
           pg_catalog.pg_get_expr(default_value.adbin, default_value.adrelid)
      INTO column_type, column_is_not_null, column_default
      FROM pg_catalog.pg_attribute AS attribute
      JOIN pg_catalog.pg_class AS relation
        ON relation.oid = attribute.attrelid
      JOIN pg_catalog.pg_namespace AS schema
        ON schema.oid = relation.relnamespace
      LEFT JOIN pg_catalog.pg_attrdef AS default_value
        ON default_value.adrelid = relation.oid
       AND default_value.adnum = attribute.attnum
     WHERE schema.nspname = 'public'
       AND relation.relname = expected_column.table_name
       AND relation.relkind IN ('r', 'p')
       AND attribute.attname = expected_column.column_name
       AND attribute.attnum > 0
       AND NOT attribute.attisdropped;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Expected column public.%.% is missing',
        expected_column.table_name, expected_column.column_name;
    END IF;

    IF column_type <> 'text[]'::regtype THEN
      RAISE EXCEPTION 'Expected public.%.% to have type text[]',
        expected_column.table_name, expected_column.column_name;
    END IF;

    IF column_is_not_null THEN
      RAISE EXCEPTION 'Expected public.%.% to be nullable before this migration',
        expected_column.table_name, expected_column.column_name;
    END IF;

    IF column_default IS NULL THEN
      RAISE EXCEPTION 'Expected public.%.% to retain its empty-array default',
        expected_column.table_name, expected_column.column_name;
    END IF;

    EXECUTE pg_catalog.format('SELECT (%s)::text[]', column_default)
      INTO evaluated_default;

    IF evaluated_default IS DISTINCT FROM ARRAY[]::text[] THEN
      RAISE EXCEPTION 'Expected public.%.% to default to an empty text array',
        expected_column.table_name, expected_column.column_name;
    END IF;

    EXECUTE pg_catalog.format(
      'SELECT EXISTS (SELECT 1 FROM %I.%I WHERE %I IS NULL LIMIT 1)',
      'public', expected_column.table_name, expected_column.column_name
    ) INTO contains_null;

    IF contains_null THEN
      RAISE EXCEPTION 'NULL data found in public.%.%; migration stopped without rewriting data',
        expected_column.table_name, expected_column.column_name;
    END IF;
  END LOOP;
END;
$migration_preflight$;

ALTER TABLE "public"."WorkspaceFinanceEvent"
  ALTER COLUMN "changedFields" SET NOT NULL;

ALTER TABLE "public"."NutritionProfile"
  ALTER COLUMN "dietaryPreferences" SET NOT NULL,
  ALTER COLUMN "culturalPreferences" SET NOT NULL,
  ALTER COLUMN "allergies" SET NOT NULL,
  ALTER COLUMN "intolerances" SET NOT NULL,
  ALTER COLUMN "healthCircumstances" SET NOT NULL;

ALTER TABLE "public"."NutritionFood"
  ALTER COLUMN "allergens" SET NOT NULL,
  ALTER COLUMN "ingredients" SET NOT NULL;

ALTER TABLE "public"."NutritionEvent"
  ALTER COLUMN "changedFields" SET NOT NULL;

-- Verify the resulting constraints and unchanged empty-array defaults before
-- committing the atomic migration.
DO $migration_postflight$
DECLARE
  expected_column RECORD;
  column_type OID;
  column_is_not_null BOOLEAN;
  column_default TEXT;
  evaluated_default TEXT[];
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
    SELECT attribute.atttypid,
           attribute.attnotnull,
           pg_catalog.pg_get_expr(default_value.adbin, default_value.adrelid)
      INTO column_type, column_is_not_null, column_default
      FROM pg_catalog.pg_attribute AS attribute
      JOIN pg_catalog.pg_class AS relation
        ON relation.oid = attribute.attrelid
      JOIN pg_catalog.pg_namespace AS schema
        ON schema.oid = relation.relnamespace
      LEFT JOIN pg_catalog.pg_attrdef AS default_value
        ON default_value.adrelid = relation.oid
       AND default_value.adnum = attribute.attnum
     WHERE schema.nspname = 'public'
       AND relation.relname = expected_column.table_name
       AND relation.relkind IN ('r', 'p')
       AND attribute.attname = expected_column.column_name
       AND attribute.attnum > 0
       AND NOT attribute.attisdropped;

    IF NOT FOUND OR column_type <> 'text[]'::regtype OR NOT column_is_not_null THEN
      RAISE EXCEPTION 'Post-migration definition check failed for public.%.%',
        expected_column.table_name, expected_column.column_name;
    END IF;

    IF column_default IS NULL THEN
      RAISE EXCEPTION 'Post-migration default check failed for public.%.%',
        expected_column.table_name, expected_column.column_name;
    END IF;

    EXECUTE pg_catalog.format('SELECT (%s)::text[]', column_default)
      INTO evaluated_default;

    IF evaluated_default IS DISTINCT FROM ARRAY[]::text[] THEN
      RAISE EXCEPTION 'Post-migration default check failed for public.%.%',
        expected_column.table_name, expected_column.column_name;
    END IF;
  END LOOP;
END;
$migration_postflight$;

COMMIT;
