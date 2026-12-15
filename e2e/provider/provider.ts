import { expect, type Locator, type Page } from "@playwright/test";
import type { Evidence } from "./evidence.ts";
import { settings } from "./settings.ts";

const mostPages = 8;

export interface Trip {
  // How many of the provider's own pages were shown before the page came back.
  pages: number;
  passwordAsked: boolean;
}

// The provider's own address, or any other origin it sends the page through, such as a separate login app.
const onProvider = (page: Page) => page.url().startsWith(settings.providerUrl) || new URL(page.url()).origin !== new URL(settings.baseUrl).origin;

function visible(page: Page, selector: string): Promise<boolean> {
  if (!selector) return Promise.resolve(false);
  return page.locator(selector).first().isVisible();
}

// Fills or presses whatever the provider's page shows, and says whether it asked for the password. A second ask in one
// trip means the password was refused, and it is never sent again, so a wrong one can't lock the account.
async function actOnPage(page: Page, passwordAsked: boolean): Promise<boolean> {
  const { selectors } = settings;
  const shown = { username: false, password: false, consent: false, reauth: false };
  await expect.poll(async () => {
    for (const name of Object.keys(shown) as (keyof typeof shown)[]) shown[name] = await visible(page, selectors[name]);
    return Object.values(shown).some(Boolean);
  }, { message: "None of the provider selectors matched this page: set the OIDC_*_SELECTOR variables.", timeout: 15_000 }).toBe(true);

  if (shown.username && await page.locator(selectors.username).first().isEditable()) {
    await page.locator(selectors.username).first().fill(settings.username);
  }
  if (shown.password && passwordAsked) throw new Error("The provider asked for the password again: check OIDC_USERNAME and OIDC_PASSWORD.");
  if (shown.password) await page.locator(selectors.password).first().fill(settings.password);
  if (shown.username || shown.password) {
    await page.locator(selectors.submit).first().click();
    return shown.password;
  }
  await page.locator(shown.consent ? selectors.consent : selectors.reauth).first().click();
  return false;
}

// After a step that may leave for the provider: drives its login, consent and fresh-login pages until the page is back
// and shows what comes next, with a screenshot of each.
export async function throughProvider(page: Page, evidence: Evidence, step: string, next: Locator): Promise<Trip> {
  const trip: Trip = { pages: 0, passwordAsked: false };
  const settled = async () => onProvider(page) || await next.isVisible();
  for (let turn = 0; turn <= mostPages; turn += 1) {
    await expect.poll(settled, { message: `${step}: the page neither reached the provider nor came back`, timeout: 30_000 }).toBe(true);
    if (!onProvider(page)) {
      evidence.log("trip", { step, pages: trip.pages, passwordAsked: trip.passwordAsked });
      return trip;
    }
    trip.pages += 1;
    await page.waitForLoadState();
    await evidence.shot(page, `${step}-provider-${trip.pages}`);
    const before = page.url();
    trip.passwordAsked = await actOnPage(page, trip.passwordAsked) || trip.passwordAsked;
    await expect.poll(async () => page.url() !== before || await next.isVisible(), {
      message: `${step}: the provider's page didn't move on; check the account, password and selectors`,
      timeout: 15_000,
    }).toBe(true);
  }
  throw new Error(`${step}: still at the provider after ${mostPages} pages.`);
}
