import { readFileSync } from "node:fs";
import { describe, it, expect } from "@jest/globals";

const robots = readFileSync("public/robots.txt", "utf8");
const netlify = readFileSync("netlify.toml", "utf8");

/**
 * Lists what a robots.txt group blocks.
 * @param agent - The crawler name, or "*"
 * @returns The blocked paths
 */
const blockedFor = (agent: string): string[] => {
  const group = robots
    .split(/\n\s*\n/)
    .find((part) => part.split("\n").includes(`User-agent: ${agent}`));
  return [...(group ?? "").matchAll(/^Disallow: (.+)$/gm)].map(
    (match) => match[1],
  );
};

describe("crawler policy", () => {
  it.each(["/charity/*", "/claim/*"])("sends noindex for %s", (path) => {
    const block = netlify
      .split("[[headers]]")
      .find((part) => part.includes(`for = "${path}"`));
    expect(block).toContain('X-Robots-Tag = "noindex, nosnippet"');
  });

  it("lets search engines fetch profiles, so that they see the noindex header", () => {
    expect(blockedFor("*")).toContain("/admin");
    expect(blockedFor("*")).not.toContain("/charity/");
    expect(blockedFor("*")).not.toContain("/claim/");
  });

  it.each(["GPTBot", "OAI-SearchBot", "ClaudeBot", "PerplexityBot"])(
    "keeps %s out of profiles and private pages",
    (agent) => {
      expect(new Set(blockedFor(agent))).toEqual(
        new Set(["/charity/", "/claim/", ...blockedFor("*")]),
      );
    },
  );
});
