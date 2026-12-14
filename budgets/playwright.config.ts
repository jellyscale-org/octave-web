import { defineConfig } from "@playwright/test";
import { appAddress, goesStraightToRobin } from "../e2e/servers.ts";

export default defineConfig({
  testDir: ".",
  // One at a time: parallel runs would steal each other's CPU.
  workers: 1,
  reporter: "list",
  // Measured as a returning viewer whose browser opens straight to their library.
  use: { channel: "chrome", storageState: goesStraightToRobin },
  webServer: {
    command: `vite preview --bypass-lock --port ${new URL(appAddress).port}`,
    cwd: "..",
    url: appAddress,
    reuseExistingServer: false,
  },
});
