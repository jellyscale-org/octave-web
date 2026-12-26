import { sortWord, type SortId } from "../data/browse.ts";
import { sortIds } from "../data/preferences.ts";
import { words } from "../words.ts";
import { ChoiceMenu } from "./ChoiceMenu.tsx";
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
