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
  await page.getByLabel("Code").fill(await codeFor(address));
  await page.getByLabel("Choose a password").fill(PASSWORD);
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page.getByText("Question 1 of 3")).toBeVisible();
}
async function skipWelcome(page: Page) {
  await page.getByRole("button", { name: "Do this later" }).click();
  await page.getByRole("button", { name: "Do this later" }).click();
  await page.getByRole("button", { name: "Take me in" }).click();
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
      await ownerPage.getByRole("link", { name: "Start a circle" }).first().click();
      await signUp(ownerPage, "Ada Obi", ownerEmail);
      await skipWelcome(ownerPage);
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
      await ownerPage.getByRole("button", { name: "Create invite link" }).click();
      inviteUrl = await ownerPage.getByLabel("Invite link").inputValue();
      expect(inviteUrl).toContain("/invites/");
    });

    test("the circle can't start with one person", async () => {
      await ownerPage.getByRole("button", { name: "Start circle" }).click();
      await expect(ownerPage.getByText("Invite at least one more member first")).toBeVisible();
    });

    test("a friend opens the invite, signs up from it, and lands back on it to join", async () => {
      const problems = watch(friendPage);
      await friendPage.goto(inviteUrl);
      await expect(friendPage.getByRole("heading", { level: 1, name: "Office circle" })).toBeVisible();
      await expect(friendPage.getByText("Ada Obi wants you in")).toBeVisible();
      await friendPage.getByRole("link", { name: "Create an account to join" }).click();
      await signUp(friendPage, "Bola Ade", friendEmail);
      await skipWelcome(friendPage);
      await friendPage.getByRole("button", { name: "Join this circle" }).click();
      await expect(friendPage.getByText("Waiting for Ada Obi to start")).toBeVisible();
      expect(problems).toEqual([]);
    });

    test("a tampered invite is refused on screen", async () => {
      await friendPage.goto(`${inviteUrl}x`);
      await expect(friendPage.getByText("This invite has expired")).toBeVisible();
    });

    test("the owner reorders and starts; the order is then fixed", async () => {
      await ownerPage.reload();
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
      await expect(async () => {
        await friendPage.goto(`${circleUrl}/statement`);
        await expect(friendPage.getByRole("cell", { name: "Pot to Bola Ade, cycle 1" })).toBeVisible({ timeout: 1000 });
      }).toPass({ timeout: 20_000 });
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
      await friendPage.getByLabel("Bank").selectOption("058");
      await friendPage.getByLabel("Account number").fill("0123456789");
      await friendPage.getByRole("button", { name: "Check the account" }).click();
      await expect(friendPage.getByText("Simulated account")).toBeVisible();
      await friendPage.getByRole("button", { name: "Save this account" }).click();
      await expect(friendPage.getByText("GTBank •••• 6789")).toBeVisible();

      await friendPage.goto("/settings");
      await friendPage.getByRole("button", { name: "Pidgin" }).click();
      await expect(friendPage.getByRole("link", { name: "Your ajo" }).first()).toBeVisible();
      await friendPage.reload();
      await expect(friendPage.getByRole("link", { name: "Your ajo" }).first()).toBeVisible();
      await friendPage.getByRole("button", { name: "English" }).click();
      await friendPage.goto("/settings?tab=Security");
      await expect(friendPage.getByText("This device")).toBeVisible();
    });

    test("sign-out really signs out; a wrong password gets one plain answer", async () => {
      const page = await (await friendPage.context().browser()!.newContext()).newPage();
      await page.goto("/circles");
      await page.waitForURL("**/signin?next=*");
      await page.getByLabel("Email").fill(friendEmail);
      await page.getByLabel("Password").fill("not the right password");
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page.getByText("Invalid email or password")).toBeVisible();
      await page.getByLabel("Password").fill(PASSWORD);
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
      await skipWelcome(page);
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
    "/demo/circles/forming",
    "/demo/people/office/u-chi",
    "/demo/calendar",
    "/demo/payments",
    "/demo/activity",
    "/demo/settings",
    "/demo/settings?tab=Security",
    "/demo/help",
    "/demo/admin",
    "/signin",
    "/signup",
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
