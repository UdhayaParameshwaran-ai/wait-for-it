import { z } from "zod";

/** When a deletion that is waiting will happen. Until then it can be cancelled. */
export const deletionScheduleSchema = z.object({ executeAt: z.iso.datetime() });
export type DeletionSchedule = z.infer<typeof deletionScheduleSchema>;
