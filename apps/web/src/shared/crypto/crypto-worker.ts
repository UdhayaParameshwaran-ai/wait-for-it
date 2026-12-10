import * as Comlink from "comlink";
import type { CryptoWorkerApi } from "../../workers/crypto.worker";

let remote: Comlink.Remote<CryptoWorkerApi> | null = null;

/** The one crypto worker for this tab, started on first use. */
export function cryptoWorker() {
  remote ??= Comlink.wrap<CryptoWorkerApi>(
    new Worker(new URL("../../workers/crypto.worker.ts", import.meta.url), {
      type: "module",
      name: "crypto",
    }),
  );
  return remote;
}
