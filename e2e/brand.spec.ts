import { expect, test } from "@playwright/test";
import { appAddress, prefixedAddress } from "./servers.ts";
import { watchPolicy } from "./violations.ts";

type ManifestIcon = { src: string; sizes: string; type: string; purpose: string };

const expectedFiles = [
  "favicon.ico",
  "favicon-16.png",
  "favicon-32.png",
  "favicon.svg",
  "apple-touch-icon.png",
  "manifest.webmanifest",
];

for (const address of [appAddress, prefixedAddress]) {
  test(`the brand links at ${new URL(address).pathname} resolve with nothing refused`, async ({ page }) => {
    const violations = await watchPolicy(page);
    await page.goto(address, { waitUntil: "networkidle" });

    const links = await page
      .locator("link[rel='icon'], link[rel='apple-touch-icon'], link[rel='manifest']")
      .evaluateAll((elements) =>
        elements
          .filter((element): element is HTMLLinkElement => element instanceof HTMLLinkElement)
          .map((element) => ({ rel: element.rel, href: element.href })),
      );
    expect(links.map(({ href }) => new URL(href).pathname.split("/").at(-1))).toEqual(expectedFiles);

    for (const { rel, href } of links) {
      const response = await page.request.get(href);
      expect(response.ok(), `${rel} ${href}`).toBe(true);
    }

    const manifestLink = links.find(({ rel }) => rel === "manifest");
    if (!manifestLink) throw new Error("The page has no manifest link");
    const manifestResponse = await page.request.get(manifestLink.href);
    expect(manifestResponse.ok()).toBe(true);
    const manifest = (await manifestResponse.json()) as { icons: ManifestIcon[] };
    expect(manifest.icons).toEqual([
      { src: "./icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "./icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "./icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ]);
    for (const icon of manifest.icons) {
      const response = await page.request.get(new URL(icon.src, manifestLink.href).href);
      expect(response.ok(), icon.src).toBe(true);
    }

    expect(await violations()).toEqual([]);
  });
}
