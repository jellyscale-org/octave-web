import type { ReactNode } from "react";
import type { FilterId, FilterOption, SortId } from "../data/browse.ts";
import { finishChoices, finishInstant, sortWord } from "../data/browse.ts";
import { sortIds } from "../data/preferences.ts";
import { words } from "../words.ts";
import { ChoiceMenu } from "./ChoiceMenu.tsx";
import { Icon } from "./Icons.tsx";
import { clockTime } from "./useClock.ts";

export interface FinishBy {
  // Minutes since midnight, or nothing for any time.
  chosen: number | undefined;
  now: number;
  onPick: (finishBy: number | undefined) => void;
}

const anyTime = "any";

// A menu button: its label carries the time chosen, with the check while one is set.
export function FinishByMenu({ chosen, now, onPick }: FinishBy) {
  const timeWord = (finishBy: number) => clockTime(new Date(finishInstant(finishBy, now)));
  const label = chosen === undefined ? words["filter.finishByAny"]() : words["filter.finishBy"]({ time: timeWord(chosen) });
  const choices = [
    { id: anyTime, label: words["filter.finishByAny"](), selected: chosen === undefined },
    ...finishChoices(now).map((finishBy) => ({ id: String(finishBy), label: timeWord(finishBy), selected: finishBy === chosen })),
  ];
  // A chosen time stays offered even once the next ones have moved on.
  if (chosen !== undefined && !choices.some((choice) => choice.selected)) {
    choices.splice(1, 0, { id: String(chosen), label: timeWord(chosen), selected: true });
  }
  return (
    <div data-control="finish">
      <ChoiceMenu
        name={label}
        className={chosen === undefined ? "chip" : "chip chip--selected"}
        button={(
          <>
            {chosen !== undefined && <Icon name="check" />}
            <span>{label}</span>
            <Icon name="down" />
          </>
        )}
        choices={choices}
        onPick={(id) => onPick(id === anyTime ? undefined : Number(id))}
      />
    </div>
  );
}

// Sort names the order in use.
export function SortMenu({ sort, onPick, className }: { sort: SortId; onPick: (sort: SortId) => void; className: string }) {
  const label = words["sort.current"]({ order: sortWord(sort) });
  return (
    <div data-control="sort">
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

interface QuickFiltersProps {
  options: readonly FilterOption[];
  selected: readonly FilterId[];
  onToggle: (id: FilterId) => void;
  // Only where the list carries running times.
  finish?: FinishBy;
  // What ends the line, such as Clear all.
  end?: ReactNode;
}

// The quick filters: each applies at once, and they combine.
export function QuickFilters({ options, selected, onToggle, finish, end }: QuickFiltersProps) {
  if (options.length === 0 && !finish) return null;
  return (
    <div className="quick-filters" role="group" aria-label={words["heading.filters"]()}>
      {options.map((option) => {
        const pressed = selected.includes(option.id);
        return (
          <button
            className="chip"
            type="button"
            key={option.id}
            data-control={`filter-${option.id}`}
            aria-pressed={pressed}
            onClick={() => onToggle(option.id)}
          >
            {pressed && <Icon name="check" />}
            <span>{option.label}</span>
          </button>
        );
      })}
      {finish && <FinishByMenu {...finish} />}
      {end}
    </div>
  );
}

// Always there, so the line never changes shape; unavailable while nothing is on.
export function ClearAll({ anyOn, onClear, className }: { anyOn: boolean; onClear: () => void; className: string }) {
  return (
    <button
      className={className}
      type="button"
      data-control="clear"
      aria-disabled={!anyOn}
      onClick={() => {
        if (anyOn) onClear();
      }}
    >
      {words["action.clearAll"]()}
    </button>
  );
}
