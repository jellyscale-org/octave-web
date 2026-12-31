import type { Episode, Season } from "../contract/models.ts";
import { words } from "../words.ts";
import { episodeCaptions, seasonLabel } from "./titleDetails.ts";

// What counts as watched on a show, and what its check button offers. Specials never count, and nothing with no
// regular episodes is watched.

export function seasonWatched(season: Season): boolean {
  return !season.specials && season.episodes.length > 0 && season.episodes.every((episode) => episode.watched === true);
}

export function showWatched(seasons: readonly Season[]): boolean {
  const regular = seasons.filter((season) => !season.specials).flatMap((season) => season.episodes);
  return regular.length > 0 && regular.every((episode) => episode.watched === true);
}

export interface WatchRow {
  scope: "episode" | "season" | "show";
  id: string;
  label: string;
  watched: boolean;
}

// The menu's rows: the episode Play names, the season showing and the whole show. An episode that isn't ready offers
// nothing, and the specials are marked one at a time.
export function showWatchRows(showId: string, seasons: readonly Season[], shown: Season | undefined, playing: Episode | undefined): WatchRow[] {
  const rows: WatchRow[] = [];
  if (playing?.ready) {
    rows.push({ scope: "episode", id: playing.id, label: episodeCaptions(playing).shown, watched: playing.watched === true });
  }
  if (shown && !shown.specials) {
    rows.push({ scope: "season", id: shown.id, label: seasonLabel(shown), watched: seasonWatched(shown) });
  }
  rows.push({ scope: "show", id: showId, label: words["title.wholeShow"](), watched: showWatched(seasons) });
  return rows;
}
