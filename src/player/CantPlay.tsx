import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { refusalWords } from "../components/ListStates.tsx";
import { WholeScreenError } from "../components/States.tsx";
import { words } from "../words.ts";

export interface Refusal {
  reason: string;
  action: string;
}

interface Problem {
  heading: string;
  body: string;
  // Whether Try again is offered beside the way back.
  retry: boolean;
}

// The title by its name, or by its kind where the name can't be read.
function named(kind: string, title: string | undefined) {
  return { kind, titleNamed: title ? "yes" : "other", title: title ?? "" };
}

// Retrying helps only where the action says the same request may work again.
function canRetry(action: string): boolean {
  return action === "retry" || action === "reload" || action === "play-again";
}

// A refusal's words: only one saying this browser can't play it names the browser, and offers Try again whatever its
// action; any other has its reason's words, and an unknown reason the general ones with its action's sentence.
function refusalProblem(refusal: Refusal, kind: string, title: string | undefined): Problem {
  if (refusal.reason === "device-cannot-play") {
    return {
      heading: words["reason.server.device-cannot-play.title"](named(kind, title)),
      body: words["reason.server.device-cannot-play.body"](),
      retry: true,
    };
  }
  if (refusal.reason === "title-not-found") {
    return { heading: words["reason.server.title-not-found.title"]({ kind }), body: words["reason.server.title-not-found.body"](), retry: false };
  }
  const { title: heading, body } = refusalWords(refusal.reason, refusal.action);
  return { heading, body, retry: canRetry(refusal.action) };
}

function problemOf({ kind, title, onRetry, refusal, unknownAnswer }: CantPlayProps): Problem {
  // Trying again gets the same answer, and the cause is this version, never the device.
  if (unknownAnswer) {
    return { heading: words["reason.octave.unknown-answer.title"](named(kind, title)), body: words["reason.octave.unknown-answer.body"](), retry: false };
  }
  if (refusal) return refusalProblem(refusal, kind, title);
  if (!onRetry) {
    return { heading: words["reason.server.nothing-to-play.title"]({ kind }), body: words["reason.server.nothing-to-play.body"]({ kind }), retry: false };
  }
  return { heading: words["reason.octave.player-failed.title"]({ kind }), body: words["reason.octave.player-failed.body"](), retry: true };
}

interface CantPlayProps {
  kind: string;
  // The title's readable name, where there is one.
  title?: string;
  back: { to: string; word: string; name?: string };
  // Asks again; offered only where trying again can help.
  onRetry?: () => void;
  refusal?: Refusal;
  // The server's Play answer is one this release does not understand.
  unknownAnswer?: boolean;
}

// The whole-screen error on black: what went wrong and why, then Try again where it can help and the way back to the
// title, the primary. Try again takes focus where it is offered, otherwise the way back; the screen never goes blank.
export function CantPlay(props: CantPlayProps) {
  const { back, onRetry } = props;
  const problem = problemOf(props);
  const retry = useRef<HTMLButtonElement>(null);
  const leave = useRef<HTMLAnchorElement>(null);
  useEffect(() => (retry.current ?? leave.current)?.focus(), []);

  return (
    <div className="player__cant-play">
      <div className="sign-in__main sign-in__main--error">
        <WholeScreenError title={problem.heading} body={problem.body}>
          {problem.retry && onRetry && (
            <button ref={retry} className="button button--secondary" type="button" onClick={onRetry}>{words["action.tryAgain"]()}</button>
          )}
          <Link ref={leave} className="button button--primary" to={back.to}>{back.name ?? back.word}</Link>
        </WholeScreenError>
      </div>
    </div>
  );
}
