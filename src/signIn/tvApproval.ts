import { decodeTvApproval } from "../contract/answers.ts";
import { arrival, openedTvLink } from "./arrival.ts";
import { callServer, leaveForSignIn } from "./client.ts";
import { beginProof, forgetTvCode, forgetTvOutcome, keepTvCode, keepTvOutcome, readSignIn, readTvCode, readTvOutcome } from "./pageKey.ts";
import { returnAddress } from "./returnAddress.ts";
import { startSignIn } from "./session.ts";

// Approving a TV from this browser: sign in at the sign-in page for that one code first, then look the code up, then
// approve it with the proof the trip brought back. The proof lives only in this page's memory, is sent once, to the
// server's own origin, and never reaches storage, a log, a screen or the address bar.

const useSample = import.meta.env.DEV || import.meta.env.VITE_SAMPLE_DATA === "true";

// What the TV said it is: untrusted text, shown only as plain text.
export interface TvDevice {
  code: string;
  app: string;
  name: string | null;
}

export type Found =
  | { kind: "found"; device: TvDevice }
  | { kind: "code-ended" }
  | { kind: "refused"; reason: string; action: string }
  | { kind: "no-answer" };

// How Approve ended, as the design names each state.
export type Approval =
  | { kind: "done" }
  | { kind: "code-ended" }
  | { kind: "proof-ended" }
  | { kind: "not-approved" }
  | { kind: "not-let-in" }
  | { kind: "account-off" }
  | { kind: "provider-down" }
  | { kind: "no-answer" }
  // Nothing to sign in again for: the reason's own words, and Try again.
  | { kind: "retry"; reason: string; action: string }
  // Signing in again can't change it: the reason's own words, and Done.
  | { kind: "refused"; reason: string; action: string }
  // This browser's sign-in ended: the page is being replaced.
  | { kind: "signed-out" };

export { forgetTvOutcome, keepTvCode, readTvCode };

// A proof for one code, from the trip that just came back, and the sign-in it belongs to: its time of signing in,
// which names no one. For a trip started signed in, that sign-in's; for a sign-in that also proves who approves, null
// until first used, as that sign-in finishes after the proof arrives.
interface Held {
  code: string;
  proof: string;
  belongsTo: number | null;
}

function arrivedProof(): Held | null {
  if (arrival.kind === "proof") return { code: arrival.trip.code, proof: arrival.proof, belongsTo: arrival.trip.signedInAt };
  if (arrival.kind === "code" && arrival.proof !== null && arrival.pending.proveFor !== null) {
    return { code: arrival.pending.proveFor, proof: arrival.proof, belongsTo: null };
  }
  return null;
}

let held: Held | null = arrivedProof();
// Whether the question has shown for the proof held: shown again, it says nothing was approved yet.
let questionShown = false;
// The approval page leaves for the sign-in page by itself once, for the TV's link this page load opened.
let leaveOnce = openedTvLink;
// The proof trip refused at the sign-in page, said once on the page it came back to.
let refusedAtSignIn: string | null = arrival.kind === "proof-refused" ? arrival.reason : null;

// The proof held, for whoever is signed in now: one first used under another sign-in is forgotten, so a page kept
// in the back-forward cache shows nothing of one person's approval to the next.
function ownHeld(): Held | null {
  const current = readSignIn()?.signedInAt ?? null;
  if (held === null || current === null) return held;
  if (held.belongsTo === null) held = { ...held, belongsTo: current };
  if (held.belongsTo === current) return held;
  forgetProof();
  return null;
}

// The code a proof is held for, if any.
export function heldCode(): string | null {
  return ownHeld()?.code ?? null;
}

// Whether this is the question's first showing for the proof held.
export function firstShowing(): boolean {
  const first = !questionShown;
  questionShown = true;
  return first;
}

export function forgetProof(): void {
  held = null;
  questionShown = false;
}

// A new approval: no earlier code, proof or outcome.
export function forgetApproval(): void {
  forgetTvCode();
  forgetProof();
}

export function leavesOnce(): boolean {
  return leaveOnce;
}

// True only the first time: the trip starts once however often it is asked for.
export function takeLeaveOnce(): boolean {
  const leave = leaveOnce;
  leaveOnce = false;
  return leave;
}

export function refusalAtSignIn(): string | null {
  return refusedAtSignIn;
}

// Kept for this tab, so a reload shows the outcome again and sends nothing. "approving" notes an approval under way:
// found on a reload, it means no one can tell whether it was approved.
type Kept = "done" | "declined" | "approving" | "no-answer";
const kept: readonly Kept[] = ["done", "declined", "approving", "no-answer"];

export function keepOutcome(outcome: Kept, device: TvDevice): void {
  keepTvOutcome({ outcome, ...device });
}

export function keptOutcome(): { outcome: Exclude<Kept, "approving">; device: TvDevice } | null {
  const found = readTvOutcome();
  const outcome = kept.find((known) => known === found?.outcome);
  if (!found || !outcome) return null;
  const device = { code: found.code, app: found.app, name: found.name };
  return { outcome: outcome === "approving" ? "no-answer" : outcome, device };
}

const sampleDevice = { app: "android-tv", name: "Living room TV" };

export async function findApproval(code: string): Promise<Found> {
  if (useSample) return { kind: "found", device: { code, ...sampleDevice } };
  const answer = await callServer("findTvApproval", { code });
  if (answer.kind === "no-answer" || answer.kind === "foreign") return { kind: "no-answer" };
  if (answer.kind === "refused") {
    if (answer.refusal.reason === "code-ended") return { kind: "code-ended" };
    return { kind: "refused", reason: answer.refusal.reason, action: answer.refusal.action };
  }
  try {
    const { app, name } = decodeTvApproval(answer.body);
    // The code to match is the one this page asked about, whatever else came back.
    return { kind: "found", device: { code, app, name } };
  } catch {
    return { kind: "no-answer" };
  }
}

// Leaves for the sign-in page to sign in for this code: signed in, a trip to prove who the person is for it;
// signed out, a sign-in that also proves it where the server offers that. A sample build has no server: it holds
// a proof at once. "held" when a proof is held now, "leaving" once the page is going, "failed" when it can't start.
export async function leaveToApprove(code: string, signedIn: boolean, askDevice: boolean): Promise<"held" | "leaving" | "failed"> {
  refusedAtSignIn = null;
  leaveOnce = false;
  if (useSample) {
    held = { code, proof: "sample", belongsTo: null };
    questionShown = false;
    return "held";
  }
  if (!signedIn) return (await startSignIn(code)) ? "leaving" : "failed";
  const trip = await beginProof(code, askDevice);
  if (!trip) return "failed";
  // Back to this page's own folder: the trip carries the route, so the return address needs no code.
  const returnTo = returnAddress(window.location.pathname, "");
  return leaveForSignIn(trip.challenge, trip.state, returnTo, { approve: code }) ? "leaving" : "failed";
}

// A refusal at Approve, by what the viewer can do about it.
function refusedApproval(reason: string, action: string): Approval {
  switch (reason) {
    case "code-ended":
      return { kind: "code-ended" };
    case "sign-in-ended":
      return { kind: "proof-ended" };
    case "proof-other-person":
      return { kind: "not-approved" };
    case "no-access":
      return { kind: "not-let-in" };
    case "account-off":
      return { kind: "account-off" };
    case "provider-unavailable":
      return { kind: "provider-down" };
    case "not-signed-in":
      return { kind: "signed-out" };
    case "too-many-codes":
    case "unavailable":
    case "failed":
    case "request-timed-out":
    case "cannot-approve":
      return { kind: "retry", reason, action };
    default:
      return { kind: "refused", reason, action };
  }
}

// The contract keeps the proof only through a refusal that comes before it is looked at.
const proofKeptThrough = ["too-many-codes", "not-signed-in"];

// Sends the held proof once. The tab notes that it is approving first, so a reload never sends it again.
export async function approve(device: TvDevice): Promise<Approval> {
  const own = ownHeld();
  const proof = own?.code === device.code ? own.proof : null;
  if (proof === null) return { kind: "proof-ended" };
  if (useSample) {
    forgetProof();
    return { kind: "done" };
  }
  keepOutcome("approving", device);
  const answer = await callServer("approveTvSignIn", { code: device.code, body: { proof } });
  // An answer came, so the note goes; the page keeps whatever outcome it shows.
  if (answer.kind !== "no-answer") forgetTvOutcome();
  if (answer.kind === "refused" && proofKeptThrough.includes(answer.refusal.reason)) return refusedApproval(answer.refusal.reason, answer.refusal.action);
  forgetProof();
  if (answer.kind === "ok") return { kind: "done" };
  if (answer.kind === "refused") return refusedApproval(answer.refusal.reason, answer.refusal.action);
  return { kind: "no-answer" };
}
