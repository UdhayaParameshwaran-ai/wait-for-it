import { expect, type Page } from "@playwright/test";
import { latestEmailTo } from "./mailpit";

export const newEmail = () => `e2e-${crypto.randomUUID()}@example.com`;

/** Signs in through the real email link and lands on the account page. */
export async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  const link = (await latestEmailTo(email)).match(
    /http:\/\/localhost:5173\/auth\/link#token=[A-Za-z0-9_-]{43}/,
  )?.[0];
  if (!link) throw new Error("No sign-in link in the email");
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
}

export const VAULT_PASSWORD = "a long vault password 4 tests";

/** From the account page: sets up the vault and returns the recovery code. Leaves the vault unlocked. */
export async function setUpVault(page: Page) {
  await page.getByRole("link", { name: "Set up your vault" }).click();
  await page.getByLabel("Vault password", { exact: true }).fill(VAULT_PASSWORD);
  await page.getByLabel("Repeat vault password").fill(VAULT_PASSWORD);
  await page.getByRole("button", { name: "Continue" }).click();
  const code = (await page.getByTestId("recovery-code").textContent())!.trim();
  await page.getByLabel("Last 4 characters of your recovery code").fill(code.slice(-4));
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page.getByText("Your vault is unlocked")).toBeVisible();
  return code;
}

/** The value a datetime-local input expects, in the browser's time zone, to the second. */
export function localDateTime(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** From the vault: locks a generated password for 30 days and lands on the new item's page. */
export async function lockGeneratedPassword(page: Page, title: string) {
  await page.getByRole("link", { name: "Lock something" }).click();
  await page.getByLabel("Generated password").check();
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("I've set this as the account's new password").check();
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByLabel("I understand").check();
  await page.getByRole("button", { name: "Lock it" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible({ timeout: 30_000 });
}
