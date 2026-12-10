import { expect, test } from "@playwright/test";
import { newEmail } from "./helpers";
import { latestEmailTo } from "./mailpit";

test("sign in with an email link, see your devices, then sign out everywhere", async ({ page }) => {
  const email = newEmail();

  await page.goto("/");
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  const text = await latestEmailTo(email);
  const link = text.match(/http:\/\/localhost:5173\/auth\/link#token=[A-Za-z0-9_-]{43}/)?.[0];
  expect(link).toBeTruthy();

  await page.goto(link!);
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  // The token is removed from the address bar once used.
  expect(page.url()).not.toContain("token=");

  const devices = page.getByRole("list", { name: "Your devices" });
  await expect(devices.getByRole("listitem")).toHaveCount(1);
  await expect(devices.getByText("This device")).toBeVisible();

  // The same link cannot be used twice.
  await page.goto(link!);
  await expect(page.getByText(/expired or was already used/i)).toBeVisible();

  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out of all devices" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  await page.goto("/account");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
