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

test("a stored going-straight choice that isn't an account id is dropped, so the browser asks", () => {
  for (const value of ["Robin <b>", "", 42, { id: "robin" }, "x".repeat(65)]) {
    store({ goStraight: value });
    assert.equal(loadPreferences().goStraight, null);
  }
  store({ goStraight: "robin", withOthers: false });
  assert.equal(loadPreferences().goStraight, "robin");
  assert.equal(loadPreferences().withOthers, false);
});

test("a hidden-history choice that can't be read reads as hidden", () => {
  for (const value of ["no", 0, null, undefined]) {
    store({ goStraight: "robin", withOthers: value });
    assert.equal(loadPreferences().withOthers, true);
  }
});

test("saving refuses a name or free text in place of an account id", () => {
  store({});
  assert.equal(savePreferences({ ...defaultPreferences, goStraight: "Robin’s library" }), false);
  assert.equal(stored.get("octave.web.preferences"), "{}");
});

test("saving refuses anything outside the fixed filters", () => {
  store({});
  const refused = savePreferences({ ...defaultPreferences, filmsFilters: ["Drama" as "in-progress"] });
  assert.equal(refused, false);
  assert.equal(stored.get("octave.web.preferences"), "{}");
  assert.equal(savePreferences({ ...defaultPreferences, showsFilters: ["in-progress"] }), true);
  assert.deepEqual(loadPreferences().showsFilters, ["in-progress"]);
});
