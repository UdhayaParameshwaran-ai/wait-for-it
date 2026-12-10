import { pino, type DestinationStream, type Logger } from "pino";

/**
 * Paths removed from every log line. Request bodies are dropped entirely,
 * because they can hold vault proofs, ciphertext or email addresses.
 */
export const REDACTED_PATHS = [
  "body",
  "password",
  "*.password",
  "token",
  "*.token",
  "email",
  "*.email",
  "req.headers.cookie",
  "req.headers.authorization",
  'res.headers["set-cookie"]',
];

export type LoggerOptions = {
  level: string;
  name: string;
};

export function createLogger(options: LoggerOptions, destination?: DestinationStream): Logger {
  return pino(
    {
      name: options.name,
      level: options.level,
      redact: { paths: REDACTED_PATHS, remove: true },
      formatters: { level: (label) => ({ level: label }) },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    destination,
  );
}

export type { Logger };
