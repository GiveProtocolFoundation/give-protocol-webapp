/**
 * Object extractor for the Schema Drift Check workflow (functions, triggers,
 * RLS policies).
 *
 * The table check (extract-tables.mjs) cannot see logic. GIV-972 showed why
 * that matters: production carried backend-era functions and triggers that no
 * migration in this repository created, including a sign-up trigger that
 * granted the admin role, and the table diff stayed empty throughout.
 *
 *   - expected:  node scripts/ci/extract-objects.mjs --dir supabase/migrations
 *   - actual:    node scripts/ci/extract-objects.mjs --catalog catalog.json
 *
 * The expected side replays migrations in filename order: CREATE adds an
 * object, DROP removes it, DROP TABLE removes the table's triggers and
 * policies, ALTER ... RENAME renames. The actual side reads the JSON rows
 * returned by scripts/ci/catalog-objects.sql.
 *
 * Emits one key per line, sorted:
 *   function:<schema>.<name>
 *   trigger:<schema>.<table>.<name>
 *   policy:<schema>.<table>.<name>
 * Overloads share one function key. Names longer than 63 bytes are truncated
 * the way Postgres truncates identifiers, so both sides agree.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const NAMEDATALEN_MAX = 63;

/**
 * Truncates an identifier to the 63-byte limit Postgres applies.
 *
 * @param {string} name - Identifier without quotes.
 * @returns {string} The identifier as Postgres stores it.
 */
export function truncateIdent(name) {
  const bytes = Buffer.from(name, "utf8");
  if (bytes.length <= NAMEDATALEN_MAX) return name;
  let end = NAMEDATALEN_MAX;
  // Do not cut a multi-byte character in half.
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end -= 1;
  return bytes.subarray(0, end).toString("utf8");
}

/**
 * Normalizes one identifier: strips double quotes, keeps case of quoted
 * names, lower-cases unquoted names.
 *
 * @param {string} raw - Identifier as written in SQL.
 * @returns {string} Normalized identifier.
 */
export function ident(raw) {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return truncateIdent(trimmed.slice(1, -1).replace(/""/g, '"'));
  }
  return truncateIdent(trimmed.toLowerCase());
}

/**
 * Splits a possibly schema-qualified name into schema and name.
 *
 * @param {string} raw - e.g. `public.foo`, `"auth"."users"`, `foo`.
 * @returns {{schema: string, name: string}} Parts, schema defaulting to public.
 */
export function qualified(raw) {
  const parts = raw.match(/"(?:[^"]|"")*"|[^.\s]+/g) ?? [raw];
  if (parts.length >= 2) {
    return { schema: ident(parts[0]), name: ident(parts[1]) };
  }
  return { schema: "public", name: ident(parts[0]) };
}

/**
 * Removes SQL line and block comments.
 *
 * @param {string} content - SQL text.
 * @returns {string} SQL without comments.
 */
export function stripComments(content) {
  return content.replace(/--.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
}

const NAME = String.raw`(?:"(?:[^"]|"")*"|[A-Za-z_][A-Za-z0-9_$]*)`;
const QNAME = String.raw`${NAME}(?:\s*\.\s*${NAME})?`;

/**
 * Builds the regex that finds every statement this extractor understands.
 *
 * @returns {RegExp} A global, case-insensitive regex with named groups.
 */
function statementRegex() {
  return new RegExp(
    [
      String.raw`CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?<cfn>${QNAME})\s*\(`,
      String.raw`DROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?(?<dfn>${QNAME}(?:\s*\([^)]*\))?(?:\s*,\s*${QNAME}(?:\s*\([^)]*\))?)*)`,
      String.raw`ALTER\s+FUNCTION\s+(?<afn>${QNAME})(?:\s*\([^)]*\))?\s+RENAME\s+TO\s+(?<afnto>${NAME})`,
      String.raw`CREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\s+(?<ctg>${NAME})[\s\S]*?\bON\s+(?<ctgt>${QNAME})`,
      String.raw`DROP\s+TRIGGER\s+(?:IF\s+EXISTS\s+)?(?<dtg>${NAME})\s+ON\s+(?<dtgt>${QNAME})`,
      String.raw`CREATE\s+POLICY\s+(?<cpo>${NAME})\s+ON\s+(?<cpot>${QNAME})`,
      String.raw`DROP\s+POLICY\s+(?:IF\s+EXISTS\s+)?(?<dpo>${NAME})\s+ON\s+(?<dpot>${QNAME})`,
      String.raw`ALTER\s+POLICY\s+(?<apo>${NAME})\s+ON\s+(?<apot>${QNAME})\s+RENAME\s+TO\s+(?<apoto>${NAME})`,
      String.raw`DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?<dtb>${QNAME})`,
      String.raw`ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?<atb>${QNAME})\s+RENAME\s+TO\s+(?<atbto>${NAME})`,
    ].join("|"),
    "gi",
  );
}

/**
 * Splits a DROP FUNCTION target list into function names.
 *
 * @param {string} list - e.g. `a(uuid), public.b()`.
 * @returns {string[]} Qualified names without argument lists.
 */
function dropFunctionTargets(list) {
  return list
    .replace(/\([^)]*\)/g, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Re-keys every trigger and policy of a renamed table.
 *
 * @param {Set<string>} objects - Current object keys, mutated in place.
 * @param {string} schema - Table schema.
 * @param {string} from - Old table name.
 * @param {string} to - New table name.
 */
function renameTable(objects, schema, from, to) {
  for (const key of Array.from(objects)) {
    for (const kind of ["trigger", "policy"]) {
      const prefix = `${kind}:${schema}.${from}.`;
      if (key.startsWith(prefix)) {
        objects.delete(key);
        objects.add(`${kind}:${schema}.${to}.${key.slice(prefix.length)}`);
      }
    }
  }
}

/**
 * Removes every trigger and policy that belonged to a dropped table.
 *
 * @param {Set<string>} objects - Current object keys, mutated in place.
 * @param {string} schema - Table schema.
 * @param {string} table - Table name.
 */
function dropTable(objects, schema, table) {
  for (const key of Array.from(objects)) {
    if (
      key.startsWith(`trigger:${schema}.${table}.`) ||
      key.startsWith(`policy:${schema}.${table}.`)
    ) {
      objects.delete(key);
    }
  }
}

/**
 * Applies one migration's statements to the running object set.
 *
 * @param {Set<string>} objects - Current object keys, mutated in place.
 * @param {string} sql - Migration text.
 */
export function applyMigration(objects, sql) {
  const re = statementRegex();
  const cleaned = stripComments(sql);
  let m = null;
  while ((m = re.exec(cleaned)) !== null) {
    const g = m.groups;
    if (g.cfn) {
      const q = qualified(g.cfn);
      objects.add(`function:${q.schema}.${q.name}`);
    } else if (g.dfn) {
      for (const target of dropFunctionTargets(g.dfn)) {
        const q = qualified(target);
        objects.delete(`function:${q.schema}.${q.name}`);
      }
    } else if (g.afn) {
      const q = qualified(g.afn);
      objects.delete(`function:${q.schema}.${q.name}`);
      objects.add(`function:${q.schema}.${ident(g.afnto)}`);
    } else if (g.ctg) {
      const t = qualified(g.ctgt);
      objects.add(`trigger:${t.schema}.${t.name}.${ident(g.ctg)}`);
    } else if (g.dtg) {
      const t = qualified(g.dtgt);
      objects.delete(`trigger:${t.schema}.${t.name}.${ident(g.dtg)}`);
    } else if (g.cpo) {
      const t = qualified(g.cpot);
      objects.add(`policy:${t.schema}.${t.name}.${ident(g.cpo)}`);
    } else if (g.dpo) {
      const t = qualified(g.dpot);
      objects.delete(`policy:${t.schema}.${t.name}.${ident(g.dpo)}`);
    } else if (g.apo) {
      const t = qualified(g.apot);
      objects.delete(`policy:${t.schema}.${t.name}.${ident(g.apo)}`);
      objects.add(`policy:${t.schema}.${t.name}.${ident(g.apoto)}`);
    } else if (g.dtb) {
      const t = qualified(g.dtb);
      dropTable(objects, t.schema, t.name);
    } else if (g.atb) {
      const t = qualified(g.atb);
      renameTable(objects, t.schema, t.name, ident(g.atbto));
    }
  }
}

/**
 * Replays every migration in a directory in filename order.
 *
 * @param {string} dir - Migrations directory.
 * @returns {string[]} Sorted object keys.
 */
export function expectedFromDir(dir) {
  const objects = new Set();
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    applyMigration(objects, readFileSync(join(dir, file), "utf8"));
  }
  return Array.from(objects).sort();
}

/**
 * Reads catalog rows ({kind, schema, tbl, name}) produced by
 * catalog-objects.sql. Accepts a bare array or a Management API response.
 *
 * @param {string} text - JSON text.
 * @returns {string[]} Sorted object keys.
 */
export function actualFromCatalog(text) {
  const rows = JSON.parse(text);
  const list = Array.isArray(rows) ? rows : (rows.result ?? []);
  const keys = new Set();
  for (const r of list) {
    const parts =
      r.kind === "function"
        ? [r.schema, r.name]
        : [r.schema, r.tbl, r.name];
    keys.add(`${r.kind}:${parts.map(truncateIdent).join(".")}`);
  }
  return Array.from(keys).sort();
}

const USAGE =
  "Usage: node scripts/ci/extract-objects.mjs --dir <migrations-dir> | --catalog <catalog.json>";

/**
 * Command-line entry point.
 *
 * @param {string[]} args - Process arguments after the script name.
 * @returns {string[]} Keys to print.
 */
export function main(args) {
  if (args.length !== 2 || !["--dir", "--catalog"].includes(args[0])) {
    console.error(USAGE);
    throw new Error(`Invalid arguments. ${USAGE}`);
  }
  return args[0] === "--dir"
    ? expectedFromDir(resolve(args[1]))
    : actualFromCatalog(readFileSync(resolve(args[1]), "utf8"));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const keys = main(process.argv.slice(2));
  process.stdout.write(keys.length ? `${keys.join("\n")}\n` : "");
}
