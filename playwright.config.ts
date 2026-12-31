import { defineConfig, devices } from "@playwright/test";
import { appAddress, emptyBrowser, fakeServerAddress, prefixedAddress, probeAddress, releaseAddress } from "./e2e/servers.ts";

// The scripts build first; these only serve what was built, under the policy.
const port = (address: string) => new URL(address).port;
const servers = [
  { command: `vite preview --bypass-lock --port ${port(appAddress)}`, url: appAddress },
  { command: `vite preview --bypass-lock --port ${port(prefixedAddress)} --base /some/prefix/`, url: prefixedAddress },
  { command: `vite preview --bypass-lock --port ${port(releaseAddress)} --outDir dist-release`, url: releaseAddress },
  { command: `vite preview --bypass-lock --config e2e/probe/vite.config.ts --port ${port(probeAddress)}`, url: probeAddress },
  { command: `node e2e/fake/server.ts ${port(fakeServerAddress)}`, url: fakeServerAddress },
];

export default defineConfig({
  testDir: "e2e",
  forbidOnly: Boolean(process.env.CI),
  // The app is going dark only, so its screens are checked as a viewer in a dark room sees them.
  use: {
    colorScheme: "dark",
    storageState: emptyBrowser,
    // Kept for a failed test only: its actions, console, page errors and requests, the unfinished ones too. DOM
    // snapshots are on because requests are recorded only with them.
    trace: { mode: "retain-on-failure", snapshots: { dom: true }, screenshots: false, sources: false },
  },
  webServer: servers.map((server) => ({ ...server, reuseExistingServer: false })),
  projects: [
    { name: "chrome", use: { ...devices["Desktop Chrome"], channel: "chrome" } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    // WebKit stands in for Safari here; a phone or macOS Safari run is still unproven.
    { name: "safari", testMatch: "**/browser-floor.spec.ts", use: { ...devices["Desktop Safari"] } },
    { name: "edge", testMatch: "**/browser-floor.spec.ts", use: { ...devices["Desktop Edge"], channel: "msedge" } },
  ],
});
