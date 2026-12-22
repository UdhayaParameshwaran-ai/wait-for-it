import { expect, test, type Browser, type Page } from "@playwright/test";
import { drandQuicknet } from "@wfi/crypto";
import { fetchBeacon } from "../src/shared/crypto/drand";
import { localDateTime } from "./helpers";

/** Notes need no account. The API runs with LOCK_MIN_DAYS=0 here, so a note can open in seconds. */
async function createNote(page: Page, opts: { revealAt: Date; message?: string }) {
  await page.goto("/notes/new");
  await page.getByLabel("Message").fill(opts.message ?? "Happy anniversary. Look under the bed.");
  await page.getByLabel("From (optional)").fill("Asha");
  await page.getByLabel("To (optional)").fill("Ravi");
  await page.getByLabel("Reveal date and time").fill(localDateTime(opts.revealAt));
  await page.getByRole("button", { name: "Lock the note" }).click();
  await expect(page.getByRole("heading", { name: "Your note is locked" })).toBeVisible({
    timeout: 30_000,
  });
  return {
    shareLink: await page.getByLabel("Link to share").inputValue(),
    deleteLink: await page.getByLabel("Private delete link").inputValue(),
  };
}

/** A person with nothing but the link: a fresh browser, no cookies, no account. */
async function asRecipient(browser: Browser) {
  const context = await browser.newContext();
  return { context, page: await context.newPage() };
}

test("send a note with no account; the recipient waits, then reads it, and it disappears a day later", async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  const { shareLink, deleteLink } = await createNote(page, {
    revealAt: new Date(Date.now() + 25_000),
  });

  // The key travels after the #, and the two links are different.
  expect(shareLink).toMatch(/\/n\/[0-9a-f-]{36}#[A-Za-z0-9_-]{43}$/);
  expect(deleteLink).toMatch(/\/notes\/[0-9a-f-]{36}\/delete#[A-Za-z0-9_-]{43}$/);
  expect(deleteLink).not.toContain(shareLink.split("#")[1]!);

  // Sharing: a QR code, and WhatsApp with the link already in the message.
  await expect(page.getByRole("img", { name: "QR code for the note link" })).toBeVisible();
  const whatsapp = await page.getByRole("link", { name: "Share on WhatsApp" }).getAttribute("href");
  expect(whatsapp).toContain("https://wa.me/?text=");
  expect(decodeURIComponent(whatsapp!)).toContain(shareLink);

  const recipient = await asRecipient(browser);
  await recipient.page.goto(shareLink);
  await expect(recipient.page.getByText(/Opens in/)).toBeVisible();
  await expect(recipient.page.getByText("under the bed")).toHaveCount(0);

  // The countdown opens the note without a reload.
  await expect(recipient.page.getByText("Happy anniversary. Look under the bed.")).toBeVisible({
    timeout: 90_000,
  });
  await expect(recipient.page.getByRole("heading", { name: "A note for Ravi" })).toBeVisible();
  await expect(recipient.page.getByText("From Asha")).toBeVisible();
  await expect(recipient.page.getByText(/This note will disappear/)).toBeVisible();

  // A reload still works: the key is in the link, and the note stays for a day.
  await recipient.page.reload();
  await expect(recipient.page.getByText("Happy anniversary. Look under the bed.")).toBeVisible({
    timeout: 30_000,
  });
  await recipient.context.close();
});

test("the private delete link starts a wait that can be cancelled, and nobody else can use it", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const { shareLink, deleteLink } = await createNote(page, {
    revealAt: new Date(Date.now() + 3_600_000),
  });

  const sender = await asRecipient(browser);
  await sender.page.goto(deleteLink);
  await expect(sender.page.getByRole("heading", { name: "Delete this note" })).toBeVisible();
  await sender.page.getByRole("button", { name: "Start deletion" }).click();
  await expect(sender.page.getByText(/will be deleted on/)).toBeVisible();

  // While it waits, the note is closed for the recipient.
  const recipient = await asRecipient(browser);
  await recipient.page.goto(shareLink);
  await expect(recipient.page.getByText("This note isn't available")).toBeVisible();

  // Cancelling brings it back.
  await sender.page.getByRole("button", { name: "Cancel deletion" }).click();
  await expect(sender.page.getByRole("button", { name: "Start deletion" })).toBeVisible();
  await recipient.page.reload();
  await expect(recipient.page.getByText(/Opens in/)).toBeVisible();

  // A link with the wrong token is refused.
  const wrong = deleteLink.replace(/#.*/, `#${"B".repeat(43)}`);
  await sender.page.goto(wrong);
  await expect(sender.page.getByRole("alert")).toContainText("not valid");

  // A link that lost its key says so, instead of showing a blank page.
  await recipient.page.goto(shareLink.replace(/#.*/, ""));
  await expect(recipient.page.getByText("This link is incomplete")).toBeVisible();
  await sender.context.close();
  await recipient.context.close();
});

test("a note still opens when drand is unreachable, once the server has released its time share", async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  const { shareLink } = await createNote(page, { revealAt: new Date(Date.now() + 15_000) });
  const recipient = await asRecipient(browser);

  // No relay answers this browser. The worker's release is tested on its own; here the reply
  // carries what it would have stored, worked out from the real beacon by the test itself.
  let relayCalls = 0;
  await recipient.context.route(/drand/, (route) => {
    if (new URL(route.request().url()).pathname.includes("/public/")) relayCalls++;
    return route.abort();
  });
  await recipient.context.route(/\/v1\/notes\/[0-9a-f-]{36}$/, async (route) => {
    const response = await route.fetch();
    const view = await response.json();
    if (view.state === "open") {
      expect(view.releasedTimeShare).toBeNull();
      const { round, locked } = view.timeShare;
      const t = await drandQuicknet(fetchBeacon).unlock(round, locked, new Date());
      view.releasedTimeShare = Buffer.from(t).toString("base64");
    }
    await route.fulfill({ response, json: view });
  });

  await recipient.page.goto(shareLink);
  await expect(recipient.page.getByText("Happy anniversary. Look under the bed.")).toBeVisible({
    timeout: 90_000,
  });
  expect(relayCalls).toBe(0);
  await recipient.context.close();
});
