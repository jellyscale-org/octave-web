import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import config from "../playwright.config.ts";

const workflow = readFileSync(new URL("../.github/workflows/web-e2e-shards.yml", import.meta.url), "utf8");

// A job is everything from its two-space-indented name to the next one.
const jobs = Object.fromEntries(
  workflow
    .split("\njobs:\n")[1]
    .split(/^ {2}(?=\S)/m)
    .filter(Boolean)
    .map((job) => [job.slice(0, job.indexOf(":")), job]),
);

const projectsOf = (job) => [...job.matchAll(/--project=([\w-]+)/g)].map((match) => match[1]);

// The shards name their projects, so a project added to the config would otherwise never run in CI.
test("every browser project is run by one job", () => {
  const run = Object.values(jobs).flatMap(projectsOf);
  assert.deepEqual(run.sort(), config.projects.map((project) => project.name).sort());
});

test("only the job that runs the Edge tests downloads Edge", () => {
  const downloading = Object.values(jobs).filter((job) => /playwright install.*msedge/.test(job));
  assert.deepEqual(downloading.map(projectsOf), [["edge"]]);
});

test("the merged report waits for every job that runs tests", () => {
  const running = Object.keys(jobs).filter((name) => projectsOf(jobs[name]).length > 0);
  const needed = jobs.report.match(/needs: \[(.*)\]/)?.[1].split(", ");
  assert.deepEqual(needed, running);
});
