import { useSyncExternalStore, type CSSProperties } from "react";
import { Link, type To } from "react-router";
import { breakpoints } from "../breakpoints.generated.ts";
import type { Profile } from "../data/people.ts";
import { personWords, tabName } from "../data/personWords.ts";
import { profileHue } from "../data/profileHue.ts";
import { useSession } from "../signIn/session.ts";
import { Icon, type IconName } from "./Icons.tsx";

// Under 600 px the main links float at the window's foot as the phone's tab bar, each an icon over its name, and the
// top bar's other parts go or move.
const tabBarQuery = `(max-width: ${breakpoints["ref.breakpoint.width.tab-bar-max"]})`;

function subscribeToTabBar(change: () => void): () => void {
  const query = window.matchMedia(tabBarQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

export function useTabBar(): boolean {
  return useSyncExternalStore(subscribeToTabBar, () => window.matchMedia(tabBarQuery).matches);
}

interface MainLinkProps {
  to: To;
  name: string;
  current: boolean;
  tabBar: boolean;
  icon: IconName;
  currentIcon: IconName;
  focusKey: string;
}

// One link in the main navigation. The link itself stays as the window crosses 600 px, so it keeps focus.
export function MainLink({ to, name, current, tabBar, icon, currentIcon, focusKey }: MainLinkProps) {
  return (
    <Link
      className={current ? "nav__link nav__link--current" : "nav__link"}
      aria-current={current ? "page" : undefined}
      to={to}
      data-focus-key={focusKey}
    >
      {tabBar && <Icon name={current ? currentIcon : icon} />}
      {name}
    </Link>
  );
}

// A profile's round disc, in its own hue: the initial of the name it is shown by, or the account icon when neither it nor
// the account has a name.
export function PersonDisc({ person, className = "" }: { person: Profile | null; className?: string }) {
  const { accountName } = useSession();
  const initial = person ? personWords(person, accountName).initial : null;
  const hue = person ? ({ "--profile-hue": profileHue(person.id) } as CSSProperties) : undefined;
  return (
    <span className={person ? `person-disc person-disc--hued ${className}` : `person-disc ${className}`} style={hue} aria-hidden="true">
      {initial ? <bdi>{initial}</bdi> : <Icon name="account" />}
    </span>
  );
}

// Under 600 px the person in use is the bar's fourth tab, opening their page. It stays current on Settings, which that
// page opens.
export function PersonTab({ person, current }: { person: Profile | null; current: boolean }) {
  const { accountName } = useSession();
  return (
    <Link
      className={current ? "nav__link nav__link--current nav__link--person" : "nav__link nav__link--person"}
      aria-current={current ? "page" : undefined}
      to="/account"
      data-focus-key="nav/account"
    >
      <PersonDisc person={person} />
      <span className="nav__name"><bdi>{tabName(person, accountName)}</bdi></span>
    </Link>
  );
}
