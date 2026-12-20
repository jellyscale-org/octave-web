import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// The screens under the small wordmark (the server can't be checked, and approving a device) stand on the page's own
// edge, as every other page does: nothing of them touches the window's sides or top.
const windows = [
  { name: "a 390 px phone", width: 390, height: 844 },
  { name: "a wide window", width: 1280, height: 800 },
];

// The page's edge is never narrower than this.
const leastEdge = 16;

const host = new URL(fakeServerAddress).host;

const screens = [
  {
    name: "the server can't be checked",
    heading: words["reason.octave.no-answer.title"]({ serverNamed: "address", serverName: "", address: host }),
    open: async (page: Page) => {
      await page.route("**/api/v1/me", (route) => route.abort());
      await page.goto(fakeServerAddress);
    },
  },
  {
    name: "typing a device's code",
    heading: "Approve a device",
    open: (page: Page) => page.goto(`${fakeServerAddress}tv`),
  },
  {
    name: "approving a device",
    heading: "Approve this device?",
    open: async (page: Page) => {
      const answer = await (await page.request.post(`${fakeServerAddress}fake/tv?name=Shield%20TV`)).json();
      await page.goto(`${fakeServerAddress}tv#code=${answer.code}`);
    },
  },
];

for (const size of windows) {
  for (const screen of screens) {
    test(`on ${size.name}, ${screen.name} keeps the page's edge`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await seedSignIn(page, page.request);
      await screen.open(page);
      const heading = page.getByRole("heading", { level: 1, name: screen.heading });
      await expect(heading).toBeVisible();

      for (const part of [page.getByRole("img", { name: "Octave" }).first(), heading]) {
        const box = await part.boundingBox();
        if (!box) throw new Error("no box");
        expect(box.x).toBeGreaterThanOrEqual(leastEdge);
        expect(box.x + box.width).toBeLessThanOrEqual(size.width - leastEdge);
        expect(box.y).toBeGreaterThan(0);
      }
    });
  }
}
