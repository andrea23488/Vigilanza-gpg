-- Eseguito dal runner in un database in memoria, dentro una transazione.
DO $$
BEGIN
  IF current_setting('gpg.collaudo', true) IS DISTINCT FROM 'sintetico-01-08'
    OR inet_server_addr() IS NOT NULL
    OR to_regnamespace('gpg_test') IS NOT NULL
    OR to_regnamespace('auth') IS NOT NULL
    OR EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace)
    OR EXISTS (SELECT FROM pg_proc WHERE pronamespace = 'public'::regnamespace)
  THEN
    RAISE EXCEPTION 'Serve un database locale sintetico vuoto';
  END IF;
END $$;

CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role;
CREATE PUBLICATION supabase_realtime;
