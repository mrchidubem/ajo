import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e", timeout: 180000, workers: 1, reporter: "line",
  use: { baseURL: "http://localhost:5173", channel: "chrome" },
});
