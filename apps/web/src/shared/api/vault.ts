import {
  contentLinkSchema,
  deletionScheduleSchema,
  createItemResponseSchema,
  lockOptionsSchema,
  vaultItemDetailSchema,
  vaultItemListSchema,
  vaultKeysSchema,
  type ChangeVaultPasswordRequest,
  type CommitItemRequest,
  type ResetVaultPasswordRequest,
  type VaultSetupRequest,
} from "@wfi/contracts";
import { z } from "zod";
import { apiRequest } from "./client";

export const fetchVaultKeys = () => apiRequest("/v1/vault/keys", { schema: vaultKeysSchema });

export const setUpVault = (setup: VaultSetupRequest) =>
  apiRequest("/v1/vault/setup", { method: "POST", body: setup, schema: z.unknown() });

export const changeVaultPassword = (body: ChangeVaultPasswordRequest) =>
  apiRequest("/v1/vault/password", { method: "PUT", body, schema: z.unknown() });

export const resetVaultPassword = (body: ResetVaultPasswordRequest) =>
  apiRequest("/v1/vault/password/reset", { method: "POST", body, schema: z.unknown() });

export const checkRecoveryCode = (recoveryProof: string) =>
  apiRequest("/v1/vault/recovery-check", {
    method: "POST",
    body: { recoveryProof },
    schema: z.unknown(),
  });

export const fetchLockOptions = () =>
  apiRequest("/v1/vault/lock-options", { schema: lockOptionsSchema });

export const createItem = (sizeBytes: number) =>
  apiRequest("/v1/vault/items", {
    method: "POST",
    body: { sizeBytes },
    schema: createItemResponseSchema,
  });

export const commitItem = (id: string, body: CommitItemRequest) =>
  apiRequest(`/v1/vault/items/${id}/commit`, { method: "POST", body, schema: z.unknown() });

export const fetchItems = () => apiRequest("/v1/vault/items", { schema: vaultItemListSchema });

export const fetchItem = (id: string) =>
  apiRequest(`/v1/vault/items/${id}`, { schema: vaultItemDetailSchema });

/** Downloads the encrypted file through a short-lived storage link. */
export async function fetchContent(id: string) {
  const { url } = await apiRequest(`/v1/vault/items/${id}/content`, { schema: contentLinkSchema });
  const res = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Uploads the encrypted file straight to storage. */
export async function uploadContent(url: string, content: Uint8Array) {
  const res = await fetch(url, {
    method: "PUT",
    body: new Blob([content as BlobPart]),
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
}

export const vaultQueryKeys = {
  items: ["vault", "items"] as const,
  item: (id: string) => ["vault", "items", id] as const,
  options: ["vault", "lock-options"] as const,
};

export const startItemDeletion = (id: string, passwordProof: string) =>
  apiRequest(`/v1/vault/items/${id}/deletion`, {
    method: "POST",
    body: { passwordProof },
    schema: deletionScheduleSchema,
  });

export const cancelItemDeletion = (id: string) =>
  apiRequest(`/v1/vault/items/${id}/deletion`, { method: "DELETE", schema: z.unknown() });
