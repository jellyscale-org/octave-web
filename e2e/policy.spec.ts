import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { appAddress, probeAddress } from "./servers.ts";
import { watchPolicy } from "./violations.ts";

// The same server under another name: a different origin, without leaving this machine.
const otherOrigin = probeAddress.replace("127.0.0.1", "localhost");

test("an inline script does not run", async ({ page }) => {
  const violations = await watchPolicy(page);
  // Add the script to the served page itself, as an injection into the HTML would.
  await page.route(probeAddress, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace("</body>", "<script>window.injected = true;</script></body>");
    await route.fulfill({ response, body });
  });

  await page.goto(probeAddress);

  await expect.poll(violations).toContain("script-src-elem");
  expect(await page.evaluate(() => "injected" in window)).toBe(false);
});

test("a request to another origin is never sent", async ({ page }) => {
  const violations = await watchPolicy(page);
  await page.goto(probeAddress);
  const reached: string[] = [];
  page.on("requestfinished", (request) => reached.push(request.url()));

  const outcome = await page.evaluate(
    (address) =>
      fetch(address, { mode: "no-cors" }).then(
        () => "sent",
        () => "refused",
      ),
    otherOrigin,
  );

  expect(outcome).toBe("refused");
  await expect.poll(violations).toContain("connect-src");
  expect(reached).toEqual([]);
});

test("a string cannot become markup", async ({ page }) => {
  await page.goto(probeAddress);

  const outcome = await page.evaluate(() => {
    const element = document.createElement("div");
    try {
      element.innerHTML = "<b>injected</b>";
      return "written";
    } catch {
      return "refused";
    }
  });

  expect(outcome).toBe("refused");
});

// A default policy would let every string through the check above.
test("no script can create a policy that lets strings through", async ({ page }) => {
  await page.goto(probeAddress);

  const outcome = await page.evaluate(() => {
    // TypeScript's DOM types leave out Trusted Types.
    const { trustedTypes } = window as unknown as {
      trustedTypes: { createPolicy(name: string, rules: { createHTML(text: string): string }): void };
    };
    try {
      trustedTypes.createPolicy("default", { createHTML: (text) => text });
      return "created";
    } catch {
      return "refused";
    }
  });

  expect(outcome).toBe("refused");
});

test("another page cannot frame the app", async ({ page }) => {
  // A real second server: Chrome blocks a faked parent from framing this machine whatever the policy says.
  const framer = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html");
    response.end(`<iframe src="${appAddress}"></iframe>`);
  });
  await new Promise<void>((resolve) => framer.listen(0, "127.0.0.1", resolve));
  const requested: string[] = [];
  page.on("request", (request) => requested.push(request.url()));

  // The load event waits for the frame; a framed app would have asked for its script by then.
  await page.goto(`http://127.0.0.1:${(framer.address() as AddressInfo).port}/`);
  framer.close();

  expect(requested).toContain(appAddress);
  expect(requested.filter((address) => address.includes("/assets/"))).toEqual([]);
});

test("React Aria's select works with nothing refused", async ({ page }) => {
  const violations = await watchPolicy(page);
  await page.goto(probeAddress);
  const trigger = page.getByRole("button", { name: /Language/ });

  await trigger.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");

  await expect(trigger).toContainText("French");
  await trigger.click();
  await expect(page.getByRole("option", { name: "English" })).toBeVisible();
  expect(await violations()).toEqual([]);
});
