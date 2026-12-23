import type { Episode, Picture, Season, Track, Version } from "../contract/models.ts";
import { interfaceLanguage, interfaceLanguageFirst, languageName, languageNames, numberLabels, sortSubtitles, subtitlePurposes, withPurposes, type TrackMarks } from "../player/labels.ts";
import { words } from "../words.ts";
import { cleanName, isolate, untrusted } from "./untrusted.ts";

// How a title's details are named on its page: versions by their picture, tracks as the player names them, and
// episodes and seasons as the server lists them.

export function readyVersions(versions: readonly Version[]): Version[] {
  return versions.filter((version) => version.state === "ready");
}

export function notReadyVersions(versions: readonly Version[]): Version[] {
  return versions.filter((version) => version.state !== "ready");
}

// A version not ready says why in words, never as a choice.
export function versionProblem(version: Version): string {
  if (version.state === "unsupported") return words["version.unsupported"]();
  if (version.state !== "failed") return words["version.waiting"]();
  switch (version.reason) {
    case "unreadable":
      return words["version.unreadable"]();
    case "limit":
      return words["version.limit"]();
    case "not-a-video":
      return words["version.notAVideo"]();
    case "no-picture":
      return words["version.noPicture"]();
    default:
      return words["version.waiting"]();
  }
}

function pictureSize(picture: Picture | null): string {
  return sizeName(picture?.width ?? 0);
}

// A picture's size by its width, as a version is named: "4K", "1080p", "720p" or "SD".
export function sizeName(width: number): string {
  if (width >= 3840) return words["picture.size4k"]();
  if (width >= 1920) return words["picture.size1080"]();
  if (width >= 1280) return words["picture.size720"]();
  return words["picture.sizeSd"]();
}

const hdrWords: Record<string, () => string> = {
  hdr10: words["picture.hdr10"],
  "hdr10-plus": words["picture.hdr10Plus"],
  hlg: words["picture.hlg"],
  "dolby-vision": words["picture.dolbyVision"],
};

// HDR is named only where the display can show it.
export function pictureName(picture: Picture | null, displayShowsHdr: boolean): string {
  const size = pictureSize(picture);
  const hdr = displayShowsHdr && picture ? hdrWords[picture.hdr]?.() : undefined;
  return hdr ? words["picture.withHdr"]({ size, hdr }) : size;
}

// Names alike are numbered in the server's order: the first keeps its name, the next is "1080p (2)".
function numbered(names: readonly string[], format: (name: string, number: number) => string): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : format(name, count);
  });
}

export function versionNames(versions: readonly Version[], displayShowsHdr: boolean): string[] {
  const names = versions.map((version) => pictureName(version.picture, displayShowsHdr));
  return numbered(names, (name, number) => words["version.numbered"]({ name, number }));
}

export function lengthMinutes(version: Version | undefined): number | undefined {
  if (!version || version.lengthMs === null || version.lengthMs <= 0) return undefined;
  return Math.max(1, Math.round(version.lengthMs / 60_000));
}

const channelLayouts: Record<number, string> = { 6: "5.1", 7: "6.1", 8: "7.1" };

export function channelLayout(channels: number): string | undefined {
  return channelLayouts[channels];
}

export function channelWords(channels: number): string {
  if (channels === 1) return words["tracks.mono"]();
  if (channels === 2) return words["tracks.stereo"]();
  return channelLayouts[channels] ?? words["tracks.channelCount"]({ count: channels });
}

// The language, the channels of an audio track, then every applicable mark.
function composeTrackName(track: Track, language: string): string {
  const base = track.kind === "audio" && track.channels !== null && track.channels > 0
    ? words["tracks.withChannels"]({ language, channels: channelWords(track.channels) })
    : language;
  if (track.kind !== "audio") {
    const marked = subtitlePurposes(base, { forced: track.forced, audioDescription: track.audioDescription, forDeaf: track.hearingImpaired });
    return withPurposes(marked, { commentary: track.commentary });
  }
  return withPurposes(base, {
    audioDescription: track.audioDescription,
    forHardOfHearing: track.hearingImpaired,
    commentary: track.commentary,
  });
}

function subtitleMarks(track: Track): TrackMarks {
  return { language: track.language ?? undefined, forced: track.forced, audioDescription: track.audioDescription, forDeaf: track.hearingImpaired };
}

export function trackName(track: Track): string {
  return composeTrackName(track, languageName(track.language));
}

// Tracks named alike take the file's own title where it differs, before numbering in the shown order.
function baseTrackNames(tracks: readonly Track[]): string[] {
  const languages = languageNames(tracks.map((track) => track.language));
  const names = tracks.map((track, index) => composeTrackName(track, languages[index] ?? languageName(track.language)));
  const alike = (name: string) => names.filter((other) => other === name).length > 1;
  return names.map((name, index) => {
    const title = cleanName(tracks[index]?.title ?? "");
    return alike(name) && title && title !== name ? isolate(title) : name;
  });
}

export function trackNames(tracks: readonly Track[]): string[] {
  return numberLabels(baseTrackNames(tracks));
}

export interface NamedTrack {
  track: Track;
  name: string;
}

function inSubtitleOrder(entries: readonly NamedTrack[], interfaceCode: string | undefined): NamedTrack[] {
  const sorted = sortSubtitles(entries, (entry) => subtitleMarks(entry.track));
  return interfaceLanguageFirst(sorted, (entry) => entry.track.language, interfaceCode);
}

// A version's list with a track only another version has, placed as the list orders its own: subtitles by their names,
// audio where its own file has it.
export function withTrack(listed: readonly NamedTrack[], added: NamedTrack, at: number, interfaceCode = interfaceLanguage()): NamedTrack[] {
  if (added.track.kind === "subtitle") return inSubtitleOrder([...listed, added], interfaceCode);
  return [...listed.slice(0, at), added, ...listed.slice(at)];
}

export function namedTracks(version: Version | undefined, kind: "audio" | "subtitle", interfaceCode = interfaceLanguage()): NamedTrack[] {
  const tracks = (version?.tracks ?? []).filter((track) => track.kind === kind);
  const names = baseTrackNames(tracks);
  const entries = tracks.map((track, index) => ({ track, name: names[index] ?? trackName(track) }));
  const ordered = kind === "subtitle" ? inSubtitleOrder(entries, interfaceCode) : entries;
  const labels = numberLabels(ordered.map((entry) => entry.name));
  return ordered.map((entry, index) => ({ track: entry.track, name: labels[index] ?? entry.name }));
}

// ---------- Episodes and seasons ----------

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

// What takes the action's place when the episode it would play isn't ready.
export function episodeNotReady(episode: Pick<Episode, "number" | "lastNumber" | "name">): string {
  const numbers = episodeNumbers(episode);
  const name = untrusted(episode.name);
  if (numbers === undefined && name) return words["episode.namedNotReadyToPlay"]({ name });
  if (numbers === undefined) return words["episode.unnumberedNotReadyToPlay"]();
  if (spansNumbers(episode)) return words["episode.numbersNotReadyToPlay"]({ numbers });
  return words["episode.notReadyToPlay"]({ episode: numbers });
}

// Numbered episodes in their order, then the unnumbered ones in the server's order.
export function orderedEpisodes<T extends Pick<Episode, "number">>(episodes: readonly T[]): T[] {
  const numberedOnes = episodes.filter((episode) => episode.number !== null);
  const unnumbered = episodes.filter((episode) => episode.number === null);
  return [...numberedOnes].sort((first, second) => (first.number ?? 0) - (second.number ?? 0)).concat(unnumbered);
}

// Specials last; the rest in the server's order.
export function orderedSeasons(seasons: readonly Season[]): Season[] {
  return [...seasons.filter((season) => !season.specials), ...seasons.filter((season) => season.specials)];
}

export function seasonLabel(season: Pick<Season, "name" | "number" | "specials">): string {
  const name = untrusted(season.name);
  if (name) return name;
  if (season.specials) return words["format.specials"]();
  return words["format.season"]({ season: season.number });
}

// Where choosing a server's episode in its show's list goes. With no start asked, the server resumes the viewer's
// place in it, else starts at its beginning: the list can't tell which episode is the viewer's current one.
export function episodeWatchAddress(episode: Pick<Episode, "id">): string {
  return `/watch/${episode.id}`;
}

// A season's part of the page's address: its number, or "specials".
export function seasonSlug(season: Pick<Season, "number" | "specials">): string {
  return season.specials ? "specials" : String(season.number);
}

// The season an address names, else the nearest number, else the first.
export function seasonAt(seasons: readonly Season[], slug: string | undefined): Season | undefined {
  if (slug === "specials") return seasons.find((season) => season.specials) ?? seasons[0];
  const wanted = Number(slug);
  const numberedSeasons = seasons.filter((season) => !season.specials);
  if (slug === undefined || !Number.isFinite(wanted) || numberedSeasons.length === 0) return seasons[0];
  const distance = (season: Season) => Math.abs(season.number - wanted);
  return numberedSeasons.reduce((nearest, season) => (distance(season) < distance(nearest) ? season : nearest));
}
