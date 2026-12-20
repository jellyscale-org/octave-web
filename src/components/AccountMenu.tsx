import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { useNavigate } from "react-router";
import { breakpoints } from "../breakpoints.generated.ts";
import type { Profile } from "../data/people.ts";
import { useAccountLine } from "../signIn/useAccountLine.ts";
import { personWords } from "../data/personWords.ts";
import { useViewer } from "../data/viewer.tsx";
import { useSession } from "../signIn/session.ts";
import { selectProfile, switchingProfile, useProfiles } from "../signIn/profiles.ts";
import { words } from "../words.ts";
import { AddProfileDialog } from "./AddProfileDialog.tsx";
import { Icon } from "./Icons.tsx";
import { useLeaving } from "./Leaving.tsx";
import { pointAround, type MenuPoint } from "./menuPlacement.ts";
import { ProfileMenu, type ProfileMenuItem } from "./ProfileMenu.tsx";
import { PersonDisc } from "./TabBar.tsx";

// The menu shows the account's rows, or in their place the account's profiles to switch between.
type MenuView = "account" | "profiles";

interface Actions {
  showProfiles: () => void;
  addProfile: () => void;
  settings: () => void;
  changeServer: () => void;
  confirmSignOut: () => void;
}

// With two or more profiles the first row switches between them; with one it adds the second; with none listed there
// is nothing to switch.
function profileRow(count: number, actions: Actions): ProfileMenuItem[] {
  if (count === 0) return [];
  if (count === 1) return [{ id: "add-profile", label: words["profile.add"](), lead: <Icon name="add" />, onSelect: actions.addProfile }];
  return [{ id: "switch-profile", label: words["nav.switchProfile"](), aside: words["profile.count"]({ count }), onSelect: actions.showProfiles }];
}

// The profile row, Settings, then set apart Use another address and Sign out.
function accountItems(count: number, actions: Actions): ProfileMenuItem[] {
  return [
    ...profileRow(count, actions),
    { id: "settings", label: words["nav.settings"](), onSelect: actions.settings },
    { id: "change-server", label: words["action.useAnotherAddress"](), separated: true, onSelect: actions.changeServer },
    { id: "sign-out", label: words["action.signOut"](), onSelect: actions.confirmSignOut },
  ];
}

// Each profile, the one in use checked, then set apart Add a profile.
function profileItems(list: readonly Profile[], current: Profile, accountName: string | null, choose: (profile: Profile) => void, add: () => void): ProfileMenuItem[] {
  const profiles = list.map((profile) => ({
    id: profile.id,
    label: personWords(profile, accountName).name,
    lead: <PersonDisc person={profile} />,
    checked: profile.id === current.id,
    onSelect: () => choose(profile),
  }));
  return [...profiles, { id: "add-profile", label: words["profile.add"](), lead: <Icon name="add" />, separated: true, onSelect: add }];
}

function AccountHead({ person, name, line }: { person: Profile; name: string; line: string }) {
  return (
    <div className="menu__head">
      <PersonDisc person={person} />
      <p className="menu__who">
        <span className="menu__name"><bdi>{name}</bdi></span>
        <span className="menu__line"><bdi>{line}</bdi></span>
      </p>
    </div>
  );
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
  view: MenuView;
  // The row focused when the view opens; its first row when there is none.
  focusId?: string;
}

export interface AccountMenu {
  person: Profile;
  open: boolean;
  narrow: boolean;
  button: RefObject<HTMLButtonElement | null>;
  openFrom: (opener: HTMLElement | null) => void;
  layer: ReactNode;
}

// Nobody is signed in until sign-in is built, except in a sample build: then there is no account menu.
export function useAccountMenu(person: Profile | null): AccountMenu | null {
  const navigate = useNavigate();
  const narrow = useNarrow();
  const viewer = useViewer();
  const { accountName } = useSession();
  const { list } = useProfiles();
  const line = useAccountLine(person);
  const button = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [menu, setMenu] = useState<AccountMenuState | null>(null);
  // The view Add a profile was chosen from, while its dialog is open.
  const [adding, setAdding] = useState<MenuView | null>(null);

  // Back to the account button that opened the menu, or to the page where no account button is drawn (under 600 px).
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
    setMenu({ point: pointAround(element, true), view: "account" });
  }

  // Opened again where it was, as after the dialog it gave way to.
  function reopen(view: MenuView, focusId: string) {
    setMenu({ point: pointAround(opener.current, true), view, focusId });
  }

  function onDialogClose(added: Profile | null) {
    const from = adding ?? "account";
    setAdding(null);
    if (added) reopen("profiles", added.id);
    else reopen(from, "add-profile");
  }

  // Choosing the profile in use changes nothing; another is chosen for the whole browser, and Home opens as it. While
  // a switch is out, nothing more is chosen.
  async function choose(profile: Profile) {
    if (switchingProfile()) return;
    if (profile.id === person?.id) {
      close();
      return;
    }
    const outcome = await selectProfile(profile);
    if (outcome === "failed") viewer.notify(words["profile.switchFailed"]());
  }

  const actions: Actions = {
    showProfiles: () => setMenu((open) => (open ? { ...open, view: "profiles", focusId: undefined } : open)),
    addProfile: () => {
      setAdding(menu?.view ?? "account");
      setMenu(null);
    },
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
  const profiles = menu?.view === "profiles";
  const layer = (
    <>
      {menu && (
        <ProfileMenu
          className="menu--account"
          name={profiles ? words["nav.switchProfile"]() : words["nav.account"]()}
          head={profiles
            ? <h2 className="menu__heading" aria-hidden="true">{words["nav.switchProfile"]()}</h2>
            : <AccountHead person={person} name={personWords(person, accountName).name} line={line} />}
          items={profiles
            ? profileItems(list, person, accountName, (profile) => void choose(profile), actions.addProfile)
            : accountItems(list.length, actions)}
          focusId={menu.focusId}
          point={menu.point}
          opener={opener.current}
          onClose={close}
          onEscape={profiles ? () => setMenu({ ...menu, view: "account", focusId: "switch-profile" }) : undefined}
        />
      )}
      {adding && <AddProfileDialog onClose={onDialogClose} />}
      {leaving.layer}
    </>
  );

  return { person, open: menu !== null, narrow, button, openFrom, layer };
}

// The current profile's disc, never a name: the button is only ever Account.
export function AccountButton({ account }: { account: AccountMenu }) {
  const label = words["nav.account"]();
  return (
    <button
      className="header__account account"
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
      <PersonDisc person={account.person} />
    </button>
  );
}
