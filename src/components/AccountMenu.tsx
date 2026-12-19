import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router";
import { breakpoints } from "../breakpoints.generated.ts";
import type { Profile } from "../data/people.ts";
import { historyOf, useWho } from "../data/who.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { useLeaving } from "./Leaving.tsx";
import { pointAround, type MenuPoint } from "./menuPlacement.ts";
import { ProfileMenu, type ProfileMenuItem } from "./ProfileMenu.tsx";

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
  settings: () => void;
  changeServer: () => void;
  confirmSignOut: () => void;
}

// The account menu's items: the address above them, Settings, then set apart Use another server and Sign out.
function accountItems(actions: Actions): ProfileMenuItem[] {
  return [
    { id: "settings", label: words["nav.settings"](), onSelect: actions.settings },
    { id: "change-server", label: words["action.changeServer"](), separated: true, onSelect: actions.changeServer },
    { id: "sign-out", label: words["action.signOut"](), onSelect: actions.confirmSignOut },
  ];
}

const narrowQuery = `(max-width: ${breakpoints["ref.breakpoint.width.tab-bar-max"]})`;

function subscribeNarrow(change: () => void): () => void {
  const query = window.matchMedia(narrowQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

// Under 600 px there is no account menu: the person's tab opens their page instead.
function useNarrow(): boolean {
  return useSyncExternalStore(subscribeNarrow, () => window.matchMedia(narrowQuery).matches);
}

interface AccountMenuState {
  point: MenuPoint;
  byPointer: boolean;
}

export interface AccountMenu {
  person: Profile;
  hidden: boolean;
  open: boolean;
  narrow: boolean;
  button: RefObject<HTMLButtonElement | null>;
  openFrom: (opener: HTMLElement | null) => void;
  layer: ReactNode;
}

// Nobody is signed in until sign-in is built, except in a sample build: then there is no account menu.
export function useAccountMenu(person: Profile | null): AccountMenu | null {
  const who = useWho();
  const navigate = useNavigate();
  const narrow = useNarrow();
  const button = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [menu, setMenu] = useState<AccountMenuState | null>(null);
  const hidden = historyOf(who) === null;

  // Back to what opened the menu, or to the account button when the line it was opened from has gone, or to the page
  // where no account button is drawn (under 600 px).
  function returnFocus() {
    const target = opener.current?.isConnected ? opener.current : (button.current ?? document.getElementById("content"));
    target?.focus({ preventScroll: true });
  }
  const leaving = useLeaving(returnFocus);

  function close() {
    setMenu(null);
    returnFocus();
  }

  // The menu only exists where its opener does, at 600 px and wider. A resize under 600 px closes it instead of
  // stranding it over a page with no account button.
  useEffect(() => {
    if (!menu || !narrow) return;
    setMenu(null);
    document.getElementById("content")?.focus({ preventScroll: true });
  }, [menu, narrow]);

  function openFrom(element: HTMLElement | null) {
    if (menu) {
      close();
      return;
    }
    opener.current = element;
    setMenu({ point: pointAround(element, true), byPointer: false });
  }

  const actions: Actions = {
    settings: () => {
      setMenu(null);
      navigate("/settings");
    },
    changeServer: () => {
      setMenu(null);
      leaving.changeServer();
    },
    confirmSignOut: () => {
      setMenu(null);
      leaving.confirmSignOut();
    },
  };

  if (!person) return null;
  const address = words["account.signedInAddress"]({ address: window.location.host });
  const items = accountItems(actions);
  const layer = (
    <>
      {menu && (
        <ProfileMenu
          className="menu--account"
          name={words["nav.account"]()}
          detail={address}
          items={items}
          point={menu.point}
          byPointer={menu.byPointer}
          opener={opener.current}
          onClose={close}
        />
      )}
      {leaving.layer}
    </>
  );

  return { person, hidden, open: menu !== null, narrow, button, openFrom, layer };
}

// The account icon, never an initial and never a name: the button is only ever Account. While history is hidden,
// it carries a mark and says so, so the mode shows in two places.
export function AccountButton({ account }: { account: AccountMenu }) {
  const { hidden } = account;
  const label = hidden ? words["who.accountWithOthersThisAccount"]() : words["nav.account"]();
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
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown") return;
        event.preventDefault();
        account.openFrom(event.currentTarget);
      }}
    >
      <Icon name="account" />
      {hidden && <span className="account__mark" aria-hidden="true"><Icon name="hidden" /></span>}
    </button>
  );
}

// In view while watching with others, read before the page. It opens the account menu where there is one, at 600 px and
// wider; under 600 px it is only words, and the person's tab is the way to their page.
export function WithOthersLine({ account, canOpen }: { account: AccountMenu; canOpen: boolean }) {
  const line = words["who.withOthersLineThisAccount"]();
  return (
    // Present while empty, so screen readers announce the line when it appears.
    <div className="with-others" aria-live="polite">
      {account.hidden && canOpen && (
        <button
          className="with-others__line"
          type="button"
          aria-haspopup="menu"
          aria-expanded={account.open}
          onClick={(event) => account.openFrom(event.currentTarget)}
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown") return;
            event.preventDefault();
            account.openFrom(event.currentTarget);
          }}
        >
          <Icon name="hidden" />
          <span>{line}</span>
        </button>
      )}
      {account.hidden && !canOpen && (
        <p className="with-others__line">
          <Icon name="hidden" />
          <span>{line}</span>
        </p>
      )}
    </div>
  );
}
