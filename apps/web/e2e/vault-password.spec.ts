import { expect, test } from "@playwright/test";
import { newEmail, setUpVault, signIn, VAULT_PASSWORD } from "./helpers";

const NEXT = "the second vault password";
const LAST = "the third vault password";

test("change the vault password, check the recovery code, and reset a forgotten password with it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, newEmail());
  const code = await setUpVault(page);

  // Change it from the account page.
  await page.goto("/account");
  await page.getByLabel("Current vault password").fill("not my password");
  await page.getByLabel("New vault password", { exact: true }).fill(NEXT);
  await page.getByLabel("Repeat new vault password").fill(NEXT);
  await page.getByRole("button", { name: "Change vault password" }).click();
  await expect(page.getByRole("alert")).toContainText("not correct");
  await page.getByLabel("Current vault password").fill(VAULT_PASSWORD);
  await page.getByRole("button", { name: "Change vault password" }).click();
  await expect(page.getByText("Your vault password was changed.")).toBeVisible();

  // A reload forgets the key. The old password no longer opens the vault; the new one does.
  await page.goto("/vault");
  await page.getByLabel("Vault password").fill(VAULT_PASSWORD);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("alert")).toContainText("not correct");
  await page.getByLabel("Vault password").fill(NEXT);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("Your vault is unlocked")).toBeVisible();

  // Checking the recovery code: a wrong one is refused, the right one is confirmed.
  await page.goto("/account");
  await page
    .getByLabel("Recovery code", { exact: true })
    .fill(code.replace(/.$/, code.endsWith("0") ? "1" : "0"));
  await page.getByRole("button", { name: "Check recovery code" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel("Recovery code", { exact: true }).fill(code.toLowerCase());
  await page.getByRole("button", { name: "Check recovery code" }).click();
  await expect(page.getByText("Recovery code confirmed.")).toBeVisible();

  // Forgot the password: the recovery code sets a new one and opens the vault.
  await page.goto("/vault");
  await page.getByRole("button", { name: "Forgot your vault password?" }).click();
  await page.getByLabel("Recovery code", { exact: true }).fill(code);
  await page.getByLabel("New vault password", { exact: true }).fill(LAST);
  await page.getByLabel("Repeat new vault password").fill("something else entirely");
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByRole("alert")).toContainText("don't match");
  await page.getByLabel("Repeat new vault password").fill(LAST);
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByText("Your vault is unlocked")).toBeVisible();

  // And the new password is the one that works from now on.
  await page.getByRole("button", { name: "Lock now" }).click();
  await page.getByLabel("Vault password").fill(NEXT);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("alert")).toContainText("not correct");
  await page.getByLabel("Vault password").fill(LAST);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("Your vault is unlocked")).toBeVisible();
});
