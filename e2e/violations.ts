import type { Page } from "@playwright/test";

declare global {
  interface Window {
    policyViolations: string[];
  }
}

// Collects what the browser refuses under the policy, from before the page's first script.
export async function watchPolicy(page: Page) {
  await page.addInitScript(() => {
    window.policyViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.policyViolations.push(event.effectiveDirective);
    });
  });
  return () => page.evaluate(() => window.policyViolations);
}
