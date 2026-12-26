import { useSyncExternalStore, type CSSProperties, type MouseEvent } from "react";
import { Link, type To } from "react-router";
import { breakpoints } from "../breakpoints.generated.ts";
import type { Profile } from "../data/people.ts";
import { personWords, tabName } from "../data/personWords.ts";
import { profileHue } from "../data/profileHue.ts";
import { useSession } from "../signIn/session.ts";
import { Icon, type IconName } from "./Icons.tsx";
import { Tip, useLinkTip } from "./Tip.tsx";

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

// Hides the bar's four names together as soon as one of the main links' no longer fits its tab; the person's never decides.
// A name is as wide hidden as shown, so hiding it can't bring it back. The bar takes the answer straight from the
// observer, before paint: a draw later, the names would show over one another first.
export function fitTabNames(bar: HTMLElement | null) {
  if (!bar) return;
  const tabs = Array.from(bar.querySelectorAll(".nav__link:not(.nav__link--person)"));
  const names = tabs.flatMap((tab) => Array.from(tab.querySelectorAll(".nav__name")));
  const width = (element: Element | null) => element?.getBoundingClientRect().width ?? 0;
  const fit = () => {
    bar.toggleAttribute("data-names-hidden", names.some((name) => width(name) > width(name.parentElement)));
  };
  fit();
  const observer = new ResizeObserver(fit);
  [...tabs, ...names].forEach((element) => observer.observe(element));
  return () => observer.disconnect();
}

function namesHidden(control: Element): boolean {
  return Boolean(control.closest(".header")?.querySelector("[data-names-hidden]"));
}

// While the bar hides its names, a long touch press on a tab, on Search or on the button back from it shows its name, and
// the release doesn't open it. The tip is in the link only while it shows, so a tab's text is its name once.
export function useTabTip(onPress?: (event: MouseEvent) => void) {
  return useLinkTip(onPress, namesHidden);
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
  const { tip, shown, press } = useTabTip();
  return (
    <Link
      className={current ? "nav__link nav__link--current" : "nav__link"}
      aria-current={current ? "page" : undefined}
      to={to}
      data-focus-key={focusKey}
      {...press}
    >
      {tabBar && <Icon name={current ? currentIcon : icon} />}
      {tabBar && shown && <Tip className="tip" label={name} tip={tip} />}
      <span className="nav__name">{name}</span>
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
  const { tip, shown, press } = useTabTip();
  const name = tabName(person, accountName);
  return (
    <Link
      className={current ? "nav__link nav__link--current nav__link--person" : "nav__link nav__link--person"}
      aria-current={current ? "page" : undefined}
      to="/account"
      data-focus-key="nav/account"
      {...press}
    >
      <PersonDisc person={person} />
      {shown && <Tip className="tip" label={name} tip={tip} />}
      <span className="nav__name"><bdi>{name}</bdi></span>
    </Link>
  );
}
