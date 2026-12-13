import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { refusalWords } from "../components/ListStates.tsx";
import { useBackToTitle } from "../components/goBack.ts";
import { WholeScreenError } from "../components/States.tsx";
import { startSignIn } from "../signIn/session.ts";
import { words } from "../words.ts";

export interface Refusal {
  reason: string;
  action: string;
}

interface Problem {
  heading: string;
  body: string;
  // The way forward offered beside the way back, if any.
  offer?: "try-again" | "sign-in";
  // Whether the way back, not the offer, is the likely fix: the primary, with focus.
  backFirst?: boolean;
}

// The title by its name, or by its kind where the name can't be read.
function named(kind: string, title: string | undefined) {
  return { kind, titleNamed: title ? "yes" : "other", title: title ?? "" };
}

// The way forward a refusal's action gives: Sign in, or Try again where the same request may work again.
function offerOf(action: string): Problem["offer"] {
  if (action === "sign-in") return "sign-in";
  if (action === "retry" || action === "reload" || action === "play-again") return "try-again";
  return undefined;
}

// A refusal's words: only one saying this browser can't play it names the browser, and as it lasts the way back is
// the primary, with Try again beside it whatever its action; any other has its reason's words and its action.
function refusalProblem(refusal: Refusal, kind: string, title: string | undefined): Problem {
  if (refusal.reason === "device-cannot-play") {
    return {
      heading: words["reason.server.device-cannot-play.title"](named(kind, title)),
      body: words["reason.server.device-cannot-play.body"](),
      offer: "try-again",
      backFirst: true,
    };
  }
  if (refusal.reason === "title-not-found") {
    return { heading: words["reason.server.title-not-found.title"]({ kind }), body: words["reason.server.title-not-found.body"]() };
  }
  const { title: heading, body } = refusalWords(refusal.reason, refusal.action);
  return { heading, body, offer: offerOf(refusal.action) };
}

function problemOf({ kind, title, onRetry, refusal, unknownAnswer }: CantPlayProps): Problem {
  // Trying again gets the same answer, and the cause is this version, never the device.
  if (unknownAnswer) {
    return { heading: words["reason.octave.unknown-answer.title"](named(kind, title)), body: words["reason.octave.unknown-answer.body"]() };
  }
  if (refusal) return refusalProblem(refusal, kind, title);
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
}

function buttonClass(primary: boolean): string {
  return primary ? "button button--primary" : "button button--secondary";
}

// The whole-screen error on black: what went wrong and why, then the way forward where there is one and the way back
// to the title. The likely fix is the primary and takes focus; the screen never goes blank.
export function CantPlay(props: CantPlayProps) {
  const { back, onRetry, context } = props;
  const problem = problemOf(props);
  const offer = problem.offer === "try-again" && !onRetry ? undefined : problem.offer;
  const offerFirst = offer !== undefined && !problem.backFirst;
  const forward = useRef<HTMLButtonElement>(null);
  const leave = useRef<HTMLAnchorElement>(null);
  const backToTitle = useBackToTitle(back.to);
  useEffect(() => (offerFirst ? forward.current : leave.current)?.focus(), [offerFirst]);

  return (
    <div className="player__cant-play">
      <div className="sign-in__main sign-in__main--error">
        <WholeScreenError title={problem.heading} context={context} body={problem.body}>
          {offer === "try-again" && (
            <button ref={forward} className={buttonClass(offerFirst)} type="button" onClick={onRetry}>{words["action.tryAgain"]()}</button>
          )}
          {offer === "sign-in" && (
            <button ref={forward} className={buttonClass(offerFirst)} type="button" onClick={() => void startSignIn()}>{words["action.signIn"]()}</button>
          )}
          <Link ref={leave} className={buttonClass(!offerFirst)} to={back.to} onClick={backToTitle}>{back.name ?? back.word}</Link>
        </WholeScreenError>
      </div>
    </div>
  );
}
