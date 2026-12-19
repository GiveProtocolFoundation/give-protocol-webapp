/**
 * Tests for auth-email-hook-log-check.mjs. Run via: node --test scripts/ci/
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractFailures,
  redactEmails,
  summarizeFailures,
} from "./auth-email-hook-log-check.mjs";

test("extracts object rows, filters to background-send failures, newest first", () => {
  const failures = extractFailures({
    result: [
      {
        ts: "2026-12-19T10:00:00.000Z",
        event_message:
          "send-email-hook: background send failed: Resend API error 429: rate limited",
      },
      {
        ts: "2026-12-19T11:00:00.000Z",
        event_message: "send-email-hook: sent successfully, Resend ID: abc",
      },
      {
        ts: "2026-12-19T12:00:00.000Z",
        event_message:
          "send-email-hook: background send failed: Resend API error 401: invalid key",
      },
    ],
  });

  assert.deepEqual(
    failures.map((failure) => failure.timestamp),
    ["2026-12-19T12:00:00.000Z", "2026-12-19T10:00:00.000Z"],
  );
});

test("accepts positional array rows from older logs responses", () => {
  const failures = extractFailures([
    [
      "2026-12-19T12:00:00.000Z",
      "send-email-hook: background send failed: network timeout",
    ],
  ]);

  assert.equal(failures.length, 1);
  assert.equal(failures[0].timestamp, "2026-12-19T12:00:00.000Z");
});

test("redacts recipient email addresses from log messages", () => {
  assert.equal(
    redactEmails(
      "failed to send to donor@example.com and a.b+c@sub.example.org",
    ),
    "failed to send to <redacted-email> and <redacted-email>",
  );

  const failures = extractFailures({
    result: [
      {
        ts: "2026-12-19T12:00:00.000Z",
        event_message:
          "send-email-hook: background send failed: invalid to donor@example.com",
      },
    ],
  });
  assert.match(failures[0].message, /<redacted-email>/u);
  assert.doesNotMatch(failures[0].message, /donor@example\.com/u);
});

test("rejects a response without a result array", () => {
  assert.throws(
    () => extractFailures({ error: "nope" }),
    /expected an array or a `result` array/u,
  );
});

test("summarizes counts, window, and grouped messages", () => {
  const summary = summarizeFailures(
    [
      {
        timestamp: "2026-12-19T12:00:00.000Z",
        message: "send-email-hook: background send failed: 429",
      },
      {
        timestamp: "2026-12-19T11:00:00.000Z",
        message: "send-email-hook: background send failed: 429",
      },
      {
        timestamp: "2026-12-19T10:00:00.000Z",
        message: "send-email-hook: background send failed: 401",
      },
    ],
    {
      windowStart: "2026-12-19T00:00:00Z",
      windowEnd: "2026-12-19T12:00:00Z",
    },
  );

  assert.equal(summary.failureCount, 3);
  assert.equal(summary.latest, "2026-12-19T12:00:00.000Z");
  assert.equal(summary.uniqueMessages, 2);
  assert.match(summary.markdown, /Background send failures: \*\*3\*\*/u);
  assert.match(summary.markdown, /\*\*2×\*\*.*429/u);
  assert.match(
    summary.markdown,
    /Window \(UTC\): 2026-12-19T00:00:00Z → 2026-12-19T12:00:00Z/u,
  );
});

test("reports a clean window when there are no failures", () => {
  const summary = summarizeFailures([], {
    windowStart: "2026-12-19T00:00:00Z",
    windowEnd: "2026-12-19T12:00:00Z",
  });

  assert.equal(summary.failureCount, 0);
  assert.equal(summary.latest, "");
  assert.match(
    summary.markdown,
    /No `send-email-hook: background send failed`/u,
  );
});
