import { refusalWords } from "../components/ListStates.tsx";
import { isolate, shortName } from "../data/untrusted.ts";
import { noticeWords } from "../signIn/noticeWords.ts";
import type { SessionNotice } from "../signIn/session.ts";
import type { Approval, TvDevice } from "../signIn/tvApproval.ts";
import { words } from "../words.ts";

// What the approval pages say.

// A code that ended never reaches an outcome page: it goes back to the field with its alert beneath it.
export type Outcome = Exclude<Approval, { kind: "signed-out" } | { kind: "code-ended" }> | { kind: "declined" };

// What shows above a fallback's button: a lead line, then a message's title and body.
export interface Message {
  lead?: string;
  title: string;
  body?: string;
}

// The server's name and the account's aren't known on the web yet, so sentences use their general forms.
export const unnamed = { serverNamed: "other", serverName: "" };

export const notYet: Message = { title: words["approve.notYet"]() };
export const expiredMessage: Message = { title: words["approve.expiredTitle"](), body: words["approve.expiredBody"]() };

// The proof trip refused at the sign-in page, for a browser signed in here. Nothing about the device shows.
function refusedProofMessage(reason: string): Message {
  switch (reason) {
    case "no-access":
      return { lead: words["approve.nothingApproved"](), title: words["signIn.notLetInTitle"](unnamed), body: words["signIn.notLetInBody"](unnamed) };
    case "account-off":
      return {
        lead: words["approve.nothingApproved"](),
        title: words["reason.server.account-off.title"](unnamed),
        body: words["reason.server.account-off.body"](unnamed),
      };
    case "provider-unavailable":
      return { title: words["signIn.providerDownTitle"](unnamed), body: words["approve.providerDownBody"]() };
    default:
      return { title: words["approve.nothingApproved"](), body: words["approve.notDoneBodyThisAccount"](unnamed) };
  }
}

// A sign-in that also proves who the person is, refused or not finished for a browser signed out: the sign-in page's words.
export function signedOutMessage(notice: SessionNotice | null): Message {
  if (notice === null || notice.kind === "no-answer") return notYet;
  // The trip found no account: the person isn't let in.
  const said = notice.kind === "refused" && notice.reason === "proof-other-person"
    ? noticeWords({ kind: "refused", reason: "no-access", action: notice.action })
    : noticeWords(notice);
  return { title: said.title, body: said.body };
}

export function refusalMessage(refusal: string | null): Message {
  return refusal === null ? notYet : refusedProofMessage(refusal);
}

export function kindOf(app: string): string {
  if (app === "android-tv") return words["devices.kindAndroidTv"]();
  return shortName(app) ?? words["approve.device"]();
}

// The name the device gave, or its kind when it gave none worth showing.
function deviceName(device: TvDevice): string {
  return shortName(device.name) ?? kindOf(device.app);
}

export type Action = "done" | "sign-in" | "sign-in-again" | "sign-in-afresh" | "try-again";

interface OutcomeWords {
  heading: string;
  body?: string;
  // The words of a refusal, under the heading.
  refusal?: { title: string; body: string };
  action: Action;
}

export function outcomeWords(outcome: Outcome, device: TvDevice): OutcomeWords {
  const named = { device: isolate(deviceName(device)) };
  switch (outcome.kind) {
    case "done":
      return { heading: words["approve.doneTitle"](named), body: words["approve.doneBody"](), action: "done" };
    case "declined":
      return { heading: words["approve.notDoneTitle"](named), body: words["approve.declinedBody"](), action: "done" };
    case "no-answer":
      return { heading: words["approve.noAnswerTitle"](), body: words["approve.noAnswerBody"](named), action: "done" };
    case "proof-ended":
      return { heading: words["approve.expiredTitle"](), body: words["approve.expiredBody"](), action: "sign-in-again" };
    case "not-approved":
      return { heading: words["approve.notDoneTitle"](named), body: words["approve.notDoneBodyThisAccount"](unnamed), action: "sign-in" };
    case "provider-down":
      return { heading: words["approve.notDoneTitle"](named), body: words["approve.providerDownBody"](), action: "try-again" };
    case "not-let-in":
      return {
        heading: words["approve.nothingApproved"](),
        refusal: { title: words["signIn.notLetInTitle"](unnamed), body: words["signIn.notLetInBody"](unnamed) },
        action: "sign-in-afresh",
      };
    case "account-off":
      return {
        heading: words["approve.nothingApproved"](),
        refusal: { title: words["reason.server.account-off.title"](unnamed), body: words["reason.server.account-off.body"](unnamed) },
        action: "sign-in-afresh",
      };
    case "retry": {
      const said = refusalWords(outcome.reason, outcome.action);
      return { heading: said.title, body: said.body, action: "try-again" };
    }
    case "refused":
      return { heading: words["approve.notDoneTitle"](named), refusal: refusalWords(outcome.reason, outcome.action), action: "done" };
  }
}

export const actionLabels: Record<Action, () => string> = {
  done: () => words["action.done"](),
  "sign-in": () => words["action.signIn"](),
  "sign-in-again": () => words["action.signInAgain"](),
  "sign-in-afresh": () => words["action.signIn"](),
  "try-again": () => words["action.tryAgain"](),
};
