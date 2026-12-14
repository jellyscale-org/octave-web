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

test("a tab's place is kept and a later page load reads it back, and only for the three tabs", () => {
  const area = storage();
  tabPlaceStore(area).keep("films", { focusKey: "films/heat", card: 12, scrollY: 1200.4, rows: { "recently-added": 300 } });

  const later = tabPlaceStore(area);
  assert.deepEqual(later.place("films"), { focusKey: "films/heat", card: 12, scrollY: 1200, rows: { "recently-added": 300 } });
  assert.equal(later.place("shows"), undefined);

  later.keep("search", { focusKey: "search/box", card: null, scrollY: 0, rows: {} });
  assert.equal(later.place("search"), undefined);
  assert.equal(tabPlaceStore(area).place("search"), undefined);
});

test("clearing takes the places out of this page and out of storage", () => {
  const area = storage();
  const store = tabPlaceStore(area);
  store.keep("home", { focusKey: null, card: null, scrollY: 40, rows: {} });
  store.clear();

  assert.equal(store.place("home"), undefined);
  assert.equal(tabPlaceStore(area).place("home"), undefined);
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

  const area = storage();
  area.stored.set("octave.web.tab-places", JSON.stringify({ films: { focusKey: "films/heat", card: 3, scrollY: "1200", rows: {} }, shows: "gone" }));
  assert.equal(tabPlaceStore(area).place("films"), undefined);
  assert.equal(tabPlaceStore(area).place("shows"), undefined);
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
  store.keep("films", { focusKey: "films/heat", card: 3, scrollY: 1200, rows: {} });
  assert.equal(store.place("films")?.focusKey, "films/heat");
});
