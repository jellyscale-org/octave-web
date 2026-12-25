import { decodeRefusal } from "../contract/answers.ts";
import type { BitmapCueManifest } from "../contract/models.ts";
import { readManifest } from "./bitmapManifest.ts";
import { isInScope, type MediaScope } from "./linkGuard.ts";
import { fetchMedia } from "./mediaFetch.ts";

// Asking the server for a picture subtitle's list of cues and its pictures. The server answers at once while it is
// still reading, so the wait is this player's: it asks again when the server says to, until its signal ends the wait.

const ownPauseMs = 2_000;
// A timer asked to wait longer than this fires at once.
const longestPauseMs = 2 ** 31 - 1;
const largestListBytes = 8 * 1024 * 1024;
const largestPackBytes = 16 * 1024 * 1024;

// Why no pictures will come: the server can't deliver this track, or anything else.
export class PicturesFailed extends Error {
  readonly why: "unavailable" | "failed";
  constructor(why: "unavailable" | "failed") {
    super(why);
    this.why = why;
  }
}

function mayAnswerLater(status: number): boolean {
  return status === 429 || status >= 500;
}

function pauseBefore(response: Response | undefined): number {
  const seconds = Number(response?.headers.get("Retry-After"));
  return seconds > 0 ? Math.min(seconds * 1000, longestPauseMs) : ownPauseMs;
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
}

async function refused(response: Response): Promise<PicturesFailed> {
  const reason = await response.json().then((body) => decodeRefusal(body).reason, () => undefined);
  return new PicturesFailed(reason === "track-unavailable" ? "unavailable" : "failed");
}

// shortcut: a body with no stated length is read whole before its size is checked; stream it if a server ever sends one.
async function bodyUpTo(response: Response, limit: number): Promise<ArrayBuffer> {
  if (Number(response.headers.get("Content-Length")) > limit) {
    void response.body?.cancel().catch(() => undefined);
    throw new PicturesFailed("failed");
  }
  const body = await response.arrayBuffer();
  if (body.byteLength > limit) throw new PicturesFailed("failed");
  return body;
}

async function ask(scope: MediaScope, address: string, limit: number, signal: AbortSignal): Promise<ArrayBuffer> {
  if (!isInScope(scope, address)) throw new PicturesFailed("failed");
  for (;;) {
    signal.throwIfAborted();
    const response = await fetchMedia(scope, address, signal).catch(() => undefined);
    if (response?.ok) return bodyUpTo(response, limit);
    if (response && !mayAnswerLater(response.status)) throw await refused(response);
    void response?.body?.cancel().catch(() => undefined);
    await pause(pauseBefore(response), signal);
  }
}

export async function fetchManifest(scope: MediaScope, link: string, signal: AbortSignal): Promise<BitmapCueManifest> {
  const body = await ask(scope, link, largestListBytes, signal);
  try {
    return readManifest(JSON.parse(new TextDecoder().decode(body)));
  } catch {
    throw new PicturesFailed("failed");
  }
}

// A window's pictures lie beside the list of cues.
export async function fetchPack(scope: MediaScope, listLink: string, window: number, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const address = new URL(`windows/${window}.pack`, new URL(listLink, scope.link)).href;
  return new Uint8Array(await ask(scope, address, largestPackBytes, signal));
}
