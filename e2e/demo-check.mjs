// Walks a deployed or served demo like a visitor. Usage: node demo-check.mjs <url>
import { chromium } from "@playwright/test";

const base = process.argv[2];
const b = await chromium.launch({ channel: "chrome" });
const c = await b.newContext({ viewport: { width: 390, height: 844 } });
const p = await c.newPage();
const problems = [];
p.on("pageerror", (e) => problems.push(`exception: ${e.message}`));
p.on("console", (m) => {
  if (m.type() === "error") problems.push(`console: ${m.text().slice(0, 160)}`);
});
const requests = [];
p.on("request", (r) => requests.push(r.url()));
const h1 = async () => (await p.getByRole("heading", { level: 1 }).first().textContent())?.trim();
const ok = (what, good) => console.log(`${good ? "ok  " : "FAIL"} ${what}`);

await p.goto(base);
await p.getByRole("heading", { level: 1 }).waitFor();
ok(`landing: ${await h1()}`, /wahala/.test(await h1()));
ok("no API call from the website", !requests.some((u) => u.includes("/api/")));
ok(
  "the stop-paying section is there",
  await p.getByRole("heading", { name: "What happens if someone stops paying?" }).isVisible(),
);
await p.getByRole("link", { name: "Start a circle" }).first().click();
await p.getByRole("heading", { name: "Real accounts aren't open yet." }).waitFor();
ok("sign-up says accounts aren't open", true);
await p.getByRole("link", { name: "Try the live demo" }).click();
await p.waitForURL("**/demo");
await p.getByRole("heading", { level: 1 }).waitFor();
ok(`demo home: ${await h1()}`, /you owe/.test(await h1()));
for (const path of [
  "/demo/circles/office",
  "/demo/circles/office/turns",
  "/demo/goals",
  "/demo/settings",
  "/demo/help",
  "/demo/admin",
  "/demo/r/demo-receipt",
  "/demo/status",
]) {
  await p.goto(base + path);
  await p.getByRole("heading", { level: 1 }).first().waitFor();
  ok(`${path}: ${(await h1())?.slice(0, 40)}`, true);
}
await p.goto(`${base}/demo/circles/office/book`);
await p.getByText("SEALED", { exact: true }).waitFor();
ok("the sealed book checks out, in this browser", true);
await p.goto(`${base}/demo/circles/office`);
await p.getByRole("button", { name: "Pay ₦10,000" }).click();
await p.getByRole("button", { name: "Continue to Paystack" }).click();
await p.waitForURL("**/paid?reference=*");
await p.getByText("Payment confirmed.").waitFor();
ok("a demo payment goes through and stamps", true);
const res = await p.request.get(base);
console.log(
  "headers:",
  ["content-security-policy", "x-robots-tag", "x-frame-options", "strict-transport-security"]
    .map((h) => `${h}=${(res.headers()[h] ?? "MISSING").slice(0, 40)}`)
    .join(" | "),
);
ok("no errors in the browser", problems.length === 0);
if (problems.length) console.log(problems.slice(0, 6));
await b.close();
