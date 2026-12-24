DO $$
DECLARE role_name TEXT;
BEGIN
  REVOKE ALL ON FUNCTION publish_portfolio_content(TEXT, INTEGER) FROM PUBLIC;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'authenticator'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION publish_portfolio_content(TEXT, INTEGER) FROM %I', role_name);
    END IF;
  END LOOP;
END $$;
