import { useSyncExternalStore } from "react";
import { restamp, stampEntries } from "./entries.ts";
import { clearKeptAnswers } from "./keptAnswers.ts";
import { clearKeptColors } from "./keptColors.ts";
import { hearOtherTabs, tellOtherTabs } from "./otherTabs.ts";
import { signedInPeople, subscribePeople, type Profile } from "./people.ts";
import { forgetGoingStraight, loadPreferences, savePreferences, subscribePreferences } from "./preferences.ts";

// Whose history can show, and when. Fail safe: a shared browser draws nothing personal until someone
// chooses, and asks again whenever the person in front of it may have changed. Only the id of the
// person this browser goes straight to is stored; everything else lives in this page's memory.
export interface WhoState {
  readonly people: readonly Profile[];
  // Who is watching now; nobody while the question shows.
  readonly chosen: Profile | null;
  // False while watching with others.
  readonly shown: boolean;
  // A new one for each choice; every history entry is stamped with the one it was made under.
  readonly choice: string;
  // This browser opens straight to its one person's library, without asking.
  readonly straight: boolean;
  // Home's one line, once, after going straight begins.
  readonly straightLine: boolean;
  readonly stillHere: boolean;
}

// Where the viewer was when the question came back, so choosing the same person returns them there.
export interface ReturnView {
  path: string;
  focusKey: string | undefined;
  scrollY: number;
}

interface Resume extends ReturnView {
  personId: string;
  playerTime: number | undefined;
  // The choice the entries behind the page were made under, when the question came back over it.
  choice?: string;
}

function newChoice(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Personal only while exactly one person is signed in and this browser goes straight to their library.
// Anything else, a stored choice that can't be read included, is shared.
export function goesStraight(people: readonly Profile[], goStraight: string | null): boolean {
  const [only] = people;
  return people.length === 1 && only !== undefined && only.id === goStraight;
}

function storedGoesStraight(people: readonly Profile[]): boolean {
  return goesStraight(people, loadPreferences().goStraight);
}

function startingState(): WhoState {
  const people = signedInPeople();
  const [only] = people;
  const quiet = { straightLine: false, stillHere: false };
  if (!only || !storedGoesStraight(people)) return { people, chosen: null, shown: false, choice: newChoice(), straight: false, ...quiet };
  // The same choice on every load, so a browser that goes straight keeps its own Back entries.
  return { people, chosen: only, shown: !loadPreferences().withOthers, choice: `straight-${only.id}`, straight: true, ...quiet };
}

let state = startingState();
// Kept colors record which titles were browsed: a browser that asks starts with none.
if (!state.straight) clearKeptColors();
stampEntries(() => state.choice);
let resume: Resume | null = null;
let returning: ReturnView | null = null;
// Where the film on a page was paused as the question came back or the page was put away: for that person and page
// only, so it outlives the moment a page restored from the back-forward cache is checked with the server.
let playerStart: { personId: string; path: string; time: number } | undefined;
let playerTime: number | undefined;
const listeners = new Set<() => void>();
const beforeAsking = new Set<() => void>();

function set(patch: Partial<WhoState>) {
  // A new choice means who is watching may have changed: nothing kept of what was browsed outlives it.
  if (patch.choice !== undefined) {
    clearKeptColors();
    clearKeptAnswers();
  }
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function whoState(): WhoState {
  return state;
}

export function useWho(): WhoState {
  return useSyncExternalStore(subscribe, whoState);
}

export function isAsking(current: WhoState): boolean {
  return current.people.length > 0 && current.chosen === null;
}

// The person whose history may show now: nobody while the question shows or while watching with others.
export function historyOf(current: WhoState): string | null {
  if (!current.shown) return null;
  return current.chosen?.id ?? null;
}

// The player pauses and notes its place here before the question is drawn.
export function beforeAsk(listener: () => void): () => void {
  beforeAsking.add(listener);
  return () => beforeAsking.delete(listener);
}

export function notePlayerTime(time: number): void {
  playerTime = time;
}

// After the same person is chosen again, or the page is drawn again: where the film on this page was paused, taken once.
export function takePlayerStart(path: string): number | undefined {
  const start = playerStart;
  playerStart = undefined;
  if (start?.path !== path || start.personId !== state.chosen?.id) return undefined;
  return start.time;
}

// The film played on in place, so a place kept for its page is out of date.
export function forgetPlayerStart(): void {
  playerStart = undefined;
}

export function takeReturningView(): ReturnView | null {
  const view = returning;
  returning = null;
  return view;
}

function clearMediaPresence() {
  if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => undefined);
  if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
}

function currentView(): ReturnView {
  const focused = document.activeElement;
  return {
    path: window.location.hash.replace(/^#/, "") || "/",
    focusKey: focused instanceof HTMLElement ? focused.dataset.focusKey : undefined,
    scrollY: window.scrollY,
  };
}

// In this order: the film pauses, nothing of it stays in the system's controls, then the question replaces the page.
function askNow() {
  const chosen = state.chosen;
  if (!chosen) return;
  playerTime = undefined;
  beforeAsking.forEach((listener) => listener());
  clearMediaPresence();
  resume = { ...currentView(), personId: chosen.id, playerTime, choice: state.choice };
  set({ chosen: null, shown: false, choice: newChoice(), straightLine: false, stillHere: false });
}

// The question comes back, unless this browser goes straight to its one person's library.
export function ask(): void {
  if (state.straight) return;
  askNow();
}

// Switch profile: the question comes back now, even on a browser that goes straight, which still opens straight next
// time.
export function switchPerson(): void {
  askNow();
}

// A personal browser asks nothing and plays on while hidden; only a page that is left pauses its film, so the page
// drawn again waits at its place.
function pauseInPlace() {
  if (!state.chosen) return;
  playerTime = undefined;
  beforeAsking.forEach((listener) => listener());
  if (playerTime !== undefined) playerStart = { personId: state.chosen.id, path: currentView().path, time: playerTime };
}

// Choosing the same person again, either way, returns them to the page they were on. The entries behind it stay
// theirs only when the choice does: otherwise Back draws Home from them.
export function choose(personId: string, withOthers: boolean): { back: ReturnView | null; entriesKept: boolean } {
  const person = state.people.find((candidate) => candidate.id === personId);
  if (!person) return { back: null, entriesKept: false };
  if (withOthers) tellOtherTabs("hide");
  const back = resume?.personId === personId ? resume : null;
  resume = null;
  returning = back && { path: back.path, focusKey: back.focusKey, scrollY: back.scrollY };
  playerStart = back?.playerTime === undefined ? undefined : { personId, path: back.path, time: back.playerTime };
  // A browser that goes straight keeps its one choice, so its own Back entries still lead back; with others they don't.
  const choice = state.straight && !withOthers ? `straight-${person.id}` : newChoice();
  set({ chosen: person, shown: !withOthers, choice, stillHere: false });
  return { back: returning, entriesKept: back?.choice === choice };
}

// Watching with others, on or off in place. Hiding reaches every tab; showing only this one.
// False when a browser that goes straight can't keep the history hidden for its next start: it asks each time instead.
export function setShown(shown: boolean, fromOtherTab = false): boolean {
  if (!state.chosen || state.shown === shown) return true;
  if (!shown && !fromOtherTab) tellOtherTabs("hide");
  set({ shown, choice: newChoice() });
  restamp();
  if (!state.straight || savePreferences({ ...loadPreferences(), withOthers: !shown })) return true;
  // Showing that can't be stored leaves the stored choice hidden, which is safe.
  if (shown) return true;
  forgetGoingStraight();
  set({ straight: false });
  return false;
}

// Only while one person is signed in. It never ends watching with others; from the question it opens their library.
export function goStraight(personId: string): boolean {
  const [only] = state.people;
  if (state.people.length !== 1 || only?.id !== personId) return false;
  const withOthers = state.chosen !== null && !state.shown;
  if (!savePreferences({ ...loadPreferences(), goStraight: personId, withOthers })) return false;
  if (!state.chosen) {
    choose(personId, false);
    // From the question, going straight opens their Home.
    returning = null;
    playerStart = undefined;
  }
  set({ straight: true, straightLine: true });
  return true;
}

// Hides at once, here and in every tab, even when the choice can't be stored.
export function askEachTime(): boolean {
  const saved = savePreferences({ ...loadPreferences(), goStraight: null, withOthers: false });
  set({ straight: false });
  tellOtherTabs("ask");
  askNow();
  return saved;
}

export function closeStraightLine(): void {
  set({ straightLine: false });
}

export function setStillHere(stillHere: boolean): void {
  if (state.stillHere !== stillHere) set({ stillHere });
}

// Another tab going straight, or asking each time, changes how this browser opens; never what it shows now.
subscribePreferences(() => {
  const straight = storedGoesStraight(state.people);
  if (straight !== state.straight) set({ straight });
});

// Signing in or out changes who is signed in here: start again, as a new page would.
subscribePeople(() => {
  const people = signedInPeople();
  const same = people.length === state.people.length && people.every((person, index) => person.id === state.people[index]?.id);
  if (same) return;
  resume = null;
  returning = null;
  set(startingState());
});

// After a sign-in on a shared browser: choosing its person opens the page asked for at sign-in.
export function returnAfterChoice(path: string): void {
  const [only] = state.people;
  if (!only || state.chosen) return;
  resume = { path, focusKey: undefined, scrollY: 0, personId: only.id, playerTime: undefined };
}

// Listening from the moment this module loads, so it runs before the sign-in clears the page as it goes.
window.addEventListener("pagehide", () => {
  if (state.straight) pauseInPlace();
});

hearOtherTabs((message) => {
  if (message === "hide") {
    setShown(false, true);
    return;
  }
  askNow();
});
