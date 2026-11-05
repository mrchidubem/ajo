// Real screenshots of the new screens, from the demo, at phone and desktop width. Needs the web dev server on :5199.
// Run from the repo root: node e2e/shots.mjs
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

const OUT = "e2e/shots";
mkdirSync(OUT, { recursive: true });
const BASE = "http://localhost:5199/demo";
const SCREENS = [
  ["overview", "/circles/office"],
  ["book", "/circles/office/book"],
  ["turns", "/circles/office/turns"],
  ["messages", "/circles/office/messages"],
  ["problems", "/circles/office/disputes"],
  ["new-circle", "/circles/new"],
  ["goals", "/goals"],
  ["receipt-genuine", "/r/demo-receipt"],
  ["receipt-forged", "/r/forged"],
  ["record", "/record/x"],
  ["settings", "/settings"],
  ["help", "/help"],
];
const b = await chromium.launch({ channel: "chrome" });
for (const [label, width, height] of [
  ["desktop", 1440, 900],
  ["phone", 390, 844],
]) {
  const context = await b.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  const p = await context.newPage();
  for (const [name, path] of SCREENS) {
    await p.goto(BASE + path);
    await p.getByRole("heading", { level: 1 }).waitFor();
    await p.waitForTimeout(500);
    await p.screenshot({ path: `${OUT}/${name}-${label}.png`, fullPage: true });
  }
  // the pay sheet, with the fee
  await p.goto(`${BASE}/circles/office`);
  await p.getByRole("button", { name: "Pay ₦10,000" }).click();
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${OUT}/pay-sheet-${label}.png` });
  await context.close();
}
await b.close();
console.log("done");
