import { askPoster, posterAddress } from "../signIn/client.ts";
import type { WidePicture } from "../contract/models.ts";
import { getTitle } from "./catalog.ts";
import type { TitleArt } from "./display.ts";

// What to do after a server's poster didn't load: try it again later, use the title's new link, or show none.
export type PosterOutcome =
  | { kind: "retry" }
  | { kind: "moved"; address: string }
  | { kind: "none" };

// A null poster, or a link off this origin, is no poster.
export function posterArt(poster: string | null): TitleArt | undefined {
  const address = poster === null ? undefined : posterAddress(poster);
  return address === undefined ? undefined : { poster: address };
}

// A file no wider than it is tall is a poster, not a background: sending one as wide would crop it over the words.
function backdrop(picture: WidePicture): string | undefined {
  return picture.width <= picture.height ? undefined : posterAddress(picture.link);
}

// A card and the player print the title beside or over their picture, so a file that already carries it is not used.
export function wideArt(picture: WidePicture | null | undefined): string | undefined {
  return picture && !picture.lettering ? backdrop(picture) : undefined;
}

// A wide picture that already shows the title in its art, for a stage, which prints no title over it where it is whole.
export function letteredArt(picture: WidePicture | null | undefined): TitleArt["lettered"] {
  const address = picture?.lettering ? backdrop(picture) : undefined;
  return picture && address !== undefined ? { address, width: picture.width, height: picture.height } : undefined;
}

// How long to wait before trying a picture again: twice as long each time, up to half a minute, each wait spread
// at random over its upper half so that a grid of cards turned away together doesn't come back together.
export function retryWait(attempt: number, random: () => number = Math.random): number {
  const longest = Math.min(1_000 * 2 ** attempt, 30_000);
  return Math.round(longest / 2 + (random() * longest) / 2);
}

// What takes a stale link's place: the title's poster, or for a wide card its wide picture alone.
export type Replacement = "poster" | "wide";

const learnedKey = (address: string, replacement: Replacement) => `${replacement} ${address}`;

// What was learned about links that didn't load, so a card drawn again starts from it: a stale link's
// replacement, or null for a link with no picture behind it.
const learned = new Map<string, string | null>();

// The link to show for one the server gave, after any replacements learned since.
export function currentPoster(address: string | undefined, replacement: Replacement = "poster"): string | undefined {
  let current = address;
  // Bounded, in case the server's links ever lead round in a circle.
  for (let step = 0; step < 8 && current !== undefined; step += 1) {
    const next = learned.get(learnedKey(current, replacement));
    if (next === undefined) return current;
    current = next ?? undefined;
  }
  return current;
}

// At most a few cards ask the server why at once; the rest wait their turn.
const askingAtOnce = 4;
let asking = 0;
const waiting: Array<() => void> = [];

async function inTurn<T>(task: () => Promise<T>): Promise<T> {
  if (asking < askingAtOnce) asking += 1;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await task();
  } finally {
    // The turn passes straight to the next in line, so no newcomer slips in ahead of it.
    const next = waiting.shift();
    if (next) next();
    else asking -= 1;
  }
}

// An old link answers picture-not-found: the title's details give the current one.
async function reloadedPicture(titleId: string, stale: string, replacement: Replacement): Promise<PosterOutcome> {
  const title = await getTitle(titleId);
  if (title.kind === "refused" && title.action === "retry") return { kind: "retry" };
  if (title.kind !== "ok") return { kind: "none" };
  if (title.value.kind !== "film" && title.value.kind !== "show") return { kind: "none" };
  const fresh = replacement === "wide" ? wideArt(title.value.widePicture) : posterArt(title.value.poster)?.poster;
  if (fresh === undefined || fresh === stale) return { kind: "none" };
  return { kind: "moved", address: fresh };
}

async function askWhy(titleId: string, address: string, replacement: Replacement): Promise<PosterOutcome> {
  const answer = await askPoster(address);
  // The server answers now, or the connection dropped: the picture may load next time.
  if (answer.kind === "ok" || answer.kind === "no-answer") return { kind: "retry" };
  if (answer.kind === "foreign") return { kind: "none" };
  if (answer.refusal.reason === "picture-not-found") return reloadedPicture(titleId, address, replacement);
  // too-busy, unavailable and failed are retried, never taken as no poster.
  if (answer.refusal.action === "retry") return { kind: "retry" };
  return { kind: "none" };
}

// Cards showing the same link share one question.
const asked = new Map<string, Promise<PosterOutcome>>();

export function posterOutcome(titleId: string, address: string, replacement: Replacement = "poster"): Promise<PosterOutcome> {
  const key = learnedKey(address, replacement);
  const pending = asked.get(key);
  if (pending) return pending;
  const question = inTurn(() => askWhy(titleId, address, replacement)).then((outcome) => {
    asked.delete(key);
    if (outcome.kind === "moved") learned.set(key, outcome.address);
    if (outcome.kind === "none") learned.set(key, null);
    return outcome;
  });
  asked.set(key, question);
  return question;
}
