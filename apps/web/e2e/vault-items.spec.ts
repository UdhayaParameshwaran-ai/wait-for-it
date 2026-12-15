import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { localDateTime, newEmail, setUpVault, signIn, VAULT_PASSWORD } from "./helpers";

/**
 * The API runs with LOCK_MIN_DAYS=0 here (see playwright.config.ts), so an item can be
 * locked for seconds and then opened through the real drand network.
 */
async function lockSomething(page: Page, fill: () => Promise<void>, title: string, unlockAt: Date) {
  await page.getByRole("link", { name: "Lock something" }).click();
  await expect(page.getByRole("heading", { name: "Lock something" })).toBeVisible();
  await fill();
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Unlock date and time").fill(localDateTime(unlockAt));
  await page.getByRole("button", { name: "Review" }).click();
  await expect(page.getByText("You can't open, change or replace it before")).toBeVisible();
  await page.getByLabel("I understand").check();
  await page.getByRole("button", { name: "Lock it" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible({ timeout: 30_000 });
}

test("lock text and a file, download the encrypted copy, then open both when the time comes", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await signIn(page, newEmail());
  await setUpVault(page);
  const unlockAt = new Date(Date.now() + 25_000);

  await lockSomething(
    page,
    async () => {
      await page.getByLabel("Text", { exact: true }).check();
      await page.getByLabel("Text to lock").fill("Hello from the past");
    },
    "Letter to future me",
    unlockAt,
  );
  await expect(page.getByText(/Opens in/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Open", exact: true })).toHaveCount(0);

  // The encrypted copy can be downloaded at any time, and holds nothing readable.
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download encrypted copy" }).click();
  const exported = await readFile(await (await download).path(), "utf8");
  expect(JSON.parse(exported).format).toBe("wait-for-it-export");
  expect(exported).not.toContain("Hello from the past");

  await page.getByRole("link", { name: "Your vault" }).click();
  await lockSomething(
    page,
    async () => {
      await page.getByLabel("File", { exact: true }).check();
      await page.getByLabel("File to lock").setInputFiles({
        name: "plan.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("the secret plan"),
      });
    },
    "The plan",
    unlockAt,
  );

  // Both are listed with their titles, which only the unlocked vault can read.
  await page.getByRole("link", { name: "Your vault" }).click();
  await expect(page.getByRole("link", { name: /The plan/ })).toBeVisible();
  await page.getByRole("link", { name: /Letter to future me/ }).click();

  await expect(page.getByRole("button", { name: "Open", exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByText("Hello from the past")).toBeVisible({ timeout: 30_000 });

  await page.getByRole("link", { name: "Your vault" }).click();
  await page.getByRole("link", { name: /The plan/ }).click();
  await page.getByRole("button", { name: "Open", exact: true }).click();
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save plan.txt" }).click();
  expect(await readFile(await (await file).path(), "utf8")).toBe("the secret plan");
});

test("a generated password is locked only once you confirm you have set it", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, newEmail());
  await setUpVault(page);
  await page.getByRole("link", { name: "Lock something" }).click();
  await page.getByLabel("Generated password").check();

  const shown = page.getByTestId("generated-password");
  const first = (await shown.textContent())!;
  expect(first).toHaveLength(24);
  await page.getByRole("button", { name: "New password" }).click();
  await expect(shown).not.toHaveText(first);

  await page.getByLabel("Title").fill("Instagram");
  await page.getByRole("button", { name: "Review" }).click();
  await expect(page.getByRole("alert")).toContainText("Set this password on the account first");
  await page.getByLabel("I've set this as the account's new password").check();
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByLabel("I understand").check();
  await page.getByRole("button", { name: "Lock it" }).click();
  await expect(page.getByRole("heading", { name: "Instagram" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Opens in/)).toBeVisible();
});

test("deleting an item needs the vault password, closes it for 7 days, and can be cancelled", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page, newEmail());
  await setUpVault(page);
  await page.getByRole("link", { name: "Lock something" }).click();
  await page.getByLabel("Generated password").check();
  await page.getByLabel("Title").fill("Old account");
  await page.getByLabel("I've set this as the account's new password").check();
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByLabel("I understand").check();
  await page.getByRole("button", { name: "Lock it" }).click();
  await expect(page.getByRole("heading", { name: "Old account" })).toBeVisible({ timeout: 30_000 });

  // A wrong vault password starts nothing.
  await page.getByLabel("Vault password").fill("not the vault password at all");
  await page.getByRole("button", { name: "Start deletion" }).click();
  await expect(page.getByRole("alert")).toContainText("vault password is not correct");
  await expect(page.getByRole("button", { name: "Download encrypted copy" })).toBeVisible();

  // The right one closes the item and says when it will be deleted.
  await page.getByLabel("Vault password").fill(VAULT_PASSWORD);
  await page.getByRole("button", { name: "Start deletion" }).click();
  await expect(page.getByText(/will be deleted on/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Download encrypted copy" })).toHaveCount(0);

  await page.getByRole("link", { name: "Your vault" }).click();
  await expect(page.getByText(/Closed, deleted on/)).toBeVisible();

  // Changing your mind brings it back.
  await page.getByRole("link", { name: /Old account/ }).click();
  await page.getByRole("button", { name: "Cancel deletion" }).click();
  await expect(page.getByRole("button", { name: "Start deletion" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Download encrypted copy" })).toBeVisible();
});
