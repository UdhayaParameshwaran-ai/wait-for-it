import { describe, expect, it } from "vitest";
import { noteExpiresAt } from "./notes";

const DAY = 24 * 60 * 60 * 1000;
const unlockAt = new Date("2027-05-01T10:00:00Z");
const rules = { openedDays: 1, unopenedDays: 30 };

describe("noteExpiresAt", () => {
  it("is one day after the note was first opened", () => {
    const openedAt = new Date("2027-05-03T08:00:00Z");
    expect(noteExpiresAt({ openedAt, unlockAt }, rules)).toEqual(
      new Date(openedAt.getTime() + DAY),
    );
  });

  it("is 30 days after the reveal when it was never opened", () => {
    expect(noteExpiresAt({ openedAt: null, unlockAt }, rules)).toEqual(
      new Date(unlockAt.getTime() + 30 * DAY),
    );
  });

  it("follows the configured periods", () => {
    expect(noteExpiresAt({ openedAt: null, unlockAt }, { openedDays: 2, unopenedDays: 7 })).toEqual(
      new Date(unlockAt.getTime() + 7 * DAY),
    );
  });
});
