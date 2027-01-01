import { useRef, useState } from "react";
import { sortWord, type SortId } from "../data/browse.ts";
import { sortIds } from "../data/preferences.ts";
import { filtersOn } from "../data/titleFilters.ts";
import { words } from "../words.ts";
import { ChoiceMenu } from "./ChoiceMenu.tsx";
import { FilterSheet, type FilterSheetProps } from "./FilterSheet.tsx";
import { Icon } from "./Icons.tsx";

// A narrow window's one control near its foot. While only sort is offered it names the sort in use and opens Sort by;
// with filters it is Filter and sort, with how many are on.
export function SortPill({ sort, onPick }: { sort: SortId; onPick: (sort: SortId) => void }) {
  // The sheet is inside the control too, so a window widened while it is open hands focus to the wide Sort.
  return (
    <div data-control="sort">
      <ChoiceMenu
        name={words["action.sortBy"]()}
        buttonName={words["sort.pill"]({ order: sortWord(sort) })}
        className="browse-pill"
        button={<><Icon name="sort" /><span>{sortWord(sort)}</span></>}
        choices={sortIds.map((id) => ({ id, label: sortWord(id), selected: id === sort }))}
        onPick={(id) => {
          const picked = sortIds.find((item) => item === id);
          if (picked) onPick(picked);
        }}
        alwaysSheet
      />
    </div>
  );
}

export function FilterPill(sheet: Omit<FilterSheetProps, "onClose">) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const count = filtersOn(sheet.filters);

  // The sheet's levels take each other's place, so the browser can't tell what opened it.
  function close() {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }

  // The sheet is inside the control too, so a window widened while it is open hands focus to the wide filters.
  return (
    <div data-control="filters">
      <button
        className="browse-pill"
        type="button"
        ref={button}
        aria-haspopup="dialog"
        aria-label={count > 0 ? words["action.filtersCount"]({ count }) : words["action.filters"]()}
        onClick={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown") return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        <Icon name="filter" />
        <span>{words["action.filters"]()}</span>
        {count > 0 && <span className="browse-pill__count">{count}</span>}
      </button>
      {open && <FilterSheet {...sheet} onClose={close} />}
    </div>
  );
}
