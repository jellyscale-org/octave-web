import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ESLint } from "eslint";
import { resolveBrowserFloor } from "./browser-floor.mjs";

const anchor = Date.parse("2026-12-12T00:00:00Z") / 1000;
const floor = resolveBrowserFloor(anchor);

test("the floor covers the two years before the build's commit", () => {
  assert.equal(floor.query, "since 2024-12-12 and not dead");
  assert.deepEqual(Object.keys(floor.minimums), ["chrome", "edge", "firefox", "safari"]);
  for (const version of Object.values(floor.minimums)) {
    assert.ok(Number(version) > 0);
  }
});

test("the release manifest holds the resolved minimums", () => {
  const directory = mkdtempSync(join(tmpdir(), "browser-floor-"));
  try {
    const output = join(directory, "browsers.json");
    execFileSync(process.execPath, ["tools/emit-browser-floor.mjs", output], {
      env: { ...process.env, SOURCE_DATE_EPOCH: String(anchor) },
    });
    assert.deepEqual(JSON.parse(readFileSync(output, "utf8")), floor);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

async function compatMessages(source) {
  const eslint = new ESLint({ cwd: process.cwd() });
  const [result] = await eslint.lintText(source, { filePath: "src/probe.ts" });
  return result.messages.filter((message) => message.ruleId === "compat/compat");
}

test("the guard refuses an API outside the floor", async () => {
  const messages = await compatMessages("navigator.userAgentData\n");
  assert.equal(messages.length, 1);
});

test("the guard accepts an API inside the floor", async () => {
  const messages = await compatMessages("AbortSignal.any([]);\n");
  assert.deepEqual(messages, []);
});
