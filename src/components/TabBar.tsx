import { useSyncExternalStore } from "react";
import { Link, type To } from "react-router";
import { breakpoints } from "../breakpoints.generated.ts";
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
