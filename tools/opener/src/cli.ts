import { QUICKNET, type Beacon } from "@wfi/crypto";
import { createInterface } from "node:readline";
import { runOpener } from "./run";

/** Public drand relays, tried in order. Any one is enough: beacons are checked by signature. */
const RELAYS = [
  "https://api.drand.sh",
  "https://drand.cloudflare.com",
  "https://api2.drand.sh",
  "https://api3.drand.sh",
];

async function fetchBeacon(round: number): Promise<Beacon> {
  for (const relay of RELAYS) {
    try {
      const res = await fetch(`${relay}/${QUICKNET.hash}/public/${round}`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return (await res.json()) as Beacon;
    } catch {
      // try the next relay
    }
  }
  throw new Error("Could not reach the drand network. Check your connection and try again.");
}

/** Reads a secret without showing it. From a pipe, reads the first line instead. */
function askSecret(prompt: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    return new Promise((resolve) => {
      const rl = createInterface({ input: stdin });
      rl.once("line", (line) => {
        resolve(line); // before close(), whose handler would otherwise resolve first with ""
        rl.close();
      });
      rl.once("close", () => resolve(""));
    });
  }
  return new Promise((resolve) => {
    process.stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    let value = "";
    const onData = (chunk: Buffer) => {
      for (const char of chunk.toString("utf8")) {
        if (char === "\r" || char === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (char === "\u0003") process.exit(130); // Ctrl+C
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else value += char;
      }
    };
    stdin.on("data", onData);
  });
}

const code = await runOpener(process.argv.slice(2), {
  cwd: process.cwd(),
  now: () => new Date(),
  fetchBeacon,
  askSecret,
  log: (message) => console.log(message),
});
process.exitCode = code;
