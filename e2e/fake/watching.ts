import type { IncomingMessage, ServerResponse } from "node:http";

// What each profile marked as watched or took out of Continue watching, and the list that leaves.

type Details = Record<string, unknown>;

interface Entry {
  filmId?: string;
  episodeId?: string;
  positionMs: number;
  lengthMs: number | null;
}

interface WatchingHost {
  titleDetails: ReadonlyMap<string, Details>;
  signedIn: (request: IncomingMessage) => string | null;
  profileOf: (request: IncomingMessage, session: string) => string;
  refuse: (response: ServerResponse, reason: string) => void;
  forcedRefusal: (request: IncomingMessage, response: ServerResponse, cookie: string) => boolean;
  readBody: (request: IncomingMessage) => Promise<unknown>;
}

interface Episode extends Details {
  id: string;
}

interface Season extends Details {
  specials: boolean;
  episodes: Episode[];
}

function regularEpisodes(seasons: unknown): Episode[] {
  return ((seasons ?? []) as Season[]).filter((season) => !season.specials).flatMap((season) => season.episodes);
}

export function watching({ titleDetails, signedIn, profileOf, refuse, forcedRefusal, readBody }: WatchingHost) {
  // Each as a profile and an id.
  const watched = new Set<string>();
  const removed = new Set<string>();
  // Marked either way, which forgets the place.
  const forgotten = new Set<string>();

  // A regular episode stands for its whole show; a film, a show or a special for itself.
  function entryId(id: string): string {
    const details = titleDetails.get(id);
    return details?.kind === "episode" && !details.seasonSpecials ? String(details.showId) : id;
  }

  // The first later regular episode the profile hasn't watched.
  function episodeAfter(profile: string, episodeId: string): string | undefined {
    const details = titleDetails.get(episodeId);
    if (details?.seasonSpecials) return undefined;
    const regular = regularEpisodes(titleDetails.get(String(details?.showId))?.seasons).map(({ id }) => id);
    return regular.slice(regular.indexOf(episodeId) + 1).find((id) => !watched.has(`${profile} ${id}`));
  }

  function moved<Listed extends Entry>(profile: string, entry: Listed): Listed[] {
    const id = String(entry.episodeId ?? entry.filmId);
    if (removed.has(`${profile} ${entryId(id)}`)) return [];
    if (!watched.has(`${profile} ${id}`)) return forgotten.has(`${profile} ${id}`) ? [] : [entry];
    const next = entry.episodeId === undefined ? undefined : episodeAfter(profile, id);
    return next === undefined ? [] : [{ ...entry, episodeId: next, positionMs: 0, lengthMs: 2_400_000 }];
  }

  // A season or a show covers its regular episodes in one request, so the specials season covers none.
  function covered(id: string): string[] {
    const details = titleDetails.get(id);
    if (details?.kind === "season") return details.specials ? [] : (details.episodes as Episode[]).map((episode) => episode.id);
    if (details?.kind === "show") return regularEpisodes(details.seasons).map((episode) => episode.id);
    return [id];
  }

  // The regular episode stopped part-way, else the next after the last watched one, else none.
  function carryOn(profile: string, show: Details, continued: readonly Entry[]) {
    const episodes = regularEpisodes(show.seasons);
    const stopped = continued.find((entry) => episodes.some((episode) => episode.id === entry.episodeId));
    const last = episodes.findLastIndex((episode) => isWatched(profile, episode.id));
    const next = last < 0 ? undefined : episodes.slice(last + 1).find((episode) => !isWatched(profile, episode.id));
    const episode = episodes.find((item) => item.id === stopped?.episodeId) ?? next;
    if (!episode) return null;
    // By contract the episode to continue carries none of the season list's still, description or running time.
    const listedOnly = new Set(["still", "description", "lengthMs"]);
    const carried = Object.fromEntries(Object.entries(episode).filter(([name]) => !listedOnly.has(name)));
    return { episode: { ...carried, watched: false }, positionMs: stopped?.positionMs ?? 0, lengthMs: stopped?.lengthMs ?? 2_400_000 };
  }

  // A title's details as the profile sees them.
  function seen(profile: string, details: Details, continued: readonly Entry[]): Details {
    const mark = (item: Details) => ({ ...item, watched: isWatched(profile, String(item.id)) });
    const season = (item: Season) => ({ ...item, episodes: item.episodes.map(mark) });
    if (details.kind === "season") return season(details as Season);
    if (details.kind !== "show") return mark(details);
    return { ...details, seasons: (details.seasons as Season[]).map(season), continueEpisode: carryOn(profile, details, continued) };
  }

  async function routes(request: IncomingMessage, response: ServerResponse, address: URL): Promise<boolean> {
    const mark = /^\/api\/v1\/titles\/([^/]+)\/watched$/.exec(address.pathname)?.[1];
    const remove = /^\/api\/v1\/continue-watching\/([^/]+)$/.exec(address.pathname)?.[1];
    const marks = request.method === "PUT" && mark !== undefined;
    if (!marks && !(request.method === "DELETE" && remove !== undefined)) return false;
    const session = signedIn(request);
    if (!session) {
      refuse(response, "not-signed-in");
      return true;
    }
    // The cookie `fake-refuse-watching` refuses both with that reason, or as a gateway with no server behind it would.
    if (forcedRefusal(request, response, "fake-refuse-watching")) return true;
    const id = decodeURIComponent(mark ?? remove ?? "");
    const body = marks ? await readBody(request) as { watched?: unknown } | null : null;
    if (marks && (typeof body?.watched !== "boolean" || !titleDetails.has(id))) {
      refuse(response, titleDetails.has(id) ? "invalid-request" : "title-not-found");
      return true;
    }
    const profile = profileOf(request, session);
    if (!marks) removed.add(`${profile} ${entryId(id)}`);
    for (const each of marks ? covered(id) : []) {
      const key = `${profile} ${each}`;
      if (body?.watched) watched.add(key);
      else watched.delete(key);
      forgotten.add(key);
    }
    response.writeHead(204, { "Cache-Control": "no-store" });
    response.end();
    return true;
  }

  function isWatched(profile: string, id: string): boolean {
    return watched.has(`${profile} ${id}`);
  }

  // A film watched, or a show whose every regular episode is; a show with none is never watched.
  function isWatchedWhole(profile: string, id: string): boolean {
    const whole = covered(id);
    return whole.length > 0 && whole.every((each) => isWatched(profile, each));
  }

  return { isWatched, isWatchedWhole, moved, routes, seen };
}
