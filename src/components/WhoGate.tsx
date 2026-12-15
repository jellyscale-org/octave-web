import { useEffect, useRef, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useLocation, useNavigate, useNavigationType } from "react-router";
import { choiceOf } from "../data/entries.ts";
import { ask, isAsking, setStillHere, takeReturningView, useWho, whoState } from "../data/who.ts";
import { words } from "../words.ts";
import { swallowRestOfPress } from "./menuDismiss.ts";

const idleMilliseconds = 30 * 60_000;
const warningMilliseconds = 20_000;
const questionPath = "/who";

// The question replaces the page at once, before the browser can keep a picture of it.
function askAtOnce() {
  flushSync(ask);
}

// A film playing doesn't count as idle; a paused one does.
function filmPlaying(): boolean {
  return Array.from(document.querySelectorAll("video")).some((video) => !video.paused && !video.ended);
}

// Thirty minutes without a press while no film plays, warned twenty seconds before.
// While the warning shows, any press only keeps going.
function useAskWhenIdle(counting: boolean) {
  useEffect(() => {
    if (!counting) return;
    let warning = 0;
    let question = 0;
    function restart() {
      window.clearTimeout(warning);
      window.clearTimeout(question);
      setStillHere(false);
      warning = window.setTimeout(() => {
        if (filmPlaying()) return restart();
        setStillHere(true);
        question = window.setTimeout(askAtOnce, warningMilliseconds);
      }, idleMilliseconds - warningMilliseconds);
    }
    function press(event: Event) {
      if (whoState().stillHere && (event.type === "keydown" || event.type === "pointerdown")) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.type === "pointerdown") swallowRestOfPress();
      }
      restart();
    }
    const types = ["keydown", "pointerdown", "wheel", "touchstart"];
    for (const type of types) window.addEventListener(type, press, { capture: true, passive: type === "wheel" || type === "touchstart" });
    restart();
    return () => {
      window.clearTimeout(warning);
      window.clearTimeout(question);
      setStillHere(false);
      for (const type of types) window.removeEventListener(type, press, { capture: true });
    };
  }, [counting]);
}

// The tab put away, the page left or brought back from the browser's cache: the question comes back.
function useAskWhenPutAway() {
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") askAtOnce();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) askAtOnce();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", askAtOnce);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", askAtOnce);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);
}

function StillHere() {
  return (
    <div className="still-here" role="alert">
      <h2 className="still-here__title">{words["who.stillHereTitle"]()}</h2>
      <p>{words["who.stillHereBody"]()}</p>
      <button className="button button--primary" type="button">{words["action.keepGoing"]()}</button>
    </div>
  );
}

// Back to the page and focus the same person left, or to the chosen page's heading.
function restoreAfterChoice() {
  const view = takeReturningView();
  queueMicrotask(() => {
    const keyed = view?.focusKey
      ? document.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(view.focusKey)}"]`)
      : null;
    const target = keyed ?? document.querySelector<HTMLElement>("#content h1") ?? document.getElementById("content");
    window.scrollTo({ top: view?.scrollY ?? 0, behavior: "instant" });
    target?.focus({ preventScroll: true });
  });
}

// What a shared browser shows: the question until someone chooses, and never a page from an earlier choice.
export function WhoGate({ question, children }: { question: ReactNode; children: ReactNode }) {
  const who = useWho();
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  // The router gives each arrival its own location; typed addresses all share one key.
  const checkedLocation = useRef<object | null>(null);
  const awaitingChoice = useRef(false);
  const asking = isAsking(who);
  // Back, Forward or an address to an entry not made under this choice draws Home instead, and becomes this
  // choice's. With nobody signed in there is no choice to keep apart, so Back returns to the page.
  const freshPop = navigationType === "POP" && checkedLocation.current !== null && checkedLocation.current !== location;
  const fromEarlierChoice = who.people.length > 0 && !asking && freshPop && choiceOf() !== who.choice;
  const onQuestion = location.pathname === questionPath;

  useAskWhenPutAway();
  useAskWhenIdle(!who.straight && who.chosen !== null);

  // After the router listens for addresses; until then the gate draws the question or nothing.
  useEffect(() => {
    if (asking) {
      awaitingChoice.current = true;
      checkedLocation.current = location;
      if (!onQuestion) navigate(questionPath, { replace: true });
      return;
    }
    if (fromEarlierChoice || (onQuestion && window.location.hash === `#${questionPath}`)) {
      navigate("/", { replace: true });
      return;
    }
    // Chosen, but the page asked for is still on its way.
    if (onQuestion) return;
    checkedLocation.current = location;
    if (!awaitingChoice.current) return;
    awaitingChoice.current = false;
    restoreAfterChoice();
  }, [asking, fromEarlierChoice, onQuestion, location, navigate]);

  if (asking) return question;
  if (fromEarlierChoice || onQuestion) return null;
  return (
    <>
      {children}
      {who.stillHere && <StillHere />}
    </>
  );
}
