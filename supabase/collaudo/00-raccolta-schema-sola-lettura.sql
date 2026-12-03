-- Vigilanza GPG: raccolta metadati in sola lettura per il progetto isolato.
-- Eseguire dal SQL Editor del progetto di TEST dopo averne verificato il ref.
-- Non legge righe applicative, token, profili o dati personali.

-- 1) Identità server/schema/versioni ed estensioni rilevanti.
select current_database() as database_name, current_user as sql_role,
       current_setting('server_version') as postgres_version,
       current_setting('TimeZone') as database_timezone;
select extname, extversion from pg_extension order by extname;
select schema_name from information_schema.schemata
 where schema_name not in ('pg_catalog','information_schema','pg_toast')
 order by schema_name;

-- 2) Tabelle pubbliche: struttura, default, PK/FK/unique/check/exclusion.
select table_name, ordinal_position, column_name, data_type, udt_name,
       is_nullable, column_default
  from information_schema.columns
 where table_schema='public' order by table_name, ordinal_position;
select c.relname as table_name, co.conname, co.contype,
       pg_get_constraintdef(co.oid, true) as definition, co.convalidated
  from pg_constraint co join pg_class c on c.oid=co.conrelid
  join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' order by c.relname, co.conname;
select schemaname, tablename, indexname, indexdef
  from pg_indexes where schemaname='public' order by tablename,indexname;

-- 3) RLS, policy, grants: include ruoli client e service_role.
select n.nspname as schema_name, c.relname as table_name,
       c.relrowsecurity, c.relforcerowsecurity
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind in ('r','p','v','m')
 order by c.relname;
select schemaname, tablename, policyname, permissive, roles, cmd,
       qual, with_check from pg_policies
 where schemaname='public' order by tablename,policyname;
select table_schema, table_name, grantee, privilege_type
  from information_schema.role_table_grants
 where table_schema='public' order by table_name,grantee,privilege_type;
select routine_schema,routine_name,grantee,privilege_type
  from information_schema.routine_privileges
 where routine_schema='public' order by routine_name,grantee,privilege_type;

-- 4) Trigger e corpi funzione: necessario per valutare interferenze Importa.
select n.nspname as schema_name, c.relname as table_name, t.tgname,
       pg_get_triggerdef(t.oid,true) as trigger_definition,
       p.oid::regprocedure as function_signature,
       pg_get_functiondef(p.oid) as function_definition
  from pg_trigger t join pg_class c on c.oid=t.tgrelid
  join pg_namespace n on n.oid=c.relnamespace
  join pg_proc p on p.oid=t.tgfoid
 where not t.tgisinternal and n.nspname in ('public','gpg_test')
 order by n.nspname,c.relname,t.tgname;

-- 5) API SQL esposta: firme, sicurezza, search_path e definizioni.
select n.nspname as schema_name, p.oid::regprocedure as signature,
       pg_get_userbyid(p.proowner) as owner, p.prosecdef as security_definer,
       p.proconfig as function_settings, p.proacl as acl,
       pg_get_functiondef(p.oid) as definition
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','gpg_test')
 order by n.nspname,p.proname,p.oid::regprocedure::text;

-- 6) Realtime: la pubblicazione, membership e replica identity sono metadati.
select pubname,puballtables,pubinsert,pubupdate,pubdelete,pubtruncate
  from pg_publication order by pubname;
select pubname,schemaname,tablename from pg_publication_tables
 order by pubname,schemaname,tablename;
select n.nspname as schema_name,c.relname as table_name,c.relreplident
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind in ('r','p') order by c.relname;

-- 7) Solo conteggi/stato per audit dati, senza esportare contenuti.
-- Queste righe servono in particolare prima del passaggio multiplayer.
select to_regclass('public.partite_gioco') as partite_gioco,
       to_regclass('public.partite_gioco_stati_privati_v2') as legacy_state_v2,
       to_regclass('public.partite_gioco_stati_07') as state_07,
       to_regclass('public.partite_gioco_push_07') as push_07;
select 'turni' as tabella, count(*)::bigint as righe
  from public.turni;

