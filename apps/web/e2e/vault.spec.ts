import { expect, test } from "@playwright/test";
import { newEmail, signIn } from "./helpers";

const PASSWORD = "a long vault password 4 tests";

test("set up the vault, lock it, unlock with the password, then with the recovery code", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const email = newEmail();
  await signIn(page, email);

  await page.getByRole("link", { name: "Set up your vault" }).click();
  await expect(page.getByRole("heading", { name: "Set up your vault" })).toBeVisible();

  // A short or mismatched password is refused before anything happens.
  await page.getByLabel("Vault password", { exact: true }).fill("short");
  await page.getByLabel("Repeat vault password").fill("short");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert")).toContainText("at least 12 characters");

  await page.getByLabel("Vault password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Repeat vault password").fill(PASSWORD);
  await page.getByRole("button", { name: "Continue" }).click();

  // The recovery code is shown once; the person must show they saved it.
  const code = (await page.getByTestId("recovery-code").textContent())!.trim();
  expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
  await page.getByLabel("Last 4 characters of your recovery code").fill("XXXX");
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page.getByRole("alert")).toContainText("don't match");
  await page
    .getByLabel("Last 4 characters of your recovery code")
    .fill(code.slice(-4).toLowerCase());
  await page.getByRole("button", { name: "Finish setup" }).click();

  await expect(page.getByRole("heading", { name: "Your vault" })).toBeVisible();
  await expect(page.getByText("Your vault is unlocked")).toBeVisible();

  await page.getByRole("button", { name: "Lock now" }).click();
  await expect(page.getByText("Your vault is locked")).toBeVisible();

  await page.getByLabel("Vault password").fill("not the password at all");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("alert")).toContainText("not correct");

  await page.getByLabel("Vault password").fill(PASSWORD);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("Your vault is unlocked")).toBeVisible();

  // A reload forgets the key: it lived only in memory.
  await page.reload();
  await expect(page.getByText("Your vault is locked")).toBeVisible();

  await page.getByRole("button", { name: "Use the recovery code instead" }).click();
  await page.getByLabel("Recovery code").fill(code.replaceAll("-", " ").toLowerCase());
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("Your vault is unlocked")).toBeVisible();

  // Signing out forgets it too.
  await page.goto("/account");
  await expect(page.getByText("Your vault is set up.")).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
