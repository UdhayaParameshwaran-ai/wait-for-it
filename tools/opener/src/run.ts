import {
  CryptoError,
  drandQuicknet,
  fromBase64,
  openExport,
  parseExport,
  TooEarlyError,
  type FetchBeacon,
  type Secret,
  type TimeShareSource,
} from "@wfi/crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

export type OpenerIO = {
  cwd: string;
  now(): Date;
  fetchBeacon: FetchBeacon;
  askSecret(prompt: string): Promise<string>;
  log(message: string): void;
};

const USAGE = `Usage: wfi-open <export.json> [options]

Opens an item exported from Wait For It, on or after its unlock date.

Options:
  --recovery-code        ask for the recovery code instead of the vault password
  --time-share <base64>  use a time share released by Wait For It (skips drand)
  --out <folder>         where to save the file (default: current folder)
  -h, --help             show this help`;

/** Keeps only a plain file name: no folders, no characters file systems refuse. */
export function safeFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[<>:"|?*\u0000-\u001f]/g, "_").trim();
  return cleaned === "" || cleaned === "." || cleaned === ".." ? "opened-item" : cleaned;
}

/** Returns the exit code: 0 opened, 1 failed, 2 too early, 64 wrong usage. */
export async function runOpener(args: string[], io: OpenerIO): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        "recovery-code": { type: "boolean" },
        "time-share": { type: "string" },
        out: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch {
    io.log(USAGE);
    return 64;
  }
  const { values, positionals } = parsed;
  if (values.help || positionals.length !== 1) {
    io.log(USAGE);
    return values.help ? 0 : 64;
  }

  try {
    const file = parseExport(JSON.parse(readFileSync(resolve(io.cwd, positionals[0]!), "utf8")));
    const source: TimeShareSource = values["time-share"]
      ? { timeShare: fromBase64(values["time-share"]) }
      : { timeLock: drandQuicknet(io.fetchBeacon), now: io.now() };
    if (!values["time-share"] && file.timeShare.scheme !== "drand-quicknet") {
      io.log(
        `This file uses the "${file.timeShare.scheme}" time-lock, which the opener cannot use. Pass --time-share.`,
      );
      return 1;
    }
    if ("now" in source && source.now < new Date(file.timeShare.opensAt)) {
      throw new TooEarlyError(new Date(file.timeShare.opensAt));
    }
    const useCode = values["recovery-code"] === true;
    const answer = await io.askSecret(useCode ? "Recovery code: " : "Vault password: ");
    if (!answer) {
      io.log(useCode ? "No recovery code given." : "No vault password given.");
      return 1;
    }
    const secret: Secret = useCode ? { recoveryCode: answer } : { password: answer };

    const payload = await openExport(file, secret, source);
    const target = resolve(io.cwd, values.out ?? ".", safeFileName(payload.name));
    writeFileSync(target, payload.data, { flag: "wx" }); // fails rather than overwrite
    io.log(`Opened. Saved to ${target}`);
    return 0;
  } catch (error) {
    if (error instanceof TooEarlyError) {
      io.log(
        `Not yet. This file can be opened from ${error.unlockAt.toISOString()} (${error.unlockAt.toString()}).`,
      );
      return 2;
    }
    if (error instanceof CryptoError) {
      io.log(error.message);
      return 1;
    }
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EEXIST")
      io.log("A file with that name already exists there. Choose another folder with --out.");
    else if (code === "ENOENT") io.log("File or folder not found.");
    else if (error instanceof SyntaxError) io.log("This is not a Wait For It export file.");
    else io.log(`Could not open: ${(error as Error).message}`);
    return 1;
  }
}
