import { useRef } from "react";
import { Link } from "react-router";
import { useFocusOnNavigate } from "../components/focus.ts";
import { Icon } from "../components/Icons.tsx";
import { useLeaving } from "../components/Leaving.tsx";
import { PersonDisc } from "../components/TabBar.tsx";
import { personWords } from "../data/personWords.ts";
import { useCurrentPerson } from "../data/people.ts";
import { words } from "../words.ts";

// The person's page, which their tab opens under 600 px: who is watching and where, then Settings, then set apart Use
// another address and Sign out. Nothing on it says "server".
export function Person() {
  const heading = useFocusOnNavigate();
  const person = useCurrentPerson();
  const name = person ? personWords(person).name : words["who.thisAccount"]();
  const opener = useRef<HTMLButtonElement | null>(null);
  const leaving = useLeaving(() => opener.current?.focus({ preventScroll: true }));

  return (
    <div className="person">
      <div className="person__head">
        <PersonDisc person={person} className="person-disc--large" />
        <div className="person__who">
          <h1 className="person__name" tabIndex={-1} ref={heading}><bdi>{name}</bdi></h1>
          <p className="person__address"><bdi>{window.location.host}</bdi></p>
        </div>
      </div>
      <ul className="person__rows">
        <li>
          <Link className="person__row" to="/settings" data-focus-key="account/settings">
            {words["nav.settings"]()}
            <Icon name="caret-right" />
          </Link>
        </li>
      </ul>
      <ul className="person__rows person__rows--apart">
        <li>
          <button
            className="person__row person__row--quiet"
            type="button"
            data-focus-key="account/use-another-address"
            onClick={(event) => {
              opener.current = event.currentTarget;
              leaving.changeServer();
            }}
          >
            {words["action.useAnotherAddress"]()}
          </button>
        </li>
        <li>
          <button
            className="person__row person__row--quiet"
            type="button"
            data-focus-key="account/sign-out"
            onClick={(event) => {
              opener.current = event.currentTarget;
              leaving.confirmSignOut();
            }}
          >
            {words["action.signOut"]()}
          </button>
        </li>
      </ul>
      {leaving.layer}
    </div>
  );
}
