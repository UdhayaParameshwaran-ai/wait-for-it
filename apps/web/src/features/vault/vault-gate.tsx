import type { ReactNode } from "react";
import { Link } from "react-router";
import { useVault } from "../../shared/crypto/vault-context";
import { useMe } from "../../shared/hooks/use-me";
import { Page } from "../../shared/ui/page";
import { UnlockForm } from "./unlock-form";

/** Shows its children only once the vault is set up and unlocked on this device. */
export function VaultGate({ title, children }: { title: string; children: ReactNode }) {
  const me = useMe().data;
  const vault = useVault();
  if (!me?.vaultSetUp) {
    return (
      <Page title={title}>
        <p className="text-stone-600">You haven't set up your vault yet.</p>
        <Link to="/vault/setup" className="self-start font-medium underline underline-offset-4">
          Set up your vault
        </Link>
      </Page>
    );
  }
  if (!vault.unlocked) {
    return (
      <Page title={title}>
        <UnlockForm />
      </Page>
    );
  }
  return children;
}
