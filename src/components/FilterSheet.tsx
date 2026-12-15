import { useId } from "react";
import type { FilterId, FilterOption, SortId } from "../data/browse.ts";
import { sortWord } from "../data/browse.ts";
import { sortIds } from "../data/preferences.ts";
import { words } from "../words.ts";
import { ClearAll, FinishByMenu, type FinishBy } from "./BrowseFilters.tsx";
import { Sheet } from "./Sheet.tsx";

interface FilterSheetProps {
  options: readonly FilterOption[];
  selected: readonly FilterId[];
  onToggle: (id: FilterId) => void;
  finish?: FinishBy;
  sort: SortId;
  onSort: (sort: SortId) => void;
  shownCount: number;
  anyOn: boolean;
  onClear: () => void;
  onClose: () => void;
}

// A narrow window's Filters: every filter this device can apply, each at once, then Sort; the primary button closes it.
// Named filters and Save as a quick filter need the server to keep them, so they are not offered yet.
export function FilterSheet({ options, selected, onToggle, finish, sort, onSort, shownCount, anyOn, onClear, onClose }: FilterSheetProps) {
  const sortGroup = useId();
  return (
    <Sheet title={words["heading.filterAndSort"]()} place="full" onClose={onClose}>
      {(close) => (
        <>
          <div className="filter-sheet__list">
            <ul className="filter-sheet__ticks">
              {options.map((option) => (
                <li key={option.id}>
                  <label className="tick">
                    <input type="checkbox" checked={selected.includes(option.id)} onChange={() => onToggle(option.id)} />
                    <span>{option.label}</span>
                  </label>
                </li>
              ))}
              {finish && <li className="filter-sheet__menu"><FinishByMenu {...finish} /></li>}
            </ul>
            <fieldset className="filter-sheet__group">
              <legend className="filter-sheet__legend">{words["action.sortBy"]()}</legend>
              {sortIds.map((id) => (
                <label className="tick" key={id}>
                  <input type="radio" name={sortGroup} checked={id === sort} onChange={() => onSort(id)} />
                  <span>{sortWord(id)}</span>
                </label>
              ))}
            </fieldset>
          </div>
          <div className="sheet__actions">
            <button className="button button--primary" type="button" onClick={close}>
              {words["action.showCount"]({ count: shownCount })}
            </button>
            <ClearAll anyOn={anyOn} onClear={onClear} className="button button--secondary" />
          </div>
        </>
      )}
    </Sheet>
  );
}
