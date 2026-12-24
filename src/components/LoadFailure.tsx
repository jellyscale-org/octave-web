import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { knownCard } from "../data/serverLists.ts";
import { untrusted } from "../data/untrusted.ts";
import { words } from "../words.ts";
import { backWord, tabAddress, titlePageBehind, useBackToTitle, useGoBack } from "./goBack.ts";
import { parentOf, type Tab } from "./openedFrom.ts";
import { reloadIfServerAnswers } from "./reload.ts";
import { FaintWordmark, WholeScreenError } from "./States.tsx";
import { TitleBack } from "./TitleBack.tsx";

interface LoadFailureProps {
  heading: string;
  back: { to: string; word: string };
  onBack: (press?: MouseEvent) => void;
}

// A screen whose code didn't arrive: what failed, then Try again, which loads the page anew, and Back.
// It never saves the view into history, so the loaded page finds the place this entry already holds.
function LoadFailure({ heading, back, onBack }: LoadFailureProps) {
  const [asking, setAsking] = useState(false);
  const [unanswered, setUnanswered] = useState(0);
  const retry = useRef<HTMLButtonElement>(null);
  // It starts at its top, wherever the screen before it was scrolled to.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    retry.current?.focus({ preventScroll: true });
  }, []);

  async function tryAgain() {
    setAsking(true);
    const outcome = await reloadIfServerAnswers();
    if (outcome === "reloading") return;
    setAsking(false);
    // A server that answered, if only with an error, shows this device is online.
    setUnanswered((count) => (outcome === "no-answer" ? count + 1 : 0));
  }

  // Drawn anew for each try without an answer, so it is announced each time.
  const check = unanswered > 0 ? <span key={unanswered}>{words["error.checkOnline"]()}</span> : undefined;
  return (
    <>
      <WholeScreenError title={heading} body={check}>
        <button
          className="button button--primary"
          type="button"
          ref={retry}
          aria-disabled={asking || undefined}
          onClick={asking ? undefined : () => void tryAgain()}
        >
          {words["action.tryAgain"]()}
        </button>
        <Link className="button button--secondary" to={back.to} onClick={onBack}>{back.word}</Link>
      </WholeScreenError>
      <span className="visually-hidden" role="status">{asking ? words["state.loading"]() : ""}</span>
    </>
  );
}

// Inside the app's page: the faint wordmark, and Back to the screen's parent.
function AppScreenFailure({ heading, parent, children }: { heading: string; parent: Tab; children?: ReactNode }) {
  const goBack = useGoBack(tabAddress(parent));
  return (
    <div className="sign-in__main sign-in__main--error">
      {children}
      <FaintWordmark />
      <LoadFailure heading={heading} back={{ to: tabAddress(parent), word: backWord(parent) }} onBack={goBack} />
    </div>
  );
}

export function TitleLoadFailure() {
  const { titleId = "" } = useParams();
  const parent = parentOf(knownCard(titleId)?.kind);
  return (
    <AppScreenFailure heading={words["error.loadTitle"]()} parent={parent}>
      <TitleBack parent={parent} />
    </AppScreenFailure>
  );
}

export function SettingsLoadFailure() {
  return <AppScreenFailure heading={words["error.loadSettings"]()} parent="account" />;
}

// On the player's black, as Can't play is. Back goes to the title, or to the title's page it was opened from, and
// says the name where it is known.
export function PlayerLoadFailure() {
  const { titleId = "" } = useParams();
  const address = `/title/${titleId}`;
  const behind = titlePageBehind();
  const goBack = useGoBack(address);
  const backToTitle = useBackToTitle(address);
  const name = untrusted(behind ?? knownCard(titleId)?.name);
  const word = name ? words["action.backToTitle"]({ title: name }) : words["action.backToDetails"]();
  return (
    <div className="player__cant-play">
      <div className="sign-in__main sign-in__main--error">
        <LoadFailure
          heading={words["error.loadPlayer"]()}
          back={{ to: address, word }}
          onBack={behind === undefined ? backToTitle : goBack}
        />
      </div>
    </div>
  );
}
