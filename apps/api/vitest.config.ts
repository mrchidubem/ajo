import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    // one process, one file at a time: every file shares the one test database.
    // (Vitest 4 dropped poolOptions.forks.singleFork; this is its replacement.)
    pool: "forks",
    maxWorkers: 1,
    isolate: false,
    globalSetup: "./test/harness/global-setup.ts",
  },
});
