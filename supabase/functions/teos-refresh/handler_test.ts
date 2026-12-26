/**
 * Run with: deno test supabase/functions/teos-refresh
 */
import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { runStep, type StepOptions } from "./handler.ts";
import { readLines, unzipFirstFile } from "./irs-file.ts";

const FILE_NAME = "data.txt";
const TEXT = `\r\n\r\n${Array.from(
  { length: 50 },
  (_unused, index) =>
    `${String(index).padStart(9, "0")}|Charity ${index}|Boston|MA|United States|PC\r\n`,
).join("")}\r\n`;

interface Call {
  name: string;
  args: Record<string, unknown>;
}

/**
 * Build a zip the way the IRS does: one deflated file, sizes in the header
 * @param text - Contents of the file
 * @returns Zip bytes, followed by bytes that stand for the zip's directory
 */
async function zipOf(text: string): Promise<Uint8Array<ArrayBuffer>> {
  const deflated = new Uint8Array(
    await new Response(
      new Blob([text])
        .stream()
        .pipeThrough(new CompressionStream("deflate-raw")),
    ).arrayBuffer(),
  );
  const start = 30 + FILE_NAME.length;
  const zip = new Uint8Array(start + deflated.length + 40).fill(7);
  const view = new DataView(zip.buffer);
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, 8, true);
  view.setUint32(18, deflated.length, true);
  view.setUint16(26, FILE_NAME.length, true);
  view.setUint16(28, 0, true);
  zip.set(deflated, start);
  return zip;
}

/**
 * Split bytes into small network-like pieces
 * @param bytes - Bytes to split
 * @param size - Size of each piece
 * @returns The pieces
 */
async function* pieces(
  bytes: Uint8Array,
  size: number,
): AsyncGenerator<Uint8Array> {
  for (let at = 0; at < bytes.length; at += size) {
    yield await Promise.resolve(bytes.subarray(at, at + size));
  }
}

/**
 * Set up a step against a pretend database and IRS site
 * @param claim - What teos_refresh_claim returns, on top of a new run
 * @param version - Date of the files on the pretend IRS site
 * @returns Step options and the recorded database calls
 */
async function setUp(
  claim: Record<string, unknown>,
  version = "today",
): Promise<{ options: StepOptions; calls: Call[] }> {
  const zip = await zipOf(TEXT);
  const calls: Call[] = [];
  const run = {
    run_id: "run-1",
    run_stage: "pub78",
    run_offset: 0,
    run_pub78_version: null,
    run_revoc_version: null,
    last_pub78_version: null,
    last_revoc_version: null,
    ...claim,
  };
  const supabase = {
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      const data = name === "teos_refresh_claim" ? [run] : true;
      return Promise.resolve({ data, error: null });
    },
  } as unknown as SupabaseClient;
  const fetchFile = ((_url: string, init: RequestInit) =>
    Promise.resolve(
      new Response(init.method === "HEAD" ? null : zip, {
        headers: { "last-modified": version },
      }),
    )) as typeof fetch;
  return {
    options: { supabase, fetchFile, chunkBytes: 500, maxBytes: 1_000_000 },
    calls,
  };
}

/**
 * Pick the recorded calls of one database function
 * @param calls - Recorded calls
 * @param name - Function name
 * @returns Arguments of each call
 */
function argsOf(calls: Call[], name: string): Call["args"][] {
  return calls.filter((call) => call.name === name).map((call) => call.args);
}

Deno.test(
  "reads the zipped file in whole lines, whatever the piece size",
  async () => {
    const zip = await zipOf(TEXT);
    for (const size of [1, 29, 4096]) {
      const chunks = [];
      for await (const chunk of readLines(
        unzipFirstFile(pieces(zip, size)),
        0,
        300,
      )) {
        chunks.push(chunk);
      }
      assertEquals(chunks.map((chunk) => chunk.text).join(""), TEXT);
      assertEquals(chunks.at(-1)?.nextOffset, TEXT.length);
      assertEquals(
        chunks.map((chunk) => chunk.isLast).indexOf(true),
        chunks.length - 1,
      );
      assertEquals(
        chunks.slice(0, -1).every((chunk) => chunk.text.endsWith("\n")),
        true,
      );
    }
  },
);

Deno.test("fails on a download that is cut off or not a zip", async () => {
  const zip = await zipOf(TEXT);
  await assertRejects(() =>
    new Response(unzipFirstFile(pieces(zip.subarray(0, 100), 10))).text(),
  );
  const page = new TextEncoder().encode("<html>Service unavailable</html>  ");
  await assertRejects(() =>
    new Response(unzipFirstFile(pieces(page, 10))).text(),
  );
});

Deno.test(
  "a new run records the file dates and sends the file in order",
  async () => {
    const { options, calls } = await setUp({});
    await runStep(options);
    assertEquals(argsOf(calls, "teos_refresh_begin"), [
      { p_run: "run-1", p_pub78_version: "today", p_revoc_version: "today" },
    ]);
    const sent = argsOf(calls, "teos_refresh_append");
    assertEquals(sent.map((args) => args.p_chunk).join(""), TEXT);
    assertEquals(
      sent.slice(1).map((args) => args.p_offset),
      sent.slice(0, -1).map((args) => args.p_next_offset),
    );
    assertEquals(argsOf(calls, "teos_refresh_release"), [
      { p_run: "run-1", p_error: null },
    ]);
  },
);

Deno.test(
  "a later call continues at the saved position and stops at its limit",
  async () => {
    const from = TEXT.indexOf("000000010");
    const { options, calls } = await setUp({
      run_offset: from,
      run_pub78_version: "today",
    });
    await runStep({ ...options, maxBytes: 600 });
    const sent = argsOf(calls, "teos_refresh_append");
    assertEquals(sent[0].p_offset, from);
    assertEquals(
      TEXT.slice(from).startsWith(sent.map((args) => args.p_chunk).join("")),
      true,
    );
    assertEquals(sent.at(-1)?.p_is_last, false);
  },
);

Deno.test(
  "does not download files the last good run already loaded",
  async () => {
    const { options, calls } = await setUp({
      last_pub78_version: "today",
      last_revoc_version: "today",
    });
    await runStep(options);
    assertEquals(
      calls.map((call) => call.name),
      ["teos_refresh_claim", "teos_refresh_unchanged"],
    );
  },
);

Deno.test(
  "starts over when the IRS replaces a file during the download",
  async () => {
    const { options, calls } = await setUp(
      { run_offset: 500, run_pub78_version: "yesterday" },
      "today",
    );
    await runStep(options);
    assertEquals(argsOf(calls, "teos_refresh_append"), []);
    assertEquals(argsOf(calls, "teos_refresh_begin").length, 1);
    assertEquals(
      argsOf(calls, "teos_refresh_release")[0].p_error,
      "The IRS replaced the pub78 file during the download",
    );
  },
);
