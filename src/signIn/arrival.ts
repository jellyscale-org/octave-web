import { clearOwnMark, isRoute, keepTvCode, takePending, takeProof, type PendingProof, type PendingSignIn } from "./pageKey.ts";
import { normalizeTvCode } from "./tvCode.ts";

// Imported first by main.tsx, so it runs before the router or anything else reads the address.
// The server returns from sign-in with `#state=…&code=…` or `#state=…&reason=…&action=…`, from a sign-in that also
// proves who the person is for a TV with `#state=…&code=…&proof=…`, and from proving it alone with
// `#state=…&proof=…`; those leave the address at once. Only a state this tab is waiting for is acted on, and its
// code or proof is used once; a proof stays in this page's memory only. The TV's own link, `…/tv#code=XXXX-XXXX`
// or `…/tv?code=XXXX-XXXX`, leaves its code in this tab's storage and the address at once, for the approval page.

export type Arrival =
  | { kind: "none" }
  // With a proof when the sign-in also proved who the person is for the TV's code it names.
  | { kind: "code"; code: string; pending: PendingSignIn; proof: string | null }
  | { kind: "refused"; reason: string; action: string }
  | { kind: "failed" }
  | { kind: "proof"; proof: string; trip: PendingProof }
  | { kind: "proof-refused"; reason: string; trip: PendingProof };

interface Settled {
  arrival: Arrival;
  // The app's route to show; null when the arrival names none.
  route: string | null;
}

const returnNames = ["state", "code", "proof", "reason", "action"];
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
// The contract gives a proof no shape: any URL-safe text of a sensible length, sent only in Approve's body.
const proofPattern = /^[A-Za-z0-9._~-]{16,512}$/;
// A reason in the query, without a state, is shown only for these, and never starts a sign-in.
const queryReasons = ["invalid-request", "wrong-origin"];
// The address a TV shows: the app's own folder, then "tv". The app shows it at its route of the same name.
const approvalPath = /\/tv$/;
export const approvalRoute = "/tv";
// Settings, opened at Signed-in devices. In the address, so it outlasts the reload that choosing a profile makes.
export const devicesRoute = "/settings?section=devices";

// One value, or nothing when it is missing or repeated.
function single(params: URLSearchParams, name: string): string | null {
  const values = params.getAll(name);
  return values.length === 1 ? values[0] ?? null : null;
}

function returnFragment(): URLSearchParams | null {
  const fragment = window.location.hash.slice(1);
  if (fragment === "" || fragment.startsWith("/")) return null;
  const params = new URLSearchParams(fragment);
  return returnNames.some((name) => params.has(name)) ? params : null;
}

function fromProof(params: URLSearchParams, trip: PendingProof): Settled {
  const reason = single(params, "reason");
  const proof = single(params, "proof");
  if (reason !== null) return { arrival: { kind: "proof-refused", reason, trip }, route: approvalRoute };
  if (proof === null || !proofPattern.test(proof)) return { arrival: { kind: "proof-refused", reason: "failed", trip }, route: approvalRoute };
  return { arrival: { kind: "proof", proof, trip }, route: approvalRoute };
}

// A proof counts only from a sign-in this tab started to prove who the person is for a TV's code.
function proofWith(params: URLSearchParams, pending: PendingSignIn): string | null {
  const proof = single(params, "proof");
  if (pending.proveFor === null || proof === null || !proofPattern.test(proof)) return null;
  return proof;
}

function fromFragment(params: URLSearchParams): Settled {
  const state = single(params, "state");
  if (state === null) return { arrival: { kind: "none" }, route: null };
  const trip = takeProof(state);
  if (trip) return fromProof(params, trip);
  const pending = takePending(state);
  if (!pending) return { arrival: { kind: "none" }, route: null };
  const route = isRoute(pending.route) ? pending.route : "/";
  const reason = single(params, "reason");
  if (reason !== null) return { arrival: { kind: "refused", reason, action: single(params, "action") ?? "retry" }, route };
  const code = single(params, "code");
  if (code === null || !tokenPattern.test(code)) return { arrival: { kind: "failed" }, route };
  return { arrival: { kind: "code", code, pending, proof: proofWith(params, pending) }, route };
}

function fromQuery(query: URLSearchParams): Settled {
  if (query.has("state")) return { arrival: { kind: "none" }, route: null };
  const reason = single(query, "reason");
  if (reason === null || !queryReasons.includes(reason)) return { arrival: { kind: "none" }, route: null };
  // The server refused to start this tab's trip: a proof's, when one is under way, or else a sign-in's.
  const trip = takeProof(null);
  if (trip) return { arrival: { kind: "proof-refused", reason, trip }, route: approvalRoute };
  clearOwnMark();
  return { arrival: { kind: "refused", reason, action: single(query, "action") ?? "retry" }, route: null };
}

// The code from the TV's link: in the fragment without a state, or in the query. True when there was one.
function keepCodeFrom(query: URLSearchParams, fragment: URLSearchParams | null): boolean {
  const fromFragment = fragment && !fragment.has("state") ? single(fragment, "code") : null;
  const typed = fromFragment ?? single(query, "code");
  const code = typed === null ? null : normalizeTvCode(typed);
  if (code === null) return false;
  keepTvCode(code);
  return true;
}

function settle(query: URLSearchParams, fragment: URLSearchParams | null): Settled {
  if (fragment) return fromFragment(fragment);
  return fromQuery(query);
}

// The approval page at its own address; else the route in the address, unless a return's fragment took its place.
function fallbackRoute(atApproval: boolean, hadFragment: boolean): string {
  if (atApproval) return approvalRoute;
  if (hadFragment) return "/";
  return window.location.hash.slice(1) || "/";
}

interface Arrived {
  arrival: Arrival;
  // This page load opened a TV's link: the one time the approval page may leave for the sign-in page by itself.
  tvLink: boolean;
}

function arrive(): Arrived {
  const query = new URLSearchParams(window.location.search);
  const fragment = returnFragment();
  const atApproval = approvalPath.test(window.location.pathname);
  const hadQueryReason = query.has("reason") || query.has("action");
  if (!fragment && !hadQueryReason && !atApproval) return { arrival: { kind: "none" }, tvLink: false };

  // A return's fragment also names a code, the sign-in's: only a fragment without a state is the TV's link.
  const tvLink = atApproval && keepCodeFrom(query, fragment) && fragment?.has("state") !== true;
  const { arrival, route } = settle(query, fragment);
  query.delete("reason");
  query.delete("action");
  if (atApproval) query.delete("code");
  const search = query.size > 0 ? `?${query}` : "";
  const path = atApproval ? window.location.pathname.replace(approvalPath, "/") : window.location.pathname;
  const fallback = fallbackRoute(atApproval, fragment !== null);
  window.history.replaceState(null, "", `${path}${search}#${route ?? fallback}`);
  return { arrival, tvLink };
}

const arrived = arrive();
export const arrival: Arrival = arrived.arrival;
export const openedTvLink: boolean = arrived.tvLink;
