const DAY = 24 * 60 * 60 * 1000;

/**
 * When a note stops existing: a day after it was first opened (so the recipient gets a full
 * day from that moment), or 30 days after its reveal if nobody ever opened it. Both periods
 * are settings. The API stops serving a note at this moment; the worker deletes it soon after.
 */
export function noteExpiresAt(
  note: { openedAt: Date | null; unlockAt: Date },
  rules: { openedDays: number; unopenedDays: number },
): Date {
  return note.openedAt
    ? new Date(note.openedAt.getTime() + rules.openedDays * DAY)
    : new Date(note.unlockAt.getTime() + rules.unopenedDays * DAY);
}
