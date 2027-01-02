import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// The build the size limit reads is the last one made before it. A sample build is smaller than what ships.
function assertMeasuresReleaseBuild(commands) {
  const [before, after] = commands.split("node budgets/size.ts");
  assert.ok(after !== undefined, "the size limit is checked");
  const build = before.split(/&&|\n/).findLast((command) => /\bbuild\b/.test(command));
  assert.ok(build, "a build is made before the size limit is checked");
  assert.doesNotMatch(build, /VITE_SAMPLE_DATA/);
}

test("CI checks the size limit against the release build", () => {
  const job = read(".github/workflows/web.yml").split(/^ {2}web-size:$/m)[1]?.split(/^ {2}[\w-]+:$/m)[0];
  assert.ok(job, "the web-size job is in the workflow");
  assertMeasuresReleaseBuild(job);
});

test("pnpm budgets checks the size limit against the release build", () => {
  assertMeasuresReleaseBuild(JSON.parse(read("package.json")).scripts.budgets);
});
