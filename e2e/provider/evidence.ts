import { expect, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { settings } from "./settings.ts";

// Query and fragment values worth reading in the log; every other value is replaced, so no code, state, proof, key or
// provider session reaches a file.
const readableValues = new Set(["reason", "action", "prompt", "max_age"]);
const hidden = "[redacted]";

function redactParameters(text: string): string {
  const parameters = new URLSearchParams(text);
  return [...parameters].map(([name, value]) => `${name}=${readableValues.has(name) ? value : hidden}`).join("&");
}

// An address as the log keeps it: the TV code in an approval's path and every parameter's value are replaced, and a
// fragment that holds a route, such as #/films, is kept.
export function redactAddress(address: string): string {
  const parsed = new URL(address);
  const path = parsed.pathname.replace(/(\/tv-approvals\/)[^/]+/, `$1${hidden}`);
  const query = parsed.search ? `?${redactParameters(parsed.search.slice(1))}` : "";
  const fragment = parsed.hash.includes("=") ? `#${redactParameters(parsed.hash.slice(1))}` : parsed.hash;
  return `${parsed.origin}${path}${query}${fragment}`;
}

export interface Seen {
  method: string;
  address: URL;
  status: number;
  // Only the names of the cookies the answer set, never their values.
  cookiesSet: string[];
}

// One requirement's evidence: numbered screenshots in its own folder, and lines in the run's shared log.
export function startEvidence(testInfo: TestInfo, requirement: string) {
  const folder = join(settings.resultsDir, requirement);
  const logFile = join(settings.resultsDir, "log.jsonl");
  mkdirSync(folder, { recursive: true });
  const secrets = new Set<string>([settings.password].filter(Boolean));
  const seen: Seen[] = [];
  let shots = 0;

  const log = (event: string, fields: Record<string, unknown> = {}) => {
    const line = JSON.stringify({ at: new Date().toISOString(), provider: settings.provider, requirement, event, ...fields });
    appendFileSync(logFile, `${[...secrets].reduce((text, secret) => text.replaceAll(secret, hidden), line)}\n`);
  };

  return {
    seen,
    log,
    // A value that must never be written: a TV code, a page key, a credential, a cookie.
    secret(value: string) {
      if (value.length >= 4) secrets.add(value);
    },
    note(name: string, value: string | number | boolean) {
      testInfo.annotations.push({ type: name, description: String(value) });
      log("note", { name, value });
    },
    // Every answer the page receives, kept for the checks and logged with its address redacted.
    watch(page: Page) {
      page.on("response", async (response) => {
        const method = response.request().method();
        // A page closed mid-answer gives no headers; the answer is still kept.
        const headers = await response.headersArray().catch(() => []);
        const cookiesSet = headers.filter(({ name }) => name.toLowerCase() === "set-cookie").map(({ value }) => value.split("=")[0] ?? "");
        seen.push({ method, address: new URL(response.url()), status: response.status(), cookiesSet });
        log("response", { method, address: redactAddress(response.url()), status: response.status(), cookiesSet });
      });
    },
    async shot(page: Page, step: string) {
      shots += 1;
      const path = join(folder, `${String(shots).padStart(2, "0")}-${step}.png`);
      // Any secret the page shows, such as the TV's code, is covered in the picture.
      const mask = [...secrets].filter((secret) => secret !== settings.password).map((secret) => page.getByText(secret));
      await page.screenshot({ path, mask, fullPage: true });
      log("screenshot", { step, address: redactAddress(page.url()) });
    },
    // The log never holds a secret this test learned, or a cookie the browser was given.
    async expectNothingLeaked(context: BrowserContext) {
      const steering = new Set(settings.cookies.map((cookie) => cookie.name));
      for (const cookie of await context.cookies()) {
        // Shorter values, such as a flag's true, are words the log uses anyway and hide nothing.
        if (!steering.has(cookie.name) && cookie.value.length >= 16) this.secret(cookie.value);
      }
      const written = readFileSync(logFile, "utf8");
      for (const secret of secrets) expect(written.includes(secret), "a secret reached the log").toBe(false);
    },
  };
}

export type Evidence = ReturnType<typeof startEvidence>;
