import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { useNavigate } from "react-router";
import type { Profile } from "../data/people.ts";
import { personWords } from "../data/personWords.ts";
import { useViewer } from "../data/viewer.tsx";
import { choose, goStraight, useWho } from "../data/who.ts";
import { signOut, useSession } from "../signIn/session.ts";
import { words } from "../words.ts";
import { GoStraightConfirm } from "./GoStraightConfirm.tsx";
import { SignOutFailed } from "./AccountMenu.tsx";
import { SignOutConfirm } from "./SignOutConfirm.tsx";
import { Icon } from "./Icons.tsx";
import type { MenuPoint } from "./menuPlacement.ts";
import { pointBelow, ProfileMenu, type ProfileMenuItem } from "./ProfileMenu.tsx";

const holdMilliseconds = 500;
const moveTolerance = 10;

interface OpenMenu {
  person: Profile;
  point: MenuPoint;
  byPointer: boolean;
  opener: HTMLElement | null;
}

interface PlateProps {
  person: Profile;
  menuOpen: boolean;
  onChoose: () => void;
  onMenu: (point: MenuPoint, byPointer: boolean, opener: HTMLElement | null) => void;
}

// A person's initial and name, then their Options. Holding, right-click and the menu key open the same menu.
function PersonPlate({ person, menuOpen, onChoose, onMenu }: PlateProps) {
  const said = personWords(person);
  const nameButton = useRef<HTMLButtonElement>(null);
  const options = useRef<HTMLButtonElement>(null);
  const hold = useRef<number | null>(null);
  const holdStart = useRef({ x: 0, y: 0 });

  function stopHold() {
    document.removeEventListener("scroll", stopHold, true);
    if (hold.current === null) return;
    window.clearTimeout(hold.current);
    hold.current = null;
  }

  function onPointerDown(event: PointerEvent<HTMLLIElement>) {
    if (event.pointerType !== "touch") return;
    const start = { x: event.clientX, y: event.clientY };
    holdStart.current = start;
    document.addEventListener("scroll", stopHold, true);
    hold.current = window.setTimeout(() => {
      hold.current = null;
      onMenu({ x: start.x, y: start.y, flipY: start.y }, true, nameButton.current);
    }, holdMilliseconds);
  }

  function onPointerMove(event: PointerEvent<HTMLLIElement>) {
    if (hold.current === null) return;
    const moved = Math.hypot(event.clientX - holdStart.current.x, event.clientY - holdStart.current.y);
    if (moved > moveTolerance) stopHold();
  }

  function onContextMenu(event: MouseEvent<HTMLLIElement>) {
    if (event.shiftKey) return;
    event.preventDefault();
    if (menuOpen) return;
    // Some browsers send this for a held finger, before or instead of the timed hold.
    const held = hold.current !== null;
    stopHold();
    const point = held ? holdStart.current : { x: event.clientX, y: event.clientY };
    onMenu({ x: point.x, y: point.y, flipY: point.y }, true, nameButton.current);
  }

  function onNameKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
    event.preventDefault();
    onMenu(pointBelow(nameButton.current), false, nameButton.current);
  }

  return (
    <li
      className="who-person"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stopHold}
      onPointerCancel={stopHold}
      onContextMenu={onContextMenu}
    >
      <button className="who-person__choose" type="button" ref={nameButton} onClick={onChoose} onKeyDown={onNameKeyDown}>
        <span className="who-person__initial" aria-hidden="true">{said.initial ?? <Icon name="account" />}</span>
        {/* The box takes the interface's direction, so its room for Options stays on Options' side whatever the name's script. */}
        <span className="who-person__name"><bdi>{said.name}</bdi></span>
      </button>
      <button
        className="icon-button who-person__options"
        type="button"
        ref={options}
        aria-label={said.options}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => onMenu(pointBelow(options.current), false, options.current)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown") return;
          event.preventDefault();
          onMenu(pointBelow(options.current), false, options.current);
        }}
      >
        <Icon name="more" />
      </button>
    </li>
  );
}

// Nothing of anyone's library shows here: only the names signed in on this browser.
export function WhosWatching() {
  const who = useWho();
  const viewer = useViewer();
  const navigate = useNavigate();
  const heading = useRef<HTMLHeadingElement>(null);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [confirming, setConfirming] = useState<{ person: Profile; opener: HTMLElement | null } | null>(null);
  const [signingOut, setSigningOut] = useState<{ person: Profile; opener: HTMLElement | null } | null>(null);
  const [signOutFailed, setSignOutFailed] = useState<{ person: Profile; opener: HTMLElement | null } | null>(null);
  const canSignOut = useSession().status === "signed-in";
  const onlyOne = who.people.length === 1;

  // As on any page Octave loads, focus starts on the heading, so a stray Enter chooses nobody.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    heading.current?.focus({ preventScroll: true });
  }, []);

  function start(person: Profile, withOthers: boolean) {
    const back = choose(person.id, withOthers);
    navigate(back?.path ?? "/", { replace: true });
  }

  function closeMenu() {
    menu?.opener?.focus({ preventScroll: true });
    setMenu(null);
  }

  function itemsFor(open: OpenMenu): ProfileMenuItem[] {
    const said = personWords(open.person);
    const items: ProfileMenuItem[] = [{
      id: "with-others",
      label: words["who.withOthers"](),
      help: said.withOthersHelp,
      onSelect: () => start(open.person, true),
    }];
    if (onlyOne) {
      items.push({
        id: "go-straight",
        label: said.goStraight,
        help: said.goStraightHelp,
        onSelect: () => {
          setMenu(null);
          setConfirming({ person: open.person, opener: open.opener });
        },
      });
    }
    if (!canSignOut) return items;
    items.push({
      id: "sign-out",
      label: words["action.signOut"](),
      onSelect: () => {
        setMenu(null);
        setSigningOut({ person: open.person, opener: open.opener });
      },
    });
    return items;
  }

  function cancelGoingStraight() {
    confirming?.opener?.focus({ preventScroll: true });
    setConfirming(null);
  }

  function confirmGoingStraight(person: Profile) {
    if (!goStraight(person.id)) {
      viewer.notify(`${words["reason.octave.octave-failed.title"]()} ${words["reason.octave.octave-failed.body"]()}`);
      cancelGoingStraight();
      return;
    }
    viewer.notify(personWords(person).toastGoingStraight);
    navigate("/", { replace: true });
  }

  return (
    <div className="who">
      <span className="who__brand" role="img" aria-label="Octave" />
      <main className="who__main" id="content">
        <h1 className="who__title" id="who-title" tabIndex={-1} ref={heading}>{words["who.title"]()}</h1>
        <ul className="who__people" aria-labelledby="who-title">
          {who.people.map((person) => (
            <PersonPlate
              key={person.id}
              person={person}
              menuOpen={menu?.person.id === person.id}
              onChoose={() => start(person, false)}
              onMenu={(point, byPointer, opener) => setMenu({ person, point, byPointer, opener })}
            />
          ))}
        </ul>
        <div className="who__notes">
          <p>{words["who.hint"]()}</p>
          <p>{words["who.noLock"]()}</p>
          <p>{words["who.withOthersSaved"]()}</p>
        </div>
      </main>
      {menu && (
        <ProfileMenu
          name={personWords(menu.person).options}
          items={itemsFor(menu)}
          point={menu.point}
          byPointer={menu.byPointer}
          onClose={closeMenu}
        />
      )}
      {confirming && (
        <GoStraightConfirm
          person={confirming.person}
          onCancel={cancelGoingStraight}
          onConfirm={() => confirmGoingStraight(confirming.person)}
        />
      )}
      {signingOut && (
        <SignOutConfirm
          shared
          onCancel={() => {
            signingOut.opener?.focus({ preventScroll: true });
            setSigningOut(null);
          }}
          onConfirm={() => {
            const attempt = signingOut;
            setSigningOut(null);
            void signOut().then((confirmed) => {
              if (!confirmed) setSignOutFailed(attempt);
            });
          }}
        />
      )}
      {signOutFailed && (
        <SignOutFailed
          onCancel={() => {
            const attempt = signOutFailed;
            setSignOutFailed(null);
            setSigningOut(attempt);
          }}
          onRetry={() => {
            const attempt = signOutFailed;
            void signOut().then((confirmed) => {
              if (confirmed) setSignOutFailed(null);
              else setSignOutFailed({ ...attempt });
            });
          }}
        />
      )}
    </div>
  );
}
