import { vaultKeysSchema, type VaultSetupRequest } from "@wfi/contracts";
import { z } from "zod";
import { apiRequest } from "./client";

export const fetchVaultKeys = () => apiRequest("/v1/vault/keys", { schema: vaultKeysSchema });

export const setUpVault = (setup: VaultSetupRequest) =>
  apiRequest("/v1/vault/setup", { method: "POST", body: setup, schema: z.unknown() });
