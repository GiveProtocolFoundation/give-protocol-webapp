import { describe, it, expect } from "@jest/globals";

import {
  normalizeName,
  lookupTokens,
  isEvmHexAddress,
  normalizeAddressKey,
  nameMatches,
  extractAltNames,
  extractDigitalCurrencyAddresses,
  parsePrograms,
  screenNames,
  screenAddresses,
  screen,
  parseSdnCsv,
  type SdnEntry,
} from "./ofacEngine";

const entity = (overrides: Partial<SdnEntry> = {}): SdnEntry => ({
  entityNumber: "1",
  name: "BANCO NACIONAL DE CUBA",
  entryType: "-0-",
  programs: ["CUBA"],
  remark: "",
  altNames: [],
  digitalCurrencyAddresses: [],
  ...overrides,
});

describe("normalizeName", () => {
  it("lowercases, strips punctuation, and collapses whitespace", () => {
    expect(normalizeName("  The AEROCARIBBEAN AIRLINES, Inc.  ")).toBe(
      "the aerocaribbean airlines inc",
    );
  });

  it("strips diacritics", () => {
    expect(normalizeName("José María")).toBe("jose maria");
  });

  it("returns empty string for empty input", () => {
    expect(normalizeName("")).toBe("");
    expect(normalizeName("   ")).toBe("");
  });
});

describe("lookupTokens", () => {
  it("leaves out organizational stopwords and repeated words", () => {
    expect(lookupTokens("The Banco Nacional de Banco, Ltd.")).toEqual([
      "banco",
      "nacional",
      "de",
    ]);
  });

  it("keeps the words of a name made only of stopwords", () => {
    expect(lookupTokens("The Foundation")).toEqual(["the", "foundation"]);
  });

  it("returns nothing for a name without words", () => {
    expect(lookupTokens(" -- ")).toEqual([]);
  });
});

describe("isEvmHexAddress / normalizeAddressKey", () => {
  it("detects EVM hex addresses", () => {
    expect(isEvmHexAddress("0x252a8bd2319d8a555b872990601221b3a2053bce")).toBe(
      true,
    );
    expect(isEvmHexAddress("0x252A8Bd2319D8a555B872990601221B3a2053BcE")).toBe(
      true,
    );
    expect(isEvmHexAddress("12QtD5BFwRsdNsAZY76UVE1xyCGNTojH9h")).toBe(false);
  });

  it("lowercases hex addresses but keeps non-hex addresses verbatim", () => {
    expect(normalizeAddressKey("0xAbCd")).toBe("0xabcd");
    expect(normalizeAddressKey("12QtD5BFwRsdNsAZY76UVE1xyCGNTojH9h")).toBe(
      "12QtD5BFwRsdNsAZY76UVE1xyCGNTojH9h",
    );
  });

  it("lowercases non-hex when currency is a hex currency", () => {
    expect(normalizeAddressKey("A1B2", "ETH")).toBe("a1b2");
  });
});

describe("nameMatches", () => {
  it("matches exact normalized names", () => {
    expect(nameMatches("Banco Nacional de Cuba", entity())).toBe(true);
  });

  it("matches name order reversals (surname first)", () => {
    const person = entity({
      name: "MESRI, Behzad",
      entryType: "individual",
    });
    expect(nameMatches("Behzad Mesri", person)).toBe(true);
    expect(nameMatches("Mesri, Behzad", person)).toBe(true);
  });

  it("matches a.k.a. alternates", () => {
    const person = entity({
      name: "YAN, Xiaobing",
      entryType: "individual",
      altNames: ["ZHOU, William"],
    });
    expect(nameMatches("William Zhou", person)).toBe(true);
  });

  it("ignores organizational stopwords when comparing token sets", () => {
    expect(nameMatches("The Banco Nacional de Cuba", entity())).toBe(true);
  });

  it("does not match unrelated names", () => {
    expect(nameMatches("American Red Cross", entity())).toBe(false);
  });

  it("does not match empty candidates", () => {
    expect(nameMatches("", entity())).toBe(false);
  });
});

describe("extractAltNames", () => {
  it("extracts a.k.a. names from remarks", () => {
    expect(
      extractAltNames("a.k.a. 'ZHOU, William'; a.k.a. 'YAN, Steven'."),
    ).toEqual(["ZHOU, William", "YAN, Steven"]);
  });
});

describe("extractDigitalCurrencyAddresses", () => {
  it("extracts primary and alternate digital currency addresses", () => {
    const remark =
      "Digital Currency Address - ETH 0x252a8bd2319d8a555b872990601221b3a2053bce; " +
      "alt. Digital Currency Address - XBT 12QtD5BFwRsdNsAZY76UVE1xyCGNTojH9h";
    const result = extractDigitalCurrencyAddresses(remark);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      currency: "ETH",
      address: "0x252a8bd2319d8a555b872990601221b3a2053bce",
      key: "0x252a8bd2319d8a555b872990601221b3a2053bce",
    });
    expect(result[1]).toEqual({
      currency: "XBT",
      address: "12QtD5BFwRsdNsAZY76UVE1xyCGNTojH9h",
      key: "12QtD5BFwRsdNsAZY76UVE1xyCGNTojH9h",
    });
  });
});

describe("parsePrograms", () => {
  it("splits bracketed program labels", () => {
    expect(parsePrograms("IRAN] [SDGT] [IRGC] [IFSR")).toEqual([
      "IRAN",
      "SDGT",
      "IRGC",
      "IFSR",
    ]);
  });

  it("returns empty array for sentinel values", () => {
    expect(parsePrograms("-0-")).toEqual([]);
    expect(parsePrograms("")).toEqual([]);
  });
});

describe("screenNames", () => {
  it("returns match metadata for flagged names", () => {
    const [result] = screenNames(
      ["Behzad Mesri"],
      [entity({ name: "MESRI, Behzad", programs: ["IRGC"] })],
    );
    expect(result.matched).toBe(true);
    expect(result.matchedName).toBe("MESRI, Behzad");
    expect(result.matchedPrograms).toEqual(["IRGC"]);
  });

  it("returns no-match for clean names", () => {
    const [result] = screenNames(["American Red Cross"], [entity()]);
    expect(result.matched).toBe(false);
    expect(result.matchedName).toBeNull();
  });
});

describe("screenAddresses", () => {
  it("matches EVM addresses case-insensitively", () => {
    const [result] = screenAddresses(
      ["0x252A8Bd2319D8a555B872990601221B3a2053BcE"],
      [
        entity({
          digitalCurrencyAddresses: [
            {
              currency: "ETH",
              address: "0x252a8bd2319d8a555b872990601221b3a2053bce",
              key: "0x252a8bd2319d8a555b872990601221b3a2053bce",
            },
          ],
        }),
      ],
    );
    expect(result.matched).toBe(true);
    expect(result.matchedCurrency).toBe("ETH");
  });

  it("treats non-hex addresses as case-sensitive", () => {
    const [result] = screenAddresses(
      ["12qtd5bfwrsdnsazy76uve1xycgntojh9h"],
      [
        entity({
          digitalCurrencyAddresses: [
            {
              currency: "XBT",
              address: "12QtD5BFwRsdNsAZY76UVE1xyCGNTojH9h",
              key: "12QtD5BFwRsdNsAZY76UVE1xyCGNTojH9h",
            },
          ],
        }),
      ],
    );
    expect(result.matched).toBe(false);
  });
});

describe("screen", () => {
  it("flags when any field matches", () => {
    const result = screen(
      "Clean Charity",
      ["Clean Officer"],
      ["0x1234"],
      [entity({ name: "BANCO NACIONAL DE CUBA" })],
    );
    expect(result.flagged).toBe(false);
  });

  it("does not flag when nothing matches", () => {
    const result = screen("Banco Nacional de Cuba", [], [], [entity()]);
    expect(result.flagged).toBe(true);
    expect(result.orgName.matched).toBe(true);
  });
});

describe("parseSdnCsv", () => {
  it("parses a minimal SDN CSV row", () => {
    const csv =
      '36,"AEROCARIBBEAN AIRLINES",-0- ,"CUBA",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,"TBD"\n';
    const entries = parseSdnCsv(csv);
    expect(entries).toHaveLength(1);
    expect(entries[0].entityNumber).toBe("36");
    expect(entries[0].name).toBe("AEROCARIBBEAN AIRLINES");
    expect(entries[0].programs).toEqual(["CUBA"]);
  });

  it("handles quoted commas and embedded quotes", () => {
    const csv =
      '1,"SMITH, John","individual","SDGT",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,"a.k.a. \'JOHN, Smith\'"\n';
    const entries = parseSdnCsv(csv);
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe("SMITH, John");
    expect(entries[0].altNames).toEqual(["JOHN, Smith"]);
  });

  it("skips non-data rows (headers, DOS EOF markers)", () => {
    const csv = "Number,Name\n\x1a";
    expect(parseSdnCsv(csv)).toEqual([]);
  });

  it("parses embedded newlines inside quoted remarks", () => {
    const csv =
      '1,"ENTITY, E",-0- ,"CUBA",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,"line one\nline two Digital Currency Address - ETH 0xAbCd"\n';
    const entries = parseSdnCsv(csv);
    expect(entries).toHaveLength(1);
    expect(entries[0].digitalCurrencyAddresses).toEqual([
      {
        currency: "ETH",
        address: "0xAbCd",
        key: "0xabcd",
      },
    ]);
  });
});
