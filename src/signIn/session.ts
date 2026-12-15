import { useSyncExternalStore } from "react";
import { decodeIdentity, decodeMe, decodeWebDevice } from "../contract/answers.ts";
import { clearKeptAnswers } from "../data/keptAnswers.ts";
import { clearTabPlaces } from "../data/tabPlaces.ts";
import { clearKeptColors } from "../data/keptColors.ts";
import { forgetGoingStraight, loadPreferences, savePreferences } from "../data/preferences.ts";
import { approvalRoute, arrival } from "./arrival.ts";
import { callServer, leaveForSignIn, onSignInEnded, type Answer } from "./client.ts";
import { stillHoldsSignIn } from "./heldSignIn.ts";
import { signOutOutcome, type SignOutOutcome } from "./signOutOutcome.ts";
import { deviceName } from "./deviceName.ts";
import { returnAddress } from "./returnAddress.ts";
import {
  beginPending,
  canHash,
  clearOwnMark,
  forgetSignIn,
  forgetTvCode,
  forgetTvOutcome,
  isRoute,
  keepSignIn,
  leaveNotice,
  otherTabSigningIn,
  readKey,
  subscribeSignIn,
  takeNotice,
  type Notice,
  type PendingSignIn,
} from "./pageKey.ts";

// Whether this browser is signed in, and what the sign-in screen says. A sample build signs in its invented
// people without a server; every other build signs in only through the server's web sign-in.

const useSample = import.meta.env.DEV || import.meta.env.VITE_SAMPLE_DATA === "true";

export type SessionStatus =
  | "sample"
  // Asking the server whether the key this browser holds still works; nothing of anyone's shows meanwhile.
  | "checking"
  | "signed-out"
  // Leaving for the sign-in page.
  | "leaving"
  // Back from it, finishing.
  | "finishing"
  | "signed-in"
  // Signed in here, but the server didn't answer as it should.
  | "unreachable";

export type SessionNotice =
  | { kind: "signed-out" }
  | { kind: "ended" }
  | { kind: "refused"; reason: string; action: string }
  | { kind: "failed" }
  | { kind: "no-answer" }
  | { kind: "foreign" }
  | { kind: "storage-blocked" };

export interface SessionState {
  readonly status: SessionStatus;
  readonly notice: SessionNotice | null;
  // Another tab of this browser is signing in.
  readonly otherTab: boolean;
  // "Is this your own device?", only in the page load right after a sign-in completes.
  readonly askDevice: boolean;
  // Signed out to use another server: the sign-in screen asks for an address instead.
  readonly addressStep: boolean;
}

function noticeOf(notice: Notice | null): SessionNotice | null {
  if (notice === null) return null;
  return notice === "signed-out" ? { kind: "signed-out" } : { kind: "ended" };
}

function problemOf(answer: Answer): SessionNotice {
  if (answer.kind === "no-answer") return { kind: "no-answer" };
  if (answer.kind === "refused") return { kind: "refused", reason: answer.refusal.reason, action: answer.refusal.action };
  return { kind: "foreign" };
}

function startingState(): SessionState {
  const quiet = { otherTab: false, askDevice: false, addressStep: false };
  if (useSample) return { status: "sample", notice: null, ...quiet };
  const notice = noticeOf(takeNotice());
  const otherTab = otherTabSigningIn();
  if (arrival.kind === "code") return { status: "finishing", notice: null, ...quiet };
  if (arrival.kind === "refused") return { status: "signed-out", notice: { kind: "refused", reason: arrival.reason, action: arrival.action }, ...quiet, otherTab };
  if (arrival.kind === "failed") return { status: "signed-out", notice: { kind: "failed" }, ...quiet, otherTab };
  if (readKey() !== null) return { status: "checking", notice: null, ...quiet };
  // The address step rides in this history entry's state, not in storage: it must survive a storage failure.
  const entryState: unknown = window.history.state;
  const addressStep = typeof entryState === "object" && entryState !== null && "octaveAddressStep" in entryState && entryState.octaveAddressStep === true;
  return { status: "signed-out", notice, ...quiet, otherTab, addressStep };
}

let state = startingState();
// Something of the person may be held in this page's memory: only a new page clears it.
let held = false;
const listeners = new Set<() => void>();

function set(patch: Partial<SessionState>) {
  state = { ...state, ...patch };
  if (state.status === "signed-in") held = true;
  retryLater();
  listeners.forEach((listener) => listener());
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function sessionState(): SessionState {
  return state;
}

export function useSession(): SessionState {
  return useSyncExternalStore(subscribeSession, sessionState);
}

// Back, reload and other tabs show nothing of the person who left: the page is replaced, and says why. A TV's
// approval stays on its own page, which shows nothing of anyone until someone signs in for it.
function replaceWholePage(notice: Notice, addressStep = false) {
  leaveNotice(notice);
  const route = window.location.hash === `#${approvalRoute}` ? approvalRoute : "/";
  window.history.replaceState(addressStep ? { octaveAddressStep: true } : null, "", `${window.location.pathname}${window.location.search}#${route}`);
  window.location.reload();
}

// The key, both times and the device's answer go; nothing else of the person is stored. A TV's code waiting when
// the sign-in ran out stays, so signing in again comes back to it; how an approval ended always goes.
function end(notice: Notice, addressStep = false) {
  forgetSignIn();
  if (notice === "signed-out") forgetTvCode();
  else forgetTvOutcome();
  forgetGoingStraight();
  clearKeptColors();
  clearKeptAnswers();
  clearTabPlaces();
  if (held) {
    replaceWholePage(notice, addressStep);
    return;
  }
  set({ status: "signed-out", notice: noticeOf(notice), askDevice: false, addressStep, otherTab: otherTabSigningIn() });
}

function fail(notice: SessionNotice) {
  set({ status: "signed-out", notice, otherTab: otherTabSigningIn() });
}

// Whether the browser keeps the answer to "Is this your own device?"; if not, it isn't asked.
function canKeepAnswer(): boolean {
  return savePreferences(loadPreferences());
}

type From = "checking" | "unreachable";

// Asks the server whether the key this browser holds still works. A repeat ask, from the screen that can't reach it,
// leaves that screen up while it waits. One ask is out at a time: a newer one gives up on an older one, whose answer,
// even that the sign-in has ended, then changes nothing.
async function verify(from: From = "checking") {
  asking?.abort();
  const ask = new AbortController();
  asking = ask;
  heldAnswer = null;
  retryLater();
  const answer = await callServer("me", { signal: ask.signal, ownEnd: true });
  if (asking !== ask) return;
  asking = null;
  // The Sign out confirmation holds the screen as it is; the answer waits until it closes.
  if (retriesHeld) {
    heldAnswer = { answer, from };
    return;
  }
  settle(answer, from);
}

function settle(answer: Answer, from: From) {
  if (state.status !== from) {
    retryLater();
    return;
  }
  if (answer.kind === "refused" && answer.refusal.reason === "not-signed-in") {
    end("ended");
    return;
  }
  if (answer.kind !== "ok") {
    set({ status: "unreachable", notice: problemOf(answer) });
    return;
  }
  try {
    decodeMe(answer.body);
  } catch {
    set({ status: "unreachable", notice: { kind: "foreign" } });
    return;
  }
  set({ status: "signed-in", notice: null, otherTab: false, askDevice: state.askDevice || askedAfterApproval() });
}

// While the server doesn't answer, Octave asks again by itself every 15 seconds, keeping the error's words up, so a
// server that comes back needs no press. It never starts while an ask is out, nor while the viewer is confirming that
// they want to sign out.
const retryDelay = 15_000;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let asking: AbortController | null = null;
let retriesHeld = false;
let heldAnswer: { answer: Answer; from: From } | null = null;

function retryLater() {
  if (retryTimer !== null) clearTimeout(retryTimer);
  retryTimer = null;
  if (asking || retriesHeld) return;
  if (state.status !== "unreachable" || state.notice?.kind !== "no-answer") return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void verify("unreachable");
  }, retryDelay);
}

// The Sign out confirmation holds the automatic asks and any answer that comes meanwhile, so the screen it belongs to
// waits for the viewer's answer; closing it acts on what came. Signing out leaves that screen, so the answer then
// changes nothing.
export function holdRetries(held: boolean): void {
  retriesHeld = held;
  const answered = held ? null : heldAnswer;
  heldAnswer = null;
  if (answered) {
    settle(answered.answer, answered.from);
    return;
  }
  retryLater();
}

// A sign-in started to approve a TV asks whose device this is after the approval's outcome, which comes back
// from proving who the person is in a new page load. Only the page load's first check asks.
let askAfterApproval = arrival.kind === "proof" || arrival.kind === "proof-refused" ? arrival.trip.askDevice : false;

function askedAfterApproval(): boolean {
  const asked = askAfterApproval && canKeepAnswer();
  askAfterApproval = false;
  return asked;
}

function signedInAtOf(body: unknown): number | null {
  try {
    const time = Date.parse(decodeWebDevice(body).device.signedInAt);
    return Number.isFinite(time) ? time : Date.now();
  } catch {
    return null;
  }
}

async function finish(code: string, pending: PendingSignIn) {
  const name = deviceName(navigator.userAgent, navigator.maxTouchPoints);
  const body = name ? { code, pageKey: pending.key, name } : { code, pageKey: pending.key };
  const answer = await callServer("finishWebSignIn", { key: pending.key, body });
  if (answer.kind !== "ok") {
    fail(problemOf(answer));
    return;
  }
  const signedInAt = signedInAtOf(answer.body);
  if (signedInAt === null || !keepSignIn(pending.key, signedInAt)) {
    // Signed in at the server, but not here: end it there too, so nothing lingers.
    void callServer("signOut", { key: pending.key });
    fail(signedInAt === null ? { kind: "foreign" } : { kind: "storage-blocked" });
    return;
  }
  // A new sign-in, perhaps to another server, never inherits an earlier person's answer or what they browsed.
  forgetGoingStraight();
  clearKeptColors();
  clearKeptAnswers();
  set({ status: "signed-in", notice: null, otherTab: false, askDevice: canKeepAnswer() });
}

type Offer = { kind: "problem"; notice: SessionNotice } | { kind: "offered"; proveFor: boolean };

// Whether the server signs in a browser, and whether it also proves who the person is for a TV in the same trip.
function offerOf(answer: Answer): Offer {
  if (answer.kind !== "ok") return { kind: "problem", notice: problemOf(answer) };
  try {
    const version = decodeIdentity(answer.body).versions.find((served) => served.version === "v1");
    const offers = version !== undefined && ["webSignIn", "finishWebSignIn"].every((name) => version.operations.includes(name));
    if (!offers) return { kind: "problem", notice: { kind: "refused", reason: "not-offered", action: "ask-operator" } };
    return { kind: "offered", proveFor: version.optionalFields?.["webSignIn"]?.includes("proveFor") === true };
  } catch {
    return { kind: "problem", notice: { kind: "foreign" } };
  }
}

// The page to come back to: a route inside the app, which the return address can't carry.
function currentRoute(): string {
  const route = window.location.hash.slice(1);
  return isRoute(route) ? route : "/";
}

// Checks the server is there and can sign in a browser, then leaves. With a TV's code, the same trip also proves
// who the person is for approving it, where the server offers that; otherwise it is a plain sign-in. True once leaving.
// A sign-in this browser already holds stays as it was when the trip can't start: the viewer stays signed in, and the
// notice is shown where the attempt was made.
async function leave(tvCode: string | null, signedIn: boolean): Promise<boolean> {
  // The trip waits on the server, whose answers can end the sign-in this browser holds meanwhile: it is put back only
  // while it is still held.
  const failed = (notice: SessionNotice) => {
    if (!stillHoldsSignIn(signedIn, state.status, readKey())) {
      fail(notice);
      return;
    }
    set({ status: "signed-in", notice });
  };
  if (!canHash()) {
    failed({ kind: "failed" });
    return false;
  }
  const offer = offerOf(await callServer("identity"));
  if (offer.kind === "problem") {
    failed(offer.notice);
    return false;
  }
  const proveFor = tvCode !== null && offer.proveFor ? tvCode : null;
  const pending = await beginPending(currentRoute(), proveFor);
  if (!pending) {
    failed({ kind: "storage-blocked" });
    return false;
  }
  const returnTo = returnAddress(window.location.pathname, window.location.search);
  if (leaveForSignIn(pending.challenge, pending.state, returnTo, proveFor === null ? null : { proveFor })) return true;
  failed({ kind: "failed" });
  return false;
}

// One trip at a time: a second press while the first is out starts nothing.
let signingIn = false;

// Only a deliberate action starts this: a press, or opening a TV's link. True once leaving. A signed-in browser
// whose server asks it to sign in again takes the same trip to the same server; its sign-in stays until the new one
// replaces it, and its screen stays until it leaves.
export async function startSignIn(tvCode: string | null = null): Promise<boolean> {
  if (signingIn || (state.status !== "signed-out" && state.status !== "signed-in")) return false;
  const signedIn = state.status === "signed-in";
  if (!signedIn) set({ status: "leaving", notice: null });
  signingIn = true;
  try {
    return await leave(tvCode, signedIn);
  } finally {
    signingIn = false;
  }
}

// The person's own proof said they are no longer let in, or their account is off: Sign in asks who they are
// again, as a new sign-in that comes back to the TV's approval. Leaving replaces the page; if it can't leave,
// the sign-in ends here as any other does.
export async function signInAfresh(tvCode: string): Promise<void> {
  if (state.status !== "signed-in") return;
  set({ status: "leaving", notice: null });
  await callServer("signOut");
  forgetSignIn();
  forgetGoingStraight();
  clearKeptColors();
  clearKeptAnswers();
  clearTabPlaces();
  if (await leave(tvCode, false)) return;
  end("signed-out");
}

// Signs out at the server. Only a 204 ends the sign-in here; a 401 means the server had already ended it, so
// Octave goes on as it does after a 204. Any other answer keeps the sign-in and its key and says why.
async function attemptSignOut(addressStep: boolean, options: { keepalive?: boolean; signal?: AbortSignal }): Promise<SignOutOutcome> {
  const answer = await callServer("signOut", { keepalive: options.keepalive, signal: options.signal, ownEnd: true });
  if (options.signal?.aborted) return { kind: "failed", problem: "failed" };
  const outcome = signOutOutcome(answer, navigator.onLine);
  if (outcome.kind === "signed-out") end("signed-out", addressStep);
  if (outcome.kind === "ended") end("ended", addressStep);
  return outcome;
}

export async function signOut(signal?: AbortSignal): Promise<SignOutOutcome> {
  if (state.status !== "signed-in") return { kind: "failed", problem: "failed" };
  return attemptSignOut(false, { signal });
}

// Use another server: the same confirmed sign-out, then the address step instead of this server's sign-in.
export async function signOutForAnotherServer(signal?: AbortSignal): Promise<SignOutOutcome> {
  if (state.status !== "signed-in") return { kind: "failed", problem: "failed" };
  return attemptSignOut(true, { signal });
}

export function answerDeviceQuestion(): void {
  set({ askDevice: false });
}

// The error and its focus stay while the viewer's ask is out.
export function tryAgain(): void {
  if (state.status !== "unreachable") return;
  void verify("unreachable");
}

// Signing out while the server can't be reached: there is no local-only sign-out, because script cannot
// clear the HttpOnly cookie. Unconfirmed, the sign-in and its key stay and the dialog says why, with Try again.
export async function signOutUnreachable(signal?: AbortSignal): Promise<SignOutOutcome> {
  if (state.status !== "unreachable") return { kind: "failed", problem: "failed" };
  return attemptSignOut(false, { keepalive: true, signal });
}

// Before the browser keeps the page in its back-forward cache: nothing of the person stays drawn.
export function hideForCache(): void {
  if (state.status === "signed-in" || state.status === "unreachable") set({ status: "checking" });
}

// Restored from the back-forward cache: the server says whether this browser is still signed in before anything shows.
export function checkAfterRestore(): void {
  if (state.status === "leaving") {
    clearOwnMark();
    set({ status: "signed-out", notice: null, otherTab: otherTabSigningIn() });
    return;
  }
  if (!held && state.status !== "checking") return;
  if (readKey() === null) {
    end("signed-out");
    return;
  }
  set({ status: "checking", notice: null });
  void verify();
}

// Another tab signed in, signed out, or started or finished signing in.
function otherTabChanged() {
  const otherTab = otherTabSigningIn();
  if (otherTab !== state.otherTab) set({ otherTab });
  const key = readKey();
  if (key === null && held) {
    end("signed-out");
    return;
  }
  if (key === null || state.status !== "signed-out") return;
  set({ status: "checking", notice: null, otherTab: false });
  void verify();
}

if (!useSample) {
  onSignInEnded(() => end("ended"));
  subscribeSignIn(otherTabChanged);
  if (arrival.kind === "code") void finish(arrival.code, arrival.pending);
  else if (state.status === "checking") void verify();
}
