import { cleanup } from "./cleanup";
import { expireNotes } from "./expire-notes";
import { heartbeat } from "./heartbeat";
import { processDeletions } from "./process-deletions";
import { unlockNotice } from "./unlock-notice";
import type { JobDefinition } from "./types";

export const jobs: JobDefinition[] = [
  heartbeat,
  cleanup,
  unlockNotice,
  processDeletions,
  expireNotes,
];
