import { RateLimitedError, type Clock } from "@wfi/server";

const MAX_GUESSES = 10;
const WINDOW = 15 * 60 * 1000;

/**
 * Limits wrong password and recovery-code guesses per account, wherever they come from; the
 * route limits only count per address. Each guess is counted before it is checked, so sending
 * many at once does not help, and a correct one clears the count. Kept in memory, like the
 * route limits: with several API servers each keeps its own.
 */
export function guessLimit(clock: Clock) {
  const guesses = new Map<string, { count: number; until: number }>();
  return {
    take(userId: string) {
      const now = clock.now().getTime();
      for (const [id, entry] of guesses) if (entry.until <= now) guesses.delete(id);
      const entry = guesses.get(userId) ?? { count: 0, until: now + WINDOW };
      if (entry.count >= MAX_GUESSES)
        throw new RateLimitedError("Too many wrong attempts. Please wait 15 minutes.");
      entry.count++;
      guesses.set(userId, entry);
    },
    clear(userId: string) {
      guesses.delete(userId);
    },
  };
}
