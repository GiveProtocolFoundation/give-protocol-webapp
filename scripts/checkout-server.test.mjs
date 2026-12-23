/**
 * Starts the Express server in both modes and checks that every checkout path
 * comes with the security headers that netlify.toml sets.
 *
 * Run after `npm run build:spa`: node scripts/checkout-server.test.mjs
 */

import { spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { addSandbox } from "./checkout-csp.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PATHS = [
  "/checkout",
  "/checkout/return",
  "/checkout/a/b",
  "/checkout.html",
];
// The static file handler of production decodes paths, so an encoded name must
// not avoid the headers.
const ENCODED_PATH = "/checkout%2Ehtml";
const CSP = "content-security-policy";
const START_TIMEOUT_MS = 60_000;

/** Read the headers that a rule in netlify.toml sets, by lower-case name */
function readRule(path) {
  const block = readFileSync(join(root, "netlify.toml"), "utf8")
    .split("[[headers]]")
    .find((entry) => entry.includes(`for = "${path}"`))
    .split("[[")[0];
  return Object.fromEntries(
    [...block.matchAll(/^ {4}([\w-]+) = (["'])(.*)\2$/gm)].map(
      ([, name, , value]) => [name.toLowerCase(), value],
    ),
  );
}

/** Make header values comparable, whatever the order of directives */
function normalize(name, value) {
  if (name === "report-to") return JSON.stringify(JSON.parse(value));
  if (name !== CSP) return value;
  return value
    .split(";")
    .map((directive) => directive.trim())
    .filter(Boolean)
    .sort()
    .join("; ");
}

/** Wait until the server says that it listens */
async function waitForStart(server) {
  let output = "";
  const timer = setTimeout(() => server.kill(), START_TIMEOUT_MS);
  for await (const chunk of server.stdout) {
    output += chunk;
    if (output.includes("Server started")) {
      clearTimeout(timer);
      return;
    }
  }
  throw new Error(`The server did not start: ${output}`);
}

/** Return what is wrong with one page */
async function checkPage(url, expected) {
  const response = await fetch(url);
  const body = await response.text();
  const problems = Object.entries(expected)
    .filter(([name, value]) => {
      const actual = response.headers.get(name);
      return !actual || normalize(name, actual) !== normalize(name, value);
    })
    .map(([name]) => `${url}: wrong ${name}: ${response.headers.get(name)}`);
  if (response.status !== 200 || !body.includes("<title>Checkout")) {
    problems.push(`${url}: not the checkout page (${response.status})`);
  }
  return problems;
}

/** Start the server in one mode and check every path */
async function checkServer({ mode, cwd, port, paths, expected }) {
  const server = spawn(process.execPath, [join(root, "server.js")], {
    cwd,
    env: { ...process.env, NODE_ENV: mode, PORT: String(port) },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await waitForStart(server);
    const results = await Promise.all(
      paths.map((path) =>
        checkPage(`http://localhost:${port}${path}`, expected),
      ),
    );
    return results.flat().map((problem) => `${mode} ${problem}`);
  } finally {
    const hasExited = server.exitCode !== null || server.signalCode !== null;
    if (!hasExited) {
      server.kill();
      await once(server, "exit");
    }
  }
}

const live = { ...readRule("/*"), ...readRule("/checkout") };
const sandbox = { ...live, [CSP]: addSandbox(live[CSP]) };

// Production reads dist/client from the working directory, so a copy of the
// checkout page is enough and the full server build is not needed.
const site = mkdtempSync(join(tmpdir(), "checkout-server-"));
try {
  cpSync(
    join(root, "dist/checkout.html"),
    join(site, "dist/client/checkout.html"),
  );
  const problems = [
    ...(await checkServer({
      mode: "production",
      cwd: site,
      port: 5391,
      paths: [...PATHS, ENCODED_PATH],
      expected: live,
    })),
    ...(await checkServer({
      mode: "development",
      cwd: root,
      port: 5392,
      paths: PATHS,
      expected: sandbox,
    })),
  ];
  if (problems.length > 0) {
    throw new Error(`Checkout server test FAILED:\n- ${problems.join("\n- ")}`);
  }
} finally {
  rmSync(site, { recursive: true });
}
console.log("PASSED: the Express server sends the checkout security headers");
