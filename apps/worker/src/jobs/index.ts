import { checkDrand } from "./check-drand";
import { checkOverdueEmergency } from "./check-overdue-emergency";
import { cleanup } from "./cleanup";
import { expireNotes } from "./expire-notes";
import { heartbeat } from "./heartbeat";
import { processDeletions } from "./process-deletions";
import { purgeEmergencyReasons } from "./purge-emergency-reasons";
import { releaseEmergency } from "./release-emergency";
import { releaseOutage } from "./release-outage";
import { unlockNotice } from "./unlock-notice";
import type { JobDefinition } from "./types";

export const jobs: JobDefinition[] = [
  heartbeat,
  cleanup,
  unlockNotice,
  processDeletions,
  expireNotes,
  releaseEmergency,
  purgeEmergencyReasons,
  checkDrand,
  releaseOutage,
  checkOverdueEmergency,
];
