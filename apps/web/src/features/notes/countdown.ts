const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "3 hours 20 minutes": the two biggest parts that matter at this distance. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const parts =
    days > 0
      ? [
          [days, "day"],
          [hours, "hour"],
        ]
      : hours > 0
        ? [
            [hours, "hour"],
            [minutes, "minute"],
          ]
        : minutes > 0
          ? [
              [minutes, "minute"],
              [seconds, "second"],
            ]
          : [[seconds, "second"]];
  return parts
    .filter(([n]) => (n as number) > 0 || parts.length === 1)
    .map(([n, word]) => unit(n as number, word as string))
    .join(" ");
}
