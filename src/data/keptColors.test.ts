import assert from "node:assert/strict";
import { test } from "node:test";
import { colorStore, keptAtMost, type StorageArea } from "./keptColors.ts";

const server = "https://films.example";

function storage(): StorageArea & { stored: Map<string, string> } {
  const stored = new Map<string, string>();
  return {
    stored,
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => void stored.set(key, value),
    removeItem: (key) => void stored.delete(key),
  };
}

// Writes wait until the test lets them through, as a page's do until its posters have loaded.
function pageOver(area: StorageArea) {
  const pending: Array<() => void> = [];
  const store = colorStore(area, (write) => pending.push(write));
  return { store, flush: () => pending.splice(0).forEach((write) => write()) };
}

test("a poster's color is kept for its server and link, and a later page load reads it back", () => {
  const area = storage();
  const first = pageOver(area);
  first.store.keep(server, "/posters/heat.jpg", 11);
  first.store.keep(server, "/posters/gray.jpg", "neutral");
  first.flush();

  const later = pageOver(area).store;
  assert.equal(later.kept(server, "/posters/heat.jpg"), 11);
  assert.equal(later.kept(server, "/posters/gray.jpg"), "neutral");
  assert.equal(later.kept("https://other.example", "/posters/heat.jpg"), undefined);
});

test("past the limit the least recently used goes first", () => {
  const { store, flush } = pageOver(storage());
  for (let index = 0; index < keptAtMost; index += 1) store.keep(server, `/posters/${index}`, index % 24);
  // Used again, so it is no longer the oldest.
  assert.equal(store.kept(server, "/posters/0"), 0);
  store.keep(server, "/posters/new", 5);
  flush();

  assert.equal(store.kept(server, "/posters/0"), 0);
  assert.equal(store.kept(server, "/posters/1"), undefined);
  assert.equal(store.kept(server, "/posters/new"), 5);
});

test("many posters loading together are written once, and a page going away writes what still waits", () => {
  const area = storage();
  let writes = 0;
  const counted = { ...area, setItem: (key: string, value: string) => { writes += 1; area.setItem(key, value); } };
  const { store, flush } = pageOver(counted);
  for (let index = 0; index < 50; index += 1) store.keep(server, `/posters/${index}`, index % 24);
  flush();
  assert.equal(writes, 1);

  store.keep(server, "/posters/last", 3);
  store.flush();
  assert.equal(pageOver(area).store.kept(server, "/posters/last"), 3);
});

test("clearing forgets every color in the page and in storage, and a write still waiting brings none back", () => {
  const area = storage();
  const { store, flush } = pageOver(area);
  store.keep(server, "/posters/heat.jpg", 11);
  store.clear();
  flush();
  store.flush();

  assert.equal(store.kept(server, "/posters/heat.jpg"), undefined);
  assert.equal(area.stored.size, 0);
  assert.equal(pageOver(area).store.kept(server, "/posters/heat.jpg"), undefined);
});

test("stored entries that aren't a link and a bin are ignored", () => {
  const area = storage();
  area.setItem("octave.web.colours", JSON.stringify([
    [`${server} /posters/a`, 30],
    [`${server} /posters/b`, "red"],
    [`${server} /posters/c`, 2.5],
    [42, 3],
    [`${server} /posters/d`, 7],
  ]));
  const { store } = pageOver(area);
  assert.equal(store.kept(server, "/posters/a"), undefined);
  assert.equal(store.kept(server, "/posters/b"), undefined);
  assert.equal(store.kept(server, "/posters/c"), undefined);
  assert.equal(store.kept(server, "/posters/d"), 7);

  area.setItem("octave.web.colours", "{not json");
  assert.equal(pageOver(area).store.kept(server, "/posters/d"), undefined);
});
