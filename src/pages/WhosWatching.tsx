import { useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { AddProfileDialog } from "../components/AddProfileDialog.tsx";
import { useFocusOnNavigate } from "../components/focus.ts";
import { backWord, useGoBack } from "../components/goBack.ts";
import { Icon } from "../components/Icons.tsx";
import { PersonDisc, useTabBar } from "../components/TabBar.tsx";
import { currentPerson, type Profile } from "../data/people.ts";
import { personWords } from "../data/personWords.ts";
import { useViewer } from "../data/viewer.tsx";
import { devicesRoute } from "../signIn/arrival.ts";
import { selectProfile, stopAskingWho, switchingProfile, useProfiles } from "../signIn/profiles.ts";
import { useSession } from "../signIn/session.ts";
import { words } from "../words.ts";

// Under 600 px it is pushed from the person's page, with Back to it beside the heading.
function WhoBack() {
  const goBack = useGoBack("/account");
  const name = backWord("account");
  return (
    <Link className="icon-button whos__back" to="/account" aria-label={name} title={name} onClick={goBack}>
      <Icon name="back" />
    </Link>
  );
}

// Who's watching?: the account's profiles as discs, Add a profile last. It asks after a new sign-in to an account with
// two or more profiles, and under 600 px it is where the person's page switches profile. Choosing one opens Home as it.
export function WhosWatching({ afterSignIn = false }: { afterSignIn?: boolean }) {
  const heading = useFocusOnNavigate();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const viewer = useViewer();
  const narrow = useTabBar();
  const { list } = useProfiles();
  const { accountName } = useSession();
  const [adding, setAdding] = useState(false);
  // The disc focused once the dialog has closed: the profile it added, or Add a profile again.
  const [focusAfter, setFocusAfter] = useState<string | null>(null);
  const area = useRef<HTMLUListElement>(null);

  // Asked after a sign-in, it is the first thing shown: nothing navigated here to place focus.
  useLayoutEffect(() => {
    if (afterSignIn) heading.current?.focus({ preventScroll: true });
  }, [afterSignIn, heading]);

  useLayoutEffect(() => {
    if (focusAfter === null) return;
    area.current?.querySelector<HTMLElement>(`[data-profile="${CSS.escape(focusAfter)}"]`)?.focus();
    setFocusAfter(null);
  }, [focusAfter]);

  // While a switch is out, nothing more is chosen. The profile in use opens Home in place of this page, as a switch does.
  async function choose(profile: Profile) {
    // Asked on the way to the devices list, the answer goes there; anywhere else it opens Home.
    const toDevices = `${pathname}${search}` === devicesRoute;
    if (switchingProfile()) return;
    if (profile.id === currentPerson()?.id) {
      stopAskingWho();
      if (!toDevices) navigate("/", { replace: true });
      return;
    }
    const outcome = await selectProfile(profile, toDevices ? devicesRoute : "/");
    if (outcome === "failed") viewer.notify(words["profile.switchFailed"]());
  }

  return (
    <div className={afterSignIn ? "whos whos--asked" : "whos"}>
      <div className="whos__bar">
        {narrow && !afterSignIn && <WhoBack />}
        <h1 className="whos__heading" tabIndex={-1} ref={heading}>{words["profile.whosWatching"]()}</h1>
      </div>
      <ul className="whos__profiles" ref={area}>
        {list.map((profile) => (
          <li key={profile.id}>
            <button className="whos__profile" type="button" data-profile={profile.id} onClick={() => void choose(profile)}>
              <PersonDisc person={profile} className="person-disc--large" />
              <span className="whos__name"><bdi>{personWords(profile, accountName).name}</bdi></span>
            </button>
          </li>
        ))}
        <li>
          <button className="whos__profile" type="button" data-profile="add-profile" onClick={() => setAdding(true)}>
            <span className="person-disc person-disc--large person-disc--add" aria-hidden="true"><Icon name="add" /></span>
            <span className="whos__name">{words["profile.add"]()}</span>
          </button>
        </li>
      </ul>
      {adding && (
        <AddProfileDialog
          onClose={(added) => {
            setAdding(false);
            setFocusAfter(added?.id ?? "add-profile");
          }}
        />
      )}
    </div>
  );
}
