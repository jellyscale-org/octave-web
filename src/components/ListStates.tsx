import { useEffect, useRef } from "react";
import { reasons } from "../contract/models.ts";
import type { BrowseKind } from "../data/browse.ts";
import type { ServerList } from "../data/serverLists.ts";
import { words } from "../words.ts";
import { ErrorLine, Placeholder } from "./States.tsx";
import { usePatience } from "./usePatience.ts";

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

const loadErrors = {
  films: words["error.loadFilms"],
  shows: words["error.loadShows"],
  continue: words["error.loadContinue"],
};

// What the list holds: a kind of title, or Home's Continue watching.
export type ListKind = BrowseKind | "continue";

function problemWords(problem: Problem, kind: ListKind): ProblemWords {
  if (problem.status === "failed") {
    const title = loadErrors[kind]();
    return { title, body: words["reason.server.failed.body"]({ ...unnamed, repeated: "no" }) };
  }
  return refusalWords(problem.reason, problem.action);
}

export function canRetry(problem: Problem): boolean {
  return problem.status === "failed" || problem.action === "retry" || problem.action === "reload";
}

interface ListProblemProps {
  problem: Problem;
  kind: ListKind;
  onRetry: () => void;
  // In place of the grid, or after the pages already shown, which stay.
  placement?: "grid" | "end";
}

// An error replaces the grid with the reason's words and Try again, which takes focus; with nothing to try again,
// the message takes it. After pages already shown it is announced and leaves focus where the viewer is.
export function ListProblem({ problem, kind, onRetry, placement = "grid" }: ListProblemProps) {
  const message = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { title, body } = problemWords(problem, kind);
  const retry = canRetry(problem);
  const replacesGrid = placement === "grid";

  useEffect(() => {
    if (!replacesGrid) return;
    (button.current ?? message.current)?.focus();
  }, [replacesGrid]);

  return (
    <ErrorLine className="browse__state" line={`${title} ${body}`} id={replacesGrid ? "browse-grid" : undefined} tabIndex={-1} role="alert" ref={message}>
      {retry && (
        <button className="button button--secondary" type="button" ref={button} onClick={onRetry}>
          {words["action.tryAgain"]()}
        </button>
      )}
    </ErrorLine>
  );
}

// Nothing shows for a moment, then placeholders in the grid's shape, which never shimmer: posters of the grid's size,
// each with its caption's lines, so the titles land where the placeholders were.
export function ListPlaceholders() {
  const shown = usePatience();
  if (!shown) return null;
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
