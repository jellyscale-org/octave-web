import { defineConfig, devices } from "@playwright/test";
import { plainHost, settings } from "./settings.ts";

// Provider mode: the sign-in specs against a running server and its real identity provider, named in the environment.
// It starts no server of its own, and the default run never collects these specs.
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  // One at a time: the specs share one account at the provider, and the host is shared.
  workers: 1,
  timeout: 180_000,
  reporter: [["list"], ["./reporter.ts"]],
  // Away from the evidence, which Playwright would otherwise clear on the next run.
  outputDir: "../../test-results/provider",
  use: {
    ...devices["Desktop Chrome"],
    channel: "chrome",
    colorScheme: "dark",
    trace: "off",
    video: "off",
    screenshot: "off",
    storageState: { cookies: [], origins: [] },
    launchOptions: {
      // A name for the server that isn't loopback, for the plain-http check; and the back-forward cache Playwright
      // turns off by default.
      args: [`--host-resolver-rules=MAP ${plainHost} ${new URL(settings.baseUrl).hostname}`],
      ignoreDefaultArgs: ["--disable-back-forward-cache"],
    },
  },
});
