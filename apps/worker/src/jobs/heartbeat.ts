import type { JobDefinition } from "./types";

/** Proves the job loop is alive; monitoring alerts if it stops appearing. */
export const heartbeat: JobDefinition = {
  name: "heartbeat",
  cron: "* * * * *",
  async run(_jobs, { logger }) {
    logger.info("heartbeat");
  },
};
