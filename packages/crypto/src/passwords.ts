const GROUPS = {
  lower: "abcdefghijkmnopqrstuvwxyz",
  upper: "ABCDEFGHJKLMNPQRSTUVWXYZ",
  digits: "0123456789",
  symbols: "!#$%&*+-=?@^_~",
};

export type PasswordOptions = {
  length: number;
  lower?: boolean;
  upper?: boolean;
  digits?: boolean;
  symbols?: boolean;
};

/** A uniform random index below max, without modulo bias. */
function randomIndex(max: number): number {
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0]! < limit) return buffer[0]! % max;
  }
}

/** A random password using every chosen group. Generated in the browser; never sent in plain form. */
export function generatePassword(options: PasswordOptions): string {
  const groups = (Object.keys(GROUPS) as (keyof typeof GROUPS)[])
    .filter((name) => options[name] !== false)
    .map((name) => GROUPS[name]);
  if (groups.length === 0) throw new Error("Choose at least one kind of character.");
  if (options.length < Math.max(8, groups.length) || options.length > 128) {
    throw new Error("Length must be between 8 and 128.");
  }
  const alphabet = groups.join("");
  // Draw whole passwords until one uses every group: still uniform over all such passwords.
  for (;;) {
    const password = Array.from(
      { length: options.length },
      () => alphabet[randomIndex(alphabet.length)],
    ).join("");
    if (groups.every((group) => [...password].some((c) => group.includes(c)))) return password;
  }
}
