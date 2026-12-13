import { useSyncExternalStore } from "react";
import { Link, type To } from "react-router";
import { breakpoints } from "../breakpoints.generated.ts";
import { words } from "../words.ts";
import { Icon, type IconName } from "./Icons.tsx";

export type Tab = "home" | "films" | "shows" | "search";

// Under 600 px the phone's floating tab bar takes the top bar's place.
const tabBarQuery = `(max-width: ${breakpoints["ref.breakpoint.width.tab-bar-max"]})`;

function subscribeToTabBar(change: () => void): () => void {
  const query = window.matchMedia(tabBarQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

export function useTabBar(): boolean {
  return useSyncExternalStore(subscribeToTabBar, () => window.matchMedia(tabBarQuery).matches);
}

interface TabLink {
  tab: Tab;
  to: To;
  icon: IconName;
  currentIcon: IconName;
  name: string;
}

interface TabBarProps {
  current: Tab | null;
  films: To;
  shows: To;
}

export function TabBar({ current, films, shows }: TabBarProps) {
  const tabs: TabLink[] = [
    { tab: "home", to: "/", icon: "home", currentIcon: "home-fill", name: words["nav.home"]() },
    { tab: "films", to: films, icon: "film", currentIcon: "film-fill", name: words["nav.films"]() },
    { tab: "shows", to: shows, icon: "show", currentIcon: "show-fill", name: words["nav.shows"]() },
    { tab: "search", to: "/search", icon: "search", currentIcon: "search-fill", name: words["nav.search"]() },
  ];
  return (
    <nav className="tab-bar" aria-label={words["nav.main"]()}>
      {tabs.map(({ tab, to, icon, currentIcon, name }) => {
        const isCurrent = tab === current;
        return (
          <Link
            key={tab}
            className={isCurrent ? "tab-bar__tab tab-bar__tab--current" : "tab-bar__tab"}
            aria-current={isCurrent ? "page" : undefined}
            to={to}
          >
            <Icon name={isCurrent ? currentIcon : icon} />
            <span>{name}</span>
          </Link>
        );
      })}
    </nav>
  );
}
