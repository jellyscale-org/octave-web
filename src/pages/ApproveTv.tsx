import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Busy, Fallback, Leaving, OutcomePage, Question, TypeCode, type ApprovalAccount } from "../components/ApproveViews.tsx";
import { refusalWords } from "../components/ListStates.tsx";
import { here } from "../signIn/noticeWords.ts";
import { sessionState, signedInAt, signInAfresh, useSession } from "../signIn/session.ts";
import { normalizeTvCode } from "../signIn/tvCode.ts";
import {
  approve,
  findApproval,
  firstShowing,
  forgetApproval,
  forgetProof,
  forgetTvOutcome,
  heldCode,
  keepOutcome,
  keepTvCode,
  keptOutcome,
  leaveToApprove,
  readTvCode,
  refusalAtSignIn,
  leavesOnce,
  takeLeaveOnce,
  type Found,
  type TvDevice,
} from "../signIn/tvApproval.ts";
import { words } from "../words.ts";
import { expiredMessage, refusalMessage, signedOutMessage, type Action, type Message, type Outcome } from "./approveWords.ts";

// Approving a device from a phone or computer: the sign-in page first, then the question, then Approve approves at once.

type View =
  // Tries counts codes refused here, so each one is read out again. A code the server refused keeps the field,
  // with its alert beneath it.
  | { kind: "type-code"; tries: number; code: string; alert: { title: string; body: string } | null }
  | { kind: "leaving"; code: string }
  | { kind: "busy"; code: string }
  // Back from the sign-in page without a proof: one button to go again. Expired after a sign-in that ended.
  | { kind: "fallback"; code: string; message: Message; expired: boolean; leaving: boolean }
  | { kind: "question"; device: TvDevice; account: ApprovalAccount; again: boolean; approving: boolean; offline: boolean }
  | { kind: "outcome"; outcome: Outcome; device: TvDevice; leaving: boolean };

function fallbackFor(code: string, refusal: string | null): View {
  const session = sessionState();
  const signedIn = session.status === "signed-in" || session.status === "sample";
  const expired = signedIn ? refusal === "sign-in-ended" : session.notice?.kind === "ended";
  const message = signedIn ? refusalMessage(refusal) : signedOutMessage(session.notice);
  return { kind: "fallback", code, message: expired ? expiredMessage : message, expired, leaving: false };
}

function firstView(signedIn: boolean): View {
  const proofFor = heldCode();
  if (signedIn && proofFor !== null) return { kind: "busy", code: proofFor };
  // A proof is no use without the sign-in it belongs to.
  forgetProof();
  const kept = keptOutcome();
  if (kept) return { kind: "outcome", outcome: { kind: kept.outcome }, device: kept.device, leaving: false };
  const code = readTvCode();
  if (code === null) return { kind: "type-code", tries: 0, code: "", alert: null };
  return fallbackOrLeaving(code);
}

// Opening a TV's link leaves for the sign-in page by itself, once; anything else waits for a press.
function fallbackOrLeaving(code: string): View {
  if (leavesOnce()) return { kind: "leaving", code };
  return fallbackFor(code, refusalAtSignIn());
}

const noDeviceAlert = { title: words["approve.noDeviceTitle"](), body: words["approve.noDeviceBody"]() };

function refusedCode(code: string, alert: { title: string; body: string }): View {
  return { kind: "type-code", tries: 0, code, alert };
}

function viewOf(found: Found, code: string): View {
  if (found.kind === "found") {
    // Read once, with the question, so no line changes under a pointer. A sign-in that replaces this one meanwhile
    // leaves the name as it is, and Approve then sends nothing.
    const account = { name: sessionState().accountName, signedInAt: signedInAt() };
    return { kind: "question", device: found.device, account, again: !firstShowing(), approving: false, offline: false };
  }
  if (found.kind === "code-ended") return refusedCode(code, noDeviceAlert);
  // This browser's sign-in ended: the page is usually being replaced, and if it isn't, a press signs in again.
  if (found.kind === "refused" && found.reason === "not-signed-in") return fallbackFor(code, "sign-in-ended");
  if (found.kind === "refused") return refusedCode(code, refusalWords(found.reason, found.action));
  return refusedCode(code, {
    title: words["reason.octave.no-answer.title"](here()),
    body: words["reason.octave.no-answer.body"](),
  });
}

// Waits until the tab is in view, so a link opened in a background tab leaves only once it is first shown, and until
// the page has loaded: a browser may replace the history entry of a page that leaves while loading, and then Back
// from the sign-in page would skip this page and its fallback.
function whenReady(then: () => void): () => void {
  const ready = () => document.visibilityState === "visible" && document.readyState === "complete";
  if (ready()) {
    then();
    return () => {};
  }
  const onChange = () => {
    if (!ready()) return;
    stop();
    then();
  };
  function stop() {
    document.removeEventListener("visibilitychange", onChange);
    window.removeEventListener("load", onChange);
  }
  document.addEventListener("visibilitychange", onChange);
  window.addEventListener("load", onChange);
  return stop;
}

export function ApproveTv() {
  const session = useSession();
  const signedIn = session.status === "signed-in" || session.status === "sample";
  const [view, setView] = useState<View>(() => firstView(signedIn));
  const navigate = useNavigate();

  async function leave(code: string) {
    const left = await leaveToApprove(code, signedIn);
    if (left === "held") setView({ kind: "busy", code });
    if (left === "failed") setView(fallbackFor(code, null));
  }

  // Opening a TV's link: straight to the sign-in page, once the tab is in view.
  useEffect(() => {
    if (view.kind !== "leaving") return;
    const code = view.code;
    return whenReady(() => {
      if (takeLeaveOnce()) void leave(code);
    });
  }, [view]);

  // Shown again from the back-forward cache while leaving: nothing leaves again by itself; a press is needed.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setView((shown) => {
        if (shown.kind === "leaving" || (shown.kind === "fallback" && shown.leaving)) return fallbackFor(shown.code, null);
        if (shown.kind === "outcome" && shown.leaving) return fallbackFor(shown.device.code, null);
        return shown;
      });
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  // A code to look up, with a proof held for it: what the device says it is, before anything is approved.
  useEffect(() => {
    if (view.kind !== "busy") return;
    const code = view.code;
    let current = true;
    void findApproval(code).then((found) => {
      const next = viewOf(found, code);
      if (current) setView(next);
    });
    return () => {
      current = false;
    };
  }, [view]);

  function typed(text: string) {
    // Nothing submits again while a lookup or the trip to sign in is already running.
    if (view.kind === "busy" || view.kind === "leaving") return;
    const code = normalizeTvCode(text);
    if (code === null) {
      setView({ kind: "type-code", tries: view.kind === "type-code" ? view.tries + 1 : 1, code: text, alert: null });
      return;
    }
    keepTvCode(code);
    // The same code with its proof still held looks up again at once; any other code signs in for it first.
    if (heldCode() === code) {
      setView({ kind: "busy", code });
      return;
    }
    setView({ kind: "leaving", code });
    void leave(code);
  }

  function signInFromFallback(fallback: Extract<View, { kind: "fallback" }>) {
    setView({ ...fallback, leaving: true });
    void leave(fallback.code);
  }

  async function approveDevice(question: Extract<View, { kind: "question" }>) {
    const { device } = question;
    if (!navigator.onLine) {
      setView({ ...question, offline: true });
      return;
    }
    setView({ ...question, approving: true, offline: false });
    const result = await approve(device);
    // This browser's sign-in ended: as at the lookup.
    if (result.kind === "signed-out") {
      setView(fallbackFor(device.code, "sign-in-ended"));
      return;
    }
    if (result.kind === "code-ended") {
      setView(refusedCode(device.code, noDeviceAlert));
      return;
    }
    if (result.kind === "done" || result.kind === "no-answer") keepOutcome(result.kind, device);
    setView({ kind: "outcome", outcome: result, device, leaving: false });
  }

  function decline(device: TvDevice) {
    forgetProof();
    keepOutcome("declined", device);
    setView({ kind: "outcome", outcome: { kind: "declined" }, device, leaving: false });
  }

  function act(action: Action, outcome: Extract<View, { kind: "outcome" }>) {
    const { code } = outcome.device;
    if (action === "done") {
      forgetApproval();
      navigate("/");
      return;
    }
    forgetTvOutcome();
    if (action === "sign-in-afresh") {
      setView({ ...outcome, leaving: true });
      void signInAfresh(code);
      return;
    }
    if (action === "try-again") {
      // Try again looks the code up afresh while a proof is held; otherwise it waits for a press to sign in.
      setView(heldCode() === code ? { kind: "busy", code } : fallbackFor(code, null));
      return;
    }
    setView({ ...outcome, leaving: true });
    void leave(code);
  }

  switch (view.kind) {
    case "type-code":
      return <TypeCode tries={view.tries} code={view.code} alert={view.alert} onCode={typed} />;
    case "leaving":
      return <Leaving />;
    case "busy":
      return <Busy />;
    case "fallback":
      return (
        <Fallback
          message={view.message}
          expired={view.expired}
          leaving={view.leaving}
          signedIn={signedIn}
          onSignIn={() => signInFromFallback(view)}
        />
      );
    case "question":
      return (
        <Question
          device={view.device}
          account={view.account}
          again={view.again}
          approving={view.approving}
          offline={view.offline}
          onApprove={() => void approveDevice(view)}
          onDecline={() => decline(view.device)}
        />
      );
    case "outcome":
      return (
        <OutcomePage
          outcome={view.outcome}
          device={view.device}
          leaving={view.leaving}
          onAction={(action) => act(action, view)}
          onOpenDevices={forgetApproval}
        />
      );
  }
}
