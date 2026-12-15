import { describe, expect, it } from "vitest";
import { checkNewPassword } from "./vault-password";

describe("checkNewPassword", () => {
  it("asks for at least 12 characters", () => {
    expect(checkNewPassword("short", "short")).toMatch(/at least 12 characters/);
    expect(checkNewPassword("exactly12chr", "exactly12chr")).toBeNull();
  });

  it("asks for the same password twice", () => {
    expect(checkNewPassword("a long enough one", "a long enough two")).toMatch(/don't match/);
  });

  it("checks length first, so a short mismatch is not reported as a mismatch", () => {
    expect(checkNewPassword("short", "other")).toMatch(/at least 12/);
  });
});
