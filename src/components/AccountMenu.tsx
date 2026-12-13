import { useRef, useState, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router";
import type { Profile } from "../data/people.ts";
import { personWords } from "../data/personWords.ts";
import { useViewer } from "../data/viewer.tsx";
import { askEachTime, goStraight, historyOf, setShown, switchProfile, useWho, type WhoState } from "../data/who.ts";
import { approvalRoute } from "../signIn/arrival.ts";
import { signOut, useSession } from "../signIn/session.ts";
import { forgetApproval } from "../signIn/tvApproval.ts";
import { words } from "../words.ts";
import { GoStraightConfirm } from "./GoStraightConfirm.tsx";
import { SignOutConfirm } from "./SignOutConfirm.tsx";
import { Icon } from "./Icons.tsx";
import type { MenuPoint } from "./menuPlacement.ts";
import { pointBelow, ProfileMenu, type ProfileMenuItem } from "./ProfileMenu.tsx";

// What a change can hold still: each of the page's sections in view under the top bar, in order, then the page.
function anchors(): HTMLElement[] {
  const content = document.getElementById("content");
  if (!content) return [];
  const barFoot = document.querySelector(".header")?.getBoundingClientRect().bottom ?? 0;
  const inView = Array.from(content.querySelectorAll("section")).filter((section) => section.getBoundingClientRect().bottom > barFoot);
  return [...inView, content];
}

// Hiding or showing history keeps the viewer's place: the first section in view that is still there afterward, else
// the page, stays where it stood, as the line under the header or rows above it, such as Home's lead, come or go.
export function keepInPlace(change: () => void) {
  const before = anchors().map((element) => ({ element, top: element.getBoundingClientRect().top }));
  flushSync(change);
  const kept = before.find(({ element }) => element.isConnected);
  if (!kept) return;
  const shift = kept.element.getBoundingClientRect().top - kept.top;
  if (shift === 0) return;
  window.scrollBy({ top: shift, behavior: "instant" });
}

interface Actions {
  hide: () => void;
  show: () => void;
  settings: () => void;
  approveTv: () => void;
  confirmGoingStraight: () => void;
  askEachTime: () => void;
  // Only a browser signed in through the server can sign out; a sample build's people can't.
  confirmSignOut: (() => void) | null;
}

// The account menu's items, in the order that keeps one press from ever showing history.
function accountItems(who: WhoState, person: Profile, actions: Actions): ProfileMenuItem[] {
  const said = personWords(person);
  const hidden = historyOf(who) === null;
  const hide = { id: "with-others", label: words["who.withOthers"](), help: said.withOthersHere, onSelect: actions.hide };
  const show = { id: "stop-with-others", label: words["who.stopWithOthers"](), help: said.stopWithOthersHelp, onSelect: actions.show };
  const switching = { id: "switch", label: words["who.switchProfile"](), onSelect: switchProfile };
  const settings = { id: "settings", label: words["nav.settings"](), onSelect: actions.settings };
  const asking = { id: "ask-each-time", label: words["who.askEachTime"](), onSelect: actions.askEachTime };
  const straight = { id: "go-straight", label: `${said.goStraight}…`, help: said.goStraightHelp, onSelect: actions.confirmGoingStraight };
  const approving = { id: "approve-tv", label: words["action.approveTv"](), onSelect: actions.approveTv };

  const signingOut = actions.confirmSignOut ? [{ id: "sign-out", label: words["action.signOut"](), onSelect: actions.confirmSignOut }] : [];
  if (who.straight) return [...(hidden ? [settings, show, asking] : [hide, settings, asking]), approving, ...signingOut];
  const items = hidden ? [switching, show, settings] : [hide, switching, settings];
  if (who.people.length === 1) items.push(straight);
  return [...items, approving, ...signingOut];
}

interface AccountMenuState {
  point: MenuPoint;
  byPointer: boolean;
}

export interface AccountMenu {
  person: Profile;
  hidden: boolean;
  open: boolean;
  button: RefObject<HTMLButtonElement | null>;
  openFrom: (opener: HTMLElement | null) => void;
  layer: ReactNode;
}

// Nobody is signed in until sign-in is built, except in a sample build: then there is no account menu.
export function useAccountMenu(person: Profile | null): AccountMenu | null {
  const who = useWho();
  const viewer = useViewer();
  const navigate = useNavigate();
  const button = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [menu, setMenu] = useState<AccountMenuState | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const canSignOut = useSession().status === "signed-in";
  const hidden = historyOf(who) === null;

  // Back to what opened the menu, or to the account button when the line it was opened from has gone, or to the page
  // where no account button is drawn (under 600 px it is on Home only).
  function returnFocus() {
    const target = opener.current?.isConnected ? opener.current : (button.current ?? document.getElementById("content"));
    target?.focus({ preventScroll: true });
  }

  function close() {
    setMenu(null);
    returnFocus();
  }

  function openFrom(element: HTMLElement | null) {
    if (menu) {
      close();
      return;
    }
    opener.current = element;
    setMenu({ point: pointBelow(element), byPointer: false });
  }

  const actions: Actions = {
    hide: () => {
      let kept = true;
      keepInPlace(() => {
        setMenu(null);
        kept = setShown(false);
      });
      returnFocus();
      if (!kept) viewer.notify(words["toast.askingEachTime"]());
    },
    show: () => {
      keepInPlace(() => {
        setMenu(null);
        setShown(true);
      });
      returnFocus();
    },
    settings: () => {
      setMenu(null);
      navigate("/settings");
    },
    // Always a new approval: an empty code field, never an earlier code or outcome.
    approveTv: () => {
      setMenu(null);
      forgetApproval();
      navigate(approvalRoute);
    },
    confirmGoingStraight: () => {
      setMenu(null);
      setConfirming(true);
    },
    askEachTime: () => {
      setMenu(null);
      if (!askEachTime()) viewer.notify(`${words["reason.octave.octave-failed.title"]()} ${words["reason.octave.octave-failed.body"]()}`);
      else viewer.notify(words["toast.askingEachTime"]());
    },
    confirmSignOut: canSignOut
      ? () => {
        setMenu(null);
        setConfirmingSignOut(true);
      }
      : null,
  };

  function finishGoingStraight(confirmed: boolean) {
    setConfirming(false);
    returnFocus();
    if (!confirmed || !person) return;
    if (goStraight(person.id)) viewer.notify(personWords(person).toastGoingStraight);
    else viewer.notify(`${words["reason.octave.octave-failed.title"]()} ${words["reason.octave.octave-failed.body"]()}`);
  }

  if (!person) return null;
  const layer = (
    <>
      {menu && (
        <ProfileMenu
          name={personWords(person).account}
          heading={personWords(person).name}
          items={accountItems(who, person, actions)}
          point={menu.point}
          byPointer={menu.byPointer}
          onClose={close}
        />
      )}
      {confirming && (
        <GoStraightConfirm person={person} onCancel={() => finishGoingStraight(false)} onConfirm={() => finishGoingStraight(true)} />
      )}
      {confirmingSignOut && (
        <SignOutConfirm
          shared={!who.straight}
          onCancel={() => {
            setConfirmingSignOut(false);
            returnFocus();
          }}
          onConfirm={() => void signOut()}
        />
      )}
    </>
  );

  return { person, hidden, open: menu !== null, button, openFrom, layer };
}

// The account icon, never an initial: no account names are shown. While history is hidden, with a mark, and named so,
// so the mode shows in two places.
export function AccountButton({ account }: { account: AccountMenu }) {
  const { person, hidden } = account;
  const said = personWords(person);
  const label = hidden ? said.accountWithOthers : said.account;
  return (
    <button
      className={hidden ? "header__account account account--hidden" : "header__account account"}
      type="button"
      ref={account.button}
      aria-label={label}
      title={label}
      aria-haspopup="menu"
      aria-expanded={account.open}
      onClick={(event) => account.openFrom(event.currentTarget)}
    >
      <Icon name="account" />
      {hidden && <span className="account__mark" aria-hidden="true"><Icon name="hidden" /></span>}
    </button>
  );
}

// In view while watching with others, read before the page, and a way to the account menu.
export function WithOthersLine({ account }: { account: AccountMenu }) {
  const line = personWords(account.person).withOthersLine;
  return (
    // Present while empty, so screen readers announce the line when it appears.
    <div className="with-others" aria-live="polite">
      {account.hidden && (
        <button
          className="with-others__line"
          type="button"
          aria-haspopup="menu"
          aria-expanded={account.open}
          onClick={(event) => account.openFrom(event.currentTarget)}
        >
          <Icon name="hidden" />
          <span>{line}</span>
        </button>
      )}
    </div>
  );
}
