import { describe, expect, it } from "vitest";
import { generatePassword } from "./passwords";

describe("generatePassword", () => {
  it("makes passwords of the asked length that use every chosen character group", () => {
    for (let i = 0; i < 200; i++) {
      const pw = generatePassword({ length: 16 });
      expect(pw).toHaveLength(16);
      expect(pw).toMatch(/[a-z]/);
      expect(pw).toMatch(/[A-Z]/);
      expect(pw).toMatch(/[0-9]/);
      expect(pw).toMatch(/[^a-zA-Z0-9]/);
    }
  });

  it("uses only the groups asked for", () => {
    expect(generatePassword({ length: 40, upper: false, symbols: false })).toMatch(
      /^[a-z0-9]{40}$/,
    );
  });

  it("spreads characters evenly (no modulo bias)", () => {
    const counts = new Map<string, number>();
    const text = Array.from({ length: 400 }, () =>
      generatePassword({ length: 50, upper: false, symbols: false }),
    ).join("");
    for (const c of text) counts.set(c, (counts.get(c) ?? 0) + 1);
    // Look-alike letters (l, I, O) are left out, so count the characters actually in use.
    const expected = text.length / counts.size;
    for (const n of counts.values()) expect(Math.abs(n - expected) / expected).toBeLessThan(0.2);
  });

  it("refuses settings that make no sense", () => {
    expect(() => generatePassword({ length: 3 })).toThrow();
    expect(() =>
      generatePassword({ length: 20, lower: false, upper: false, digits: false, symbols: false }),
    ).toThrow();
  });
});
