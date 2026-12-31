// The genres of the fake's titles, which its lists carry once the cookie `fake-genres` is yes: three with enough titles
// for a row of Home, one with too few, and no title in two. Without the cookie no title has a genre.

const films = (first: number, count: number) => Array.from({ length: count }, (_, index) => `film-${first + index}`);

const genreTitles = new Map<string, readonly string[]>([
  ["Drama", [...films(0, 12), "show-atlas"]],
  ["Mystery", films(12, 10)],
  ["Science Fiction", films(22, 10)],
  ["Western", films(32, 3)],
]);

// The genres some of these titles carry, in name order.
export function genresOf(titles: readonly { id: string }[]): string[] {
  const listed = new Set(titles.map((title) => title.id));
  return [...genreTitles].filter(([, ids]) => ids.some((id) => listed.has(id))).map(([genre]) => genre);
}

export function inGenre(genre: string, id: string): boolean {
  const asked = genre.toLowerCase();
  return [...genreTitles].some(([name, ids]) => name.toLowerCase() === asked && ids.includes(id));
}
