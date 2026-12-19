/**
 * Parses the Supabase Management API logs response from the auth email hook
 * monitor workflow and summarizes `send-email-hook: background send failed`
 * entries without leaking recipient email addresses into public issues or logs.
 *
 * The query is run by .github/workflows/auth-email-hook-monitor.yml against the
 * project's ClickHouse `logs` table:
 *
 *   select toString(timestamp) as ts, event_message
 *   from logs
 *   where source = 'function_logs'
 *     and event_message ilike '%send-email-hook: background send failed%'
 *   order by timestamp desc
 *   limit 1000
 *
 * Usage:
 *   node scripts/ci/auth-email-hook-log-check.mjs \
 *     --input hook-logs.json \
 *     --window-start 2026-12-19T00:00:00Z \
 *     --window-end 2026-12-19T12:00:00Z \
 *     --summary hook-summary.md \
 *     --github-output "$GITHUB_OUTPUT"
 */

import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gu;
const MAX_MESSAGE_LENGTH = 300;
const MAX_UNIQUE_MESSAGES = 10;

/**
 * Replaces anything that looks like an email address with a placeholder.
 *
 * @param {unknown} value - Text to sanitize.
 * @returns {string} Sanitized text.
 */
export function redactEmails(value) {
  return String(value ?? "").replace(EMAIL_PATTERN, "<redacted-email>");
}

/**
 * Normalizes one row from the Supabase logs API. Depending on the endpoint
 * version, rows may be objects with named columns or positional arrays.
 *
 * @param {unknown} row - Raw log row.
 * @returns {{timestamp: string, message: string}} Normalized fields.
 */
function rowFields(row) {
  if (Array.isArray(row)) {
    return {
      timestamp: String(row[0] ?? ""),
      message: String(row[1] ?? ""),
    };
  }
  if (row && typeof row === "object") {
    const typed = /** @type {Record<string, unknown>} */ (row);
    return {
      timestamp: String(typed.ts ?? typed.timestamp ?? ""),
      message: String(typed.event_message ?? typed.message ?? ""),
    };
  }
  return { timestamp: "", message: "" };
}

/**
 * Extracts and sanitizes background-send failures from a logs API response.
 *
 * @param {unknown} response - Parsed JSON from the logs API.
 * @returns {Array<{timestamp: string, message: string}>} Newest-first failures.
 */
export function extractFailures(response) {
  const rows = Array.isArray(response)
    ? response
    : /** @type {{result?: unknown}} */ (response ?? {}).result;
  if (!Array.isArray(rows)) {
    throw new Error(
      "Unexpected Supabase logs response: expected an array or a `result` array",
    );
  }

  return rows
    .map(rowFields)
    .filter(({ message }) => /background send failed/iu.test(message))
    .map(({ timestamp, message }) => {
      const sanitized = redactEmails(message).replace(/\s+/gu, " ").trim();
      return {
        timestamp,
        message:
          sanitized.length > MAX_MESSAGE_LENGTH
            ? `${sanitized.slice(0, MAX_MESSAGE_LENGTH)}…`
            : sanitized,
      };
    })
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

/**
 * Builds a compact, redacted markdown summary of the failures.
 *
 * @param {Array<{timestamp: string, message: string}>} failures - Failures.
 * @param {{windowStart?: string, windowEnd?: string}} [window] - Query window.
 * @returns {{markdown: string, failureCount: number, latest: string, uniqueMessages: number}} Summary.
 */
export function summarizeFailures(
  failures,
  { windowStart = "", windowEnd = "" } = {},
) {
  const messageCounts = new Map();
  for (const failure of failures) {
    messageCounts.set(
      failure.message,
      (messageCounts.get(failure.message) ?? 0) + 1,
    );
  }

  const topMessages = Array.from(messageCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_UNIQUE_MESSAGES);

  const lines = [
    "## Auth email hook background send check",
    "",
    `- Window (UTC): ${windowStart || "unknown"} → ${windowEnd || "unknown"}`,
    `- Background send failures: **${failures.length}**`,
    `- Latest failure (UTC): ${failures[0]?.timestamp || "none"}`,
    "",
  ];

  if (failures.length === 0) {
    lines.push(
      "No `send-email-hook: background send failed` entries were found.",
    );
  } else {
    lines.push("Sanitized error messages (email addresses redacted):", "");
    for (const [message, count] of topMessages) {
      lines.push(`- **${count}×** \`${message.replaceAll("`", "'")}\``);
    }
    const remaining = messageCounts.size - topMessages.length;
    if (remaining > 0) {
      lines.push(`- …and ${remaining} more distinct message(s).`);
    }
  }

  return {
    markdown: `${lines.join("\n")}\n`,
    failureCount: failures.length,
    latest: failures[0]?.timestamp ?? "",
    uniqueMessages: messageCounts.size,
  };
}

/**
 * Parses `--key value` CLI arguments.
 *
 * @param {string[]} argv - Arguments after the script path.
 * @returns {Record<string, string>} Parsed options.
 */
function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!key?.startsWith("--") || value === undefined) {
      throw new Error(`Invalid argument near "${key ?? ""}"`);
    }
    options[key.slice(2)] = value;
  }
  return options;
}

/**
 * CLI entry point: reads the logs response, writes the sanitized summary and
 * GitHub Actions outputs, and echoes the summary.
 *
 * @returns {void}
 */
function main() {
  const options = parseArgs(process.argv.slice(2));
  const inputPath = options.input ?? "hook-logs.json";
  const response = JSON.parse(readFileSync(inputPath, "utf8"));
  const failures = extractFailures(response);
  const windowStart = options["window-start"] ?? "";
  const windowEnd = options["window-end"] ?? "";
  const summary = summarizeFailures(failures, { windowStart, windowEnd });

  if (options.summary) {
    writeFileSync(options.summary, summary.markdown);
  }
  if (options["github-output"]) {
    const outputs = [
      `failure_count=${summary.failureCount}`,
      `latest_failure=${summary.latest}`,
      `unique_messages=${summary.uniqueMessages}`,
      `window_start=${windowStart}`,
      `window_end=${windowEnd}`,
    ];
    appendFileSync(options["github-output"], `${outputs.join("\n")}\n`);
  }
  process.stdout.write(summary.markdown);
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (invokedDirectly) {
  main();
}
