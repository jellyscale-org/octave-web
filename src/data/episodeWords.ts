import type { Episode, Season } from "../contract/models.ts";
import { words } from "../words.ts";
import { untrusted } from "./untrusted.ts";

// An episode's numbers, name and Play or Resume words. Continue watching shows them on Home, so they stay apart from the
// rest of a title's details, which load only with a title's page.

// "4", "4 and 5" or "4 to 6"; nothing for an episode with no number.
export function episodeNumbers(episode: Pick<Episode, "number" | "lastNumber">): string | undefined {
  if (episode.number === null) return undefined;
  const last = episode.lastNumber;
  if (last === null || last <= episode.number) return String(episode.number);
  return words["episode.numbers"]({ count: last - episode.number + 1, first: episode.number, last });
}

// One file of several episodes.
export function spansNumbers(episode: Pick<Episode, "number" | "lastNumber">): boolean {
  return episode.number !== null && episode.lastNumber !== null && episode.lastNumber > episode.number;
}

// The episode's own name, shown whole; else its numbers; else "Unnumbered episode".
export function episodeTitle(episode: Pick<Episode, "number" | "lastNumber" | "name">): string {
  const name = untrusted(episode.name);
  if (name) return name;
  const numbers = episodeNumbers(episode);
  if (numbers === undefined) return words["episode.unnumbered"]();
  if (spansNumbers(episode)) return words["episode.untitledNumbers"]({ numbers });
  return words["format.episodeUntitled"]({ episode: numbers });
}

// The action names the season only when another season is open.
export function episodeAction(
  episode: Pick<Episode, "number" | "lastNumber" | "name">,
  resume: boolean,
  other?: Pick<Season, "number" | "specials">,
): string {
  const numbers = episodeNumbers(episode);
  const name = untrusted(episode.name);
  const otherSeason = other && !other.specials ? other.number : undefined;
  if (numbers === undefined && name) {
    return resume ? words["action.resumeNamedEpisode"]({ name }) : words["action.playNamedEpisode"]({ name });
  }
  if (numbers === undefined) return resume ? words["action.resumeUnnumbered"]() : words["action.playUnnumbered"]();
  if (spansNumbers(episode)) {
    if (otherSeason !== undefined) {
      const values = { season: otherSeason, numbers };
      return resume ? words["action.resumeSeasonEpisodeNumbers"](values) : words["action.playSeasonEpisodeNumbers"](values);
    }
    return resume ? words["action.resumeEpisodeNumbers"]({ numbers }) : words["action.playEpisodeNumbers"]({ numbers });
  }
  if (other?.specials) {
    return resume ? words["action.resumeSpecialsEpisodeNumber"]({ episode: numbers }) : words["action.playSpecialsEpisodeNumber"]({ episode: numbers });
  }
  if (otherSeason !== undefined) {
    const values = { season: otherSeason, episode: numbers };
    return resume ? words["action.resumeSeasonEpisodeNumber"](values) : words["action.playSeasonEpisodeNumber"](values);
  }
  return resume ? words["action.resumeEpisodeNumber"]({ episode: numbers }) : words["action.playEpisodeNumber"]({ episode: numbers });
}

// Resume names the episode it carries on by its own name where it has one ("Resume Storm Signal"); otherwise, and for
// Play, the words are the episode's action.
export function resumeAction(
  episode: Pick<Episode, "number" | "lastNumber" | "name">,
  started: boolean,
  other?: Pick<Season, "number" | "specials">,
): string {
  const name = untrusted(episode.name);
  if (started && name) return words["action.resumeEpisodeName"]({ name });
  return episodeAction(episode, started, other);
}

// Start over in a show's menu names the episode, so it doesn't read as the whole show; as with marking, one with no
// number and a special are left unnamed.
export function startOverAction(episode: Pick<Episode, "number" | "lastNumber">, special: boolean): string {
  const numbers = episodeNumbers(episode);
  if (numbers === undefined || special) return words["action.startOver"]();
  if (spansNumbers(episode)) return words["action.startEpisodesOver"]({ numbers });
  return words["action.startEpisodeOver"]({ episode: numbers });
}

// Marking names the episode by its number alone, as a show's card stands for one episode. One with no number, and a
// special, whose number would read as a regular episode's, is marked by no name.
export function markAction(episode: Pick<Episode, "number" | "lastNumber" | "seasonSpecials">, watched = false): string {
  const numbers = episodeNumbers(episode);
  if (numbers === undefined || episode.seasonSpecials) return words[watched ? "action.markNotWatched" : "action.markWatched"]();
  if (spansNumbers(episode)) return words[watched ? "action.markEpisodesNotWatched" : "action.markEpisodesWatched"]({ numbers });
  return words[watched ? "action.markEpisodeNotWatched" : "action.markEpisodeWatched"]({ episode: numbers });
}
