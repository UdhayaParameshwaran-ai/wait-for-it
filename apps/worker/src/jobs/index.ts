import { cleanup } from "./cleanup";
import { heartbeat } from "./heartbeat";
import { unlockNotice } from "./unlock-notice";
import type { JobDefinition } from "./types";

export const jobs: JobDefinition[] = [heartbeat, cleanup, unlockNotice];
