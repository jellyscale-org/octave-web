import assert from "node:assert/strict";
import { test } from "node:test";
import type { StorageArea } from "./keptColors.ts";
import { placeOr, tabPlaceStore } from "./tabPlaces.ts";

function storage(): StorageArea & { stored: Map<string, string> } {
  const stored = new Map<string, string>();
  return {
    stored,
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => void stored.set(key, value),
    removeItem: (key) => void stored.delete(key),
  };
}

const robin = { focusKey: "films/heat", card: 12, scrollY: 1200, rows: { "recently-added": 300 } };

test("a tab's place is kept for the profile that left it, and a later page load reads it back", () => {
  const area = storage();
  tabPlaceStore(area).keep("robin", "films", { ...robin, scrollY: 1200.4 });

  const later = tabPlaceStore(area);
  assert.deepEqual(later.place("robin", "films"), robin);
  assert.equal(later.place("robin", "shows"), undefined);
  assert.equal(later.place("sam", "films"), undefined);
  assert.equal(later.place(null, "films"), undefined);
});

test("a place left in a narrowed list says so after a reload, and nothing else can say it", () => {
  const area = storage();
  tabPlaceStore(area).keep("robin", "films", { ...robin, narrowed: true });
  assert.deepEqual(tabPlaceStore(area).place("robin", "films"), { ...robin, narrowed: true });
  assert.deepEqual(placeOr({ ...robin, narrowed: "yes" }), robin);
});

test("one profile's place is never another's, whatever each was left with", () => {
  const area = storage();
  const store = tabPlaceStore(area);
  store.keep("robin", "films", robin);
  store.keep("sam", "films", { focusKey: "films/tokyo", card: 300, scrollY: 4000, rows: {} });

  assert.equal(tabPlaceStore(area).place("robin", "films")?.focusKey, "films/heat");
  assert.equal(tabPlaceStore(area).place("sam", "films")?.focusKey, "films/tokyo");
  // With no profile showing, places are nobody's and kept apart.
  store.keep(null, "films", { focusKey: null, card: null, scrollY: 40, rows: {} });
  assert.equal(tabPlaceStore(area).place("robin", "films")?.scrollY, 1200);
  assert.equal(tabPlaceStore(area).place(null, "films")?.scrollY, 40);
});

test("the least recently left profile goes once eight are kept", () => {
  const area = storage();
  const store = tabPlaceStore(area);
  for (let index = 0; index < 8; index += 1) store.keep(`profile-${index}`, "home", { focusKey: null, card: null, scrollY: index, rows: {} });
  store.keep("profile-0", "home", { focusKey: null, card: null, scrollY: 99, rows: {} });
  store.keep("profile-8", "home", { focusKey: null, card: null, scrollY: 8, rows: {} });

  const later = tabPlaceStore(area);
  assert.equal(later.place("profile-1", "home"), undefined);
  assert.equal(later.place("profile-0", "home")?.scrollY, 99);
  assert.equal(later.place("profile-8", "home")?.scrollY, 8);
});

test("only the three tabs are kept", () => {
  const area = storage();
  const store = tabPlaceStore(area);
  store.keep("robin", "search", robin);
  assert.equal(store.place("robin", "search"), undefined);
  assert.equal(tabPlaceStore(area).place("robin", "search"), undefined);
});

test("clearing takes the places out of this page and out of storage", () => {
  const area = storage();
  const store = tabPlaceStore(area);
  store.keep("robin", "home", { focusKey: null, card: null, scrollY: 40, rows: {} });
  store.clear();

  assert.equal(store.place("robin", "home"), undefined);
  assert.equal(tabPlaceStore(area).place("robin", "home"), undefined);
  assert.equal(area.stored.size, 0);
});

test("a place this app did not make is dropped rather than kept", () => {
  assert.equal(placeOr({ focusKey: null, card: null, scrollY: 0, rows: {} })?.focusKey, null);
  assert.equal(placeOr({ focusKey: "films/heat\n", card: null, scrollY: 0, rows: {} }), undefined);
  assert.equal(placeOr({ focusKey: "films/heat", card: null, scrollY: -1, rows: {} }), undefined);
  assert.equal(placeOr({ focusKey: "films/heat", card: -4, scrollY: 0, rows: {} }), undefined);
  // A row whose place is not a number is left out; the place itself still holds the control and the page.
  assert.deepEqual(placeOr({ focusKey: "films/heat", card: 9, scrollY: 0, rows: { "recently-added": "300", "10-rows": 60 } }), { focusKey: "films/heat", card: 9, scrollY: 0, rows: { "10-rows": 60 } });
  assert.equal(placeOr({ focusKey: 42, card: null, scrollY: 0, rows: {} }), undefined);
  assert.equal(placeOr("films"), undefined);
  assert.equal(placeOr(null), undefined);
});

test("storage holding what this app did not make gives nothing, and a profile that is no id is never kept", () => {
  const area = storage();
  area.stored.set("octave.web.tab-places", JSON.stringify({
    robin: { films: { focusKey: "films/heat", card: 3, scrollY: "1200", rows: {} }, shows: "gone" },
    "a name with spaces": { films: robin },
    films: robin,
  }));
  const later = tabPlaceStore(area);
  assert.equal(later.place("robin", "films"), undefined);
  assert.equal(later.place("robin", "shows"), undefined);
  assert.equal(later.place("films", "films"), undefined);

  // A profile that is no id is kept as nobody's, never under text from elsewhere.
  later.keep("a name with spaces", "home", { focusKey: null, card: null, scrollY: 8, rows: {} });
  assert.equal(tabPlaceStore(area).place(null, "home")?.scrollY, 8);
  assert.equal(tabPlaceStore(area).place("a name with spaces", "home")?.scrollY, 8);
});

test("storage that refuses to keep anything leaves the place for this page only", () => {
  const refusing: StorageArea = {
    getItem: () => {
      throw new Error("no storage");
    },
    setItem: () => {
      throw new Error("no storage");
    },
    removeItem: () => {
      throw new Error("no storage");
    },
  };
  const store = tabPlaceStore(refusing);
  store.keep("robin", "films", robin);
  assert.equal(store.place("robin", "films")?.focusKey, "films/heat");
});
