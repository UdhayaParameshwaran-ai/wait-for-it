import { expect, test } from "@playwright/test";
import { E2E_REVIEWER } from "../playwright.config";
import { lockGeneratedPassword, newEmail, setUpVault, signIn, VAULT_PASSWORD } from "./helpers";

test("an emergency request is reviewed, approved, released after the wait, and the item opens early", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  await signIn(page, newEmail());
  await setUpVault(page);
  await lockGeneratedPassword(page, "Bank login");
  await expect(page.getByText(/Opens in/)).toBeVisible();

  // The owner asks. The wrong vault password is refused.
  await page.getByRole("button", { name: "Ask for emergency access" }).click();
  await page.getByLabel("What kind of emergency?").selectOption({ label: "Medical emergency" });
  await page
    .getByLabel("Tell the reviewer what happened")
    .fill("Hospital needs the account details.");
  await page.getByLabel("Vault password").nth(0).fill("definitely not my vault password");
  await page.getByRole("button", { name: "Send the request" }).click();
  await expect(page.getByRole("alert")).toContainText("vault password is not correct");
  await page.getByLabel("Vault password").nth(0).fill(VAULT_PASSWORD);
  await page.getByRole("button", { name: "Send the request" }).click();
  await expect(page.getByText("Your request is waiting for a reviewer.")).toBeVisible();

  // The reviewer, in their own browser, sees the request but not the item, and approves it.
  const reviewerContext = await browser.newContext();
  const reviewer = await reviewerContext.newPage();
  await signIn(reviewer, E2E_REVIEWER);
  await reviewer.getByRole("link", { name: "Emergency requests" }).click();
  // Oldest first, so ours is the last one, whatever an earlier run left behind.
  await reviewer
    .getByRole("link", { name: /medical/ })
    .last()
    .click();
  await expect(reviewer.getByText("Hospital needs the account details.")).toBeVisible();
  await expect(reviewer.getByText("Bank login")).toHaveCount(0);
  await reviewer.getByRole("button", { name: "Approve" }).click();
  await expect(reviewer.getByRole("heading", { name: "Emergency requests" })).toBeVisible();

  // The owner's page notices, then the worker releases after the short wait. The page looks every
  // 15 seconds and the wait here is shorter, so it may go straight from waiting to released.
  await expect(page.getByText(/^(Approved\.|Released:)/).first()).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText("Released: you can open this item now.")).toBeVisible({
    timeout: 150_000,
  });

  // Opened before its date, with the time share we released and the owner's own key.
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("button", { name: "Copy" })).toBeVisible({ timeout: 30_000 });
  await reviewerContext.close();
});
