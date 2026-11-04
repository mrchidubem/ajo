// Screenshots every screen at desktop and phone, and reports overflow and console errors.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire("C:/Users/dubicventures/my-world/ajo/package.json");
const { chromium } = require("@playwright/test");
mkdirSync("shots", { recursive: true });
const routes = { landing: "/", signin: "/signin", signup: "/signup", verify: "/verify", forgot: "/forgot", join: "/join", home: "/home", circles: "/circles", newcircle: "/circles/new", circle: "/circles/office", forming: "/circles/forming", payments: "/payments", activity: "/activity", settings: "/settings", admin: "/admin", states: "/states", welcome: "/welcome", person: "/people/chi", calendar: "/calendar", help: "/help", emails: "/emails", notfound: "/nope" };
const b = await chromium.launch({ channel: "chrome" });
for (const [tag, w, h] of [["d", 1440, 900], ["p", 390, 844], ["s", 360, 740]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => m.type() === "error" && errs.push(m.text().slice(0, 140)));
  const bad = [];
  for (const [name, url] of Object.entries(routes)) {
    await p.goto("http://localhost:5180" + url, { waitUntil: "networkidle" });
    await p.waitForTimeout(450);
    const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (over > 0) bad.push(`${name}:+${over}`);
    if (tag !== "s") await p.screenshot({ path: `shots/${tag}-${name}.jpg`, type: "jpeg", quality: 72, fullPage: tag === "d" ? false : true });
  }
  console.log(tag, "overflow:", bad.join(" ") || "none", "| errors:", errs.length ? [...new Set(errs)].slice(0, 4) : "none");
  if (tag === "d" || tag === "p") {
    await p.goto("http://localhost:5180/circles/office", { waitUntil: "networkidle" });
    await p.getByRole("button", { name: "Pay ₦10,000" }).click();
    await p.waitForTimeout(450);
    await p.screenshot({ path: `shots/${tag}-paysheet.jpg`, type: "jpeg", quality: 72 });
    await p.getByRole("button", { name: "Continue to Paystack" }).click();
    await p.waitForTimeout(2800);
    await p.screenshot({ path: `shots/${tag}-paid.jpg`, type: "jpeg", quality: 72 });
    console.log(tag, "pay flow:", await p.getByText("Payment confirmed.").count());
  }
  if (tag !== "s") {
    await p.goto("http://localhost:5180/", { waitUntil: "networkidle" });
    await p.waitForTimeout(1500);
    await p.screenshot({ path: `shots/${tag}-land0.jpg`, type: "jpeg", quality: 72 });
    const top = await p.evaluate(() => document.getElementById("how").getBoundingClientRect().top + scrollY);
    const len = await p.evaluate(() => document.getElementById("how").offsetHeight - innerHeight);
    for (const [i, f] of [[1, 0.47], [2, 0.93]]) {
      await p.evaluate((y) => window.scrollTo(0, y), top + len * f);
      await p.waitForTimeout(900);
      await p.screenshot({ path: `shots/${tag}-story${i}.jpg`, type: "jpeg", quality: 72 });
    }
    await p.evaluate((y) => window.scrollTo(0, y), top + len + 80);
    await p.waitForTimeout(700);
    await p.screenshot({ path: `shots/${tag}-land1.jpg`, type: "jpeg", quality: 72 });
    await p.evaluate((y) => window.scrollTo(0, y), top + len + 1000);
    await p.waitForTimeout(900);
    await p.screenshot({ path: `shots/${tag}-land2.jpg`, type: "jpeg", quality: 72 });
    await p.evaluate(() => { const h = [...document.querySelectorAll("h2")].find((x) => x.textContent.startsWith("A real product")); window.scrollTo(0, h.getBoundingClientRect().top + scrollY - 40); });
    await p.waitForTimeout(2500);
    await p.screenshot({ path: `shots/${tag}-land3.jpg`, type: "jpeg", quality: 72 });
  }
  await ctx.close();
}
await b.close();
