import { expect, test } from "@playwright/test";

// Compares key screens with saved pictures, so a change that breaks the look fails the build.
// The demo's clock is frozen, or its moving dates would change every picture every day.
// Pictures differ by operating system, so these only compare where they were saved.
// To accept an intended change: npx playwright test visual --update-snapshots

const SCREENS = [
  ["home", "/demo"],
  ["circle", "/demo/circles/office"],
  ["statement", "/demo/circles/family/statement"],
  ["book", "/demo/circles/office/book"],
  ["turns", "/demo/circles/office/turns"],
  ["new-circle", "/demo/circles/new"],
  ["goals", "/demo/goals"],
  ["genuine", "/demo/r/demo-receipt"],
  ["not-genuine", "/demo/r/forged"],
];

test.describe("the look doesn't change by accident", () => {
  test.skip(process.platform !== "win32", "the saved pictures were made on Windows");

  for (const [width, label] of [
    [1440, "desktop"],
    [390, "phone"],
  ] as const) {
    for (const [name, path] of SCREENS) {
      test(`${name}, ${label}`, async ({ page }) => {
        await page.clock.setFixedTime(new Date("2026-11-05T10:00:00+01:00"));
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await expect(page).toHaveScreenshot(`${name}-${label}.png`, { fullPage: true, maxDiffPixelRatio: 0.01 });
      });
    }
  }
});
