import { execFileSync } from "node:child_process";
import browserslist from "browserslist";

const families = ["chrome", "edge", "firefox", "safari"];

function commitSeconds() {
  if (process.env.SOURCE_DATE_EPOCH) return Number(process.env.SOURCE_DATE_EPOCH);
  return Number(execFileSync("git", ["log", "-1", "--format=%ct"], { encoding: "utf8" }).trim());
}

// Anchoring to the commit makes a rebuild of a tag resolve the same floor, even years later.
function floorDate(seconds) {
  const date = new Date(seconds * 1000);
  date.setUTCFullYear(date.getUTCFullYear() - 2);
  return date.toISOString().slice(0, 10);
}

export function resolveBrowserFloor(seconds = commitSeconds()) {
  const query = `since ${floorDate(seconds)} and not dead`;
  const selected = browserslist(query);
  const minimums = {};

  for (const family of families) {
    const versions = selected
      .filter((browser) => browser.startsWith(`${family} `))
      .map((browser) => browser.slice(family.length + 1));
    if (versions.length === 0) throw new Error(`the browser floor has no ${family} version`);
    minimums[family] = versions.reduce((lowest, version) => (parseFloat(version) < parseFloat(lowest) ? version : lowest));
  }

  return { query, minimums, browsers: families.map((family) => `${family} ${minimums[family]}`) };
}
