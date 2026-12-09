-- Catalog side of the Schema Drift Check object comparison.
-- Run through the Supabase Management API (POST /v1/projects/{ref}/database/query);
-- feed the JSON result to: node scripts/ci/extract-objects.mjs --catalog <file>
--
-- Scope, matching what this repository's migrations own:
--   functions  public schema, excluding extension members
--   triggers   public tables, plus auth.users (sign-up hooks live there)
--   policies   public and storage schemas
-- Supabase-managed triggers in storage and auth are out of scope.
SELECT 'function' AS kind, n.nspname AS schema, NULL AS tbl, p.proname AS name
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND NOT EXISTS (
    SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e'
  )
UNION
SELECT 'trigger', n.nspname, c.relname, t.tgname
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE NOT t.tgisinternal
  AND (n.nspname = 'public' OR (n.nspname = 'auth' AND c.relname = 'users'))
UNION
SELECT 'policy', schemaname, tablename, policyname
FROM pg_policies
WHERE schemaname IN ('public', 'storage')
ORDER BY 1, 2, 3, 4;
