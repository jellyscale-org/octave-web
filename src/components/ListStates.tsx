import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { ServerList } from "../data/serverLists.ts";
import { noticeWords } from "../signIn/noticeWords.ts";
import { startSignIn, useSession } from "../signIn/session.ts";
import { words } from "../words.ts";
import { ErrorLine, Placeholder } from "./States.tsx";
import { backWord, tabAddress, useGoBack } from "./goBack.ts";
import type { Tab } from "./openedFrom.ts";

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
  // Sign in is the way forward, and its button says so.
  if (action === "sign-in") return "";
  // Back is the only button a choose-another refusal offers, so its body says to choose something else.
  if (action === "choose-another") return words["reason.server.nothing-to-play.body"]({ kind: "other" });
  return words["reason.server.failed.body"]({ ...unnamed, repeated: "no" });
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
    case "permission-left-out":
      return { title: words["reason.server.permission-left-out.title"](), body: "" };
    case "sign-in-ended":
      return { title: words["reason.server.sign-in-ended.title"](), body: "" };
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

// Home is where the viewer chooses another title, so there choose-another says so instead of offering Back.
function nextStep(problem: Problem, onHome: boolean): NextStep {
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
      return onHome ? { sentence: words["reason.server.nothing-to-play.body"]({ kind: "other" }) } : { control: "back" };
    default:
      return { control: "try-again" };
  }
}

interface ListProblemProps {
  problem: Problem;
  // What failed, in the screen's own words ("Couldn't load your films."), followed by the action's sentence.
  failed: string;
  onRetry: () => void;
  // Try again was pressed and its answer hasn't come: the button waits, and the wait is heard.
  retrying?: boolean;
  // In place of the grid, in place of another part of the page, or after what is already shown, which stays.
  placement?: "grid" | "part" | "end";
  // On Home itself, where Back would lead nowhere new.
  onHome?: boolean;
  // The screen this list belongs to, which its Back opens when nothing of Octave lies behind: Home unless it says.
  backParent?: Tab;
}

// Each problem the server gives is said once, and again when a new one comes with the same words.
const sayings = new WeakMap<Problem, number>();
let said = 0;
function sayingOf(problem: Problem): number {
  const known = sayings.get(problem);
  if (known !== undefined) return known;
  said += 1;
  sayings.set(problem, said);
  return said;
}

// A list or part that failed: the alert icon, one line, and the way forward the refusal's action gives. In place of
// what failed it takes focus only when nothing has it, so a control the viewer is on keeps it; after what is shown it
// leaves focus where it is.
export function ListProblem({ problem, failed, onRetry, retrying = false, placement = "grid", onHome = false, backParent = "home" }: ListProblemProps) {
  const session = useSession();
  const goBack = useGoBack(tabAddress(backParent));
  const message = useRef<HTMLParagraphElement>(null);
  const control = useRef<HTMLButtonElement & HTMLAnchorElement>(null);
  // The sign-in this browser holds stays when the trip can't start, and says why above the button that asked for it.
  const [signInFailed, setSignInFailed] = useState(false);
  const notice = signInFailed && session.notice ? noticeWords(session.notice) : undefined;
  const { sentence, control: way } = nextStep(problem, onHome);
  const line = [failed, sentence].filter(Boolean).join(" ");
  const replacesGrid = placement === "grid";
  const takesFocus = placement !== "end";
  const shownWay = useRef(way);

  async function signIn() {
    if (await startSignIn()) return;
    setSignInFailed(true);
  }

  useEffect(() => {
    if (!takesFocus || document.activeElement !== document.body) return;
    (control.current ?? message.current)?.focus();
  }, [takesFocus]);

  // Another answer can change the way forward, taking away the control the viewer pressed: focus goes to the new
  // way forward, or to the line when there is none. Focus the viewer has elsewhere stays.
  useEffect(() => {
    if (shownWay.current === way) return;
    shownWay.current = way;
    if (document.activeElement !== document.body) return;
    (control.current ?? message.current)?.focus();
  }, [way]);

  return (
    <ErrorLine className="browse__state" line={line} saying={sayingOf(problem)} id={replacesGrid ? "browse-grid" : undefined} messageRef={message}>
      <span className="visually-hidden" role="status">{retrying ? words["state.loading"]() : ""}</span>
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
      {notice && (
        <p className="error-line__notice" role="alert">
          {notice.title} {notice.body}
        </p>
      )}
      {way === "sign-in" && (
        <button className="button button--secondary" type="button" ref={control} onClick={() => void signIn()}>
          {words["action.signIn"]()}
        </button>
      )}
      {way === "back" && (
        <Link className="button button--secondary" to={tabAddress(backParent)} ref={control} onClick={goBack}>
          {backWord(backParent)}
        </Link>
      )}
    </ErrorLine>
  );
}

// After the list's wait, placeholders in the grid's shape, which never shimmer: posters of the grid's size, each
// with its caption's lines, so the titles land where the placeholders were. Fewer make a short row at a list's end.
export function ListPlaceholders({ count = placeholderCount }: { count?: number }) {
  return (
    <div className="browse__grid" aria-hidden="true" data-placeholders="">
      <div className="browse__row browse__row--placeholders">
        {Array.from({ length: count }, (_, index) => (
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
