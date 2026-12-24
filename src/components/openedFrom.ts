// What the entry before an address was, read from the address it was opened from.

export type Tab = "home" | "films" | "shows" | "account";

// Where a title's page goes back to when the viewer arrived directly: the list its kind belongs to, or Home when the
// kind is not known.
export function parentOf(kind: string | undefined): Tab {
  if (kind === "film") return "films";
  if (kind === "show" || kind === "season" || kind === "episode") return "shows";
  return "home";
}

// The route an address is about: its own part after the hash, without the query. The first address of a tab has no
// route yet: Home.
export function routeOf(address: string): string {
  const route = new URL(address).hash.slice(1).split("?")[0];
  return route || "/";
}

// The title a route is about: "/title/<id>", or one of its seasons.
function titleOf(route: string): string | undefined {
  return /^\/title\/([^/?]+)/.exec(route)?.[1];
}

// The address is a page of the same title as the route: its own page, or any of its seasons for a show's episode.
export function isSameTitlePage(address: string, route: string): boolean {
  const opened = titleOf(routeOf(address));
  return opened !== undefined && opened === titleOf(route);
}

const tabs: Record<string, Tab> = { "/": "home", "/films": "films", "/shows": "shows", "/account": "account" };

// The tab the address is, if it is one.
export function tabOf(address: string): Tab | undefined {
  return tabs[routeOf(address)];
}
