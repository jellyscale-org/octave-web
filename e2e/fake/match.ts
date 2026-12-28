// The part of the fake server an operator corrects a title's match with, as the contract describes it: the match,
// suggestions and their pictures, a choice, and matching automatically again. Every film and show here is invented, and
// the posters are the sample's own drawings. Tests steer it per browser with cookies:
//   `fake-operator=yes` makes the account an operator; everyone else is refused.
//   `fake-match=none` starts with no match; `older` with one that has no title, year or running time; `older-unlisted`
//   with such a one that no suggestion names.
//   `fake-match-file-id` puts that record's ID in the film's file name or the show's folder name; `unnamed` puts one that isn't known.
//   `fake-match-files` is how many files the film has.
//   `fake-match-suggestions=none` suggests nothing, `one` a single other film or show, `many` a long list.
//   `fake-match-tokens=first-expired` expires the pictures of the first suggestions, `expired` those of all.
//   `fake-match-get`, `-suggest`, `-search`, `-apply`, `-reset` and `-picture` refuse with that reason.
import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

interface RecordFacts {
  kind: "film" | "show";
  title: string;
  year?: number;
  minutes?: number;
  art?: string;
  originalTitle?: string;
  director?: string;
  creator?: string;
  cast?: string[];
  description?: string;
  seasonCount?: number;
  episodeCount?: number;
}

const records: Record<string, RecordFacts> = {
  12345: { kind: "film", title: "The Quiet Coast", year: 1961, minutes: 114, art: "p-harbour-lights.webp", originalTitle: "The Quiet Coast", director: "Director A", cast: ["Performer A", "Performer B"], description: "A lighthouse keeper tracks a storm along the shore." },
  20001: {
    kind: "film", title: "Harbour Lights", year: 2019, minutes: 115, art: "p-signal-fires.webp", originalTitle: "Lumières du port", director: "Ines Varga",
    cast: ["Mara Quill", "Tomas Reyes", "Ada Lindqvist", "Noor Haddad"],
    description: "The keeper of a closed lighthouse lights the lamp one last time, and a ship nobody expected answers it.",
  },
  20002: { kind: "film", title: "Harbour Lights", year: 2021, minutes: 48, art: "p-paper-lanterns.webp", director: "Jonah Pell", cast: ["Lena Ortiz"], description: "A night on the ferry, told by the people who work it." },
  20003: { kind: "film", title: "The Quiet Coast", year: 1994 },
  20004: { kind: "film", title: "Signal Fires", year: 2008, minutes: 97, art: "p-marrow-bay.webp", director: "Ines Varga" },
  67890: { kind: "show", title: "The Harbour", year: 2012, minutes: 45, art: "p-cartographer.webp", originalTitle: "The Harbour", creator: "Creator A", cast: ["Performer B"], seasonCount: 3, episodeCount: 24, description: "Life along a working northern port." },
  ...Object.fromEntries(Array.from({ length: 12 }, (_, at) => [String(21001 + at), { kind: "film", title: `Ferry Night ${at + 1}`, year: 1970 + at, minutes: 90 + at, director: "Jonah Pell", description: "A night on the ferry." }])),
  30001: { kind: "show", title: "Harbour Town", year: 2015, minutes: 45, art: "p-understudies.webp", creator: "Mara Quill", cast: ["Performer B", "Tomas Reyes"], seasonCount: 5, episodeCount: 41, description: "Three families share one quay." },
  30002: { kind: "show", title: "The Harbour", year: 1987, seasonCount: 1, episodeCount: 6 },
};

const filmId = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const showId = "0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11";
const automatic: Record<string, string> = { [filmId]: "12345", [showId]: "67890" };
const suggested: Record<string, string[]> = { [filmId]: ["12345", "20001", "20002", "20003"], [showId]: ["67890", "30001", "30002"] };

const long = Object.keys(records).filter((id) => id.startsWith("21"));

function offers(titleId: string, steering: string | undefined): string[] {
  const all = suggested[titleId] ?? [];
  if (steering === "none") return [];
  if (steering === "one") return all.slice(0, 2);
  return steering === "many" ? [...all, ...long] : all;
}

function posterPath(titleId: string, recordId: string): string | undefined {
  if (!records[recordId]?.art) return undefined;
  return `/api/stream/v1/pictures/${titleId}/poster/${createHash("sha256").update(`match ${recordId}`).digest("base64url")}`;
}

// The pictures a corrected title is shown with, by address: public, as every title's are.
export const matchPosters = new Map(Object.entries(suggested).flatMap(([titleId]) => Object.entries(records)
  .flatMap(([recordId, { art }]) => (art ? [[posterPath(titleId, recordId) ?? "", art] as const] : []))));

interface Held {
  recordId: string | null;
  byHand: boolean;
  version: string;
}

const matches = new Map<string, Held>();
const tokens = new Map<string, { session: string; art: string; expired: boolean }>();
const suggestionsGiven = new Map<string, number>();

const newVersion = () => randomBytes(32).toString("hex");

export interface MatchHost {
  signedIn: (request: IncomingMessage) => string | null;
  cookies: (request: IncomingMessage) => Map<string, string>;
  json: (response: ServerResponse, status: number, body: unknown) => void;
  refuse: (response: ServerResponse, reason: string) => void;
  forcedRefusal: (request: IncomingMessage, response: ServerResponse, cookie: string) => boolean;
  readBody: (request: IncomingMessage) => Promise<unknown>;
  picture: (response: ServerResponse, file: string) => void;
}

// How a title is shown to this browser since an operator there changed its match; the title as it was until then.
export function asMatched<Title extends { id: string; name: string; year: number | null }>(session: string, title: Title): Title & { poster?: string | null } {
  const held = matches.get(`${session} ${title.id}`);
  const record = held?.recordId ? records[held.recordId] : undefined;
  if (!held?.recordId || !record) return title;
  return { ...title, name: record.title, year: record.year ?? null, poster: posterPath(title.id, held.recordId) ?? null };
}

export function endMatches(session: string) {
  for (const key of matches.keys()) if (key.startsWith(`${session} `)) matches.delete(key);
  suggestionsGiven.delete(session);
}

const lengthOf = (record: RecordFacts) => (record.minutes === undefined ? null : record.minutes * 60_000);

export function matchRoutes(host: MatchHost) {
  function start(request: IncomingMessage, titleId: string): string | null {
    const state = host.cookies(request).get("fake-match");
    if (state === "none") return null;
    const fromFile = host.cookies(request).get("fake-match-file-id");
    return fromFile && records[fromFile] ? fromFile : automatic[titleId] ?? null;
  }

  function heldFor(request: IncomingMessage, session: string, titleId: string): Held {
    const key = `${session} ${titleId}`;
    const held = matches.get(key) ?? { recordId: start(request, titleId), byHand: false, version: newVersion() };
    matches.set(key, held);
    return held;
  }

  function currentMatch(request: IncomingMessage, titleId: string, held: Held) {
    if (held.recordId === null) return null;
    const record = records[held.recordId] as RecordFacts;
    const { title, year, originalTitle, description, director, creator, cast } = record;
    const poster = posterPath(titleId, held.recordId);
    const older = !held.byHand && (host.cookies(request).get("fake-match") ?? "").startsWith("older");
    const named = older ? {} : { title, year, originalTitle, runtimeMs: lengthOf(record) ?? undefined };
    return { providerId: held.recordId, ...named, description, director, creator, cast, ...(poster ? { poster } : {}) };
  }

  function fileId(request: IncomingMessage, held: Held) {
    const named = host.cookies(request).get("fake-match-file-id");
    if (!named) return null;
    const record = records[named];
    if (!record) return { tmdbId: "99999", clashes: held.byHand };
    return { tmdbId: named, providerId: named, title: record.title, year: record.year, clashes: held.byHand && named !== held.recordId };
  }

  function match(request: IncomingMessage, session: string, titleId: string) {
    const held = heldFor(request, session, titleId);
    const film = titleId === filmId;
    const named = host.cookies(request).get("fake-match-file-id");
    const tag = named ? `{tmdb-${records[named] ? named : "99999"}}` : "";
    const listed = asMatched(session, { id: titleId, name: film ? "The Quiet Coast" : "The Harbour", year: film ? 1961 : 2012 });
    return {
      titleId, kind: film ? "film" : "show", name: listed.name, year: listed.year,
      fileName: film ? `The.Quiet.Coast.1961${tag && `.${tag}`}.mkv` : null,
      folderName: film ? "The Quiet Coast (1961)" : `The Harbour (2012)${tag && ` ${tag}`}`,
      fileCount: film ? Number(host.cookies(request).get("fake-match-files") ?? 1) : null,
      runtimeMs: film ? 114 * 60_000 : null,
      providerName: "TMDB", chosenByHand: held.byHand, matchVersion: held.version,
      fileId: fileId(request, held), currentMatch: currentMatch(request, titleId, held),
    };
  }

  function suggestion(request: IncomingMessage, session: string, id: string) {
    const { art, title, year, originalTitle, director, creator, cast, description, seasonCount, episodeCount } = records[id] as RecordFacts;
    const steer = host.cookies(request).get("fake-match-tokens");
    const token = randomBytes(24).toString("base64url");
    if (art) tokens.set(token, { session, art, expired: steer === "expired" || (steer === "first-expired" && suggestionsGiven.get(session) === 1) });
    const poster = art ? { poster: `/api/v1/titles/match/posters/${token}` } : {};
    const facts = { originalTitle, director, creator, cast, description, seasonCount, episodeCount };
    return { id, title, year: year ?? null, runtimeMs: lengthOf(records[id] as RecordFacts), ...facts, ...poster };
  }

  function found(titleId: string, query: string): string[] {
    const kind = titleId === filmId ? "film" : "show";
    const [, words = "", year] = /^(.*?)\s*\(?((?:19|20)\d\d)?\)?$/.exec(query.toLowerCase()) ?? [];
    return Object.entries(records)
      .filter(([, record]) => record.kind === kind && ` ${record.title.toLowerCase()}`.includes(` ${words}`) && (!year || record.year === Number(year)))
      .map(([id]) => id);
  }

  function suggestions(request: IncomingMessage, response: ServerResponse, session: string, titleId: string, query: string | null) {
    if (host.forcedRefusal(request, response, query === null ? "fake-match-suggest" : "fake-match-search")) return;
    if (query !== null && (!query.trim() || [...query.trim()].length > 100 || /\p{Cc}/u.test(query))) return host.refuse(response, "invalid-request");
    suggestionsGiven.set(session, (suggestionsGiven.get(session) ?? 0) + 1);
    const unlisted = host.cookies(request).get("fake-match") === "older-unlisted" ? automatic[titleId] : undefined;
    const offered = offers(titleId, host.cookies(request).get("fake-match-suggestions")).filter((id) => id !== unlisted);
    const ids = query === null ? offered : found(titleId, query.trim());
    host.json(response, 200, {
      titleId, kind: titleId === filmId ? "film" : "show", providerName: "TMDB", query: query ?? "The Quiet Coast", year: null,
      suggestions: ids.map((id) => suggestion(request, session, id)),
    });
  }

  async function apply(request: IncomingMessage, response: ServerResponse, session: string, titleId: string) {
    const body = await host.readBody(request) as { providerId?: unknown; matchVersion?: unknown } | null;
    if (typeof body?.providerId !== "string" || typeof body.matchVersion !== "string") return host.refuse(response, "invalid-request");
    if (host.forcedRefusal(request, response, "fake-match-apply")) return;
    if (body.matchVersion !== heldFor(request, session, titleId).version) return host.refuse(response, "match-changed");
    if (!records[body.providerId]) return host.refuse(response, "match-not-found");
    matches.set(`${session} ${titleId}`, { recordId: body.providerId, byHand: true, version: newVersion() });
    host.json(response, 200, match(request, session, titleId));
  }

  function reset(request: IncomingMessage, response: ServerResponse, session: string, titleId: string, version: string | null) {
    if (host.forcedRefusal(request, response, "fake-match-reset")) return;
    if (version !== heldFor(request, session, titleId).version) return host.refuse(response, "match-changed");
    matches.set(`${session} ${titleId}`, { recordId: start(request, titleId), byHand: false, version: newVersion() });
    host.json(response, 200, match(request, session, titleId));
  }

  function picture(request: IncomingMessage, response: ServerResponse, session: string, name: string) {
    if (host.forcedRefusal(request, response, "fake-match-picture")) return;
    const token = tokens.get(name);
    if (!token || token.session !== session || token.expired) return host.refuse(response, "picture-not-found");
    host.picture(response, token.art);
  }

  return async (request: IncomingMessage, response: ServerResponse, address: URL): Promise<boolean> => {
    // For tests: another operator changes the title's match meanwhile.
    if (address.pathname === "/fake/match") {
      const { session, title, record } = Object.fromEntries(address.searchParams);
      matches.set(`${session} ${title}`, { recordId: record ?? null, byHand: true, version: newVersion() });
      host.json(response, 200, {});
      return true;
    }
    const token = /^\/api\/v1\/titles\/match\/posters\/([^/]+)$/.exec(address.pathname)?.[1];
    const [, titleId, more] = /^\/api\/v1\/titles\/([^/]+)\/match(\/suggestions)?$/.exec(address.pathname) ?? [];
    if (token === undefined && titleId === undefined) return false;
    const session = host.signedIn(request);
    const refusal = session === null ? "not-signed-in" : "operator-required";
    if (session === null || host.cookies(request).get("fake-operator") !== "yes") host.refuse(response, refusal);
    else if (token !== undefined) picture(request, response, session, token);
    else if (titleId === undefined || !automatic[titleId]) host.refuse(response, "title-not-found");
    else if (more) suggestions(request, response, session, titleId, address.searchParams.get("q"));
    else if (request.method === "PUT") await apply(request, response, session, titleId);
    else if (request.method === "DELETE") reset(request, response, session, titleId, address.searchParams.get("matchVersion"));
    else if (!host.forcedRefusal(request, response, "fake-match-get")) host.json(response, 200, match(request, session, titleId));
    return true;
  };
}
