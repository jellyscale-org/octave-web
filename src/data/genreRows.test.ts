import assert from "node:assert/strict";
import { test } from "node:test";
import type { DisplayTitle } from "./display.ts";
import { bothAnswered, dayChoosing, localDay, nextGenre, tryGenre, type Choosing } from "./genreRows.ts";

const film = (id: string): DisplayTitle => ({ id, name: id, kind: "film", year: 2020, minutes: 90, seed: 0 });
const films = (count: number, prefix = "film") => Array.from({ length: count }, (_, index) => film(`${prefix}-${index + 1}`));
const genres = ["Drama", "Mystery", "Comedy", "Western", "Horror", "Family", "Crime", "History", "War", "Music"];

const start = (over: { profile?: string; day?: string; leftOut?: string[]; filmGenres?: string[]; showGenres?: string[] } = {}): Choosing =>
  dayChoosing(over.profile ?? "one", over.day ?? "2026-12-31", new Set(over.leftOut), over.filmGenres ?? genres, over.showGenres ?? []);

const ids = (choosing: Choosing, row = 0) => choosing.rows[row]?.titles.map((title) => title.id) ?? [];

test("the same profile and day give the same genres and titles in the same order", () => {
  const first = tryGenre(start(), films(30));
  const again = tryGenre(start(), films(30).reverse());
  assert.deepEqual(again.order, first.order);
  assert.deepEqual(ids(again), ids(first));
});

test("another day or another profile gives another order", () => {
  const here = tryGenre(start(), films(40));
  for (const other of [start({ day: "2027-01-01" }), start({ profile: "two" })]) {
    assert.notDeepEqual(other.order, here.order);
    assert.notDeepEqual(ids(tryGenre(other, films(40))), ids(here));
  }
});

test("ids that differ only at the end don't stay in id order", () => {
  const given = films(40).map((title) => title.id);
  const inOrder = (row: string[]) => row.filter((id, index) => index > 0 && given.indexOf(id) === given.indexOf(row[index - 1] ?? "") + 1).length;
  for (const day of ["2026-12-31", "2027-01-01"]) assert.ok(inOrder(ids(tryGenre(start({ day }), films(40)))) < 4, day);
});

test("a watched title leaving keeps the others' order", () => {
  const all = ids(tryGenre(start(), films(15)));
  const gone = all[3];
  const less = ids(tryGenre(start(), films(15).filter((title) => title.id !== gone)));
  assert.deepEqual(less, all.filter((id) => id !== gone));
});

test("a row holds twenty titles at most", () => {
  assert.equal(ids(tryGenre(start(), films(400))).length, 20);
});

test("Continue watching titles are left out", () => {
  const row = ids(tryGenre(start({ leftOut: ["film-1", "film-2"] }), films(10)));
  assert.equal(row.length, 8);
  assert.ok(!row.includes("film-1") && !row.includes("film-2"));
});

test("a title is in one genre row only", () => {
  const two = tryGenre(tryGenre(start(), films(30)), films(30));
  assert.equal(two.rows.length, 2);
  assert.equal(new Set([...ids(two), ...ids(two, 1)]).size, ids(two).length + ids(two, 1).length);
});

test("a genre with fewer than six titles left gives no row", () => {
  assert.equal(tryGenre(start(), films(5)).rows.length, 0);
  assert.equal(tryGenre(start(), films(6)).rows.length, 1);
  assert.equal(tryGenre(start({ leftOut: ["film-1"] }), films(6)).rows.length, 0);
});

test("genres stop at four rows", () => {
  let choosing = start();
  for (let each = 0; nextGenre(choosing) !== undefined; each += 1) choosing = tryGenre(choosing, films(6, `genre${each}`));
  assert.equal(choosing.rows.length, 4);
  assert.equal(choosing.tried, 4);
});

test("genres stop after eight tried, a failed one among them", () => {
  let choosing = tryGenre(start(), undefined);
  for (let each = 0; nextGenre(choosing) !== undefined; each += 1) choosing = tryGenre(choosing, films(2, `genre${each}`));
  assert.equal(choosing.tried, 8);
  assert.equal(choosing.rows.length, 0);
});

test("films' and shows' genres are one list without regard to capitals, as the library writes them", () => {
  const { order } = start({ filmGenres: ["Drama", "Sci-Fi"], showGenres: ["drama", "Kids", "⁦ "] });
  assert.deepEqual([...order].sort(), ["Drama", "Kids", "Sci-Fi"]);
});

test("films or shows failing alone fails both, so no row is made of one kind for want of the other", () => {
  const ok = { kind: "ok", value: "titles" } as const;
  const failed = { kind: "failed" } as const;
  assert.deepEqual(bothAnswered(ok, ok), ["titles", "titles"]);
  assert.equal(bothAnswered(ok, failed), undefined);
  assert.equal(bothAnswered(failed, ok), undefined);
});

test("genres a viewer couldn't tell apart are one, and a name with nothing to see is none", () => {
  const { order } = start({
    filmGenres: [" Drama", "Sci\u200B-Fi", "Com\u00E9die", "\u200B"],
    showGenres: ["Dra\u0007ma", "sci-fi", "Come\u0301die", "\u00AD \u2060"],
  });
  assert.deepEqual([...order].sort(), [" Drama", "Com\u00E9die", "Sci\u200B-Fi"]);
});

test("each row is headed by its genre, cleaned and set apart from the words around it", () => {
  const row = tryGenre(start({ filmGenres: ["Film\n‮Noir"] }), films(6)).rows[0];
  assert.deepEqual(row?.heading, { genre: "⁨Film Noir⁩" });
  assert.match(row?.id ?? "", /^genre-[0-9a-z]+$/);
});

test("the day is the viewer's own", () => {
  assert.equal(localDay(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
  assert.equal(localDay(new Date(2026, 0, 6, 0, 1)), "2026-01-06");
});
