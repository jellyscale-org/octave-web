import type { Episode, Season } from "../contract/models.ts";
import { episodeNumbers, episodeTitle } from "../data/episodeWords.ts";
import { orderedEpisodes, orderedSeasons } from "../data/titleDetails.ts";
import { untrusted } from "../data/untrusted.ts";
import { words } from "../words.ts";

// The episode that follows the one playing, as the countdown and Still watching? name it.
export interface NextUp {
  id: string;
  // "S2 E5, The Long Wave"
  label: string;
  // "Season 2, episode 5: The Long Wave", as a phone names it.
  line: string;
  // "Play S2 E5"
  action: string;
}

// "Season 2, episode 4: Night Shift"; a special or an unnumbered episode by its own name.
export function episodeLine(episode: Pick<Episode, "number" | "lastNumber" | "name" | "seasonNumber" | "seasonSpecials">): string {
  const numbers = episodeNumbers(episode);
  const name = untrusted(episode.name);
  if (episode.seasonSpecials || numbers === undefined) return episodeTitle(episode);
  if (!name) return words["format.seasonEpisode"]({ season: episode.seasonNumber, episode: numbers });
  return words["format.episodeLong"]({ season: episode.seasonNumber, episode: numbers, title: name });
}

// "S2 E5, The Long Wave"; an episode with no name or no number says what it has.
function nameOf(episode: Episode): string {
  const name = untrusted(episode.name) ?? "";
  if (episode.number === null) return name || episodeTitle(episode);
  const numbers = { season: episode.seasonNumber, episode: episode.number };
  return name ? words["format.episodeShortWithName"]({ ...numbers, title: name }) : words["format.episodeShort"](numbers);
}

function actionOf(episode: Episode): string {
  const name = untrusted(episode.name) ?? "";
  if (episode.number === null) return name ? words["action.playNamedEpisode"]({ name }) : words["action.playUnnumbered"]();
  if (episode.seasonSpecials) return words["action.playSpecialsEpisodeNumber"]({ episode: episode.number });
  return words["action.playEpisode"]({ season: episode.seasonNumber, episode: episode.number });
}

// The next ready episode after this one: the rest of its season, then the seasons after it as the show lists them.
export function nextAfter(seasons: readonly Season[], currentId: string): NextUp | undefined {
  const ordered = orderedSeasons(seasons);
  const at = ordered.findIndex((season) => season.episodes.some((episode) => episode.id === currentId));
  if (at < 0) return undefined;
  for (const [index, season] of ordered.slice(at).entries()) {
    const episodes = orderedEpisodes(season.episodes);
    // This season carries on after the episode playing; a later one starts at its first.
    const after = index === 0 ? episodes.findIndex((episode) => episode.id === currentId) + 1 : 0;
    const next = episodes.slice(after).find((episode) => episode.ready);
    if (next) return { id: next.id, label: nameOf(next), line: episodeLine(next), action: actionOf(next) };
  }
  return undefined;
}
