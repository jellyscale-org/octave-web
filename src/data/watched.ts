import type { Episode, Season } from "../contract/models.ts";
import { words } from "../words.ts";
import { episodeTitle } from "./episodeWords.ts";
import { episodeCaptions, seasonLabel } from "./titleDetails.ts";
import { untrusted } from "./untrusted.ts";

// What counts as watched on a show, and what its check button offers. Specials never count, and nothing with no
// regular episodes is watched.

function regularEpisodes(seasons: readonly Season[]): Episode[] {
  return seasons.filter((season) => !season.specials).flatMap((season) => season.episodes);
}

export function seasonWatched(season: Season): boolean {
  return !season.specials && season.episodes.length > 0 && season.episodes.every((episode) => episode.watched === true);
}

export function showWatched(seasons: readonly Season[]): boolean {
  const regular = regularEpisodes(seasons);
  return regular.length > 0 && regular.every((episode) => episode.watched === true);
}

export interface WatchRow {
  scope: "episode" | "season" | "show";
  id: string;
  label: string;
  watched: boolean;
  // The season's number, for its row.
  season?: number;
}

// The menu's rows: the episode Play names, the season showing and the whole show. An episode that isn't ready offers
// nothing, and the specials are marked one at a time.
export function showWatchRows(showId: string, seasons: readonly Season[], shown: Season | undefined, playing: Episode | undefined): WatchRow[] {
  const rows: WatchRow[] = [];
  if (playing?.ready) {
    rows.push({ scope: "episode", id: playing.id, label: episodeCaptions(playing).shown, watched: playing.watched === true });
  }
  if (shown && !shown.specials && shown.episodes.length > 0) {
    rows.push({ scope: "season", id: shown.id, label: seasonLabel(shown), watched: seasonWatched(shown), season: shown.number });
  }
  if (regularEpisodes(seasons).length > 0) {
    rows.push({ scope: "show", id: showId, label: words["title.wholeShow"](), watched: showWatched(seasons) });
  }
  return rows;
}

export interface Question {
  title: string;
  // None where nothing would be forgotten.
  body?: string;
  action: string;
}

// The line under a question, naming only what the mark will really forget: a place, and which episodes were watched.
function forgotten(unmarking: boolean, place: Episode | undefined, anyWatched: boolean): string | undefined {
  const name = place && episodeTitle(place);
  if (unmarking) return name ? words["watch.forgetsPlaceAndHaveWatched"]({ name }) : words["watch.forgetsWatched"]();
  if (!name) return anyWatched ? words["watch.forgetsEarlierWatched"]() : undefined;
  return anyWatched ? words["watch.forgetsPlaceAndWatched"]({ name }) : words["watch.forgetsPlace"]({ name });
}

// A season with a name of its own is asked about by it, as its tab shows it; else by its number.
function askTitle(unmarking: boolean, season: number | undefined, name: string | undefined): string {
  if (season === undefined) return unmarking ? words["watch.askShowNot"]() : words["watch.askShow"]();
  if (name) return unmarking ? words["watch.askSeasonNamedNot"]({ name }) : words["watch.askSeasonNamed"]({ name });
  return unmarking ? words["watch.askSeasonNot"]({ season }) : words["watch.askSeason"]({ season });
}

// What a season or a whole show asks before it is marked either way, since what that replaces can't be brought back.
// Its place is named where the server's carry-on episode is one it covers and was stopped part-way.
export function watchQuestion(row: WatchRow, seasons: readonly Season[], continued: { episode: Episode; positionMs: number } | null | undefined): Question {
  const own = row.season === undefined ? undefined : seasons.find((item) => item.id === row.id);
  const covered = row.season === undefined ? regularEpisodes(seasons) : own?.episodes ?? [];
  const stopped = continued && continued.positionMs > 0 && covered.some((episode) => episode.id === continued.episode.id);
  const body = forgotten(row.watched, stopped ? continued.episode : undefined, covered.some((episode) => episode.watched === true));
  const title = askTitle(row.watched, row.season, untrusted(own?.name));
  return { title, body, action: row.watched ? words["action.markNotWatched"]() : words["action.markWatched"]() };
}
