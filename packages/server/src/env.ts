import type { z } from "zod";

/**
 * Validates settings once at startup. This is the only code allowed to read
 * process.env; everything else receives the typed result.
 * Error messages name the settings but never print their values.
 */
export function loadEnv<T extends z.ZodType>(
  schema: T,
  source: Record<string, string | undefined> = process.env,
): z.infer<T> {
  // An empty value (FOO= in a .env file) means "not set", so defaults and optionals apply.
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ""));
  const result = schema.safeParse(cleaned);
  if (result.success) return result.data;

  const problems = result.error.issues.map((issue) => {
    const name = issue.path.join(".") || "(root)";
    const reason =
      issue.code === "invalid_type" && issue.input === undefined ? "is missing" : "is invalid";
    return `  - ${name} ${reason}`;
  });
  throw new Error(`Invalid configuration:\n${problems.join("\n")}`);
}
