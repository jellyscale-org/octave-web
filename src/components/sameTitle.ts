// The title a route is about: "/title/<id>", or one of its seasons.
function titleOf(route: string): string | undefined {
  return /^\/title\/([^/?]+)/.exec(route)?.[1];
}

// The address is a page of the same title as the route: its own page, or any of its seasons for a show's episode.
export function isSameTitlePage(address: string, route: string): boolean {
  const opened = titleOf(new URL(address).hash.slice(1));
  return opened !== undefined && opened === titleOf(route);
}
