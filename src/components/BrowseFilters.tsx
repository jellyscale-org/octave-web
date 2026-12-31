import { sortWord, type BrowseKind, type SortId } from "../data/browse.ts";
import { sortIds } from "../data/preferences.ts";
import type { TitleFilters } from "../data/titleFilters.ts";
import { cleanName, isolate } from "../data/untrusted.ts";
import { words } from "../words.ts";
import { ChoiceMenu, type Choice } from "./ChoiceMenu.tsx";
import { Icon } from "./Icons.tsx";

export interface Filtering {
  kind: BrowseKind;
  filters: TitleFilters;
  // What Genre offers, as the library writes them; with none there is no Genre control.
  genres: readonly string[];
  onFilter: (filters: TitleFilters) => void;
}

const anyGenre = "any";

// Any genre, then the library's own. Each is known by its place in the list, as its name may hold anything.
export function genreChoices({ filters, genres }: Filtering): Choice[] {
  return [
    { id: anyGenre, label: words["filter.anyGenre"](), selected: filters.genre === undefined },
    ...genres.map((genre, index) => ({ id: String(index), label: cleanName(genre), selected: genre === filters.genre })),
  ];
}

export function pickGenre({ filters, genres, onFilter }: Filtering, id: string) {
  onFilter({ ...filters, genre: id === anyGenre ? undefined : genres[Number(id)] });
}

// What a screen reader hears of the Genre pill: its name with the genre in use.
function genreWord(genre: string | undefined): string {
  if (genre === undefined) return words["filter.genreAny"]();
  return words["filter.genreChosen"]({ genre: isolate(cleanName(genre)) });
}

// Not watched yet and Genre, each a pill that applies at once, and they combine.
export function WideFilters(filtering: Filtering) {
  const { filters, genres, onFilter } = filtering;
  const { genre, notWatched } = filters;
  return (
    <div className="browse__filters" role="group" aria-label={words["heading.filters"]()}>
      <button
        className="chip"
        type="button"
        data-control="not-watched"
        aria-pressed={notWatched}
        onClick={() => onFilter({ ...filters, notWatched: !notWatched })}
      >
        {words["filter.notWatched"]()}
      </button>
      {genres.length > 0 && (
        <div className="browse__genre" data-control="genre">
          <ChoiceMenu
            name={words["filter.genre"]()}
            buttonName={genreWord(genre)}
            className={genre === undefined ? "chip" : "chip chip--selected"}
            button={<><span>{genre === undefined ? words["filter.genre"]() : cleanName(genre)}</span><Icon name="down" /></>}
            choices={genreChoices(filtering)}
            onPick={(id) => pickGenre(filtering, id)}
          />
        </div>
      )}
    </div>
  );
}

// Sort names the order in use.
export function SortMenu({ sort, onPick, className }: { sort: SortId; onPick: (sort: SortId) => void; className: string }) {
  const label = words["sort.current"]({ order: sortWord(sort) });
  return (
    <div className="browse__sort" data-control="sort">
      <ChoiceMenu
        name={words["action.sortBy"]()}
        buttonName={words["sort.trigger"]({ order: sortWord(sort) })}
        className={className}
        button={<><span>{label}</span><Icon name="down" /></>}
        choices={sortIds.map((id) => ({ id, label: sortWord(id), selected: id === sort }))}
        onPick={(picked) => {
          const next = sortIds.find((id) => id === picked);
          if (next) onPick(next);
        }}
      />
    </div>
  );
}
