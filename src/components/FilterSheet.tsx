import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { sortWord, type SortId } from "../data/browse.ts";
import { sortIds } from "../data/preferences.ts";
import { filtersOn, noFilters } from "../data/titleFilters.ts";
import { cleanName } from "../data/untrusted.ts";
import { words } from "../words.ts";
import { genreChoices, pickGenre, type Filtering } from "./BrowseFilters.tsx";
import { MenuChoice } from "./ChoiceMenu.tsx";
import { Icon } from "./Icons.tsx";
import { MenuPanel } from "./MenuPanel.tsx";
import { endInsideRow, pointAround, showRow } from "./menuPlacement.ts";
import { Sheet } from "./Sheet.tsx";

export interface FilterSheetProps extends Filtering {
  sort: SortId;
  onSort: (sort: SortId) => void;
  // How many titles are left, once it is known.
  count: number | undefined;
  onClose: () => void;
}

type Level = "rows" | "genre";

// A narrow window's Filter and sort: each choice applies at once, and the button at its foot closes it. Genre opens in
// its place, with a way back.
export function FilterSheet(props: FilterSheetProps) {
  const [level, setLevel] = useState<Level>("rows");
  const genreRow = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);

  // Back from the genres, focus is on the row that opened them.
  useLayoutEffect(() => {
    if (level === "rows" && opened.current) genreRow.current?.focus();
    opened.current = true;
  }, [level]);

  if (level === "genre") return <GenreList {...props} onBack={() => setLevel("rows")} />;
  return <FilterRows {...props} genreRow={genreRow} onGenre={() => setLevel("genre")} />;
}

interface FilterRowsProps extends FilterSheetProps {
  genreRow: RefObject<HTMLButtonElement | null>;
  onGenre: () => void;
}

function closeWord({ kind, count }: FilterSheetProps): string {
  if (count === undefined) return words["action.showList"]({ kind: kind === "shows" ? "show" : "film" });
  return words[kind === "films" ? "action.showFilmCount" : "action.showShowCount"]({ count });
}

// The page's own count is out of reach under the sheet, so the sheet says it once it is known, whichever level is open.
function CountHeard({ kind, count }: FilterSheetProps) {
  const heard = count === undefined ? "" : words[kind === "films" ? "format.filmCount" : "format.showCount"]({ count });
  return <p className="visually-hidden" role="status">{heard}</p>;
}

function FilterRows(props: FilterRowsProps) {
  const { filters, genres, onFilter, sort, onSort, onClose, genreRow, onGenre } = props;
  const group = useId();
  const box = useRef<HTMLDivElement>(null);

  // Where its rows go on past the foot, the last one in view is cut, as in a menu's sheet.
  useLayoutEffect(() => {
    const fit = () => {
      if (box.current) endInsideRow(box.current, box.current, box.current.querySelectorAll(".sheet-row"));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [genres.length]);

  const shows = [
    { notWatched: false, label: words["filter.all"]() },
    { notWatched: true, label: words["filter.notWatched"]() },
  ];
  return (
    <Sheet title={words["heading.filterAndSort"]()} place="bottom" onClose={onClose}>
      {(close) => (
        <>
          <div className="filter-sheet" ref={box}>
            <fieldset className="filter-sheet__group">
              <legend className="filter-sheet__legend">{words["filter.show"]()}</legend>
              <div className="filter-sheet__pills">
                {shows.map(({ notWatched, label }) => (
                  <label className="skip-pill" key={label} data-checked={filters.notWatched === notWatched ? "" : undefined}>
                    <input
                      className="skip-pill__input"
                      type="radio"
                      name={`${group}-show`}
                      checked={filters.notWatched === notWatched}
                      onChange={() => onFilter({ ...filters, notWatched })}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            {genres.length > 0 && (
              <button className="sheet-row filter-sheet__genre" type="button" ref={genreRow} onClick={onGenre}>
                <span>{words["filter.genre"]()}</span>
                <span className="menu__detail">{filters.genre === undefined ? words["filter.anyGenre"]() : cleanName(filters.genre)}</span>
                <Icon name="caret-right" />
              </button>
            )}
            <fieldset className="filter-sheet__group">
              <legend className="filter-sheet__legend">{words["action.sortBy"]()}</legend>
              {sortIds.map((id) => (
                <label className="tick sheet-row" key={id} data-checked={id === sort ? "" : undefined}>
                  <span>{sortWord(id)}</span>
                  <input className="filter-sheet__radio" type="radio" name={`${group}-sort`} checked={id === sort} onChange={() => onSort(id)} />
                  {id === sort && <Icon name="chosen" />}
                </label>
              ))}
            </fieldset>
          </div>
          <div className="filter-sheet__foot">
            <ClearAll anyOn={filtersOn(filters) > 0} onClear={() => onFilter(noFilters)} />
            <button className="button button--primary filter-sheet__close" type="button" onClick={close}>{closeWord(props)}</button>
            <CountHeard {...props} />
          </div>
        </>
      )}
    </Sheet>
  );
}

// Always there, so the foot never changes shape; unavailable while nothing is on.
function ClearAll({ anyOn, onClear }: { anyOn: boolean; onClear: () => void }) {
  return (
    <button
      className="button button--quiet filter-sheet__clear"
      type="button"
      aria-disabled={!anyOn}
      onClick={() => {
        if (anyOn) onClear();
      }}
    >
      {words["action.clearAll"]()}
    </button>
  );
}

// The genres, in the sheet's place. Choosing one steps back too, as Escape does.
function GenreList({ onBack, ...props }: FilterSheetProps & { onBack: () => void }) {
  const menu = useRef<HTMLDivElement>(null);
  const name = words["filter.genre"]();

  useLayoutEffect(() => {
    if (!menu.current) return;
    const chosen = menu.current.querySelector<HTMLElement>("[aria-checked='true']");
    chosen?.focus({ preventScroll: true });
    endInsideRow(menu.current);
    showRow(menu.current, chosen, true);
    endInsideRow(menu.current);
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role='menuitemradio']") ?? []);
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focusAt = (position: number) => {
      event.preventDefault();
      const item = items[(position + items.length) % items.length];
      item?.focus({ preventScroll: true });
      if (menu.current) showRow(menu.current, item ?? null);
    };
    if (event.key === "ArrowDown") focusAt(index + 1);
    else if (event.key === "ArrowUp") focusAt(index - 1);
    else if (event.key === "Home") focusAt(0);
    else if (event.key === "End") focusAt(items.length - 1);
  }

  function pick(id: string) {
    pickGenre(props, id);
    onBack();
  }

  return (
    <MenuPanel menu={menu} asSheet rowsApart name={name} anchor={() => pointAround(null)} onKeyDown={onKeyDown} onBack={onBack} onClose={props.onClose}>
      <CountHeard {...props} />
      <div className="menu__body" role="menu" aria-label={name}>
        <ul className="menu__list" role="none">
          {genreChoices(props).map((choice) => <MenuChoice key={choice.id} choice={choice} asSheet onChoose={pick} />)}
        </ul>
      </div>
    </MenuPanel>
  );
}
