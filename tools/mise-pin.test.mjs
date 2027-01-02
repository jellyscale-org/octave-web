import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const workflows = new URL("../.github/workflows/", import.meta.url);

// A step's keys after `uses` sit at least eight spaces in.
const miseSteps = (name) =>
  readFileSync(new URL(name, workflows), "utf8").match(/uses: jdx\/mise-action@.*\n(?: {8}.*\n)*/g) ?? [];

const pin = (step) => [step.match(/ version: (\S+)/)?.[1], step.match(/ sha256: ([0-9a-f]{64})\n/)?.[1]].join(" ");

// A step without its own version installs whichever mise release is newest that day.
test("every workflow installs the mise release and checksum that the release job does", () => {
  const released = pin(miseSteps("web-release.yml")[0]);
  assert.match(released, /^\S+ [0-9a-f]{64}$/, "the release job pins a version and a checksum");
  for (const name of readdirSync(workflows)) {
    for (const step of miseSteps(name)) assert.equal(pin(step), released, `a mise step in ${name}`);
  }
});
