import { describe, expect, it } from "vitest";
import { hashToken, newToken } from "./tokens";

describe("tokens", () => {
  it("makes 256-bit URL-safe tokens that never repeat", () => {
    const a = newToken();
    const b = newToken();
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.token).not.toBe(b.token);
  });

  it("stores only a SHA-256 hash that the token reproduces", () => {
    const { token, hash } = newToken();
    expect(hash).toHaveLength(32);
    expect(hashToken(token).equals(hash)).toBe(true);
    expect(hashToken(`${token}x`).equals(hash)).toBe(false);
  });
});
