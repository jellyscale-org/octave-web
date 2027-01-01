import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { refusalWords } from "../components/ListStates.tsx";
import { sizeName } from "../data/titleDetails.ts";
import { useBackToTitle } from "../components/goBack.ts";
import { WholeScreenError } from "../components/States.tsx";
import { startSignIn } from "../signIn/session.ts";
import { words } from "../words.ts";
import { limitSize } from "./howItPlays.ts";
import type { UnmetLimit } from "./playbackSessionTypes.ts";
import { clock } from "./time.ts";
import { serverAddress } from "./tooSlow.ts";
import type { Stop } from "./watchdog.ts";

export interface Refusal {
  reason: string;
  action: string;
  // Where the film stopped, in seconds, when the server stopped converting it.
  placeSeconds?: number;
  // The Picture limit that could not be met.
  unmet?: UnmetLimit;
}

interface Problem {
  heading: string;
  body: string;
  // The line above the heading, where the problem's own words put one.
  context?: string;
  // The way forward offered beside the way back, if any.
  offer?: "try-again" | "sign-in" | "choose-version" | "play-from" | "without-limit";
  // Where Play from plays again, as the offer's words give it.
  place?: string;
  // The way back's words where this problem has its own, unless the show's name is there to use.
  backWord?: string;
  // Whether the way back, not the offer, is the likely fix: the primary, with focus.
  backFirst?: boolean;
}

// The title by its name, or by its kind where the name can't be read.
function named(kind: string, title: string | undefined) {
  return { kind, titleNamed: title ? "yes" : "other", title: title ?? "" };
}

// The server can't convert it fast enough: the server is the cause, never the device, and the limit doesn't pass with
// time, so there is no Try again. Another version not tried in this play is the likely fix; with none, the way back.
function tooSlowProblem(kind: string, title: string | undefined, another: boolean): Problem {
  return {
    heading: words["reason.server.machines-too-slow.title"](named(kind, title)),
    body: words["reason.server.machines-too-slow.body"]({ ...serverAddress(window.location.host), another: another ? "yes" : "other" }),
    offer: another ? "choose-version" : undefined,
  };
}

// The server stopped converting the film as it played: the cause is the conversion falling behind, never the device, and
// the one fix is to play again from the place it stopped at.
function stoppedProblem(kind: string, title: string | undefined, placeSeconds: number): Problem {
  return {
    heading: words["reason.server.conversion-stopped.title"](named(kind, title)),
    body: words["reason.server.conversion-stopped.body"]({ kind, ...serverAddress(window.location.host) }),
    // A film with no readable name goes back by the plain Back; no page is called details.
    ...(!title && kind !== "episode" ? { backWord: words["action.back"]() } : {}),
    offer: "play-from",
    place: clock(placeSeconds),
  };
}

// The viewer's own limit can't be met: the way forward is this one play without it.
function unmetProblem({ limit, picked, plays }: UnmetLimit, kind: string, title: string | undefined): Problem {
  const filmSize = plays === undefined ? "" : sizeName(plays);
  return {
    heading: words["reason.server.picture-limit-not-met.title"](named(kind, title)),
    body: words["reason.server.picture-limit-not-met.body"]({ picked: picked ? "yes" : "other", size: limitSize(limit), known: filmSize ? "yes" : "other", filmSize }),
    offer: "without-limit",
  };
}

type PlayWords =
  | "machines-busy" | "cannot-convert-now" | "not-ready" | "unavailable" | "film-gone" | "film-unreadable"
  | "cannot-play-yet" | "version-not-found" | "rendition-unavailable" | "track-refused" | "film-changed" | "failed";

type PlayRefusal = { name: PlayWords; mayPass: boolean };

// The words Play has for a reason, and whether trying again may work. Any reason not here reads as failed.
const playRefusals = new Map<string, PlayRefusal>([
  ["machines-busy", { name: "machines-busy", mayPass: true }],
  ["cannot-convert-now", { name: "cannot-convert-now", mayPass: true }],
  ["not-ready", { name: "not-ready", mayPass: true }],
  ["unavailable", { name: "unavailable", mayPass: true }],
  ["film-gone", { name: "film-gone", mayPass: false }],
  ["film-unreadable", { name: "film-unreadable", mayPass: false }],
  ["cannot-play-yet", { name: "cannot-play-yet", mayPass: false }],
  ["version-not-found", { name: "version-not-found", mayPass: false }],
  ["rendition-unavailable", { name: "rendition-unavailable", mayPass: false }],
  ["track-unavailable", { name: "track-refused", mayPass: false }],
  ["track-not-found", { name: "track-refused", mayPass: false }],
  ["film-changed", { name: "film-changed", mayPass: false }],
]);
const playFailed: PlayRefusal = { name: "failed", mayPass: true };

// Reasons that keep the words they have everywhere in the app.
const ownWords: ReadonlySet<string> = new Set(["not-signed-in", "sign-in-ended", "invalid-request"]);

// The film stopped where it was playing, where that is known; a film whose file changed can be played again from there.
function playProblem(refusal: Refusal, kind: string, title: string | undefined, another: boolean): Problem {
  const { reason, placeSeconds } = refusal;
  const { name, mayPass } = playRefusals.get(reason) ?? playFailed;
  const stopped = name === "film-gone" && placeSeconds !== undefined;
  const problem: Problem = {
    heading: stopped ? words["reason.server.conversion-stopped.title"](named(kind, title)) : words[`reason.octave.play-${name}.title`](named(kind, title)),
    body: words[`reason.octave.play-${name}.body`]({ ...serverAddress(window.location.host), another: another ? "yes" : "other" }),
  };
  if (refusal.action === "sign-in") return { ...problem, offer: "sign-in" };
  if (mayPass) return { ...problem, offer: "try-again" };
  if (name === "film-changed" && placeSeconds !== undefined) return { ...problem, offer: "play-from", place: clock(placeSeconds) };
  if (name === "rendition-unavailable" && another) return { ...problem, offer: "choose-version" };
  return problem;
}

// A refusal's words: only one saying this device can't play it names the device, and as it lasts the way back is
// the primary, with Try again beside it whatever its action; any other has its reason's words and its action.
function refusalProblem(refusal: Refusal, kind: string, title: string | undefined, another: boolean): Problem {
  if (refusal.reason === "picture-limit-not-met" && refusal.unmet) return unmetProblem(refusal.unmet, kind, title);
  if (refusal.reason === "device-cannot-play") {
    return {
      heading: words["reason.server.device-cannot-play.title"](named(kind, title)),
      body: words["reason.server.device-cannot-play.body"](),
      offer: "try-again",
      backFirst: true,
    };
  }
  if (refusal.reason === "machines-too-slow") return tooSlowProblem(kind, title, another);
  if (refusal.reason === "conversion-stopped" && refusal.placeSeconds !== undefined) return stoppedProblem(kind, title, refusal.placeSeconds);
  // The account is already playing elsewhere: Try again from the same place is the way forward, never the device.
  if (refusal.reason === "account-stream-limit") {
    return {
      heading: words["reason.server.account-stream-limit.title"](named(kind, title)),
      body: words["reason.server.account-stream-limit.body"]({ address: window.location.host }),
      offer: "try-again",
    };
  }
  if (refusal.reason === "title-not-found") {
    return { heading: words["reason.server.title-not-found.title"]({ kind }), body: words["reason.server.title-not-found.body"]() };
  }
  if (ownWords.has(refusal.reason)) {
    const { title: heading, body } = refusalWords(refusal.reason, refusal.action);
    return { heading, body, offer: refusal.action === "sign-in" ? "sign-in" : undefined };
  }
  return playProblem(refusal, kind, title, another);
}

// The cause line says only what the player knew as it gave up.
function causeLine(stop: Stop): string {
  if (stop.cause === "not-ready") return words["player.cause.notReady"]();
  return words["player.cause.unknown"]();
}

// A film that passed the start or the stall bound: Try again resumes from the same place. With the device offline the
// heading names the lost connection to the signed-in server, and the title goes above it.
function stopProblem(stop: Stop, kind: string, title: string | undefined, context: string | undefined): Problem {
  if (stop.cause === "offline") {
    return {
      heading: words["reason.octave.lost-connection.title"]({ address: window.location.host }),
      body: words["reason.octave.lost-connection.body"]({ address: window.location.host }),
      context: context ?? title,
      offer: "try-again",
    };
  }
  if (stop.cause === "not-arriving") {
    const stopped = stop.bound === "start" ? words["reason.octave.not-starting.title"] : words["reason.octave.not-arriving.title"];
    return { heading: stopped(named(kind, title)), body: words["reason.octave.not-arriving.body"](serverAddress(window.location.host)), offer: "try-again" };
  }
  const heading = stop.bound === "start" ? words["reason.octave.not-starting.title"] : words["reason.octave.keeps-stopping.title"];
  return { heading: heading(named(kind, title)), body: causeLine(stop), offer: "try-again" };
}

function problemOf({ kind, title, context, onRetry, refusal, unknownAnswer, stop, onChooseVersion }: CantPlayProps): Problem {
  // Trying again gets the same answer, and the cause is this version, never the device.
  if (unknownAnswer) {
    return { heading: words["reason.octave.unknown-answer.title"](named(kind, title)), body: words["reason.octave.unknown-answer.body"]({ address: window.location.host }) };
  }
  if (refusal) return refusalProblem(refusal, kind, title, onChooseVersion !== undefined);
  if (stop) return stopProblem(stop, kind, title, context);
  if (!onRetry) {
    return { heading: words["reason.server.nothing-to-play.title"]({ kind }), body: words["reason.server.nothing-to-play.body"]({ kind }) };
  }
  return { heading: words["reason.octave.player-failed.title"]({ kind }), body: words["reason.octave.player-failed.body"](), offer: "try-again" };
}

interface CantPlayProps {
  kind: string;
  // The readable name the heading gives: a film's, or an episode's own.
  title?: string;
  // Where an episode sits: its show and place, above the heading.
  context?: string;
  back: { to: string; word: string; name?: string };
  // Asks again; offered only where trying again can help.
  onRetry?: () => void;
  refusal?: Refusal;
  // The server's Play answer is one this release does not understand.
  unknownAnswer?: boolean;
  // The bound the player gave up at, and what it knew of why.
  stop?: Stop;
  // Opens the title's page to choose a version this play hasn't tried; given only where there is one.
  onChooseVersion?: () => void;
  onPlayWithoutLimit?: () => void;
}

function buttonClass(primary: boolean): string {
  return primary ? "button button--primary" : "button button--secondary";
}

// The whole-screen error on black: what went wrong and why, then the way forward where there is one and the way back
// to the title. The likely fix is the primary and takes focus; the screen never goes blank.
export function CantPlay(props: CantPlayProps) {
  const { back, onRetry, onChooseVersion, context } = props;
  const problem = problemOf(props);
  const asksAgain = problem.offer === "try-again" || problem.offer === "play-from";
  const offer = asksAgain && !onRetry ? undefined : problem.offer;
  const offerFirst = offer !== undefined && !problem.backFirst;
  const forward = useRef<HTMLButtonElement>(null);
  const leave = useRef<HTMLAnchorElement>(null);
  const backToTitle = useBackToTitle(back.to);
  useEffect(() => (offerFirst ? forward.current : leave.current)?.focus(), [offerFirst]);

  return (
    <div className="player__cant-play">
      <div className="sign-in__main sign-in__main--error">
        <WholeScreenError title={problem.heading} context={problem.context ?? context} body={problem.body}>
          {offer === "try-again" && (
            <button ref={forward} className={buttonClass(offerFirst)} type="button" onClick={onRetry}>{words["action.tryAgain"]()}</button>
          )}
          {offer === "play-from" && problem.place !== undefined && (
            <button ref={forward} className={buttonClass(offerFirst)} type="button" onClick={onRetry}>{words["action.playFrom"]({ place: problem.place })}</button>
          )}
          {offer === "choose-version" && (
            <button ref={forward} className={buttonClass(offerFirst)} type="button" onClick={onChooseVersion}>{words["action.chooseAnotherVersion"]()}</button>
          )}
          {offer === "without-limit" && (
            <button ref={forward} className={buttonClass(offerFirst)} type="button" onClick={props.onPlayWithoutLimit}>{words["limit.playWithout"]()}</button>
          )}
          {offer === "sign-in" && (
            <button ref={forward} className={buttonClass(offerFirst)} type="button" onClick={() => void startSignIn()}>{words["action.signIn"]()}</button>
          )}
          <Link ref={leave} className={buttonClass(!offerFirst)} to={back.to} onClick={backToTitle}>{back.name ?? problem.backWord ?? back.word}</Link>
        </WholeScreenError>
      </div>
    </div>
  );
}
