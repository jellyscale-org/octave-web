import type { KeyboardEvent } from "react";
import type { Season } from "../contract/models.ts";
import { seasonLabel, seasonSlug } from "../data/titleDetails.ts";
import { words } from "../words.ts";
import { ChoiceMenu } from "./ChoiceMenu.tsx";
import { Icon } from "./Icons.tsx";

// More than this many seasons use a Season menu instead of tabs.
const mostTabs = 5;

// Whether the seasons show as tabs, each tab labeling the episodes beneath it.
export function seasonsAsTabs(seasons: readonly Season[]): boolean {
  return seasons.length > 1 && seasons.length <= mostTabs;
}

// By place, not number: a server may list two seasons with the same number.
export function seasonTabId(seasons: readonly Season[], season: Season): string {
  return `season-tab-${seasons.indexOf(season)}`;
}

interface SeasonsProps {
  seasons: readonly Season[];
  selected: Season;
  panelId: string;
  onChoose: (season: Season) => void;
}

interface SeasonMenuProps {
  seasons: readonly Season[];
  selected: Season;
  onChoose: (season: Season) => void;
  className: string;
}

// A button naming the open season, with a menu of every season and its episodes.
export function SeasonMenu({ seasons, selected, onChoose, className }: SeasonMenuProps) {
  return (
    <ChoiceMenu
      name={words["heading.seasons"]()}
      buttonName={`${seasonLabel(selected)}, ${words["format.seasonCount"]({ count: seasons.length })}`}
      className={className}
      button={<><span>{seasonLabel(selected)}</span><Icon name="down" /></>}
      choices={seasons.map((season) => ({
        id: season.id,
        label: seasonLabel(season),
        detail: words["format.episodeCount"]({ count: season.episodes.length }),
        selected: season === selected,
      }))}
      onPick={(id) => {
        const season = seasons.find((item) => item.id === id);
        if (season) onChoose(season);
      }}
    />
  );
}

// Up to five seasons are tabs; more open a menu at the selected one; a single season needs neither.
export function Seasons({ seasons, selected, panelId, onChoose }: SeasonsProps) {
  if (seasons.length < 2) return null;

  if (seasons.length > mostTabs) {
    return (
      <div className="seasons seasons--many">
        <SeasonMenu seasons={seasons} selected={selected} onChoose={onChoose} className="button button--secondary" />
      </div>
    );
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = seasons[index + (event.key === "ArrowRight" ? 1 : -1)];
    if (next) onChoose(next);
  }

  return (
    <div className="seasons" role="tablist" aria-label={words["heading.seasons"]()}>
      {seasons.map((season, index) => {
        const isSelected = season === selected;
        return (
          <button
            className="seasons__tab"
            role="tab"
            type="button"
            key={season.id}
            id={seasonTabId(seasons, season)}
            data-season-key={seasonSlug(season)}
            aria-selected={isSelected}
            aria-controls={isSelected ? panelId : undefined}
            // One Tab stop, on the open season: the arrows move between seasons, and Tab goes on to its episodes.
            tabIndex={isSelected ? 0 : -1}
            onClick={() => onChoose(season)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {seasonLabel(season)}
          </button>
        );
      })}
    </div>
  );
}
