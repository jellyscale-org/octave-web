import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultPreferences, loadPreferences, savePreferences } from "./preferences.ts";

const minute = 60_000;
const stored = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  },
});

function store(value: unknown) {
  stored.set("octave.web.preferences", typeof value === "string" ? value : JSON.stringify(value));
}

// The next whole or half hour at least an hour away, as Finish by offers it.
function offeredTime(): number {
  const next = new Date(Date.now() + 60 * minute);
  next.setMinutes(next.getMinutes() < 30 ? 30 : 60, 0, 0);
  return next.getTime();
}

test("corrupted stored filters are ignored and the rest of the preferences survive", () => {
  store({
    filmsSort: "newest",
    filmsFilters: ["not-watched", "genre:Drama", 5, "<script>", "not-watched"],
    showsFilters: "in-progress",
    filmsFinishBy: "22:30",
    showsFinishBy: offeredTime() + 7 * minute,
  });
  const loaded = loadPreferences();
  assert.equal(loaded.filmsSort, "newest");
  assert.deepEqual(loaded.filmsFilters, ["not-watched"]);
  assert.deepEqual(loaded.showsFilters, []);
  assert.equal(loaded.filmsFinishBy, null);
  assert.equal(loaded.showsFinishBy, null);
});

test("a kept filter that no longer exists is dropped and the others stay", () => {
  store({ filmsFilters: ["under", "in-progress"], showsFilters: ["under"] });
  const loaded = loadPreferences();
  assert.deepEqual(loaded.filmsFilters, ["in-progress"]);
  assert.deepEqual(loaded.showsFilters, []);
  assert.equal(savePreferences(loaded), true);
  assert.deepEqual(JSON.parse(stored.get("octave.web.preferences") ?? "null").filmsFilters, ["in-progress"]);
});

test("a browser that kept the old start question's choices loads its other preferences, and the next save drops them", () => {
  store({ goStraight: "web", withOthers: true, singleKeys: false, filmsSort: "newest" });
  const loaded = loadPreferences();
  assert.deepEqual(loaded, { ...defaultPreferences, singleKeys: false, filmsSort: "newest" });
  assert.equal(savePreferences(loaded), true);
  const saved = JSON.parse(stored.get("octave.web.preferences") ?? "null");
  assert.equal("goStraight" in saved, false);
  assert.equal("withOthers" in saved, false);
  assert.equal(saved.singleKeys, false);
});

test("unreadable storage gives the defaults", () => {
  store("{not json");
  assert.deepEqual(loadPreferences(), defaultPreferences);
});

test("a Finish by time that has passed resets, and one still ahead is kept", () => {
  const ahead = offeredTime();
  store({ filmsFinishBy: Date.now() - 30 * minute, showsFinishBy: ahead });
  const loaded = loadPreferences();
  assert.equal(loaded.filmsFinishBy, null);
  assert.equal(loaded.showsFinishBy, ahead);
});

test("saving refuses anything outside the fixed filters", () => {
  store({});
  const refused = savePreferences({ ...defaultPreferences, filmsFilters: ["Drama" as "in-progress"] });
  assert.equal(refused, false);
  assert.equal(stored.get("octave.web.preferences"), "{}");
  assert.equal(savePreferences({ ...defaultPreferences, showsFilters: ["in-progress"] }), true);
  assert.deepEqual(loadPreferences().showsFilters, ["in-progress"]);
});
