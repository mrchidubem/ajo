import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";

// One real circle, from the website to the pot arriving, in real browsers.

const PASSWORD = "a long enough pass phrase";
const stamp = Date.now().toString(36);
const emailFor = (who: string) => `${who}-${stamp}@ajo.test`;
const CHECKOUT = "http://localhost:8788";

async function codeFor(address: string) {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${CHECKOUT}/dev/emails?to=${encodeURIComponent(address)}`);
    const mails = (await res.json()) as { subject: string }[];
    const code = /\b(\d{6})\b/.exec(mails.at(-1)?.subject ?? "")?.[1];
    if (code) return code;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no code for ${address}`);
}

/** Fails the test on any browser console error or uncaught exception. Expected refusals are listed. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`exception: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const text = m.text();
    // the browser logs every 4xx it sees: a wrong password on purpose, or "am I signed in?" before signing in
    if (/status of 40[0-9]|status of 42[0-9]/.test(text)) return;
    problems.push(`console: ${text}`);
  });
  return problems;
}

async function signUp(page: Page, name: string, address: string) {
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email").fill(address);
  await page.getByRole("button", { name: "Send my code" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  // six digits are all it takes: no button to press
  await page.getByLabel("Code").fill(await codeFor(address));
}
/** A new account has no password until its owner adds one in Settings. */
async function addPassword(page: Page, address: string) {
  await page.goto("/settings?tab=Security");
  await page.getByRole("button", { name: "Add a password" }).click();
  await page.getByRole("button", { name: "Email me the code" }).click();
  await expect(page.getByRole("button", { name: "Sent. Send it again" })).toBeVisible();
  await page.getByLabel("The code we email you").fill(await codeFor(address));
  await page.getByLabel("New password").fill(PASSWORD);
  await page.getByRole("button", { name: "Add a password" }).click();
  await expect(page.getByText("Your other devices have been signed out")).toBeVisible();
}
async function pay(page: Page, circleUrl: string, amount: string, outcome = "Pay with test card") {
  await page.goto(circleUrl);
  await page.getByRole("button", { name: `Pay ${amount}` }).click();
  await expect(page.getByRole("dialog", { name: "Confirm your payment" })).toBeVisible();
  await page.getByRole("button", { name: "Continue to Paystack" }).click();
  await page.waitForURL(`${CHECKOUT}/checkout/**`);
  await page.getByRole("button", { name: outcome }).click();
}
const noSideways = async (page: Page) => {
  const [scroll, client] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(scroll, `${page.url()} scrolls sideways`).toBeLessThanOrEqual(client);
};

let owner: BrowserContext;
let friend: BrowserContext;
let ownerPage: Page;
let friendPage: Page;
let circleUrl = "";
let inviteUrl = "";
const ownerEmail = emailFor("ada");
const friendEmail = emailFor("bola");

test.describe
  .serial("a whole circle", () => {
    test.beforeAll(async ({ browser }: { browser: Browser }) => {
      owner = await browser.newContext();
      friend = await browser.newContext();
      ownerPage = await owner.newPage();
      friendPage = await friend.newPage();
    });
    test.afterAll(async () => {
      await owner.close();
      await friend.close();
    });

    test("a visitor sees the website, and signs up", async () => {
      const problems = watch(ownerPage);
      await ownerPage.goto("/");
      await expect(ownerPage.getByRole("heading", { level: 1 })).toContainText("Ajo, without the wahala.");
      await ownerPage.goto("/signup");
      await signUp(ownerPage, "Ada Obi", ownerEmail);
      await expect(ownerPage.getByRole("heading", { level: 1 })).toContainText("Ada, start your first circle.");
      expect(problems).toEqual([]);
    });

    test("forms refuse bad input in plain words", async () => {
      await ownerPage.goto("/circles/new");
      await ownerPage.getByRole("button", { name: "Create circle" }).click();
      await expect(ownerPage.getByText("Give the circle a name")).toBeVisible();
      await ownerPage.getByLabel("Circle name").fill("Office circle");
      await ownerPage.getByLabel("Number of members").fill("1");
      await ownerPage.getByRole("button", { name: "Create circle" }).click();
      await expect(ownerPage.getByText("A circle needs at least 2 members")).toBeVisible();
    });

    test("the owner creates a circle, and gets an invite link", async () => {
      await ownerPage.goto("/circles/new");
      await ownerPage.getByLabel("Circle name").fill("Office circle");
      await ownerPage.getByLabel("Each member pays (₦)").fill("5,000");
      await ownerPage.getByLabel("Number of members").fill("2");
      await expect(ownerPage.getByText("₦10,000", { exact: true }).first()).toBeVisible();
      await ownerPage.getByRole("button", { name: "Create circle" }).click();
      await expect(ownerPage.getByRole("heading", { level: 1, name: "Office circle" })).toBeVisible();
      circleUrl = new URL(ownerPage.url()).pathname;
      // the link is ready as soon as the circle is, and WhatsApp is one tap away
      await expect(ownerPage.getByLabel("Invite link")).toHaveValue(/\/invites\//);
      inviteUrl = await ownerPage.getByLabel("Invite link").inputValue();
      const whatsApp = ownerPage.getByRole("link", { name: "Send on WhatsApp" });
      await expect(whatsApp).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=.*Office%20circle.*invites/);
    });

    test("the circle can't start with one person", async () => {
      await ownerPage.getByRole("button", { name: "Start circle" }).click();
      await expect(ownerPage.getByText("Invite at least one more member first")).toBeVisible();
    });

    test("a friend opens the invite, signs up from it, and is in the circle with no more questions", async () => {
      const problems = watch(friendPage);
      await friendPage.goto(inviteUrl);
      await expect(friendPage.getByRole("heading", { level: 1, name: "Office circle" })).toBeVisible();
      await expect(friendPage.getByText("Ada Obi wants you in")).toBeVisible();
      await friendPage.getByRole("link", { name: "Create an account to join" }).click();
      await signUp(friendPage, "Bola Ade", friendEmail);
      await expect(friendPage.getByText("Waiting for Ada Obi to start")).toBeVisible();
      expect(problems).toEqual([]);
      // the owner was looking at the circle all along: it says so, and the list updates with no reload
      await expect(ownerPage.getByRole("status").filter({ hasText: "Bola Ade joined" })).toBeVisible({
        timeout: 40_000,
      });
      await expect(ownerPage.getByRole("button", { name: "Move Bola Ade up" })).toBeVisible();
    });

    test("a tampered invite is refused on screen", async () => {
      await friendPage.goto(`${inviteUrl}x`);
      await expect(friendPage.getByText("This invite has expired")).toBeVisible();
    });

    test("the owner hears about it: the bell rings, and the screen updates by itself", async () => {
      await ownerPage.goto("/");
      await expect(ownerPage.getByRole("button", { name: /^Notifications, \d+ new$/ })).toBeVisible();
      await ownerPage.getByRole("button", { name: /^Notifications/ }).click();
      await expect(ownerPage.getByRole("link", { name: /Bola Ade joined/ })).toBeVisible();
      await ownerPage.keyboard.press("Escape");
      await expect(ownerPage.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
    });

    test("search finds a circle and a person, from anywhere", async () => {
      await ownerPage.goto("/");
      await ownerPage.getByRole("button", { name: "Search" }).click();
      const box = ownerPage.getByRole("searchbox", { name: "Search" });
      await box.fill("office");
      await expect(
        ownerPage
          .getByRole("dialog", { name: "Search" })
          .getByRole("link", { name: /Office circle/ })
          .first(),
      ).toBeVisible();
      await box.fill("bola");
      await expect(
        ownerPage
          .getByRole("dialog", { name: "Search" })
          .getByRole("link", { name: /Bola Ade/ })
          .first(),
      ).toBeVisible();
      await box.press("Escape");
      await expect(ownerPage.getByRole("dialog", { name: "Search" })).toBeHidden();
    });

    test("the owner reorders and starts; the order is then fixed", async () => {
      await ownerPage.goto(circleUrl);
      await ownerPage.getByRole("button", { name: "Move Bola Ade up" }).click();
      await expect(ownerPage.getByRole("button", { name: "Move Bola Ade down" })).toBeEnabled();
      await ownerPage.getByRole("button", { name: "Start circle" }).click();
      await expect(ownerPage.getByRole("link", { name: "Overview" })).toBeVisible();
      await ownerPage.goto(`${circleUrl}/schedule`);
      const rows = ownerPage.locator("main ol li");
      await expect(rows.first()).toContainText("Bola Ade");
      await expect(rows.nth(1)).toContainText("Ada Obi (you)");
    });

    test("home says what's owed, in one sentence", async () => {
      await ownerPage.goto("/");
      await expect(ownerPage.getByRole("heading", { level: 1 })).toContainText("Ada, you owe ₦5,000 by");
      await expect(ownerPage.getByRole("link", { name: "1 needs you" })).toBeVisible();
    });

    test("a declined card isn't paid, and says so", async () => {
      await pay(friendPage, circleUrl, "₦5,000", "Decline this card");
      await expect(friendPage.getByText("Your payment didn't go through")).toBeVisible();
    });

    test("the first member pays: the page waits for proof, then stamps it", async () => {
      await pay(ownerPage, circleUrl, "₦5,000");
      await ownerPage.waitForURL("**/paid?reference=*");
      await expect(ownerPage.getByText("Payment confirmed.")).toBeVisible();
      await ownerPage.goto(circleUrl);
      await expect(ownerPage.getByRole("heading", { name: "You've paid. Waiting on 1 more." })).toBeVisible();
      await expect(ownerPage.getByText("In the pool:")).toContainText("₦5,000");
    });

    test("the last member pays: the pot goes out, once, and the cycle moves on", async () => {
      await pay(friendPage, circleUrl, "₦5,000");
      await expect(friendPage.getByText("Payment confirmed.")).toBeVisible();
      // the one moment the app stops everything: your pot has landed, shown once.
      // Wait for it first: while it is open the page behind it is hidden, statement rows included,
      // and on a fast payout it is already open when the statement loads.
      const potDay = friendPage.getByRole("dialog", { name: "Your pot has landed" });
      await expect(async () => {
        await friendPage.goto(`${circleUrl}/statement`);
        await expect(potDay).toBeVisible({ timeout: 3000 });
      }).toPass({ timeout: 30_000 });
      await expect(potDay.getByText("SENT")).toBeVisible();
      await potDay.getByRole("button", { name: "Continue" }).click();
      await expect(potDay).toBeHidden();
      await friendPage.reload();
      await expect(friendPage.getByRole("cell", { name: "Pot to Bola Ade, cycle 1" })).toBeVisible();
      await expect(potDay).toBeHidden();
      await expect(friendPage.getByRole("cell", { name: /paid, cycle 1/ })).toHaveCount(2);
      await friendPage.goto(circleUrl);
      await expect(friendPage.getByText("Cycle 2 of 2")).toBeVisible();
    });

    test("the statement downloads, and every member can read the payments page", async () => {
      await ownerPage.goto(`${circleUrl}/statement`);
      const download = ownerPage.waitForEvent("download");
      await ownerPage.getByRole("button", { name: "Download CSV" }).click();
      expect((await download).suggestedFilename()).toBe("ajo-statement.csv");
      await friendPage.goto("/payments");
      await expect(friendPage.getByText("You received the pot")).toBeVisible();
      await friendPage.getByRole("button", { name: "Office circle" }).first().click();
      const receipt = friendPage.getByRole("dialog", { name: "Receipt" });
      await expect(receipt).toBeVisible();
      await friendPage.keyboard.press("Escape");
      await expect(receipt).toBeHidden();
    });

    test("activity, the calendar and a member's record tell the same story", async () => {
      await friendPage.goto("/activity");
      await expect(friendPage.getByText("Bola Ade paid ₦5,000 for cycle 1")).toBeVisible();
      await friendPage.getByRole("button", { name: "Mark all read" }).click();
      await friendPage.goto("/calendar");
      await expect(friendPage.getByText("Office circle").first()).toBeVisible();
      await friendPage.goto(`${circleUrl}/members`);
      await friendPage.getByRole("link", { name: "Ada Obi" }).click();
      await expect(friendPage.getByRole("heading", { level: 1, name: "Ada Obi" })).toBeVisible();
      await expect(friendPage.getByText("Never bank details.")).toBeVisible();
    });

    test("settings: the bank's name before saving, Pidgin, and devices", async () => {
      await friendPage.goto("/settings?tab=Payout+account");
      await friendPage.getByLabel("Bank").click();
      await friendPage.getByRole("searchbox", { name: "Search" }).fill("gt");
      await friendPage.getByRole("option", { name: "GTBank" }).click();
      await friendPage.getByLabel("Account number").fill("0123456789");
      await friendPage.getByRole("button", { name: "Check the account" }).click();
      await expect(friendPage.getByText("Simulated account")).toBeVisible();
      await friendPage.getByRole("button", { name: "Save this account" }).click();
      await expect(friendPage.locator("section").getByText("GTBank •••• 6789")).toBeVisible();

      await friendPage.goto("/settings");
      await friendPage.getByLabel("Language").click();
      const saved = friendPage.waitForResponse((r) => r.url().endsWith("/users/me") && r.request().method() === "PUT");
      await friendPage.getByRole("option", { name: "Pidgin" }).click();
      await expect(friendPage.getByRole("link", { name: "Your ajo" }).first()).toBeVisible();
      expect((await saved).ok()).toBe(true);
      await friendPage.reload();
      await expect(friendPage.getByRole("link", { name: "Your ajo" }).first()).toBeVisible();
      await friendPage.getByLabel("Language").click();
      await friendPage.getByRole("option", { name: "English" }).click();
      await expect(friendPage.locator("html")).toHaveAttribute("lang", "en");
      await friendPage.goto("/settings?tab=Security");
      await expect(friendPage.getByText("This device")).toBeVisible();
    });

    test("with a real account: change photo, message the owner, check the book, download a receipt", async () => {
      const problems = watch(friendPage);
      await friendPage.goto("/settings");
      await expect(friendPage.locator("main img")).toHaveCount(0);
      // a real picture, drawn here and shrunk by the same code a phone uses
      const choose = async (colour: string) => {
        const png = await friendPage.evaluate(async (fill) => {
          const c = document.createElement("canvas");
          c.width = 900;
          c.height = 900;
          const x = c.getContext("2d")!;
          x.fillStyle = fill;
          x.fillRect(0, 0, 900, 900);
          const blob = await new Promise<Blob>((done) => c.toBlob((b) => done(b!), "image/png"));
          return [...new Uint8Array(await blob.arrayBuffer())];
        }, colour);
        await friendPage.getByLabel("Change photo").setInputFiles({
          name: `${colour.slice(1)}.png`,
          mimeType: "image/png",
          buffer: Buffer.from(png),
        });
      };
      // [red, blue] of the picture on screen
      const showing = () =>
        friendPage.evaluate(async () => {
          const i = document.querySelector<HTMLImageElement>("main img");
          if (!i) return [0, 0];
          await i.decode();
          const c = document.createElement("canvas");
          c.width = c.height = 1;
          const x = c.getContext("2d")!;
          x.drawImage(i, 0, 0, 1, 1);
          const [r, , b] = x.getImageData(0, 0, 1, 1).data;
          return [r, b];
        });
      await choose("#1f2a6b");
      await expect(friendPage.locator("main img")).toHaveCount(1);
      await expect
        .poll(async () => {
          const [r, b] = await showing();
          return b! > r!;
        })
        .toBe(true);
      // changing it again must show the new one straight away
      await choose("#c9320f");
      await expect
        .poll(async () => {
          const [r, b] = await showing();
          return r! > b!;
        })
        .toBe(true);
      await friendPage.goto(`${circleUrl}/members`);
      await expect(friendPage.locator("main table img")).toHaveCount(1);

      await friendPage.goto(`${circleUrl}/messages`);
      await friendPage.getByLabel("Your message").fill("Please check the date for cycle 2");
      await friendPage.getByRole("button", { name: "Send" }).click();
      await expect(friendPage.getByText("Please check the date for cycle 2")).toBeVisible();
      await ownerPage.goto(`${circleUrl}/messages`);
      await expect(ownerPage.getByText("Please check the date for cycle 2")).toBeVisible();

      // real hashes from the real server, checked by the browser
      await friendPage.goto(`${circleUrl}/book`);
      await expect(friendPage.getByText("SEALED", { exact: true })).toBeVisible();
      await expect(friendPage.getByRole("heading", { name: /Your phone checked all \d+ lines/ })).toBeVisible();

      await friendPage.goto("/payments");
      await friendPage.getByRole("button", { name: "Office circle" }).first().click();
      const receipt = friendPage.getByRole("dialog", { name: "Receipt" });
      await expect(receipt.getByRole("img", { name: "QR code to check this receipt" })).toBeVisible();
      const file = friendPage.waitForEvent("download");
      await receipt.getByRole("button", { name: "Download" }).click();
      const pdf = readFileSync(await (await file).path());
      expect(pdf.subarray(0, 8).toString()).toBe("%PDF-1.4");
      expect(problems).toEqual([]);
    });

    test("with a real account: change email needs both codes", async ({ browser }) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      const before = emailFor("temi");
      const after = emailFor("temi-new");
      await page.goto("/signup");
      await signUp(page, "Temi Lawal", before);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Temi, start your first circle.");
      await page.goto("/settings");
      await page.getByRole("button", { name: "Change email" }).click();
      await page.getByLabel("New email").fill(after);
      // no password on this account: an emailed code stands in for it
      await page.getByRole("button", { name: "Email me the code" }).click();
      await expect(page.getByRole("button", { name: "Sent. Send it again" })).toBeVisible();
      await page.getByLabel("The code we email you").fill(await codeFor(before));
      await page.getByRole("button", { name: "Send the codes" }).click();
      await expect(page.getByLabel(`Code sent to ${before}`)).toBeVisible(); // the emails have gone by now
      await page.getByLabel(`Code sent to ${before}`).fill(await codeFor(before));
      await page.getByLabel(`Code sent to ${after}`).fill("000000");
      await page.getByRole("button", { name: "Change my email" }).click();
      await expect(page.getByText("That code is wrong or has expired")).toBeVisible();
      await page.getByLabel(`Code sent to ${after}`).fill(await codeFor(after));
      await page.getByRole("button", { name: "Change my email" }).click();
      await expect(page.getByText("Your email has changed.")).toBeVisible();
      await expect(page.getByLabel("Email", { exact: true })).toHaveValue(after);
      await context.close();
    });

    test("sign-out really signs out; a wrong password gets one plain answer", async () => {
      const page = await (await friendPage.context().browser()!.newContext()).newPage();
      await addPassword(friendPage, friendEmail);
      await page.goto("/circles");
      await page.waitForURL("**/signin?next=*");
      await page.getByRole("button", { name: "Use my password instead" }).click();
      await page.getByLabel("Email").fill(friendEmail);
      await page.getByLabel("Password", { exact: true }).fill("not the right password");
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page.getByText("Invalid email or password")).toBeVisible();
      await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
      await page.getByRole("button", { name: "Continue" }).click();
      await page.waitForURL("**/circles");
      await page.goto("/settings");
      await page.getByRole("button", { name: "Sign out" }).click();
      await page.goto("/circles");
      await page.waitForURL("**/signin?next=*");
      await page.context().close();
    });

    test("the admin console is hidden from members, and open to the admin", async () => {
      await friendPage.goto("/");
      await expect(friendPage.getByRole("link", { name: "Admin" })).toHaveCount(0);
      await friendPage.goto("/admin");
      await expect(friendPage.getByText("Not found")).toBeVisible();

      const context = await friendPage.context().browser()!.newContext();
      const page = await context.newPage();
      await page.goto("/signup");
      await signUp(page, "The Admin", process.env.E2E_ADMIN!);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("start your first circle");
      await page.goto("/admin");
      await expect(page.getByRole("heading", { level: 1, name: "Admin" })).toBeVisible();
      await page.getByRole("button", { name: "Check the books now" }).click();
      await expect(page.getByText(/0 problems/)).toBeVisible();
      await expect(page.getByRole("cell", { name: "contribution.paid" }).first()).toBeVisible();
      await context.close();
    });
  });

test.describe("the demo", () => {
  test("it runs with no account, pays end to end, and shows it's a demo", async ({ page }) => {
    const problems = watch(page);
    await page.goto("/demo");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Efe, you owe ₦10,000 by");
    await expect(page.getByText("Demo: sample data, and nothing is saved.")).toBeVisible();
    await page.getByRole("link", { name: "Pay Office circle" }).click();
    await expect(page).toHaveURL(/\/demo\/circles\/office$/);
    await expect(page.getByRole("heading", { name: "Your name is the only one missing." })).toBeVisible();
    await page.getByRole("button", { name: "Pay ₦10,000" }).click();
    await page.getByRole("button", { name: "Continue to Paystack" }).click();
    await page.waitForURL("**/demo/circles/office/paid?reference=*");
    await expect(page.getByText("Payment confirmed.")).toBeVisible();
    for (const path of [
      "/demo/circles",
      "/demo/circles/forming",
      "/demo/circles/family/statement",
      "/demo/calendar",
      "/demo/payments",
      "/demo/activity",
      "/demo/settings",
      "/demo/admin",
      "/demo/help",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    }
    expect(problems).toEqual([]);
  });
});

test.describe("every screen, at every width", () => {
  const PATHS = [
    "/demo",
    "/demo/circles",
    "/demo/circles/new",
    "/demo/circles/office",
    "/demo/circles/office/members",
    "/demo/circles/office/schedule",
    "/demo/circles/office/statement",
    "/demo/circles/office/settings",
    "/demo/circles/office/book",
    "/demo/circles/office/turns",
    "/demo/circles/office/messages",
    "/demo/circles/office/disputes",
    "/demo/goals",
    "/demo/r/demo-receipt",
    "/demo/r/forged",
    "/demo/record/x",
    "/demo/status",
    "/demo/settings?tab=Payment+methods",
    "/demo/settings?tab=Notifications",
    "/demo/settings?tab=Preferences",
    "/demo/settings?tab=Your+data",
    "/demo/circles/forming",
    "/demo/people/office/u-blessing",
    "/demo/calendar",
    "/demo/payments",
    "/demo/activity",
    "/demo/settings",
    "/demo/settings?tab=Security",
    "/demo/help",
    "/demo/admin",
    "/signin",
    "/signup",
    "/start",
    "/forgot",
    "/nope",
  ];
  for (const width of [1440, 768, 390, 360]) {
    test(`nothing scrolls sideways at ${width}px`, async ({ page }) => {
      const problems = watch(page);
      await page.setViewportSize({ width, height: 844 });
      for (const path of PATHS) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await noSideways(page);
      }
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await noSideways(page);
      expect(problems).toEqual([]);
    });
  }
});

test.describe("what makes Ajo different, in a real browser", () => {
  test("the phone itself checks the sealed book, and catches a change", async ({ page }) => {
    const problems = watch(page);
    await page.goto("/demo/circles/office/book");
    await expect(page.getByText("SEALED", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Your phone checked all \d+ lines/ })).toBeVisible();
    await page.getByRole("button", { name: "See what tampering looks like" }).click();
    await expect(page.getByText(/The check caught it at line \d+/)).toBeVisible();
    expect(problems).toEqual([]);
  });

  test("the fee is on screen before anyone pays, and the member picks how", async ({ page }) => {
    await page.goto("/demo/circles/office");
    await page.getByRole("button", { name: "Pay ₦10,000" }).click();
    const sheet = page.getByRole("dialog", { name: "Confirm your payment" });
    await expect(sheet.getByText("Payment fee")).toBeVisible();
    await expect(sheet.getByText("Free")).toBeVisible();
    await expect(sheet.getByText("₦10,000").first()).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Bank transfer" })).toHaveAttribute("aria-pressed", "true");
    await expect(sheet.getByText("Pay automatically from next cycle")).toBeHidden();
    await sheet.getByRole("button", { name: "Card" }).click();
    await expect(sheet.getByText("Pay automatically from next cycle")).toBeVisible();
  });

  test("a genuine receipt says so, and a forged one says so louder", async ({ page }) => {
    await page.goto("/demo/r/demo-receipt");
    await expect(page.getByText("GENUINE", { exact: true })).toBeVisible();
    await expect(page.getByText("Efe O.")).toBeVisible();
    await page.goto("/demo/r/forged");
    await expect(page.getByText("NOT GENUINE")).toBeVisible();
  });

  test("a swap can be answered, and a receipt carries its QR and download", async ({ page }) => {
    await page.goto("/demo/circles/office/turns");
    await expect(page.getByText("My rent is due next month")).toBeVisible();
    await page.getByRole("button", { name: "Agree" }).click();
    await expect(page.getByText("Agreed")).toBeVisible();
    await page.goto("/demo/payments");
    await page.getByRole("button", { name: "Office circle" }).first().click();
    const receipt = page.getByRole("dialog", { name: "Receipt" });
    await expect(receipt.getByRole("img", { name: "QR code to check this receipt" })).toBeVisible();
    const download = page.waitForEvent("download");
    await receipt.getByRole("button", { name: "Download" }).click();
    expect((await download).suggestedFilename()).toContain("ajo-receipt");
  });

  test("the ring becomes a picture for the group", async ({ page }) => {
    // a computer with no share sheet saves the picture instead, which a test can open
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "canShare", { value: () => false });
    });
    await page.goto("/demo/circles/office");
    const file = page.waitForEvent("download");
    await page.getByRole("button", { name: "Share the ring" }).click();
    const download = await file;
    expect(download.suggestedFilename()).toBe("ajo-ring.png");
    const path = await download.path();
    const bytes = readFileSync(path);
    expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    expect(bytes.length).toBeGreaterThan(20_000);
    await expect(page.getByRole("link", { name: "Send to WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\//);
  });

  test("the pot planner says what's short, and low-data mode really goes quiet", async ({ page }) => {
    await page.goto("/demo/goals");
    await expect(page.getByRole("heading", { name: "School fees" })).toBeVisible();
    await expect(page.getByText(/You're ₦50,000 short/)).toBeVisible();
    await page.goto("/demo/settings?tab=Preferences");
    await page.getByRole("switch", { name: "Low-data mode" }).click();
    await expect(page.locator("html")).toHaveClass(/low-data/);
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/low-data/);
  });

  test("the language sticks, in all five", async ({ page }) => {
    await page.goto("/demo/settings");
    for (const [label, code] of [
      ["Yorùbá", "yo"],
      ["Igbo", "ig"],
      ["Hausa", "ha"],
      ["Pidgin", "pcm"],
      ["English", "en"],
    ] as const) {
      // the label is in the language you're reading
      await page.getByLabel(/^(Language|Èdè|Asụsụ|Harshe)$/).click();
      await page.getByRole("option", { name: label, exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("lang", code);
    }
  });
});

test.describe("everyone can use it", () => {
  const SCREENS = [
    "/",
    "/signin",
    "/signup",
    "/start",
    "/demo",
    "/demo/circles",
    "/demo/circles/new",
    "/demo/circles/office",
    "/demo/circles/office/members",
    "/demo/circles/office/schedule",
    "/demo/circles/office/statement",
    "/demo/circles/office/book",
    "/demo/circles/office/turns",
    "/demo/circles/office/messages",
    "/demo/circles/office/disputes",
    "/demo/circles/office/settings",
    "/demo/circles/forming",
    "/demo/goals",
    "/demo/payments",
    "/demo/calendar",
    "/demo/activity",
    "/demo/settings",
    "/demo/settings?tab=Security",
    "/demo/settings?tab=Payment+methods",
    "/demo/settings?tab=Notifications",
    "/demo/help",
    "/demo/admin",
    "/demo/r/demo-receipt",
    "/demo/r/forged",
    "/demo/record/x",
  ];
  test("no serious accessibility fault on any screen (WCAG 2.2 AA rules)", async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: "reduce" }); // measure the page, not the page halfway through fading in
    const faults: string[] = [];
    for (const path of SCREENS) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const r = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      for (const v of r.violations.filter((x) => x.impact === "serious" || x.impact === "critical")) {
        faults.push(`${path}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target.join(" ")}`);
      }
    }
    expect(faults).toEqual([]);
  });

  test("the dark page passes the same checks, and the website stays as it was", async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => localStorage.setItem("ajo-theme", "dark"));
    const faults: string[] = [];
    for (const path of SCREENS.filter((p) => p !== "/")) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      const r = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      for (const v of r.violations.filter((x) => x.impact === "serious" || x.impact === "critical")) {
        faults.push(`${path}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target.join(" ")}`);
      }
    }
    expect(faults).toEqual([]);
    await page.goto("/");
    await expect(page.locator(".landing")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  });

  test("a screen that can't load offers a way out, not a spinner for ever", async ({ page }) => {
    await page.route(/screens\/help-admin/, (route) => route.abort());
    await page.goto("/demo/help");
    await expect(page.getByRole("heading", { name: "This page didn't load." })).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  test("the built site opens with no network, and the fee can't be reached offline", async ({ browser }) => {
    const context = await browser.newContext({ baseURL: "http://localhost:5174" });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.reload(); // the worker is in charge from the second load
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await context.setOffline(false);
    const manifest = await page.request.get("/manifest.webmanifest");
    expect((await manifest.json()).icons.length).toBe(3);
    await context.close();
  });
});
