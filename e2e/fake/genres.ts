// The genres of the fake's titles, which its lists carry once the cookie `fake-genres` is yes: three with enough titles
// for a row of Home, one with too few, and no title in two. `odd` adds one whose name holds a comma, an accent and
// capitals. Without the cookie no title has a genre.

const films = (first: number, count: number) => Array.from({ length: count }, (_, index) => `film-${first + index}`);

const genreTitles: readonly [string, readonly string[]][] = [
  ["Drama", [...films(0, 12), "show-atlas"]],
  ["Mystery", films(12, 10)],
  ["Science Fiction", films(22, 10)],
  ["Western", films(32, 3)],
];
const oddGenre: [string, readonly string[]] = ["Comédie, Film NOIR", films(35, 4)];

function carried(cookie: string | undefined): readonly [string, readonly string[]][] {
  if (cookie === "odd") return [oddGenre, ...genreTitles];
  return cookie === "yes" ? genreTitles : [];
}

// The genres some of these titles carry, in name order.
export function genresOf(titles: readonly { id: string }[], cookie: string | undefined): string[] {
  const listed = new Set(titles.map((title) => title.id));
  return carried(cookie).filter(([, ids]) => ids.some((id) => listed.has(id))).map(([genre]) => genre);
}

export function inGenre(genre: string, id: string, cookie: string | undefined): boolean {
  const asked = genre.toLowerCase();
  return carried(cookie).some(([name, ids]) => name.toLowerCase() === asked && ids.includes(id));
}
