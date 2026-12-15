import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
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

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Compiles the documented GitHub path filter patterns against a whole repository path.
// Source: https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#filter-pattern-cheat-sheet
function pathPatternRegExp(pattern) {
  const atoms = [];
  let index = 0;
  while (index < pattern.length) {
    const character = pattern[index];
    if (character === "\\") {
      index += 1;
      assert.ok(index < pattern.length, `path pattern ${pattern} ends with an escape`);
      atoms.push(escapeRegExp(pattern[index]));
      index += 1;
      continue;
    }
    if (character === "*") {
      if (pattern[index + 1] === "*") {
        const startsSegment = index === 0 || pattern[index - 1] === "/";
        index += 2;
        while (pattern[index] === "*") index += 1;
        if (startsSegment && pattern[index] === "/") {
          index += 1;
          atoms.push("(?:.*/)?");
          continue;
        }
        atoms.push(".*");
        continue;
      }
      index += 1;
      atoms.push("[^/]*");
      continue;
    }
    if (character === "?") {
      index += 1;
      assert.ok(atoms.length > 0, `path pattern ${pattern} starts with ?`);
      atoms.push(`(?:${atoms.pop()})?`);
      continue;
    }
    if (character === "+") {
      index += 1;
      assert.ok(atoms.length > 0, `path pattern ${pattern} starts with +`);
      atoms.push(`(?:${atoms.pop()})+`);
      continue;
    }
    if (character === "[") {
      const end = pattern.indexOf("]", index + 1);
      assert.notEqual(end, -1, `path pattern ${pattern} has an unclosed character class`);
      const contents = pattern.slice(index + 1, end);
      assert.ok(/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(contents), `path pattern ${pattern} has an unsupported character class`);
      atoms.push(`[${contents}]`);
      index = end + 1;
      continue;
    }
    atoms.push(escapeRegExp(character));
    index += 1;
  }
  return new RegExp(`^${atoms.join("")}$`);
}

function githubPathMatches(path, pattern) {
  return pathPatternRegExp(pattern).test(path);
}

const patterns = pullRequestPaths(workflow);
const compiledPatterns = patterns.map((pattern) => {
  const negated = pattern.startsWith("!");
  return { pattern, negated, match: pathPatternRegExp(negated ? pattern.slice(1) : pattern) };
});
assert.ok(compiledPatterns.some((entry) => !entry.negated), "the pull-request paths filter has a positive path");
assert.ok(!compiledPatterns[0].negated, "the pull-request paths filter starts with a positive path");
const triggers = (path) => {
  let included = false;
  for (const entry of compiledPatterns) {
    if (entry.match.test(path)) included = !entry.negated;
  }
  return included;
};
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
  "src/app.css",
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

test("the path matcher follows the documented GitHub path patterns", () => {
  const examples = [
    { pattern: "*", path: "README.md", matches: true },
    { pattern: "*", path: "src/README.md", matches: false },
    { pattern: "*.jsx?", path: "page.js", matches: true },
    { pattern: "*.jsx?", path: "page.jsx", matches: true },
    { pattern: "*.jsx?", path: "page.jsxx", matches: false },
    { pattern: "**.js", path: "src/js/app.js", matches: true },
    { pattern: "docs/*", path: "docs/README.md", matches: true },
    { pattern: "docs/*", path: "docs/mona/octocat.txt", matches: false },
    { pattern: "docs/**", path: "docs/mona/octocat.txt", matches: true },
    { pattern: "docs/**/*.md", path: "docs/README.md", matches: true },
    { pattern: "docs/**/*.md", path: "docs/a/markdown/file.md", matches: true },
    { pattern: "**/README.md", path: "README.md", matches: true },
    { pattern: "**/README.md", path: "js/README.md", matches: true },
    { pattern: "**/migrate-*.sql", path: "db/sept/migrate-v1.sql", matches: true },
    { pattern: "src/**/*.tsx", path: "src/app.css", matches: false },
  ];
  for (const example of examples) {
    assert.equal(githubPathMatches(example.path, example.pattern), example.matches, `${example.pattern} against ${example.path}`);
  }
});

test("every pull-request path in the release workflow is checked", () => {
  for (const entry of compiledPatterns) {
    const covered = releaseInputProbes.some((path) => entry.match.test(path));
    assert.ok(covered, `the release workflow path ${entry.pattern} has no test input`);
  }
});

test("the release workflow stays quiet for changes outside the release build", () => {
  for (const path of unrelated) {
    assert.ok(tracked.has(path), `${path} is a file in the repository`);
    assert.ok(!triggers(path), `the pull-request paths filter should not trigger on ${path}`);
  }
});
