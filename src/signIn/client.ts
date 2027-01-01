import { decodeRefusal } from "../contract/answers.ts";
import type { Refusal } from "../contract/models.ts";
import { noteAccepted, readKey } from "./pageKey.ts";

// The one client: every request to the server goes through here. Only to this page's own origin, never
// redirected, with the browser's own cookie and the page key. Errors carry no address, key or body.

export type Answer =
  // endsSoon and revision: the Jellyscale-Ends-Soon and Jellyscale-Delivery-Revision headers, which only a 204 carries.
  | { kind: "ok"; status: number; body: unknown; endsSoon?: string; revision?: string }
  | { kind: "refused"; status: number; refusal: Refusal }
  | { kind: "foreign"; status: number }
  | { kind: "no-answer" };

const operations = {
  identity: { method: "GET", path: "/api" },
  me: { method: "GET", path: "/api/v1/me" },
  finishWebSignIn: { method: "POST", path: "/api/v1/sign-in/web" },
  signOut: { method: "POST", path: "/api/v1/sign-out" },
  listFilms: { method: "GET", path: "/api/v1/films" },
  listShows: { method: "GET", path: "/api/v1/shows" },
  listFilmFilters: { method: "GET", path: "/api/v1/films/filters" },
  listShowFilters: { method: "GET", path: "/api/v1/shows/filters" },
  listFilmLetters: { method: "GET", path: "/api/v1/films/letters" },
  listShowLetters: { method: "GET", path: "/api/v1/shows/letters" },
  listContinueWatching: { method: "GET", path: "/api/v1/continue-watching" },
  removeFromContinueWatching: { method: "DELETE", path: "/api/v1/continue-watching/{titleId}" },
  searchTitles: { method: "GET", path: "/api/v1/search" },
  getTitle: { method: "GET", path: "/api/v1/titles/{titleId}" },
  setTitleWatched: { method: "PUT", path: "/api/v1/titles/{titleId}/watched" },
  getTitlePlayability: { method: "POST", path: "/api/v1/titles/{titleId}/playability" },
  listDevices: { method: "GET", path: "/api/v1/devices" },
  signOutDevice: { method: "DELETE", path: "/api/v1/devices/{deviceId}" },
  startPlayback: { method: "POST", path: "/api/v1/playbacks" },
  reportPlayback: { method: "POST", path: "/api/v1/playbacks/{playbackId}/reports" },
  endPlayback: { method: "DELETE", path: "/api/v1/playbacks/{playbackId}" },
  getPlaybackDelivery: { method: "GET", path: "/api/v1/playbacks/{playbackId}/delivery" },
  findTvApproval: { method: "GET", path: "/api/v1/tv-approvals/{code}" },
  approveTvSignIn: { method: "POST", path: "/api/v1/tv-approvals/{code}" },
  listProfiles: { method: "GET", path: "/api/v1/profiles" },
  createProfile: { method: "POST", path: "/api/v1/profiles" },
  selectProfile: { method: "PUT", path: "/api/v1/profiles/selected" },
  renameProfile: { method: "PUT", path: "/api/v1/profiles/{profileId}/name" },
  getUnconvertedPictures: { method: "POST", path: "/api/v1/unconverted-pictures" },
  getTrackPicks: { method: "GET", path: "/api/v1/titles/{titleId}/track-picks" },
  getTitleMatch: { method: "GET", path: "/api/v1/titles/{titleId}/match" },
  applyTitleMatch: { method: "PUT", path: "/api/v1/titles/{titleId}/match" },
  resetTitleMatch: { method: "DELETE", path: "/api/v1/titles/{titleId}/match" },
  getTitleMatchSuggestions: { method: "GET", path: "/api/v1/titles/{titleId}/match/suggestions" },
  setTrackPicks: { method: "PUT", path: "/api/v1/titles/{titleId}/track-picks" },
  getLanguagePreferences: { method: "GET", path: "/api/v1/preferences/languages" },
  setLanguagePreferences: { method: "PUT", path: "/api/v1/preferences/languages" },
} as const;

export type Operation = keyof typeof operations;

const pageKeyHeader = "Jellyscale-Page-Key";
const endsSoonHeader = "Jellyscale-Ends-Soon";
const revisionHeader = "Jellyscale-Delivery-Revision";
const noContent = 204;
// The contract asks apps to wait at least 15 seconds for an answer. A report waits this long too, so the player's
// cadence keeps its next report inside the 45 s gate only while this stays under it.
export const answerWait = 30_000;

export interface CallOptions {
  body?: object;
  // A key not yet kept, for the one request that needs it before it is.
  key?: string;
  // The key this request is bound to: never retried with a newer key another tab kept.
  boundKey?: string;
  // The query the operation's contract names, each value written exactly as it names it.
  query?: Record<string, string>;
  // The id of the title asked for, as it is: it is escaped here.
  titleId?: string;
  // The id of the playback reported or ended, as it is: it is escaped here.
  playbackId?: string;
  // The id of the device signed out, as it is: it is escaped here.
  deviceId?: string;
  // A TV's code, as it is: it is escaped here.
  code?: string;
  // The id of the profile renamed, as it is: it is escaped here.
  profileId?: string;
  // Lets the request finish after the page is left.
  keepalive?: boolean;
  // Gives up on the request when the caller no longer wants its answer.
  signal?: AbortSignal;
  // The caller acts on the sign-in having ended itself, only when the answer still counts.
  ownEnd?: boolean;
}

const endedListeners = new Set<(key: string) => void>();

// Told when the server no longer accepts the key this browser still holds.
export function onSignInEnded(listener: (key: string) => void): () => void {
  endedListeners.add(listener);
  return () => endedListeners.delete(listener);
}

function ownAddress(path: string): URL | null {
  const address = new URL(path, window.location.origin);
  return address.origin === window.location.origin ? address : null;
}

// An id goes into a path as one escaped segment. A URL reads "." and ".." as "this folder" and "the folder
// above", however they are escaped, so they are never asked for.
function pathSegment(id: string | undefined): string | null {
  if (id === undefined || id === "" || id === "." || id === "..") return null;
  try {
    return encodeURIComponent(id);
  } catch {
    // Half of a surrogate pair has no escaped form.
    return null;
  }
}

function fill(path: string, name: string, id: string | undefined): string | null {
  if (!path.includes(`{${name}}`)) return path;
  const segment = pathSegment(id);
  return segment === null ? null : path.replace(`{${name}}`, segment);
}

function operationPath(path: string, options: CallOptions): string | null {
  const withTitle = fill(path, "titleId", options.titleId);
  const withPlayback = withTitle === null ? null : fill(withTitle, "playbackId", options.playbackId);
  const withCode = withPlayback === null ? null : fill(withPlayback, "code", options.code);
  const withDevice = withCode === null ? null : fill(withCode, "deviceId", options.deviceId);
  return withDevice === null ? null : fill(withDevice, "profileId", options.profileId);
}

async function readBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function refusalOf(body: unknown): Refusal | null {
  try {
    return decodeRefusal(body);
  } catch {
    return null;
  }
}

// How an answer that went well is asked for and read; a refusal is always JSON.
interface Reader {
  accept: string;
  body: (response: Response) => Promise<unknown>;
}

const jsonReader: Reader = { accept: "application/json", body: readBody };

async function send(operation: Operation, options: CallOptions, key: string | null): Promise<Answer> {
  const { method, path } = operations[operation];
  const filled = operationPath(path, options);
  const address = filled === null ? null : ownAddress(filled);
  if (!address) return { kind: "no-answer" };
  for (const [name, value] of Object.entries(options.query ?? {})) address.searchParams.set(name, value);
  return sendTo(address, method, options, key, jsonReader);
}

async function sendTo(address: URL, method: string, options: CallOptions, key: string | null, reader: Reader): Promise<Answer> {
  const headers = new Headers({ Accept: reader.accept });
  if (key) headers.set(pageKeyHeader, key);
  if (options.body) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(address, {
      method,
      headers,
      body: options.body ? JSON.stringify(options.body) : null,
      mode: "same-origin",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      // The server checks where a request came from; this sends only the origin, and only here.
      referrerPolicy: "strict-origin",
      signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(answerWait)]) : AbortSignal.timeout(answerWait),
      keepalive: options.keepalive ?? false,
    });
  } catch {
    return { kind: "no-answer" };
  }
  const answer = await answerOf(response, reader);
  if (answer.kind === "ok" && key) noteAccepted(key);
  return answer;
}

async function answerOf(response: Response, reader: Reader = jsonReader): Promise<Answer> {
  // A redirect or an opaque answer is never followed or read.
  if (response.status === 0 || response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    return { kind: "no-answer" };
  }
  if (response.ok) {
    const body = await reader.body(response);
    const endsSoon = response.status === noContent ? response.headers.get(endsSoonHeader) : null;
    const revision = response.status === noContent ? response.headers.get(revisionHeader) : null;
    return { kind: "ok", status: response.status, body, ...(endsSoon === null ? {} : { endsSoon }), ...(revision === null ? {} : { revision }) };
  }
  const refusal = refusalOf(await readBody(response));
  if (!refusal) return { kind: "foreign", status: response.status };
  return { kind: "refused", status: response.status, refusal };
}

// A poster's link is a path on this origin, used as given; one that leads anywhere else is no poster.
export function posterAddress(path: string): string | undefined {
  try {
    return ownAddress(path)?.href;
  } catch {
    return undefined;
  }
}

// Why a poster didn't load. Posters need no sign-in, so nothing of the account goes with the question.
export async function askPoster(address: string): Promise<Answer> {
  const own = posterAddress(address);
  if (own === undefined) return { kind: "no-answer" };
  try {
    const response = await fetch(own, {
      mode: "same-origin",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(answerWait),
    });
    return await answerOf(response);
  } catch {
    return { kind: "no-answer" };
  }
}

// A poster's bytes, for working out its color where no drawn copy already has: asked for with nothing of the
// account, never redirected, and undefined where the picture could not be had or `signal` gave up on it.
export async function fetchPosterBlob(address: string, signal = AbortSignal.timeout(answerWait)): Promise<Blob | undefined> {
  const own = posterAddress(address);
  if (own === undefined) return undefined;
  try {
    const response = await fetch(own, {
      mode: "same-origin",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal,
    });
    return response.ok ? await response.blob() : undefined;
  } catch {
    return undefined;
  }
}

function notSignedIn(answer: Answer): boolean {
  return answer.kind === "refused" && answer.refusal.reason === "not-signed-in";
}

export async function callServer(operation: Operation, options: CallOptions = {}): Promise<Answer> {
  return askSignedIn(options, (key) => send(operation, options, key));
}

const matchPosters = "/api/v1/titles/match/posters/";
const pictureTypes = ["image/jpeg", "image/png", "image/webp"];

const pictureReader: Reader = {
  accept: pictureTypes.join(", "),
  async body(response) {
    const [type = ""] = (response.headers.get("Content-Type") ?? "").split(";");
    if (!pictureTypes.includes(type.trim().toLowerCase())) return undefined;
    try {
      return await response.blob();
    } catch {
      return undefined;
    }
  },
};

// The picture of a suggested match, which only a signed-in operator may see: its body is a Blob, or undefined where
// what came is no picture. The link comes in an answer, so it is followed only where the contract puts these pictures.
export async function askMatchPoster(path: string, signal: AbortSignal): Promise<Answer> {
  const own = posterAddress(path);
  const address = own === undefined ? null : new URL(own);
  if (!address?.pathname.startsWith(matchPosters)) return { kind: "no-answer" };
  return askSignedIn({}, (key) => sendTo(address, "GET", { signal }, key, pictureReader));
}

// Asks with the key this browser holds, and acts on the server no longer accepting it.
async function askSignedIn(options: CallOptions, ask: (key: string | null) => Promise<Answer>): Promise<Answer> {
  const sent = options.boundKey ?? options.key ?? readKey();
  const answer = await ask(sent);
  if (!notSignedIn(answer) || sent === null || options.key) return answer;
  const current = readKey();
  if (options.boundKey !== undefined) {
    if (current === sent && !options.ownEnd) endedListeners.forEach((listener) => listener(sent));
    return answer;
  }
  // Another tab signed in meanwhile: its key is this browser's now.
  if (current !== null && current !== sent) return ask(current);
  if (current === sent && !options.ownEnd) endedListeners.forEach((listener) => listener(sent));
  return answer;
}

// What a trip to the sign-in page is for, besides signing in: `approve`, a TV's code to prove who the person is
// for instead of signing in; `proveFor`, a TV's code to prove it for while signing in.
export type TripFor = { approve: string } | { proveFor: string } | null;

// Signing in starts as a navigation of this tab, never a request or a frame. Only what the contract names goes in it.
export function leaveForSignIn(challenge: string, state: string, returnTo: string, tripFor: TripFor = null): boolean {
  const address = ownAddress("/api/v1/sign-in/web");
  if (!address) return false;
  const query = new URLSearchParams({ challenge, state, return: returnTo });
  if (tripFor && "approve" in tripFor) query.set("approve", tripFor.approve);
  if (tripFor && "proveFor" in tripFor) query.set("proveFor", tripFor.proveFor);
  address.search = query.toString();
  window.location.assign(address.href);
  return true;
}
