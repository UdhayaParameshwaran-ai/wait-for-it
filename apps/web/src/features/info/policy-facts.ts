/**
 * The periods the public pages promise. They repeat the server's settings, so when a setting
 * changes, change it here too (docs/operations.html section 3 lists both).
 */
export const facts = {
  noteOpenedDays: "1 day", // NOTE_OPENED_DAYS
  noteUnopenedDays: "30 days", // NOTE_UNOPENED_DAYS
  deletionWait: "7 days", // DELETION_WAIT_DAYS
  emergencyAnswer: "24 hours", // EMERGENCY_ANSWER_HOURS
  emergencyWait: "72 hours", // EMERGENCY_WAIT_HOURS
  reasonsKept: "90 days", // purge-emergency-reasons job
  outageRelease: "24 hours", // DRAND_RELEASE_HOURS
  sessionMax: "30 days", // SESSION_MAX_AGE_DAYS
  backupsCleared: "30 days", // how long the host keeps database backups: confirm when hosting is set up
};

/** Where people can write to. Must be set before launch. */
export const CONTACT: string | null = null;
