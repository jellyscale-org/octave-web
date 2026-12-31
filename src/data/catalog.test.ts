import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Action } from "../contract/models.ts";
import { allFilms, allShows, filmGenres, filmLetters, filmPage, getTitle, showGenres, showLetters, type CatalogResult } from "./catalog.ts";

const origin = "https://octave.example";

interface ContractDocument {
  paths: Record<string, {
    get: {
      responses: Record<string, {
        content?: { "application/json"?: { example?: unknown; examples?: Record<string, { value: unknown }> } };
      }>;
    };
  }>;
}

const contract: ContractDocument = JSON.parse(readFileSync(new URL("../../spec/contract/contract.json", import.meta.url), "utf8"));

// The answers the server publishes for each list.
function published(path: string, status: string): unknown {
  const answer = contract.paths[path]?.get.responses[status]?.content?.["application/json"]?.example;
  assert.ok(answer !== undefined, `${path} has no example for ${status}`);
  return answer;
}

// A status with more than one reason publishes its examples by reason.
function publishedRefusal(path: string, status: string): unknown {
  const named = contract.paths[path]?.get.responses[status]?.content?.["application/json"]?.examples;
  if (!named) return published(path, status);
  const example = Object.values(named)[0]?.value;
  assert.ok(example !== undefined, `${path} has no example for ${status}`);
  return example;
}

function publishedTitle(status: string, name: string): unknown {
  const answer = contract.paths["/api/{version}/titles/{titleId}"]?.get.responses[status];
  const example = answer?.content?.["application/json"]?.examples?.[name]?.value;
  assert.ok(example !== undefined, `titles has no ${name} example for ${status}`);
  return example;
}

const asked: string[] = [];
let replies: Array<{ status: number; body: unknown }> = [];

Object.assign(globalThis, { window: { location: { origin } } });

// The one client asks the network for its answers; here the answers are the ones a test needs.
Object.assign(globalThis, {
  fetch: (input: RequestInfo | URL): Promise<Response> => {
    asked.push(String(input));
    const reply = replies.shift();
    if (!reply) return Promise.resolve(new Response("{}", { status: 500 }));
    return Promise.resolve(new Response(JSON.stringify(reply.body), { status: reply.status }));
  },
});

function answer(body: unknown, status = 200): void {
  replies = [{ status, body }];
}

function askedAt(index: number): URL {
  const address = asked[index];
  assert.ok(address, `no request was made at ${index}`);
  return new URL(address);
}

function refusalOf(result: CatalogResult<unknown>): { reason: string; action: Action } {
  if (result.kind !== "refused") assert.fail(`expected a refusal, got ${result.kind}`);
  return result;
}

test("a list request asks for its sort, order, cursor and limit", async () => {
  asked.length = 0;
  answer(published("/api/{version}/films", "200"));
  const page = await filmPage({ sort: "year", order: "desc", from: "cursor-1", limit: 25 });
  assert.equal(page.kind, "ok");
  const url = askedAt(0);
  assert.equal(url.origin, origin);
  assert.equal(url.pathname, "/api/v1/films");
  assert.equal(url.searchParams.get("sort"), "year");
  assert.equal(url.searchParams.get("order"), "desc");
  assert.equal(url.searchParams.get("from"), "cursor-1");
  assert.equal(url.searchParams.get("limit"), "25");
});

test("a list request names the genre as written and asks for unwatched titles", async () => {
  asked.length = 0;
  answer({ films: [], next: null });
  await filmPage({ genre: "Science Fiction & Fantasy", watched: false });
  assert.equal(askedAt(0).searchParams.get("genre"), "Science Fiction & Fantasy");
  assert.equal(askedAt(0).searchParams.get("watched"), "false");
});

test("a genre with a comma, an accent and capitals goes to the server whole, for the list and for its letters", async () => {
  const genre = "Comédie, ROMANCE & Musique";
  const filters = { genre, watched: false };
  asked.length = 0;
  replies = [{ status: 200, body: { films: [], next: null } }, { status: 200, body: { letters: [] } }, { status: 200, body: { letters: [] } }];
  await filmPage(filters);
  assert.equal((await filmLetters("desc", filters)).kind, "ok");
  assert.equal((await showLetters("asc", filters)).kind, "ok");
  assert.deepEqual([askedAt(1).pathname, askedAt(2).pathname], ["/api/v1/films/letters", "/api/v1/shows/letters"]);
  for (const index of [0, 1, 2]) {
    assert.deepEqual(askedAt(index).searchParams.getAll("genre"), [genre]);
    assert.equal(askedAt(index).searchParams.get("watched"), "false");
  }
});

test("each library's genres are asked of its own path", async () => {
  const filters = (genres: string[]) => ({ audioLanguages: [], genres, subtitleLanguages: [] });
  asked.length = 0;
  replies = [{ status: 200, body: filters(["Drama"]) }, { status: 200, body: filters(["Kids"]) }];
  assert.deepEqual(await filmGenres(), { kind: "ok", value: ["Drama"] });
  assert.deepEqual(await showGenres(), { kind: "ok", value: ["Kids"] });
  assert.deepEqual([askedAt(0).pathname, askedAt(1).pathname], ["/api/v1/films/filters", "/api/v1/shows/filters"]);
});

test("the pages follow the server's cursor until the list ends", async () => {
  asked.length = 0;
  replies = [
    { status: 200, body: { films: [{ id: "one", name: "A Film", label: null, year: 1961, poster: null, widePicture: null }], next: "cursor-2" } },
    { status: 200, body: { films: [{ id: "two", name: "Another Film", label: "Part 2", year: null, poster: null, widePicture: null }], next: null } },
  ];
  const films = await allFilms({ sort: "name" });
  assert.equal(films.kind, "ok");
  if (films.kind !== "ok") return;
  assert.deepEqual(films.value.map((film) => film.id), ["one", "two"]);
  assert.equal(films.value[1]?.year, null);
  assert.equal(asked.length, 2);
  assert.equal(askedAt(1).searchParams.get("from"), "cursor-2");
});

test("a cursor the server gives again stops the pages", async () => {
  asked.length = 0;
  answer({ films: [{ id: "one", name: "A Film", label: null, year: 1961, poster: null, widePicture: null }], next: "cursor-1" });
  const films = await allFilms({ from: "cursor-1" });
  assert.equal(films.kind, "ok");
  if (films.kind !== "ok") return;
  assert.equal(films.value.length, 1);
  assert.equal(asked.length, 1);
});

test("cursors that go round in a circle stop the pages", async () => {
  asked.length = 0;
  replies = ["cursor-a", "cursor-b", "cursor-a"].map((next) => ({ status: 200, body: { films: [], next } }));
  const films = await allFilms();
  assert.equal(films.kind, "ok");
  assert.equal(asked.length, 3);
});

test("a page size the contract does not allow is left out", async () => {
  asked.length = 0;
  answer(published("/api/{version}/films", "200"));
  await filmPage({ limit: 500 });
  assert.equal(askedAt(0).searchParams.get("limit"), null);
});

test("the shows list follows its own cursor until the list ends", async () => {
  asked.length = 0;
  replies = [
    { status: 200, body: { shows: [{ id: "one", name: "A Show", year: 2012, poster: null, widePicture: null }], next: "cursor-2" } },
    { status: 200, body: { shows: [], next: null } },
  ];
  const shows = await allShows();
  assert.equal(shows.kind, "ok");
  if (shows.kind !== "ok") return;
  assert.deepEqual(shows.value.map((show) => show.id), ["one"]);
  assert.equal(asked.length, 2);
  assert.equal(askedAt(0).pathname, "/api/v1/shows");
  assert.equal(askedAt(1).searchParams.get("from"), "cursor-2");
});

test("the published film and show answers read as the server wrote them", async () => {
  asked.length = 0;
  answer(published("/api/{version}/films", "200"));
  const films = await allFilms();
  assert.equal(films.kind, "ok");
  if (films.kind !== "ok") return;
  assert.equal(films.value[0]?.name, "The Quiet Coast");
  assert.equal(films.value[0]?.year, 1961);
  assert.equal(films.value[0]?.label, null);

  answer(published("/api/{version}/shows", "200"));
  const shows = await allShows();
  assert.equal(shows.kind, "ok");
  if (shows.kind !== "ok") return;
  assert.equal(shows.value[0]?.name, "The Harbour");
  assert.equal(shows.value[0]?.year, 2012);
});

test("a refusal keeps its reason and the action this app can follow", async () => {
  for (const status of ["400", "401", "500", "503"]) {
    const example = publishedRefusal("/api/{version}/films", status) as { reason: string; action: string };
    answer(example, Number(status));
    const page = await filmPage();
    const refusal = refusalOf(page);
    assert.equal(refusal.reason, example.reason);
    assert.equal(refusal.action, example.action);
  }
});

test("a reason or action this release has never seen still gives an action to follow", async () => {
  answer({ service: "jellyscale", reason: "new-reason", action: "new-action" }, 400);
  const page = await filmPage();
  const refusal = refusalOf(page);
  assert.equal(refusal.reason, "new-reason");
  assert.equal(refusal.action, "retry");
});

test("an unknown field in an answer is ignored", async () => {
  const example = published("/api/{version}/films", "200") as Record<string, unknown>;
  answer({ ...example, somethingNew: { and: "unexpected" } });
  const page = await filmPage();
  assert.equal(page.kind, "ok");
  if (page.kind !== "ok") return;
  assert.equal(page.value.films[0]?.name, "The Quiet Coast");
});

test("an answer the contract does not describe fails without breaking", async () => {
  answer({ films: "not a list" });
  const page = await filmPage();
  assert.equal(page.kind, "failed");

  answer({ error: "not jellyscale" }, 500);
  const refusedPage = await filmPage();
  assert.equal(refusedPage.kind, "failed");
});

test("the letters give where each group begins, and a jump asks from there", async () => {
  asked.length = 0;
  answer(published("/api/{version}/films/letters", "200"));
  const letters = await filmLetters("desc");
  assert.equal(letters.kind, "ok");
  if (letters.kind !== "ok") return;
  const letter = letters.value[0];
  assert.equal(letter?.letter, "Q");
  const url = askedAt(0);
  assert.equal(url.pathname, "/api/v1/films/letters");
  assert.equal(url.searchParams.get("order"), "desc");

  asked.length = 0;
  answer(published("/api/{version}/films", "200"));
  await filmPage({ sort: "name", order: "desc", from: letter?.from });
  const jump = askedAt(0);
  assert.equal(jump.searchParams.get("sort"), "name");
  assert.equal(jump.searchParams.get("order"), "desc");
  assert.equal(jump.searchParams.get("from"), letter?.from);
});

test("the show letters are asked of the server's own path", async () => {
  asked.length = 0;
  answer(published("/api/{version}/shows/letters", "200"));
  const letters = await showLetters();
  assert.equal(letters.kind, "ok");
  if (letters.kind !== "ok") return;
  assert.equal(letters.value[0]?.letter, "Q");
  assert.equal(askedAt(0).pathname, "/api/v1/shows/letters");
  assert.equal(askedAt(0).searchParams.get("order"), "asc");
});

test("each kind of title reads as the server published it", async () => {
  for (const kind of ["film", "show", "season", "episode"]) {
    const example = publishedTitle("200", kind) as { id: string };
    answer(example);
    const title = await getTitle(example.id);
    assert.equal(title.kind, "ok");
    if (title.kind !== "ok") return;
    assert.equal(title.value.kind, kind);
    assert.deepEqual(title.value, example);
  }
});

test("enriched facts and an episode still read as the server sent them", async () => {
  const filmFacts = {
    description: "A keeper returns to a coast lashed by storms.",
    genres: ["Drama", "Mystery"],
    director: "Director A",
    cast: ["Performer A", "Performer B"],
    rating: 7.8,
    studio: "Studio One",
  };
  const filmRecord = publishedTitle("200", "film") as Record<string, unknown>;
  const filmExample = { ...filmRecord, ...filmFacts };
  answer(filmExample);
  const film = await getTitle(filmRecord.id as string);
  assert.equal(film.kind, "ok");
  if (film.kind !== "ok") return;
  assert.deepEqual(film.value, filmExample);

  const episodeFacts = {
    ...filmFacts,
    director: "Director B",
    cast: ["Performer A", "Performer C"],
    rating: 8.1,
    studio: "Studio Two",
    still: "/api/stream/v1/pictures/9a1c2e4f-6b7d-4c88-9d3e-2f4a6b8c0d12/still/AtVrTl4sY_NAkBYy3mjM9dP9bzbVPE5mKYoKaSVyOro",
  };
  const episodeRecord = publishedTitle("200", "episode") as Record<string, unknown>;
  const episodeExample = { ...episodeRecord, ...episodeFacts };
  answer(episodeExample);
  const episode = await getTitle(episodeRecord.id as string);
  assert.equal(episode.kind, "ok");
  if (episode.kind !== "ok") return;
  assert.deepEqual(episode.value, episodeExample);
});

test("a title that answers under another id gives the answered one", async () => {
  asked.length = 0;
  answer(publishedTitle("200", "film"));
  const title = await getTitle("joined-into-another");
  assert.equal(askedAt(0).pathname, "/api/v1/titles/joined-into-another");
  assert.equal(title.kind, "ok");
  if (title.kind !== "ok") return;
  assert.equal(title.value.id, "5eb97db7-0e14-4f7e-a883-38f7173f875f");
});

test("a title id stays one path segment, whatever is in it", async () => {
  for (const id of ["../me", "a/b", "a\\..\\b", "?x=1#y", "%2e%2e", ".%2E", "$&", "..."]) {
    asked.length = 0;
    answer(publishedTitle("200", "film"));
    await getTitle(id);
    const url = askedAt(0);
    const segments = url.pathname.split("/");
    assert.deepEqual(segments.slice(0, -1), ["", "api", "v1", "titles"], id);
    assert.equal(decodeURIComponent(segments.at(-1) ?? ""), id);
    assert.equal(url.search + url.hash, "", id);
  }
});

test("an id that cannot be a path segment is never asked for", async () => {
  asked.length = 0;
  for (const id of ["", ".", "..", "\ud800"]) {
    assert.equal((await getTitle(id)).kind, "failed");
  }
  assert.equal(asked.length, 0);
});

test("a refused title keeps its reason and action", async () => {
  answer(publishedTitle("404", "title-not-found"), 404);
  const refusal = refusalOf(await getTitle("gone"));
  assert.equal(refusal.reason, "title-not-found");
  assert.equal(refusal.action, "reload");
});

test("a kind of title this release has never seen fails without breaking", async () => {
  const example = publishedTitle("200", "film") as Record<string, unknown>;
  answer({ ...example, kind: "collection" });
  assert.equal((await getTitle("some-id")).kind, "failed");
});
