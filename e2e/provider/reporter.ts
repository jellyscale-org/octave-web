import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { settings } from "./settings.ts";

// One row per requirement and provider, for the evidence table: printed as JSON lines and written to results.json.
interface Row {
  provider: string;
  requirement: string;
  scheme: string;
  status: "passed" | "failed" | "not-run";
  test: string;
  notes: Record<string, string>;
  error: string | null;
  screenshots: string[];
}

// The screenshots the evidence took for a requirement, from its own folder.
function screenshotsOf(requirement: string): string[] {
  const folder = join(settings.resultsDir, requirement);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => name.endsWith(".png")).sort().map((name) => join(requirement, name));
}

const ownTypes = new Set(["requirement", "skip"]);

function statusOf(result: TestResult): Row["status"] {
  if (result.status === "passed") return "passed";
  if (result.status === "skipped") return "not-run";
  return "failed";
}

// An error's first line only: Playwright's full message can quote what the page showed.
const firstLine = (message: string | undefined) => stripVTControlCharacters(message ?? "").split("\n")[0] ?? "";

export default class EvidenceRows implements Reporter {
  private rows: Row[] = [];

  onTestEnd(test: TestCase, result: TestResult) {
    // A failed assertion writes what the page showed, a filled password or a TV code among it: it never stays on disk.
    for (const { name, path } of result.attachments) {
      if (name === "error-context" && path) rmSync(path, { force: true });
    }
    const annotations = [...test.annotations, ...result.annotations];
    const notes = Object.fromEntries(annotations.filter(({ type }) => !ownTypes.has(type)).map(({ type, description }) => [type, description ?? ""]));
    const skipped = annotations.find(({ type }) => type === "skip")?.description;
    const requirement = annotations.find(({ type }) => type === "requirement")?.description ?? test.title;
    const row: Row = {
      provider: settings.provider,
      requirement,
      scheme: new URL(settings.baseUrl).protocol.replace(":", ""),
      status: statusOf(result),
      test: test.title,
      notes: skipped ? { ...notes, "not-run because": skipped } : notes,
      error: result.error ? firstLine(result.error.message) : null,
      screenshots: screenshotsOf(requirement),
    };
    this.rows.push(row);
    console.log(`EVIDENCE_ROW ${JSON.stringify(row)}`);
  }

  onEnd() {
    mkdirSync(settings.resultsDir, { recursive: true });
    writeFileSync(join(settings.resultsDir, "results.json"), `${JSON.stringify(this.rows, null, 2)}\n`);
    console.log(`Evidence: ${settings.resultsDir}`);
  }
}
