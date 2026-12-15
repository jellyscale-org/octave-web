import { test as base, expect, type Page } from "@playwright/test";
import { screenReady } from "../ready.ts";
import { signInButton, storedSignIn } from "../signIn.ts";
import { startEvidence, type Evidence } from "./evidence.ts";
import { throughProvider } from "./provider.ts";
import { settings } from "./settings.ts";

export const deviceQuestion = (page: Page) => page.getByRole("heading", { level: 1, name: "Is this your own device?" });
export const apiPath = (path: string) => `/api/v1/${path}`;

// Every provider test keeps evidence under its requirement's name, given as the test's requirement annotation, and
// fails if anything it learned that is secret reached the log.
export const test = base.extend<{ evidence: Evidence }>({
  evidence: async ({ page, context }, use, testInfo) => {
    const requirement = testInfo.annotations.find(({ type }) => type === "requirement")?.description;
    if (!requirement) throw new Error("A provider test names its requirement in a requirement annotation.");
    const evidence = startEvidence(testInfo, requirement);
    await context.addCookies(settings.cookies.map((cookie) => ({ ...cookie, url: settings.baseUrl })));
    evidence.watch(page);
    await use(evidence);
    await evidence.expectNothingLeaked(context);
  },
});

// Signs in from the address given through the provider's own pages, as someone who uses this device alone, and gives
// back the trip and the page key, which the evidence now hides.
export async function signIn(page: Page, evidence: Evidence, step = "sign-in") {
  await page.goto(`${settings.baseUrl}#/films`);
  await expect(signInButton(page)).toBeFocused();
  await evidence.shot(page, `${step}-signed-out`);
  await page.keyboard.press("Enter");
  const trip = await throughProvider(page, evidence, step, deviceQuestion(page));
  await expect(deviceQuestion(page)).toBeVisible();
  await evidence.shot(page, `${step}-device-question`);
  await page.getByRole("button", { name: "Only I use it" }).click();
  await screenReady(page, "Films");
  await evidence.shot(page, `${step}-signed-in`);
  const key: string = JSON.parse(await storedSignIn(page) ?? "null")?.key ?? "";
  evidence.secret(key);
  return { trip, key };
}
