import { quicknetRounds } from "@wfi/crypto";
import { ValidationError } from "@wfi/server";

const DAY = 24 * 60 * 60 * 1000;
/** A date picked moments ago for "1 day from now" must still be accepted. */
const DATE_SLACK = 15 * 60 * 1000;

type LockInput = {
  lock: { unlockAt: string; round: number };
  escrow: { keyId: string };
};

/** The rules every lock follows, for vault items and notes alike. Throws with the fields at fault. */
export function checkLock(
  input: LockInput,
  now: Date,
  limits: { minLockDays: number; maxLockDays: number },
  currentEscrowKeyId: string,
) {
  const unlockAt = new Date(input.lock.unlockAt);
  const problems: { field: string; message: string }[] = [];
  if (unlockAt <= now) {
    problems.push({ field: "lock.unlockAt", message: "Choose a date in the future." });
  } else if (unlockAt.getTime() < now.getTime() + limits.minLockDays * DAY - DATE_SLACK) {
    problems.push({
      field: "lock.unlockAt",
      message: `Choose a date at least ${limits.minLockDays} day(s) ahead.`,
    });
  }
  if (unlockAt.getTime() > now.getTime() + limits.maxLockDays * DAY + DATE_SLACK) {
    problems.push({
      field: "lock.unlockAt",
      message: `Choose a date at most ${limits.maxLockDays} days ahead.`,
    });
  }
  if (input.lock.round !== quicknetRounds.roundAt(unlockAt)) {
    problems.push({ field: "lock.round", message: "The time-lock round does not match the date." });
  }
  if (input.escrow.keyId !== currentEscrowKeyId) {
    problems.push({
      field: "escrow.keyId",
      message: "This escrow key is no longer used. Reload and try again.",
    });
  }
  if (problems.length > 0) throw new ValidationError(problems);
}
