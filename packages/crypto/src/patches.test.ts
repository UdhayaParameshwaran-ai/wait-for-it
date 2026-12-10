import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);

describe("patched dependencies (see /patches)", () => {
  it("tlock-js uses Web Crypto randomness in Web Workers, which have no window", () => {
    const source = readFileSync(require.resolve("tlock-js/age/utils-crypto.js"), "utf8");
    expect(source).toContain("Patched for Wait For It");
  });
});
