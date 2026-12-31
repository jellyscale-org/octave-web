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

interface Episode {
  id: string;
}

interface Season {
  specials: boolean;
  episodes: Episode[];
}

export function watching({ titleDetails, signedIn, profileOf, refuse, forcedRefusal, readBody }: WatchingHost) {
  // Each as a profile and an id.
  const watched = new Set<string>();
  const removed = new Set<string>();

  // A regular episode stands for its whole show; a film, a show or a special for itself.
  function entryId(id: string): string {
    const details = titleDetails.get(id);
    return details?.kind === "episode" && !details.seasonSpecials ? String(details.showId) : id;
  }

  // The first later regular episode the profile hasn't watched.
  function episodeAfter(profile: string, episodeId: string): string | undefined {
    const details = titleDetails.get(episodeId);
    if (details?.seasonSpecials) return undefined;
    const seasons = (titleDetails.get(String(details?.showId))?.seasons ?? []) as Season[];
    const regular = seasons.filter((season) => !season.specials).flatMap((season) => season.episodes.map(({ id }) => id));
    return regular.slice(regular.indexOf(episodeId) + 1).find((id) => !watched.has(`${profile} ${id}`));
  }

  function moved<Listed extends Entry>(profile: string, entry: Listed): Listed[] {
    const id = String(entry.episodeId ?? entry.filmId);
    if (removed.has(`${profile} ${entryId(id)}`)) return [];
    if (!watched.has(`${profile} ${id}`)) return [entry];
    const next = entry.episodeId === undefined ? undefined : episodeAfter(profile, id);
    return next === undefined ? [] : [{ ...entry, episodeId: next, positionMs: 0, lengthMs: 2_400_000 }];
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
    if (marks) {
      const body = await readBody(request) as { watched?: unknown } | null;
      if (body?.watched !== true || !titleDetails.has(id)) {
        refuse(response, titleDetails.has(id) ? "invalid-request" : "title-not-found");
        return true;
      }
    }
    const profile = profileOf(request, session);
    if (marks) watched.add(`${profile} ${id}`);
    else removed.add(`${profile} ${entryId(id)}`);
    response.writeHead(204, { "Cache-Control": "no-store" });
    response.end();
    return true;
  }

  const isWatched = (profile: string, id: string) => watched.has(`${profile} ${id}`);

  return { isWatched, moved, routes };
}
