import { describe, expect, it } from "@jest/globals";
import { decideConfig } from "../config";
import { config } from "../testing/fakes";

describe("decideConfig", () => {
  it("opens the page only when it is switched on", () => {
    expect(decideConfig("true", config)).toEqual(config);
    expect(decideConfig("false", config)).toBeNull();
    expect(decideConfig("", config)).toBeNull();
  });

  it.each(["supabaseUrl", "supabaseKey"])("stays closed without %s", (key) => {
    expect(decideConfig("true", { ...config, [key]: "" })).toBeNull();
  });
});
