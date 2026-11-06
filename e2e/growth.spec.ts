import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

// The new ways in, and the life of a group, in real browsers. The code comes from the same stand-in mailbox.

const stamp = Date.now().toString(36);
const CHECKOUT = "http://localhost:8788";
const address = (who: string) => `${who}-${stamp}@ajo.test`;

async function codeFor(to: string, skip = 0) {
  for (let i = 0; i < 40; i++) {
    const mails = (await (await fetch(`${CHECKOUT}/dev/emails?to=${encodeURIComponent(to)}`)).json()) as {
      subject: string;
    }[];
    const code = mails.length > skip ? /\b(\d{6})\b/.exec(mails.at(-1)?.subject ?? "")?.[1] : undefined;
    if (code) return code;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no code for ${to}`);
}
async function join(page: Page, name: string, to: string) {
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email").fill(to);
  await page.getByRole("button", { name: "Send my code" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.getByLabel("Code").fill(await codeFor(to));
}
async function chooseDay(page: Page, label: string) {
  await page.getByLabel(label).click();
  await page.getByRole("button", { name: "Next month" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^15 / }).click();
}

test.describe("the first five minutes", () => {
  test("you build your circle first, say who you are after, and it's waiting for you", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Start a circle" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Build your circle." })).toBeVisible();
    await page.getByLabel("Circle name").fill("Our first circle");
    await page.getByLabel("Each member pays (₦)").fill("20,000");
    await page.getByLabel("Number of members").fill("3");
    await expect(page.getByText("₦60,000", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Save it and invite people" }).click();
    await join(page, "Zainab Bello", address("zainab"));
    await expect(page.getByRole("heading", { level: 1, name: "Our first circle" })).toBeVisible();
    await expect(page.getByLabel("Invite link")).toHaveValue(/\/invites\//);
    await expect(page.getByText("Where should your pot land?")).toHaveCount(0);
  });

  test("signing in with just a code: the same door, and a new address is asked its name", async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const to = address("new-at-the-door");
    await page.goto("/signin");
    await page.getByLabel("Email").fill(to);
    await page.getByRole("button", { name: "Send me a code" }).click();
    await page.getByLabel("Code").fill(await codeFor(to));
    await expect(page.getByRole("heading", { name: "What should we call you?" })).toBeVisible();
    await page.getByLabel("Full name").fill("Kemi Door");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Kemi, start your first circle.");
    await page.getByRole("button", { name: /^Notifications/ }).waitFor();
    await page.goto("/settings");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.goto("/signin");
    await page.getByLabel("Email").fill(to);
    await page.getByRole("button", { name: "Send me a code" }).click();
    await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
    await page.getByLabel("Code").fill(await codeFor(to, 1));
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Kemi, start your first circle.");
    await context.close();
  });

  test("a wrong code says so, and doesn't let you in", async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const to = address("wrong-code");
    await page.goto("/signin");
    await page.getByLabel("Email").fill(to);
    await page.getByRole("button", { name: "Send me a code" }).click();
    await page.getByLabel("Code").fill("000000");
    await expect(page.getByText("That code is wrong or has expired")).toBeVisible();
    await context.close();
  });

  test("Continue with Google goes there and comes back signed in", async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("/signup");
    await page.getByRole("link", { name: "Continue with Google" }).click();
    await page.getByLabel("Email").fill(address("google"));
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Gabi, start your first circle.");
    await context.close();
  });
});

test.describe("a group's life", () => {
  test("the wall: one writes, the other sees it with no reload, and the writer can take it down", async ({
    browser,
  }) => {
    const ownerContext = await browser.newContext();
    const friendContext = await browser.newContext();
    const owner = await ownerContext.newPage();
    const friend = await friendContext.newPage();
    await owner.goto("/signup");
    await join(owner, "Wale Akin", address("wale"));
    await expect(owner.getByRole("heading", { level: 1 })).toContainText("Wale, start your first circle.");
    await owner.goto("/circles/new");
    await owner.getByLabel("Circle name").fill("Wall circle");
    await owner.getByRole("button", { name: "Create circle" }).click();
    await expect(owner.getByLabel("Invite link")).toHaveValue(/\/invites\//);
    const invite = await owner.getByLabel("Invite link").inputValue();
    const circle = new URL(owner.url()).pathname;
    await friend.goto(invite);
    await friend.getByRole("link", { name: "Create an account to join" }).click();
    await join(friend, "Ngozi Eze", address("ngozi"));
    await expect(friend.getByText("Waiting for Wale Akin to start")).toBeVisible();
    await owner.getByRole("button", { name: "Start circle" }).click();
    await expect(owner.getByRole("link", { name: "Overview" })).toBeVisible();

    await owner.goto(`${circle}/messages`);
    await friend.goto(`${circle}/messages`);
    await friend.getByLabel("Write to everyone").fill("Hello everyone, please pay by Friday");
    await friend.getByRole("button", { name: "Post" }).click();
    await expect(friend.getByText("Hello everyone, please pay by Friday")).toBeVisible();
    // the owner's screen hears about it by itself, as with every other change
    await expect(owner.getByText("Hello everyone, please pay by Friday")).toBeVisible({ timeout: 40_000 });
    await friend.getByRole("button", { name: "Remove" }).click();
    await expect(friend.getByText("Hello everyone, please pay by Friday")).toHaveCount(0);
    await ownerContext.close();
    await friendContext.close();
  });

  test("owner picks: everyone picks their own turn, and a taken turn can't be taken", async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("/signup");
    await join(page, "Sade Ojo", address("sade"));
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Sade, start your first circle.");
    await page.goto("/circles/new");
    await page.getByLabel("Circle name").fill("Turns circle");
    await page.getByRole("button", { name: "More choices" }).or(page.getByText("More choices")).first().click();
    await page.getByRole("button", { name: "Everyone picks their own" }).click();
    await chooseDay(page, "First payment due");
    await page.getByRole("button", { name: "Create circle" }).click();
    await expect(page.getByRole("heading", { name: "Pick your turn" })).toBeVisible();
    await page.getByRole("button", { name: "Take turn 3" }).click();
    await expect(page.getByRole("button", { name: "Take turn 1" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Take turn 3" })).toHaveCount(0);
    await context.close();
  });
});

test.describe("comfort", () => {
  test("the list keeps to the keyboard: arrows, Enter and Escape", async ({ page }) => {
    await page.goto("/demo/circles/forming");
    await expect(page.getByRole("heading", { level: 1, name: "Lekki traders" })).toBeVisible();
    await page.goto("/demo/settings?tab=Payout+account");
    await page
      .getByRole("button", { name: /Change|Add/ })
      .first()
      .click();
    await page.getByLabel("Bank").click();
    await expect(page.getByRole("listbox", { name: "Bank" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox", { name: "Bank" })).toHaveCount(0);
    await page.getByLabel("Bank").click();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox", { name: "Bank" })).toHaveCount(0);
  });

  test("the calendar won't let you choose a day in the past", async ({ page }) => {
    await page.goto("/demo/circles/new");
    await page.getByText("More choices").click();
    await page.getByLabel("First payment due").click();
    const dialog = page.getByRole("dialog", { name: "First payment due" });
    await expect(dialog).toBeVisible();
    const today = new Date(Date.now() + 3_600_000);
    if (today.getUTCDate() > 1) {
      await expect(dialog.getByRole("button", { name: /^1 / }).first()).toBeDisabled();
    }
    await dialog.getByRole("button", { name: "Next month" }).click();
    await dialog.getByRole("button", { name: /^15 / }).click();
    await expect(dialog).toHaveCount(0);
  });

  test("on a phone, Settings is a list, and installing is always on offer", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/demo/settings");
    await expect(page.getByRole("link", { name: /^Security/ })).toBeVisible();
    await page.getByRole("button", { name: "Add it" }).click();
    await expect(page.getByRole("dialog", { name: "Put Ajo on your phone" })).toBeVisible();
    await page.getByRole("button", { name: "Got it" }).click();
    await page.getByRole("link", { name: /^Security/ }).click();
    await expect(page.getByRole("heading", { name: "Security", exact: true })).toBeVisible();
    await page.locator("main").getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("link", { name: /^Security/ })).toBeVisible();
  });

  test("in the demo, a new photo shows at once", async ({ page }) => {
    await page.goto("/demo/settings");
    const png = await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = c.height = 300;
      c.getContext("2d")!.fillRect(0, 0, 300, 300);
      const blob = await new Promise<Blob>((done) => c.toBlob((b) => done(b!), "image/png"));
      return [...new Uint8Array(await blob.arrayBuffer())];
    });
    await expect(page.locator("main img")).toHaveCount(0);
    await page
      .getByLabel("Change photo")
      .setInputFiles({ name: "me.png", mimeType: "image/png", buffer: Buffer.from(png) });
    await expect(page.locator("main img")).toHaveCount(1);
    await page.getByRole("button", { name: "Remove" }).click();
    await expect(page.locator("main img")).toHaveCount(0);
  });

  test("a password can be shown", async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("/signin");
    await page.getByRole("button", { name: "Use my password instead" }).click();
    const box = page.getByLabel("Password", { exact: true });
    await box.fill("a secret");
    await expect(box).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show" }).click();
    await expect(box).toHaveAttribute("type", "text");
    await context.close();
  });

  test("dark stays dark after a reload, and the top bar stays readable", async ({ page }) => {
    await page.goto("/demo/settings?tab=Preferences");
    await page.getByRole("button", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(18, 18, 20)");
  });

  test("a reminder goes once, near the due date", async ({ page }) => {
    await page.goto("/demo/circles/family");
    await page.getByRole("button", { name: "Remind Mama Okon" }).click();
    await expect(page.getByText("Reminded")).toBeVisible();
    await expect(page.getByRole("button", { name: "Remind Mama Okon" })).toHaveCount(0);
  });

  test("a finished circle runs again in one go", async ({ page }) => {
    await page.goto("/demo/circles/done");
    await page.getByRole("button", { name: "Start the next round" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Lekki traders" })).toBeVisible();
  });
});

test.describe("the first paint", () => {
  for (const width of [390, 820, 1440]) {
    test(`the top of the website is there before the code, and doesn't move when the code arrives, at ${width}px`, async ({
      browser,
    }) => {
      // no opening movement here: this compares where things finish
      const context = await browser.newContext({
        baseURL: "http://localhost:5174",
        viewport: { width, height: 844 },
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      await page.route("**/assets/index-*.js", async (route) => {
        await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
      });
      const box = async (selector: string) => {
        const b = await page.locator(selector).first().boundingBox();
        expect(b, selector).not.toBeNull();
        return b!;
      };
      await page.goto("/", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Ajo, without the wahala.");
      // the real page hasn't arrived: this section only exists in it
      await expect(page.locator("#how")).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      const parts = [".landing h1", ".landing h1 + p", ".landing section img[fetchpriority]", ".landing header"];
      const before = await Promise.all(parts.map(box));
      await expect(page.locator("#how")).toHaveCount(1, { timeout: 20_000 });
      await page.evaluate(() => document.fonts.ready);
      const after = await Promise.all(parts.map(box));
      for (const [i, part] of parts.entries()) {
        for (const side of ["x", "y", "width", "height"] as const) {
          expect(Math.abs(before[i]![side] - after[i]![side]), `${part} ${side}`).toBeLessThanOrEqual(1);
        }
      }
      await context.close();
    });
  }
});

test.describe("a link pasted into WhatsApp", () => {
  test("the server writes the circle's own card into the invite page", async ({ browser, request }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("/signup");
    await join(page, "Card Owner", address("card"));
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Card, start your first circle.");
    await page.goto("/circles/new");
    await page.getByLabel("Circle name").fill("Card circle");
    await page.getByRole("button", { name: "Create circle" }).click();
    await expect(page.getByLabel("Invite link")).toHaveValue(/\/invites\//);
    const invite = new URL(await page.getByLabel("Invite link").inputValue());
    const html = await (await request.get(`http://localhost:8787${invite.pathname}`)).text();
    expect(html).toContain('property="og:title" content="Card Owner wants you in Card circle"');
    expect(html).toContain("/img/invite-card.png");
    await context.close();
  });

  test("the card's picture is there, the right size to show, and the website has its own", async ({ request }) => {
    for (const file of ["invite-card.png", "share-card.png"]) {
      const bytes = readFileSync(`apps/web/public/img/${file}`);
      expect(bytes.length, file).toBeLessThan(300_000);
      expect(bytes.readUInt32BE(16), `${file} width`).toBe(1200);
      expect(bytes.readUInt32BE(20), `${file} height`).toBe(630);
    }
    const home = await (await request.get("/")).text();
    expect(home).toContain('property="og:title"');
  });
});

test.describe("no words are cut off, in any language", () => {
  const SCREENS = ["/", "/signup", "/demo", "/demo/circles", "/demo/circles/office", "/demo/start", "/demo/settings"];
  for (const lang of ["en", "pg", "yo", "ig", "ha"]) {
    for (const width of [360, 820, 1280]) {
      test(`${lang} at ${width}px`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.addInitScript((l) => localStorage.setItem("ajo-lang", l), lang);
        await page.setViewportSize({ width, height: 800 });
        const faults: string[] = [];
        for (const path of SCREENS) {
          await page.goto(path);
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await page.evaluate(() => document.fonts.ready);
          const cut = await page.evaluate(() => {
            const bad: string[] = [];
            const edge = document.documentElement.clientWidth;
            for (const el of document.querySelectorAll("h1,h2,h3,p,a,button,label,li,dd,dt")) {
              const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
              if (!own || !(el as HTMLElement).offsetParent) continue;
              if (getComputedStyle(el).textOverflow === "ellipsis") continue;
              if (el.closest(".no-bar, [class*='overflow-x-auto'], svg")) continue;
              const range = document.createRange();
              range.selectNodeContents(el);
              const r = range.getBoundingClientRect();
              if (r.width && r.right > edge + 1)
                bad.push(`"${el.textContent?.trim().slice(0, 40)}" ends at ${Math.round(r.right)}`);
            }
            return bad;
          });
          for (const c of cut) faults.push(`${path}: ${c}`);
          const hero = page.locator(".landing h1");
          if (path === "/" && width >= 1024 && (await hero.count())) {
            // the headline stops before the phone beside it
            const phone = page.locator(".landing iframe").first();
            const [h, f] = await Promise.all([hero.boundingBox(), phone.boundingBox()]);
            if (h && f && h.x + h.width > f.x) faults.push("/: the headline runs under the phone");
          }
        }
        expect(faults).toEqual([]);
      });
    }
  }
});
