import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  clearBrowseChoices,
  defaultBrowseChoices,
  defaultPreferences,
  loadBrowseChoices,
  loadPreferences,
  saveBrowseChoices,
  savePreferences,
} from "./preferences.ts";

const minute = 60_000;
const stored = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  },
});

beforeEach(() => stored.clear());

function store(value: unknown, key = "octave.web.preferences") {
  stored.set(key, typeof value === "string" ? value : JSON.stringify(value));
}

function storeChoices(value: unknown) {
  store(value, "octave.web.browse-choices");
}

function storedChoices(): Record<string, unknown> {
  return JSON.parse(stored.get("octave.web.browse-choices") ?? "null");
}

// The next whole or half hour at least an hour away, as Finish by offers it.
function offeredTime(): number {
  const next = new Date(Date.now() + 60 * minute);
  next.setMinutes(next.getMinutes() < 30 ? 30 : 60, 0, 0);
  return next.getTime();
}

test("corrupted stored filters are ignored and the rest of the profile's choices survive", () => {
  storeChoices({
    robin: {
      filmsSort: "newest",
      filmsFilters: ["not-watched", "genre:Drama", 5, "<script>", "not-watched"],
      showsFilters: "in-progress",
      filmsFinishBy: "22:30",
      showsFinishBy: offeredTime() + 7 * minute,
    },
  });
  const loaded = loadBrowseChoices("robin");
  assert.equal(loaded.filmsSort, "newest");
  assert.deepEqual(loaded.filmsFilters, ["not-watched"]);
  assert.deepEqual(loaded.showsFilters, []);
  assert.equal(loaded.filmsFinishBy, null);
  assert.equal(loaded.showsFinishBy, null);
});

test("a kept filter that no longer exists is dropped and the others stay", () => {
  storeChoices({ robin: { filmsFilters: ["under", "in-progress"], showsFilters: ["under"] } });
  const loaded = loadBrowseChoices("robin");
  assert.deepEqual(loaded.filmsFilters, ["in-progress"]);
  assert.deepEqual(loaded.showsFilters, []);
  assert.equal(saveBrowseChoices("robin", loaded), true);
  assert.deepEqual(storedChoices()["robin"], { ...defaultBrowseChoices, filmsFilters: ["in-progress"] });
});

test("a Finish by time that has passed resets, and one still ahead is kept", () => {
  const ahead = offeredTime();
  storeChoices({ robin: { filmsFinishBy: Date.now() - 30 * minute, showsFinishBy: ahead } });
  const loaded = loadBrowseChoices("robin");
  assert.equal(loaded.filmsFinishBy, null);
  assert.equal(loaded.showsFinishBy, ahead);
});

test("saving refuses anything outside the fixed filters and sorts", () => {
  storeChoices({});
  assert.equal(saveBrowseChoices("robin", { ...defaultBrowseChoices, filmsFilters: ["Drama" as "in-progress"] }), false);
  assert.equal(saveBrowseChoices("robin", { ...defaultBrowseChoices, showsSort: "oldest\" onerror=alert(1)" as "oldest" }), false);
  assert.equal(stored.get("octave.web.browse-choices"), "{}");
  assert.equal(saveBrowseChoices("robin", { ...defaultBrowseChoices, showsFilters: ["in-progress"] }), true);
  assert.deepEqual(loadBrowseChoices("robin").showsFilters, ["in-progress"]);
});

test("a profile that never chose anything gets the defaults, and each profile keeps its own choices", () => {
  assert.equal(saveBrowseChoices("robin", { ...defaultBrowseChoices, filmsSort: "newest", filmsFilters: ["not-watched"] }), true);
  assert.deepEqual(loadBrowseChoices("sam"), defaultBrowseChoices);
  assert.equal(saveBrowseChoices("sam", { ...defaultBrowseChoices, showsSort: "oldest" }), true);

  assert.equal(loadBrowseChoices("robin").filmsSort, "newest");
  assert.deepEqual(loadBrowseChoices("robin").filmsFilters, ["not-watched"]);
  assert.equal(loadBrowseChoices("robin").showsSort, "titleAsc");
  assert.equal(loadBrowseChoices("sam").showsSort, "oldest");
  assert.equal(loadBrowseChoices("sam").filmsSort, "titleAsc");
});

test("a save keeps what another tab wrote for another profile", () => {
  assert.equal(saveBrowseChoices("robin", { ...defaultBrowseChoices, filmsSort: "newest" }), true);
  // Another tab, acting as another profile, saved meanwhile.
  storeChoices({ ...storedChoices(), sam: { ...defaultBrowseChoices, filmsSort: "oldest" } });
  assert.equal(saveBrowseChoices("robin", { ...defaultBrowseChoices, filmsSort: "titleDesc" }), true);
  assert.equal(loadBrowseChoices("sam").filmsSort, "oldest");
  assert.equal(loadBrowseChoices("robin").filmsSort, "titleDesc");
});

test("clearing forgets every profile's choices and leaves this browser's preferences", () => {
  assert.equal(savePreferences({ singleKeys: false, skipStep: 30 }), true);
  assert.equal(saveBrowseChoices("robin", { ...defaultBrowseChoices, filmsSort: "newest" }), true);
  clearBrowseChoices();
  assert.deepEqual(loadBrowseChoices("robin"), defaultBrowseChoices);
  assert.deepEqual(loadPreferences(), { singleKeys: false, skipStep: 30 });
});

test("keys that are no profile's are dropped, and hostile values read as the defaults", () => {
  storeChoices({
    "robin onerror=alert(1)": { filmsSort: "newest" },
    ["x".repeat(65)]: { filmsSort: "newest" },
    robin: { filmsSort: "newest\" onerror=alert(1)", showsSort: "__proto__", token: "never-read-this" },
    sam: "not an object",
  });
  assert.deepEqual(loadBrowseChoices("robin"), defaultBrowseChoices);
  assert.deepEqual(loadBrowseChoices("sam"), defaultBrowseChoices);
  assert.equal(saveBrowseChoices("maya", { ...defaultBrowseChoices, filmsSort: "oldest" }), true);
  assert.deepEqual(Object.keys(storedChoices()).sort(), ["maya", "robin", "sam"]);
  assert.equal("token" in (storedChoices()["robin"] as object), false);
});

test("no profile showing, or an id that is no profile's, reads and writes the shared choices only", () => {
  assert.equal(saveBrowseChoices(null, { ...defaultBrowseChoices, filmsSort: "oldest" }), true);
  assert.equal(loadBrowseChoices(null).filmsSort, "oldest");
  assert.equal(loadBrowseChoices("robin").filmsSort, "titleAsc");
  assert.equal(loadBrowseChoices("not an id!").filmsSort, "oldest");
});

test("the least recently used profile goes once eight are kept", () => {
  for (let index = 0; index < 8; index += 1) saveBrowseChoices(`profile-${index}`, { ...defaultBrowseChoices, filmsSort: "newest" });
  saveBrowseChoices("profile-0", { ...defaultBrowseChoices, filmsSort: "oldest" });
  saveBrowseChoices("profile-8", { ...defaultBrowseChoices, filmsSort: "oldest" });
  assert.equal(loadBrowseChoices("profile-1").filmsSort, "titleAsc");
  assert.equal(loadBrowseChoices("profile-0").filmsSort, "oldest");
  assert.equal(loadBrowseChoices("profile-8").filmsSort, "oldest");
});

test("a browser that kept sorts and filters for itself reads none of them as a profile's, and the next save drops them", () => {
  store({ goStraight: "web", singleKeys: false, filmsSort: "newest", showsFilters: ["in-progress"] });
  assert.deepEqual(loadBrowseChoices("robin"), defaultBrowseChoices);
  const loaded = loadPreferences();
  assert.deepEqual(loaded, { ...defaultPreferences, singleKeys: false });
  assert.equal(savePreferences(loaded), true);
  assert.deepEqual(JSON.parse(stored.get("octave.web.preferences") ?? "null"), { singleKeys: false, skipStep: 10 });
});

test("unreadable storage gives the defaults", () => {
  store("{not json");
  storeChoices("{not json");
  assert.deepEqual(loadPreferences(), defaultPreferences);
  assert.deepEqual(loadBrowseChoices("robin"), defaultBrowseChoices);
});

test("preferences refuse a skip step outside the fixed set without writing", () => {
  assert.equal(savePreferences({ ...defaultPreferences, skipStep: 7 as 5 }), false);
  assert.equal(stored.has("octave.web.preferences"), false);
});
