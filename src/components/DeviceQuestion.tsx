import { useEffect, useLayoutEffect, useRef } from "react";
import { signedInPerson } from "../data/people.ts";
import { personWords } from "../data/personWords.ts";
import { goStraight, returnAfterChoice } from "../data/who.ts";
import { answerDeviceQuestion } from "../signIn/session.ts";
import { words } from "../words.ts";

function askedForRoute(): string {
  const route = window.location.hash.slice(1);
  return route.startsWith("/") ? route : "/";
}

// Shared until answered: Others use it too, Decide later and Escape all lead to Who's watching?, then the page asked for.
function shared() {
  returnAfterChoice(askedForRoute());
  answerDeviceQuestion();
}

// Personal: the page asked for opens at once, with history. A browser that can't keep that stays shared.
function personal() {
  if (!goStraight(signedInPerson.id)) returnAfterChoice(askedForRoute());
  answerDeviceQuestion();
}

// Asked only in the page load right after a sign-in completes, before anything of the person shows.
export function DeviceQuestion() {
  const heading = useRef<HTMLHeadingElement>(null);
  const onlyMeHelp = personWords(signedInPerson).onlyMeHelp;

  // Focus starts on the heading, so no single press answers.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    heading.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") shared();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="who sign-in">
      <span className="who__brand" role="img" aria-label="Octave" />
      <main className="sign-in__main" id="content">
        <h1 className="who__title" tabIndex={-1} ref={heading}>{words["device.question"]()}</h1>
        <p className="sign-in__address">{words["device.questionHelp"]()}</p>
        <ul className="device-answers">
          <li>
            <button className="button button--primary device-answers__button" type="button" aria-describedby="only-me-help" onClick={personal}>
              {words["device.onlyMe"]()}
            </button>
            <p className="device-answers__help" id="only-me-help">{onlyMeHelp}</p>
          </li>
          <li>
            <button className="button button--secondary device-answers__button" type="button" aria-describedby="others-too-help" onClick={shared}>
              {words["device.othersToo"]()}
            </button>
            <p className="device-answers__help" id="others-too-help">{words["device.othersTooHelp"]()}</p>
          </li>
          <li>
            <button className="button button--quiet device-answers__button" type="button" aria-describedby="decide-later-help" onClick={shared}>
              {words["device.decideLater"]()}
            </button>
            <p className="device-answers__help" id="decide-later-help">{words["device.decideLaterHelp"]()}</p>
          </li>
        </ul>
      </main>
    </div>
  );
}
