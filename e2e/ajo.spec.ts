import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";

// The whole product, in a real browser, against the real API and a real PostgreSQL. Only Paystack is a stand-in.
const LOG = process.env.AJO_LOG ?? "server/.dev.log";
const run = randomUUID().slice(0, 6);
const PW = "correct-horse-battery";
mkdirSync("e2e/shots", { recursive: true });

function codeFor(email: string) {
  const lines = readFileSync(LOG, "utf8").split("\n").filter((l) => l.includes(email) && l.includes("code is"));
  return /code is (\d{6})/.exec(lines.at(-1) ?? "")?.[1];
}
async function signUp(page: Page, name: string, email: string) {
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Send my code" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect.poll(() => codeFor(email)).toBeTruthy();
  await page.getByLabel("Code").fill(codeFor(email)!);
  await page.getByRole("button", { name: "Verify and continue" }).click();
}
const fresh = async (browser: Browser, width = 1280, height = 860) => (await browser.newContext({ viewport: { width, height } })).newPage();
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("a circle runs from sign-up to payout, in the browser", async ({ browser }) => {
  const ada = await fresh(browser);
  const errors: string[] = [];
  ada.on("pageerror", (e) => errors.push(e.message));

  await ada.goto("/");
  await ada.screenshot({ path: "e2e/shots/01-landing.png" });
  await ada.getByRole("link", { name: "Start a circle" }).click();

  // validation is shown next to the field
  await ada.getByRole("button", { name: "Send my code" }).click();
  await expect(ada.getByText("Enter your name")).toBeVisible();
  await ada.screenshot({ path: "e2e/shots/02-signup-errors.png" });

  await signUp(ada, "Ada Obi", `ada-${run}@test.ng`);
  await expect(ada.getByRole("heading", { name: "No circles yet" })).toBeVisible();
  await ada.screenshot({ path: "e2e/shots/03-empty.png" });

  // create a circle from the UI
  await ada.getByRole("link", { name: "Create a circle" }).click();
  await ada.getByLabel("Circle name").fill("Office circle");
  await ada.getByRole("button", { name: "Create circle" }).click();
  await expect(ada.getByText("Enter an amount")).toBeVisible();
  await ada.getByLabel("Each member pays").fill("10,000");
  await ada.getByLabel("Members", { exact: true }).fill("3");
  await expect(ada.getByText("₦30,000")).toBeVisible();
  await ada.screenshot({ path: "e2e/shots/04-new-circle.png" });
  await ada.getByRole("button", { name: "Create circle" }).click();

  // invite
  await ada.getByRole("button", { name: "Create invite link" }).click();
  const link = await ada.getByLabel("Invite link").inputValue();
  expect(link).toContain("/join/");

  // Bola and Chi arrive by the link, sign up, and land back on the invite
  const join = async (name: string, width?: number, height?: number) => {
    const p = await fresh(browser, width, height);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(link);
    await p.getByRole("link", { name: "Create an account" }).click();
    await signUp(p, name, `${name.split(" ")[0]!.toLowerCase()}-${run}@test.ng`);
    await expect(p.getByText("Ada Obi invited you to")).toBeVisible();
    return p;
  };
  const bola = await join("Bola Ade");
  await bola.screenshot({ path: "e2e/shots/05-join.png" });
  await bola.getByRole("button", { name: "Join this circle" }).click();
  await expect(bola.getByText("The owner starts the circle")).toBeVisible();
  const chi = await join("Chi Eze", 360, 740);
  await chi.getByRole("button", { name: "Join this circle" }).click();
  await expect(chi.getByText("The owner starts the circle")).toBeVisible();

  // the owner swaps the order, then starts
  await ada.reload();
  await expect(ada.getByText("3 of 3 members")).toBeVisible();
  await ada.getByRole("button", { name: "Move Bola Ade up" }).click();
  await expect(ada.getByRole("button", { name: "Move Bola Ade up" })).toBeDisabled();
  await ada.screenshot({ path: "e2e/shots/06-forming.png", fullPage: true });
  await ada.getByRole("button", { name: "Start circle" }).click();
  await expect(ada.getByText("0 of 3 paid")).toBeVisible();
  await expect(ada.getByText("goes to Bola Ade when everyone has paid")).toBeVisible();
  await ada.screenshot({ path: "e2e/shots/07-running.png", fullPage: true });

  const pay = async (p: Page) => {
    await p.reload();
    await p.getByRole("button", { name: /^Pay ₦10,000/ }).click();
    await p.getByRole("button", { name: "Pay with test card" }).click();
    await expect(p.getByText("You have paid this cycle").or(p.getByText("Payment confirmed")).first()).toBeVisible({ timeout: 40000 });
  };
  await pay(ada);
  await expect(ada.getByText("Payment confirmed. Your receipt is on its way.")).toBeVisible();
  await ada.screenshot({ path: "e2e/shots/08-paid.png", fullPage: true });
  await pay(bola);

  // Phone: the last member pays, the pot goes out, and the next cycle opens
  await chi.reload();
  expect(await noOverflow(chi)).toBe(true);
  await chi.screenshot({ path: "e2e/shots/09-phone-circle.png", fullPage: true });
  await chi.getByRole("button", { name: /^Pay ₦10,000/ }).click();
  await chi.getByRole("button", { name: "Pay with test card" }).click();
  await expect(chi.getByText("Cycle 2 of 3")).toBeVisible({ timeout: 40000 });

  await ada.reload();
  await expect(ada.getByText("Cycle 2 of 3")).toBeVisible();
  await expect(ada.getByText("goes to you when everyone has paid")).toBeVisible();
  await ada.screenshot({ path: "e2e/shots/10-cycle-two.png", fullPage: true });

  // the statement proves it: three in, one out, nothing left
  await ada.getByRole("link", { name: /See every naira/ }).click();
  await expect(ada.getByText("Paid Bola Ade, cycle 1")).toBeVisible();
  await expect(ada.getByText("−₦30,000")).toBeVisible();
  await expect(ada.getByRole("cell", { name: /paid cycle 1/ })).toHaveCount(3);
  await ada.screenshot({ path: "e2e/shots/11-statement.png", fullPage: true });
  await chi.goto(ada.url());
  await expect(chi.getByText("Paid Bola Ade, cycle 1")).toBeVisible();
  expect(await noOverflow(chi)).toBe(true);
  await chi.screenshot({ path: "e2e/shots/12-phone-statement.png", fullPage: true });

  // dashboard, and a non-member gets nothing
  await ada.goto("/circles");
  await expect(ada.getByRole("heading", { name: "Office circle" })).toBeVisible();
  await ada.screenshot({ path: "e2e/shots/13-dashboard.png" });
  const stranger = await fresh(browser);
  await stranger.goto("/signup");
  await signUp(stranger, "Stranger Danger", `stranger-${run}@test.ng`);
  await expect(stranger.getByRole("heading", { name: "No circles yet" })).toBeVisible();
  const circleUrl = chi.url().replace("/statement", "");
  await stranger.goto(circleUrl);
  await expect(stranger.getByText("Circle not found")).toBeVisible();

  // settings at phone width, then sign out and back in
  await chi.goto("/settings");
  await chi.getByLabel("Bank").selectOption("058");
  await chi.getByLabel("Account number").fill("0123456789");
  await chi.getByRole("button", { name: "Save account" }).click();
  await expect(chi.getByText("Currently the account ending 6789.")).toBeVisible();
  expect(await noOverflow(chi)).toBe(true);
  await chi.screenshot({ path: "e2e/shots/14-phone-settings.png", fullPage: true });
  await chi.getByRole("button", { name: "Sign out" }).click();
  await chi.goto("/signin");
  await chi.getByLabel("Email").fill(`chi-${run}@test.ng`);
  await chi.getByLabel("Password").fill("wrong-password");
  await chi.getByRole("button", { name: "Sign in" }).click();
  await expect(chi.getByText("Wrong email or password")).toBeVisible();
  await chi.getByLabel("Password").fill(PW);
  await chi.getByRole("button", { name: "Sign in" }).click();
  await expect(chi.getByRole("heading", { name: "Office circle" })).toBeVisible();

  expect(errors).toEqual([]);
});

test("every screen works by keyboard: sign-in reaches its button", async ({ page }) => {
  await page.goto("/signin");
  await page.keyboard.press("Tab");
  const focused: string[] = [];
  for (let i = 0; i < 6; i++) {
    focused.push(await page.evaluate(() => document.activeElement?.textContent?.trim() || (document.activeElement as HTMLInputElement)?.name || ""));
    await page.keyboard.press("Tab");
  }
  expect(focused).toEqual(expect.arrayContaining(["email", "password", "Sign in"]));
});
