import { newId } from "@wfi/server";
import type { Executor } from "./executor";
import { auditEvents } from "./schema";

/** Every action the audit log knows. Add new ones here; never pass free text. */
export const AuditAction = {
  SignedIn: "auth.signed_in",
  SignedOut: "auth.signed_out",
  SignedOutEverywhere: "auth.signed_out_everywhere",
  VaultSetUp: "vault.set_up",
  VaultPasswordChanged: "vault.password_changed",
  VaultPasswordRejected: "vault.password_rejected",
  RecoveryChecked: "vault.recovery_checked",
  RecoveryRejected: "vault.recovery_rejected",
  PasswordReset: "vault.password_reset",
  ItemLocked: "vault.item_locked",
  ItemDownloaded: "vault.item_downloaded",
  ItemDeletionRequested: "vault.item_deletion_requested",
  ItemDeletionCancelled: "vault.item_deletion_cancelled",
  ItemDeleted: "vault.item_deleted",
  TimeShareRead: "vault.time_share_read",
  EmergencyRequested: "emergency.requested",
  EmergencyCancelled: "emergency.cancelled",
  EmergencyApproved: "emergency.approved",
  EmergencyRefused: "emergency.refused",
  EmergencyReleased: "emergency.released",
  OutageReleased: "timelock.outage_released",
  NoteCreated: "note.created",
  NoteDeletionRequested: "note.deletion_requested",
  NoteDeletionCancelled: "note.deletion_cancelled",
  NoteDeleted: "note.deleted",
  NoteExpired: "note.expired",
} as const;
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

export type AuditEvent = {
  occurredAt: Date;
  actorType: "user" | "owner" | "system" | "ai" | "anonymous";
  actorId?: string;
  action: AuditAction;
  targetType?: string;
  targetId?: string;
  outcome: "success" | "denied" | "failed";
  requestId?: string;
  /** Small context. Never secrets, keys or emails. */
  details?: Record<string, string | number | boolean>;
};

export async function recordAudit(db: Executor, event: AuditEvent) {
  await db.insert(auditEvents).values({ id: newId(), ...event, details: event.details ?? {} });
}
