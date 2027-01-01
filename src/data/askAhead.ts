import type { TitleDetails } from "./catalog.ts";
import { answersEra, onKeptAnswersClear } from "./keptAnswers.ts";
import { currentPoster, posterArt, retryWait, wideArt } from "./posters.ts";
import { noteHeld, sizedAddress, widthFor } from "./pictureSize.ts";
import { listsFromServer } from "./serverLists.ts";
import { loadTitle, titleKnownOrAsked } from "./titles.ts";

// A title's details asked for before it is opened, into the kept answers, so its page draws them at once. One at a
// time, never one kept or already being asked for, and none for a while after the server is too busy or doesn't
// answer. Nothing here shows anything: a refusal or failure is only a reason to wait.

// Resting on a link for 65 ms leaves over 300 ms before the click on average (instant.page). 200 ms keeps most of
// that, and a pointer sweeping across cards rests on none of them that long.
export const askAheadPause = 200;

let asking = false;
// The latest title wanted while another was being asked for; the ones before it no longer are.
let next: string | undefined;
let busyAnswers = 0;
let restingUntil = 0;

// Nothing wanted for one person is asked for under the next.
onKeptAnswersClear(() => {
  next = undefined;
  busyAnswers = 0;
  restingUntil = 0;
});

export function askAhead(titleId: string): void {
  if (!listsFromServer || Date.now() < restingUntil || titleKnownOrAsked(titleId)) return;
  if (asking) {
    next = titleId;
    return;
  }
  asking = true;
  void ask(titleId).finally(() => {
    asking = false;
    const after = next;
    next = undefined;
    if (after !== undefined) askAhead(after);
  });
}

// The card was left before its turn came.
export function stopAskingAhead(titleId: string): void {
  if (next === titleId) next = undefined;
}

async function ask(titleId: string): Promise<void> {
  const era = answersEra();
  const state = await loadTitle(titleId, null);
  // Asked for someone no longer watching, or before a sign-in changed.
  if (answersEra() !== era) return;
  if (state.status === "ok") {
    busyAnswers = 0;
    loadPoster(state.details);
    return;
  }
  // A decided refusal is about this title, not the server's load.
  if (state.status === "refused" && state.action !== "retry") return;
  // Too busy, unavailable or no answer: wait as a picture turned away would, longer each time.
  restingUntil = Date.now() + retryWait(busyAnswers);
  busyAnswers += 1;
}

// About the pixels the page will draw it across: a wide picture edge to edge, a poster up to the window's height, and
// one behind a wide picture only for its color. The page sharpens it if that falls short.
function widthAhead(wide: boolean, unseen: boolean): number {
  if (wide) return window.innerWidth * window.devicePixelRatio;
  if (unseen) return 0;
  return Math.min(window.innerWidth, (window.innerHeight * 2) / 3) * window.devicePixelRatio;
}

// Loaded as the page's picture loads it, by its link, so the browser's cache serves the page.
function loadPoster(details: TitleDetails): void {
  if (details.kind !== "film" && details.kind !== "show") return;
  const poster = posterArt(details.poster)?.poster;
  const address = currentPoster(poster ?? wideArt(details.widePicture));
  if (address === undefined) return;
  const width = widthFor(widthAhead(poster === undefined, details.widePicture !== null && details.widePicture !== undefined));
  const image = new Image();
  image.decoding = "async";
  image.onload = () => noteHeld(address, width);
  image.src = sizedAddress(address, width);
}
