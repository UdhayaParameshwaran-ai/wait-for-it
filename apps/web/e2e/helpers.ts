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
