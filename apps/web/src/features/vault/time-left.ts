const UNITS = [
  ["year", 365 * 24 * 60 * 60],
  ["day", 24 * 60 * 60],
  ["hour", 60 * 60],
  ["minute", 60],
  ["second", 1],
] as const;

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** "2 days, 5 hours" until `to`, or null once it has come. */
export function timeLeft(from: Date, to: Date): string | null {
  let seconds = Math.ceil((to.getTime() - from.getTime()) / 1000);
  if (seconds <= 0) return null;
  const parts: string[] = [];
  for (const [unit, size] of UNITS) {
    if (seconds >= size) {
      const n = Math.floor(seconds / size);
      seconds -= n * size;
      parts.push(plural(n, unit));
    } else if (parts.length > 0) {
      break; // only adjacent units: "1 hour", not "1 hour, 30 seconds"
    }
    if (parts.length === 2) break;
  }
  return parts.join(", ");
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} bytes`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${Number((kb / 1024).toFixed(1))} MB`;
}
