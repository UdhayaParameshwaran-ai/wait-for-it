import { describe, expect, it } from "vitest";
import { formatSize, timeLeft } from "./time-left";

const at = new Date("2027-01-01T00:00:00Z");
const after = (ms: number) => new Date(at.getTime() + ms);
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("timeLeft", () => {
  it("uses the two largest units", () => {
    expect(timeLeft(at, after(3 * 365 * DAY + 20 * DAY))).toBe("3 years, 20 days");
    expect(timeLeft(at, after(2 * DAY + 5 * HOUR + 7 * MINUTE))).toBe("2 days, 5 hours");
    expect(timeLeft(at, after(HOUR + 30 * SECOND))).toBe("1 hour");
    expect(timeLeft(at, after(5 * MINUTE + 9 * SECOND))).toBe("5 minutes, 9 seconds");
    expect(timeLeft(at, after(SECOND))).toBe("1 second");
  });

  it("rounds up, so it never says zero while still locked", () => {
    expect(timeLeft(at, after(1))).toBe("1 second");
  });

  it("is null once the time has come", () => {
    expect(timeLeft(at, at)).toBeNull();
    expect(timeLeft(at, after(-5 * SECOND))).toBeNull();
  });
});

describe("formatSize", () => {
  it("uses bytes, KB and MB", () => {
    expect(formatSize(512)).toBe("512 bytes");
    expect(formatSize(2048)).toBe("2 KB");
    expect(formatSize(25 * 1024 * 1024)).toBe("25 MB");
    expect(formatSize(1.5 * 1024 * 1024)).toBe("1.5 MB");
  });
});
