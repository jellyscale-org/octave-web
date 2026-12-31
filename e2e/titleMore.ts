import { expect, type Page } from "@playwright/test";

// A title page's More: the dots beside Play, and the rows of their menu. Audio, Subtitles and Version each say what is
// in use, as "Subtitles Off", and open their choices in place of the rows.
export const moreButton = (page: Page) => page.getByRole("button", { name: "More", exact: true });
// A name given whole is met whole.
export const moreRow = (page: Page, name: string | RegExp) => page.getByRole("menuitem", { name, exact: typeof name === "string" });

export async function openList(page: Page, row: string | RegExp) {
  await moreButton(page).click();
  await moreRow(page, row).click();
}

// What the rows say is in use, read in the open menu, which is closed again.
export async function expectInUse(page: Page, ...rows: readonly (string | RegExp)[]) {
  await moreButton(page).click();
  for (const row of rows) await expect(moreRow(page, row)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem")).toHaveCount(0);
}
