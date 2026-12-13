import { useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router";
import { breakpoints } from "../breakpoints.generated.ts";
import type { Profile } from "../data/people.ts";
import { historyOf, useWho } from "../data/who.ts";
import { signOut } from "../signIn/session.ts";
import { words } from "../words.ts";
import { SignOutConfirm } from "./SignOutConfirm.tsx";
import { Sheet } from "./Sheet.tsx";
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

const sheetQuery = `(max-width: ${breakpoints["ref.breakpoint.width.menu-sheet-max"]})`;

function subscribeSheet(change: () => void): () => void {
  const query = window.matchMedia(sheetQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

// Under 600 px the account menu is a bottom sheet, not a menu beside its button.
function useAccountSheet(): boolean {
  return useSyncExternalStore(subscribeSheet, () => window.matchMedia(sheetQuery).matches);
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
  const navigate = useNavigate();
  const asSheet = useAccountSheet();
  const button = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [menu, setMenu] = useState<AccountMenuState | null>(null);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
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
    settings: () => {
      setMenu(null);
      navigate("/settings");
    },
    // Signing in to another server starts by signing this one out; the sign-in page is this server's own.
    changeServer: () => {
      setMenu(null);
      void signOut();
    },
    confirmSignOut: () => {
      setMenu(null);
      setConfirmingSignOut(true);
    },
  };

  if (!person) return null;
  const address = words["account.signedInAddress"]({ address: window.location.host });
  const items = accountItems(actions);
  const layer = (
    <>
      {menu && asSheet && (
        <Sheet title={words["nav.account"]()} place="bottom" onClose={close}>
          {() => (
            <>
              <p className="account-sheet__detail"><bdi>{address}</bdi></p>
              <ul className="account-sheet__list">
                {items.map((item, index) => (
                  <li key={item.id} className={item.separated ? "menu__separated" : undefined}>
                    <button
                      className="sheet-row account-sheet__row"
                      type="button"
                      data-autofocus={index === 0 ? "" : undefined}
                      onClick={() => item.onSelect()}
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Sheet>
      )}
      {menu && !asSheet && (
        <ProfileMenu
          name={words["nav.account"]()}
          detail={address}
          items={items}
          point={menu.point}
          byPointer={menu.byPointer}
          onClose={close}
        />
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
    >
      <Icon name="account" />
      {hidden && <span className="account__mark" aria-hidden="true"><Icon name="hidden" /></span>}
    </button>
  );
}

// In view while watching with others, read before the page, and a way to the account menu.
export function WithOthersLine({ account }: { account: AccountMenu }) {
  const line = words["who.withOthersLineThisAccount"]();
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
