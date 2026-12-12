import { words } from "../words.ts";
import type { SessionNotice } from "./session.ts";

// What the sign-in screen says about how the last sign-in went. The server's name isn't known on the web yet,
// so every sentence uses its general form.

export interface NoticeWords {
  title: string;
  body: string;
}

const unnamed = { serverNamed: "other", serverName: "" };

function failed(body = words["signIn.failedBody"](unnamed)): NoticeWords {
  return { title: words["signIn.failedTitle"](), body };
}

// A failure Octave can't tell apart is "Sign-in didn't finish".
function refusedWords(reason: string): NoticeWords {
  switch (reason) {
    case "account-off":
      return { title: words["reason.server.account-off.title"](unnamed), body: words["reason.server.account-off.body"](unnamed) };
    case "no-access":
      return { title: words["signIn.notLetInTitle"](unnamed), body: words["signIn.notLetInBody"](unnamed) };
    case "provider-unavailable":
      return { title: words["signIn.providerDownTitle"](unnamed), body: words["signIn.providerDownBody"]() };
    case "provider-refused":
    case "provider-cannot-renew":
    case "provider-did-not-ask":
      return failed(words["reason.action.ask-operator.sentence"](unnamed));
    case "wrong-origin":
    case "not-offered":
      return { title: words["reason.octave.unknown-reason.title"](unnamed), body: words["reason.action.ask-operator.sentence"](unnamed) };
    case "invalid-request":
      return { title: words["reason.server.invalid-request.title"](), body: words["reason.server.invalid-request.body"]() };
    default:
      return failed();
  }
}

export function noticeWords(notice: SessionNotice): NoticeWords {
  switch (notice.kind) {
    case "signed-out":
      return { title: words["signIn.signedOutTitle"](), body: words["signIn.signedOutBody"]() };
    // Never says why it ended.
    case "ended":
      return { title: words["reason.server.not-signed-in.title"](unnamed), body: words["reason.server.not-signed-in.body"]() };
    case "refused":
      return refusedWords(notice.reason);
    case "no-answer":
      return { title: words["reason.octave.no-answer.title"]({ ...unnamed, address: "" }), body: words["signIn.failedBody"](unnamed) };
    case "foreign":
      return { title: words["reason.octave.unknown-reason.title"](unnamed), body: words["reason.action.check-address.sentence"](unnamed) };
    case "storage-blocked":
      return failed(words["signIn.storageBlocked"]());
    case "failed":
      return failed();
  }
}

// The whole screen after sign-in that can't reach the server: for one that doesn't answer, the address this page came
// from, then what may be wrong and when Octave tries again; otherwise the reason's own words, as the sign-in page says
// them.
export function unreachableWords(notice: SessionNotice): NoticeWords {
  if (notice.kind !== "no-answer") return noticeWords(notice);
  return {
    title: words["reason.octave.no-answer.title"]({ serverNamed: "address", serverName: "", address: window.location.host }),
    body: words["error.serverUnreachable"](),
  };
}
