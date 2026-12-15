import { useState } from "react";
import { sortWord, type SortId } from "../data/browse.ts";
import { sortIds } from "../data/preferences.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { Sheet } from "./Sheet.tsx";

// A narrow window's one control near its foot. While only sort is offered it names the sort in use and opens Sort by;
// with filters it is Filter and sort, with how many are on.
export function SortPill({ sort, onPick }: { sort: SortId; onPick: (sort: SortId) => void }) {
  const [open, setOpen] = useState(false);
  // The sheet is inside the control too, so a window widened while it is open hands focus to the wide Sort.
  return (
    <div data-control="sort">
      <button
        className="browse-pill"
        type="button"
        aria-haspopup="dialog"
        aria-label={words["sort.pill"]({ order: sortWord(sort) })}
        onClick={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown") return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        <Icon name="sort" />
        <span>{sortWord(sort)}</span>
      </button>
      {open && <SortSheet sort={sort} onPick={onPick} onClose={() => setOpen(false)} />}
    </div>
  );
}

export function FilterPill({ count, onOpen }: { count: number; onOpen: () => void }) {
  return (
    <button
      className="browse-pill"
      type="button"
      data-control="filters"
      aria-haspopup="dialog"
      aria-label={count > 0 ? words["action.filtersCount"]({ count }) : words["action.filters"]()}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown") return;
        event.preventDefault();
        onOpen();
      }}
    >
      <Icon name="filter" />
      <span>{words["action.filters"]()}</span>
      {count > 0 && <span className="browse-pill__count">{count}</span>}
    </button>
  );
}

// Sorting never changes the count, so choosing a row applies it and closes the sheet.
function SortSheet({ sort, onPick, onClose }: { sort: SortId; onPick: (sort: SortId) => void; onClose: () => void }) {
  return (
    <Sheet title={words["action.sortBy"]()} place="bottom" onClose={onClose}>
      {(close) => (
        <ul className="sort-sheet">
          {sortIds.map((id) => (
            <li key={id}>
              <button
                className="sheet-row"
                type="button"
                aria-pressed={id === sort}
                data-autofocus={id === sort || undefined}
                onClick={() => {
                  onPick(id);
                  close();
                }}
              >
                <span>{sortWord(id)}</span>
                {id === sort && <Icon name="chosen" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
