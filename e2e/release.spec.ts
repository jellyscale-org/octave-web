import { expect, test } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in through the local fake server, which serves its own lists of titles.
test.use({ storageState: emptyBrowser });

test.beforeEach(async ({ page, request }) => {
  await seedSignIn(page, request);
});

test("skip links focus a release library", async ({ page }) => {
  for (const kind of ["films", "shows"]) {
    const heading = kind === "films" ? "Films" : "Shows";
    await page.goto(`${fakeServerAddress}#/${kind}`);
    await screenReady(page, heading);
    const skip = page.getByRole("link", { name: `Skip to ${kind}` });
    await skip.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#browse-grid")).toBeFocused();
  }
});

test("a release build's Home has nothing invented: only the server's lead and rows, and only the server's posters", async ({ page }) => {
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await expect(page.getByRole("region", { name: "Recently added" })).toBeVisible();
  // The lead is the fake server's newest film and the rows its newest films and shows; nothing else is drawn.
  const regions = page.getByRole("region");
  await expect(regions).toHaveCount(2);
  const names = await regions.evaluateAll((elements) => elements.map((element) => document.getElementById(element.getAttribute("aria-labelledby") ?? "")?.textContent));
  expect(names).toEqual(["North 10", "Recently added"]);
  await expect(page.getByRole("button", { name: /^Play/ })).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Play North 10/ })).toBeVisible();
  await expect(page.getByText(/Saltmarsh Radio|Robin|Sample/)).toHaveCount(0);
  // Every picture is a poster the server gave.
  const pictures = page.locator("img");
  await expect(pictures).not.toHaveCount(0);
  const sources = await pictures.evaluateAll((elements) => elements.map((element) => element.getAttribute("src")));
  const server = new URL(fakeServerAddress).origin;
  const fromServer = (source: string | null) => {
    const address = new URL(source ?? "", fakeServerAddress);
    return address.origin === server && address.pathname.startsWith("/api/stream/v1/pictures/");
  };
  expect(sources.filter((source) => !fromServer(source))).toEqual([]);
});

test("a release build shows no invented titles", async ({ page }) => {
  await page.goto(`${fakeServerAddress}?crowd=50#/films`);
  await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Crowded Film|Ash and Amber|7 Days South/ })).toHaveCount(0);
  await page.goto(`${fakeServerAddress}#/title/browse-ice-bound`);
  await screenReady(page, "This isn’t available any more.");
  await expect(page.getByRole("heading", { name: "Ice Bound" })).toHaveCount(0);
});

test("a release build carries no invented sample devices", () => {
  const built = fileURLToPath(new URL("../dist-release/", import.meta.url));
  const files = readdirSync(built, { recursive: true, encoding: "utf8" }).filter((file) => /\.(?:js|css|html)$/.test(file));
  const release = files.map((file) => readFileSync(join(built, file), "utf8")).join("\n");
  for (const invented of [
    "SHIELD Android TV",
    "Chrome on macOS",
    "5eb97db7-0e14-4f7e-a883-38f7173f875f",
    "9a1c2e4f-6b7d-4c88-9d3e-2f4a6b8c0d12",
    "3b0f6a7e-2d44-4a55-8c0a-1a5f0e9b7c21",
  ]) {
    expect(release).not.toContain(invented);
  }
});

test("a release build invents nobody: only the one sign-in, unnamed, with an account menu", async ({ page }) => {
  await page.goto(`${fakeServerAddress}?people=3#/`);
  await screenReady(page, "Home");
  await expect(page.getByText(/Robin|Sam|Viewer/)).toHaveCount(0);
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Settings" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
});
