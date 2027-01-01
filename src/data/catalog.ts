import {
  type EpisodeDetails,
  type FilmDetails,
  type ShowDetails,
  decodeEpisodeDetails,
  decodeFilmDetails,
  decodeFilmList,
  decodeLetterList,
  decodeLibraryFilters,
  decodeSearchResults,
  decodeSeasonDetails,
  decodeShowDetails,
  decodeShowList,
  nextAction,
} from "../contract/answers.ts";
import type {
  Action,
  Film,
  FilmList,
  LetterListLetter,
  SearchResults,
  SeasonDetails,
  Show,
  ShowList,
} from "../contract/models.ts";
import { callServer, type Answer } from "../signIn/client.ts";

// The films and shows the signed-in viewer may see, where their letters begin, and one title's details.

export type CatalogSort = "name" | "year" | "added";
export type CatalogOrder = "asc" | "desc";

export interface CatalogRequest {
  sort?: CatalogSort;
  order?: CatalogOrder;
  // The server's own cursor: the page starts at it, inclusive.
  from?: string;
  // How many entries a page holds at most.
  limit?: number;
  // Only titles of this genre, matched whatever its capitals.
  genre?: string;
  // Only titles the profile has watched, or has not.
  watched?: boolean;
}

export type ListFilters = Pick<CatalogRequest, "genre" | "watched">;

export type CatalogResult<T> =
  | { kind: "ok"; value: T }
  // playsWithout: the limits a Play could drop to play the film as it is, where Play names them.
  | { kind: "refused"; reason: string; action: Action; playsWithout?: readonly string[] }
  // The server answered as something else, or not at all.
  | { kind: "failed" };

// One title's details, shaped by the kind the server answered. The id is the answered one: a title joined
// into another answers under that one's id.
export type TitleDetails =
  | (FilmDetails & { kind: "film" })
  | (ShowDetails & { kind: "show" })
  | (SeasonDetails & { kind: "season" })
  | (EpisodeDetails & { kind: "episode" });

// The contract matches field names in any capitals, so the kind may be spelled in any capitals too.
function answeredKind(body: unknown): unknown {
  if (typeof body !== "object" || body === null) return undefined;
  const kinds = Object.entries(body).filter(([name]) => name.toLowerCase() === "kind");
  return kinds.length === 1 ? kinds[0]?.[1] : undefined;
}

function decodeTitleDetails(body: unknown): TitleDetails {
  const kind = answeredKind(body);
  switch (kind) {
    case "film":
      return { ...decodeFilmDetails(body), kind };
    case "show":
      return { ...decodeShowDetails(body), kind };
    case "season":
      return { ...decodeSeasonDetails(body), kind };
    case "episode":
      return { ...decodeEpisodeDetails(body), kind };
    default:
      throw new Error("the answer names no kind of title this app knows");
  }
}

// The contract asks for one of each name, exactly as it names it.
function listQuery(request: CatalogRequest): Record<string, string> {
  const query: Record<string, string> = {};
  if (request.sort !== undefined) query.sort = request.sort;
  if (request.order !== undefined) query.order = request.order;
  if (request.from !== undefined) query.from = request.from;
  if (request.genre !== undefined) query.genre = request.genre;
  if (request.watched !== undefined) query.watched = String(request.watched);
  // A page holds 1 to 200 entries; any other number is an invalid request, so the server's own default stands.
  if (request.limit !== undefined && Number.isInteger(request.limit) && request.limit >= 1 && request.limit <= 200) {
    query.limit = String(request.limit);
  }
  return query;
}

// An answer the contract does not describe is not a crash: it is a failure to show anything.
export function decoded<T>(answer: Answer, decode: (body: unknown) => T): CatalogResult<T> {
  if (answer.kind === "ok") {
    try {
      return { kind: "ok", value: decode(answer.body) };
    } catch {
      return { kind: "failed" };
    }
  }
  if (answer.kind === "refused") {
    const { reason, playsWithout } = answer.refusal;
    return { kind: "refused", reason, action: nextAction(answer.refusal), ...(playsWithout ? { playsWithout } : {}) };
  }
  return { kind: "failed" };
}

export async function filmPage(request: CatalogRequest = {}): Promise<CatalogResult<FilmList>> {
  return decoded(await callServer("listFilms", { query: listQuery(request) }), decodeFilmList);
}

export async function showPage(request: CatalogRequest = {}): Promise<CatalogResult<ShowList>> {
  return decoded(await callServer("listShows", { query: listQuery(request) }), decodeShowList);
}

// One page of what a search finds, best match first. The query is sent as given: the caller keeps it to what the
// contract accepts.
export async function searchPage(query: string, from: string | undefined, limit: number, signal: AbortSignal): Promise<CatalogResult<SearchResults>> {
  const asked: Record<string, string> = { q: query, limit: String(limit) };
  if (from !== undefined) asked.from = from;
  return decoded(await callServer("searchTitles", { query: asked, signal }), decodeSearchResults);
}

// Every film, page by page: the server's cursor goes back as from until the list ends.
export async function allFilms(request: CatalogRequest = {}): Promise<CatalogResult<readonly Film[]>> {
  const films: Film[] = [];
  const asked = new Set<string>();
  let from = request.from;
  for (;;) {
    if (from !== undefined) asked.add(from);
    const page = await filmPage({ ...request, from });
    if (page.kind !== "ok") return page;
    films.push(...page.value.films);
    const next = page.value.next;
    // A cursor already asked for would go round the same pages for ever.
    if (next === null || asked.has(next)) return { kind: "ok", value: films };
    from = next;
  }
}

export async function allShows(request: CatalogRequest = {}): Promise<CatalogResult<readonly Show[]>> {
  const shows: Show[] = [];
  const asked = new Set<string>();
  let from = request.from;
  for (;;) {
    if (from !== undefined) asked.add(from);
    const page = await showPage({ ...request, from });
    if (page.kind !== "ok") return page;
    shows.push(...page.value.shows);
    const next = page.value.next;
    if (next === null || asked.has(next)) return { kind: "ok", value: shows };
    from = next;
  }
}

async function genres(operation: "listFilmFilters" | "listShowFilters"): Promise<CatalogResult<readonly string[]>> {
  const filters = decoded(await callServer(operation), decodeLibraryFilters);
  if (filters.kind !== "ok") return filters;
  return { kind: "ok", value: filters.value.genres };
}

// The genres the viewer's films, or shows, carry.
export const filmGenres = () => genres("listFilmFilters");
export const showGenres = () => genres("listShowFilters");

// Where each first letter begins, for a jump into the list in name order. A list's filters go here too: a place belongs
// to one order and one set of filters.
export async function filmLetters(order: CatalogOrder = "asc", filters: ListFilters = {}): Promise<CatalogResult<readonly LetterListLetter[]>> {
  const letters = decoded(await callServer("listFilmLetters", { query: listQuery({ order, ...filters }) }), decodeLetterList);
  if (letters.kind !== "ok") return letters;
  return { kind: "ok", value: letters.value.letters };
}

export async function showLetters(order: CatalogOrder = "asc", filters: ListFilters = {}): Promise<CatalogResult<readonly LetterListLetter[]>> {
  const letters = decoded(await callServer("listShowLetters", { query: listQuery({ order, ...filters }) }), decodeLetterList);
  if (letters.kind !== "ok") return letters;
  return { kind: "ok", value: letters.value.letters };
}

export async function getTitle(titleId: string): Promise<CatalogResult<TitleDetails>> {
  return decoded(await callServer("getTitle", { titleId }), decodeTitleDetails);
}
