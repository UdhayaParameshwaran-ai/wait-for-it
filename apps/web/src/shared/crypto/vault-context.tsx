import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { fetchVaultKeys } from "../api/vault";
import { cryptoWorker } from "./crypto-worker";
import { createIdleTimer } from "./idle-timer";

const IDLE_LIMIT = 15 * 60 * 1000;
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

type VaultState = {
  unlocked: boolean;
  /** Returns an error message, or null when unlocked. */
  unlock(secret: { password: string } | { recoveryCode: string }): Promise<string | null>;
  lock(): Promise<void>;
  /** After a new vault is stored: keep its key, so the person does not unlock right away. */
  adoptNewVault(): Promise<void>;
};

const VaultContext = createContext<VaultState | null>(null);

export function VaultProvider({ children }: { children: ReactNode }) {
  const [unlocked, setUnlocked] = useState(false);

  const lock = useCallback(async () => {
    await cryptoWorker().forget();
    setUnlocked(false);
  }, []);

  const unlock = useCallback(async (secret: { password: string } | { recoveryCode: string }) => {
    const keys = await fetchVaultKeys();
    const result =
      "password" in secret
        ? await cryptoWorker().unlock(keys, secret.password)
        : await cryptoWorker().unlockWithRecoveryCode(keys, secret.recoveryCode);
    if (!result.ok) return result.message;
    setUnlocked(true);
    return null;
  }, []);

  const adoptNewVault = useCallback(async () => {
    setUnlocked(await cryptoWorker().adoptNewVault());
  }, []);

  // Forget the key after 15 minutes without activity.
  useEffect(() => {
    if (!unlocked) return;
    const timer = createIdleTimer(IDLE_LIMIT, () => void lock());
    const onActivity = () => timer.activity();
    for (const name of ACTIVITY_EVENTS)
      window.addEventListener(name, onActivity, { passive: true });
    return () => {
      timer.stop();
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, onActivity);
    };
  }, [unlocked, lock]);

  const value = useMemo(
    () => ({ unlocked, unlock, lock, adoptNewVault }),
    [unlocked, unlock, lock, adoptNewVault],
  );
  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
}

export function useVault() {
  const value = useContext(VaultContext);
  if (!value) throw new Error("useVault must be used inside VaultProvider");
  return value;
}
