import { cleanup } from "./cleanup";
import { heartbeat } from "./heartbeat";
import type { JobDefinition } from "./types";

export const jobs: JobDefinition[] = [heartbeat, cleanup];
