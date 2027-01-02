import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "@jest/globals";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Legal } from "@/pages/Legal";
import { acceptCurrentTerms, TERMS_VERSION } from "./terms";

/** Version of the Terms, and the fingerprint of their English text */
const PUBLISHED = { version: "2026-12-31", fingerprint: "5a3844910477fb72" };

describe("TERMS_VERSION", () => {
  it("changes together with the text of the Terms", () => {
    const { container } = render(
      <MemoryRouter>
        <Legal />
      </MemoryRouter>,
    );
    const text = (container.textContent ?? "").replace(/\s+/g, " ").trim();
    const fingerprint = createHash("sha256")
      .update(text)
      .digest("hex")
      .slice(0, 16);
    // If this fails: set TERMS_VERSION to today's date, then update PUBLISHED.
    expect({ version: TERMS_VERSION, fingerprint }).toEqual(PUBLISHED);
  });

  it("is listed as published by a migration", () => {
    const folder = "supabase/migrations";
    const listed = readdirSync(folder)
      .map((name) => readFileSync(`${folder}/${name}`, "utf8"))
      .flatMap(
        (sql) => sql.match(/INSERT INTO public\.terms_versions[^;]*;/g) ?? [],
      );
    expect(listed.join()).toContain(`'${TERMS_VERSION}'`);
  });
});

describe("acceptCurrentTerms", () => {
  it("names the version and the language", () => {
    expect(acceptCurrentTerms("fr")).toEqual({
      version: TERMS_VERSION,
      locale: "fr",
    });
    expect(acceptCurrentTerms().locale).toBe("en");
  });
});
