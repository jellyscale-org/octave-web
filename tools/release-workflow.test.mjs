import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { matchesGlob } from "node:path";
import test from "node:test";

const workflow = readFileSync(new URL("../.github/workflows/web-release.yml", import.meta.url), "utf8");

// Reads the block list under on.pull_request.paths; an inline list or another shape fails the check.
function pullRequestPaths(text) {
  const lines = text.split("\n");
  const start = lines.indexOf("  pull_request:");
  assert.notEqual(start, -1, "the workflow has a pull_request trigger");
  const paths = [];
  let inPaths = false;
  for (const line of lines.slice(start + 1)) {
    const indent = line.length - line.trimStart().length;
    if (line.trim() !== "" && indent <= 2) break;
    if (line === "    paths:") {
      inPaths = true;
      continue;
    }
    if (!inPaths || line.trim() === "") continue;
    const item = line.match(/^ {6}- "([^"]+)"$/);
    if (!item) break;
    paths.push(item[1]);
  }
  assert.ok(paths.length > 0, "the pull_request trigger filters on paths");
  return paths;
}

const patterns = pullRequestPaths(workflow);
const triggers = (path) => patterns.some((pattern) => matchesGlob(path, pattern));
const tracked = new Set(execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n"));

// Every file release/build.sh, release/Dockerfile or the workflow reads, or that pins the toolchain.
const releaseInputs = [
  ".github/workflows/web-release.yml",
  "release/build.sh",
  "release/normalize-tar.mjs",
  "release/normalize-tar.test.mjs",
  "release/Dockerfile",
  "release/Caddyfile",
  "mise.toml",
  "mise.lock",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "patches/playwright-core@1.65.1.patch",
  "vite.config.ts",
  "breakpoints.ts",
  "security-policy.ts",
  "tsconfig.json",
  "eslint.config.js",
  "eslint.boundary.js",
  "tools/browser-floor.mjs",
  "tools/emit-browser-floor.mjs",
  "index.html",
  "public/favicon.svg",
  "src/app.tsx",
];

// Nested files for each recursive path; narrowing one to `*` must fail these.
const nestedReleaseInputs = [
  "release/nested/build.sh",
  "patches/nested/example.patch",
  "public/icons/account.svg",
  "src/components/AccountMenu.tsx",
];

const releaseInputProbes = [...releaseInputs, ...nestedReleaseInputs];

const unrelated = [
  "README.md",
  "AGENTS.md",
  "CLAUDE.md",
  "PRODUCT.md",
  "DESIGN.md",
  "ARCHITECTURE.md",
  "SECURITY.md",
  ".github/workflows/web.yml",
  ".github/workflows/ci.yml",
  ".github/dependabot.yml",
  ".github/pull_request_template.md",
  ".serena/project.yml",
  "playwright.config.ts",
  "e2e/account.spec.ts",
  "budgets/size.ts",
  "design/brand/icons/account.svg",
  "spec/cases/README.md",
];

test("the release workflow runs for each release build input", () => {
  for (const path of releaseInputs) {
    assert.ok(tracked.has(path), `${path} is a file in the repository`);
    assert.ok(triggers(path), `the pull-request paths filter omits ${path}`);
  }
});

test("the release workflow runs for a nested release build input", () => {
  for (const path of nestedReleaseInputs) {
    assert.ok(triggers(path), `the pull-request paths filter omits ${path}`);
  }
});

test("every pull-request path in the release workflow is checked", () => {
  for (const pattern of patterns) {
    const covered = releaseInputProbes.some((path) => matchesGlob(path, pattern));
    assert.ok(covered, `the release workflow path ${pattern} has no test input`);
  }
});

test("the release workflow stays quiet for changes outside the release build", () => {
  for (const path of unrelated) {
    assert.ok(tracked.has(path), `${path} is a file in the repository`);
    assert.ok(!triggers(path), `the pull-request paths filter should not trigger on ${path}`);
  }
});
