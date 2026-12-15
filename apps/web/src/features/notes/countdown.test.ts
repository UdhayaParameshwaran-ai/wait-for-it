import { describe, expect, it } from "vitest";
import { formatCountdown } from "./countdown";

const S = 1000;
const M = 60 * S;
const H = 60 * M;
const D = 24 * H;

describe("formatCountdown", () => {
  it("counts seconds when under a minute", () => {
    expect(formatCountdown(42 * S)).toBe("42 seconds");
    expect(formatCountdown(1 * S)).toBe("1 second");
  });

  it("shows minutes and seconds under an hour", () => {
    expect(formatCountdown(5 * M + 9 * S)).toBe("5 minutes 9 seconds");
    expect(formatCountdown(1 * M)).toBe("1 minute");
  });

  it("shows hours and minutes under a day", () => {
    expect(formatCountdown(3 * H + 20 * M + 5 * S)).toBe("3 hours 20 minutes");
  });

  it("shows days and hours beyond a day", () => {
    expect(formatCountdown(10 * D + 1 * H)).toBe("10 days 1 hour");
    expect(formatCountdown(2 * D)).toBe("2 days");
  });

  it("rounds a part of a second up, and never goes negative", () => {
    expect(formatCountdown(400)).toBe("1 second");
    expect(formatCountdown(-5000)).toBe("0 seconds");
  });
});
