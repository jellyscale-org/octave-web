import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { reasons } from "../contract/models.ts";
import type { ServerList } from "../data/serverLists.ts";
import { startSignIn } from "../signIn/session.ts";
import { words } from "../words.ts";
import { ErrorLine, Placeholder } from "./States.tsx";

// The server's name isn't known on the web yet, so every sentence uses its general form.
const unnamed = { serverNamed: "other", serverName: "" };
const placeholderCount = 12;

type Problem = Extract<ServerList, { status: "refused" | "failed" }>;

export interface ProblemWords {
  title: string;
  body: string;
}

function actionSentence(action: string): string {
  if (action === "ask-operator") return words["reason.action.ask-operator.sentence"](unnamed);
  if (action === "check-address") return words["reason.action.check-address.sentence"](unnamed);
  if (action === "update-app") return words["reason.action.update-app.sentence"]();
  // Back is the only button a choose-another refusal offers, so its body says to choose something else.
  if (action === "choose-another") return words["reason.server.nothing-to-play.body"]({ kind: "other" });
  return words["reason.server.failed.body"]({ ...unnamed, repeated: "no" });
}

// Whether the pinned contract names this reason; one it does not name gets the general message instead.
export function knownReason(reason: string): boolean {
  return (reasons as readonly string[]).includes(reason);
}

// The general words for a reason this release does not know, with the sentence its action adds.
export function unknownReasonWords(action: string): ProblemWords {
  return { title: words["reason.octave.unknown-reason.title"](unnamed), body: actionSentence(action) };
}

// The reason's own words where it has them; any other reason gets the general message and its action.
export function refusalWords(reason: string, action: string): ProblemWords {
  switch (reason) {
    case "failed":
      return { title: words["reason.server.failed.title"](unnamed), body: words["reason.server.failed.body"]({ ...unnamed, repeated: "no" }) };
    case "invalid-request":
      return { title: words["reason.server.invalid-request.title"](), body: words["reason.server.invalid-request.body"]() };
    case "not-signed-in":
      return { title: words["reason.server.not-signed-in.title"](unnamed), body: words["reason.server.not-signed-in.body"]() };
    case "wrong-origin":
      return { title: words["reason.server.wrong-origin.title"](unnamed), body: words["reason.server.wrong-origin.body"](unnamed) };
    default:
      return unknownReasonWords(action);
  }
}

export function canRetry(problem: Problem): boolean {
  return problem.status === "failed" || problem.action === "retry" || problem.action === "reload";
}

// What the viewer can do next, as the refusal's action says (an action this release doesn't know reads as retry):
// a sentence where only words can help, and a control where the viewer can act.
interface NextStep {
  sentence?: string;
  control?: "try-again" | "sign-in" | "back";
}

function nextStep(problem: Problem): NextStep {
  if (problem.status === "failed") return { control: "try-again" };
  switch (problem.action) {
    case "ask-operator":
      return { sentence: words["reason.action.ask-operator.sentence"](unnamed) };
    case "check-address":
      return { sentence: words["reason.action.check-address.sentence"](unnamed) };
    case "update-app":
      return { sentence: words["reason.action.update-app.sentence"]() };
    case "sign-in":
      return { control: "sign-in" };
    case "choose-another":
      return { control: "back" };
    default:
      return { control: "try-again" };
  }
}

interface ListProblemProps {
  problem: Problem;
  // What failed, in the screen's own words ("Couldn't load your films."), followed by the action's sentence.
  failed: string;
  onRetry: () => void;
  // Try again was pressed and its answer hasn't come: the line says so and the button waits.
  retrying?: boolean;
  // In place of the grid, or after what is already shown, which stays.
  placement?: "grid" | "end";
}

// A list that failed: the alert icon, one line, and the way forward the refusal's action gives. In place of the
// grid it takes focus only when nothing has it, so a control the viewer is on keeps it; after what is shown it
// leaves focus where it is.
export function ListProblem({ problem, failed, onRetry, retrying = false, placement = "grid" }: ListProblemProps) {
  const message = useRef<HTMLParagraphElement>(null);
  const control = useRef<HTMLButtonElement & HTMLAnchorElement>(null);
  const { sentence, control: way } = nextStep(problem);
  const line = retrying ? words["state.loading"]() : [failed, sentence].filter(Boolean).join(" ");
  const replacesGrid = placement === "grid";

  useEffect(() => {
    if (!replacesGrid || document.activeElement !== document.body) return;
    (control.current ?? message.current)?.focus();
  }, [replacesGrid]);

  return (
    <ErrorLine className="browse__state" line={line} id={replacesGrid ? "browse-grid" : undefined} messageRef={message}>
      {way === "try-again" && (
        <button
          className="button button--secondary"
          type="button"
          ref={control}
          aria-disabled={retrying || undefined}
          onClick={retrying ? undefined : onRetry}
        >
          {words["action.tryAgain"]()}
        </button>
      )}
      {way === "sign-in" && (
        <button className="button button--secondary" type="button" ref={control} onClick={() => void startSignIn()}>
          {words["action.signIn"]()}
        </button>
      )}
      {way === "back" && (
        <Link className="button button--secondary" to="/" ref={control}>
          {words["action.back"]()}
        </Link>
      )}
    </ErrorLine>
  );
}

// After the list's wait, placeholders in the grid's shape, which never shimmer: posters of the grid's size, each
// with its caption's lines, so the titles land where the placeholders were.
export function ListPlaceholders() {
  return (
    <div className="browse__grid" aria-hidden="true" data-placeholders="">
      <div className="browse__row browse__row--placeholders">
        {Array.from({ length: placeholderCount }, (_, index) => (
          <div className="browse__item" key={index}>
            <span className="poster-card">
              <span className="picture picture--poster" />
              <span className="poster-card__caption">
                <Placeholder className="placeholder--title" />
                <Placeholder className="placeholder--year" />
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
