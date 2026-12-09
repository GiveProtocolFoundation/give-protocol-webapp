/**
 * Tests for extract-objects.mjs. Run via: node --test scripts/ci/
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  actualFromCatalog,
  applyMigration,
  ident,
  qualified,
  truncateIdent,
} from "./extract-objects.mjs";

/**
 * Replays a list of SQL snippets and returns the sorted keys.
 *
 * @param {...string} sqls - Migration texts in order.
 * @returns {string[]} Sorted object keys.
 */
function replay(...sqls) {
  const objects = new Set();
  for (const sql of sqls) applyMigration(objects, sql);
  return Array.from(objects).sort();
}

test("identifiers: quoted keep case, unquoted fold, schema defaults to public", () => {
  assert.equal(ident('"Users can read"'), "Users can read");
  assert.equal(ident("MyFunc"), "myfunc");
  assert.deepEqual(qualified('"auth"."users"'), {
    schema: "auth",
    name: "users",
  });
  assert.deepEqual(qualified("foo"), { schema: "public", name: "foo" });
});

test("identifiers longer than 63 bytes are truncated like Postgres", () => {
  const long = "a".repeat(70);
  assert.equal(truncateIdent(long).length, 63);
});

test("functions: create, drop with argument list, rename", () => {
  assert.deepEqual(
    replay(
      "CREATE OR REPLACE FUNCTION public.a(x uuid) RETURNS void AS $$ $$;",
      "CREATE FUNCTION b() RETURNS void AS $$ $$;",
      "CREATE FUNCTION c() RETURNS void AS $$ $$;",
      "DROP FUNCTION IF EXISTS public.a(uuid), b();",
      "ALTER FUNCTION c() RENAME TO d;",
    ),
    ["function:public.d"],
  );
});

test("triggers are keyed by table, including auth.users", () => {
  assert.deepEqual(
    replay(
      "CREATE TRIGGER on_x AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION f();",
      "CREATE TRIGGER t1 BEFORE UPDATE ON t FOR EACH ROW EXECUTE FUNCTION f();",
      "DROP TRIGGER IF EXISTS t1 ON public.t;",
    ),
    ["trigger:auth.users.on_x"],
  );
});

test("policies: create, drop, rename, and removal with their table", () => {
  assert.deepEqual(
    replay(
      'CREATE POLICY "Read own" ON public.p FOR SELECT USING (true);',
      "CREATE POLICY gone ON public.p USING (true);",
      "DROP POLICY IF EXISTS gone ON p;",
      'ALTER POLICY "Read own" ON p RENAME TO read_own;',
      "CREATE POLICY x ON public.dropped USING (true);",
      "DROP TABLE IF EXISTS dropped;",
    ),
    ["policy:public.p.read_own"],
  );
});

test("renaming a table re-keys its triggers and policies", () => {
  assert.deepEqual(
    replay(
      "CREATE POLICY pol ON old_t USING (true);",
      "CREATE TRIGGER trg BEFORE UPDATE ON old_t FOR EACH ROW EXECUTE FUNCTION f();",
      "ALTER TABLE old_t RENAME TO new_t;",
    ),
    ["policy:public.new_t.pol", "trigger:public.new_t.trg"],
  );
});

test("comments are ignored", () => {
  assert.deepEqual(
    replay("-- CREATE FUNCTION ghost() ...\n/* CREATE POLICY ghost ON t */"),
    [],
  );
});

test("catalog rows map to the same keys as the replay", () => {
  const rows = JSON.stringify([
    { kind: "function", schema: "public", tbl: null, name: "a" },
    { kind: "trigger", schema: "auth", tbl: "users", name: "on_x" },
    { kind: "policy", schema: "public", tbl: "p", name: "Read own" },
  ]);
  assert.deepEqual(actualFromCatalog(rows), [
    "function:public.a",
    "policy:public.p.Read own",
    "trigger:auth.users.on_x",
  ]);
});
