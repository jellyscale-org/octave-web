import type { Episode, Picture, Season, Track, Version } from "../contract/models.ts";
import { interfaceLanguage, languageName, languageNames, numberLabels, primaryLanguage, withPurposes } from "../player/labels.ts";
import { words } from "../words.ts";
import { episodeNumbers, episodeTitle, spansNumbers } from "./episodeWords.ts";
import { inSubtitleOrder, subtitleRows } from "./subtitleNames.ts";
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
  const base = track.channels !== null && track.channels > 0
    ? words["tracks.withChannels"]({ language, channels: channelWords(track.channels) })
    : language;
  return withPurposes(base, {
    audioDescription: track.audioDescription,
    forHardOfHearing: track.hearingImpaired,
    commentary: track.commentary,
  });
}

export function trackName(track: Track): string {
  return composeTrackName(track, languageName(track.language));
}

// Sounds named alike take the file's own title where it differs, before numbering in the shown order.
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

// A sound of the film itself: not commentary, audio description or for the hard of hearing.
function ordinarySound(track: Track): boolean {
  return track.kind === "audio" && !track.commentary && !track.audioDescription && !track.hearingImpaired;
}

// Whether one of the two is a dub of the other's language. A language that isn't known may be the same one.
function otherLanguage(first: Track, second: Track): boolean {
  const languages = [primaryLanguage(first.language), primaryLanguage(second.language)];
  return !languages.includes(undefined) && languages[0] !== languages[1];
}

// A sound's name, saying ", original" only to tell it from a dub in the list it is picked from, and only where the
// server says it is the original: the file's default can be the dub. It goes on last, after names are compared and
// numbered, so one sound is named alike in every version's list.
export function sayingOriginal(name: string, track: Track, listed: readonly Track[]): string {
  const original = track.original === true && ordinarySound(track)
    && listed.some((other) => ordinarySound(other) && otherLanguage(track, other));
  return withPurposes(name, { original });
}

export interface NamedTrack {
  track: Track;
  name: string;
}

// A version's list with a track only another version has, placed as the list orders its own: subtitles by their names,
// audio where its own file has it.
export function withTrack(listed: readonly NamedTrack[], added: NamedTrack, at: number, interfaceCode = interfaceLanguage()): NamedTrack[] {
  if (added.track.kind === "subtitle") return inSubtitleOrder([...listed, added], interfaceCode);
  return [...listed.slice(0, at), added, ...listed.slice(at)];
}

function tracksOfKind(version: Version | undefined, kind: "audio" | "subtitle"): Track[] {
  return (version?.tracks ?? []).filter((track) => track.kind === kind);
}

// Of tracks that read alike in every way one row is listed: the first, or the one of them in use, by the order inUse gives.
function inUseOr(tracks: readonly [Track, ...Track[]], inUse: readonly (string | undefined)[]): Track {
  const held = inUse.find((id) => tracks.some((track) => track.id === id));
  return tracks.find((track) => track.id === held) ?? tracks[0];
}

// The rows of one kind. A subtitle that is showing, kept or named by the Play answer is named in inUse, so it has a row.
export function namedTracks(
  version: Version | undefined,
  kind: "audio" | "subtitle",
  interfaceCode = interfaceLanguage(),
  inUse: readonly (string | undefined)[] = [],
): NamedTrack[] {
  const tracks = tracksOfKind(version, kind);
  if (kind === "subtitle") {
    return subtitleRows(tracks, interfaceCode).map((row) => ({ track: inUseOr(row.tracks, inUse), name: row.name }));
  }
  const names = numberLabels(baseTrackNames(tracks));
  return tracks.map((track, index) => ({ track, name: names[index] ?? trackName(track) }));
}

// Every subtitle with the name its row reads, a hidden one too, since a Play answer may name any of them.
export function everySubtitle(version: Version | undefined, interfaceCode = interfaceLanguage()): NamedTrack[] {
  return subtitleRows(tracksOfKind(version, "subtitle"), interfaceCode).flatMap((row) => row.tracks.map((track) => ({ track, name: row.name })));
}

// ---------- Episodes and seasons ----------

// "Episode 1", or "Episodes 4 and 5" for one file of both; none for an episode with no number.
export function episodeNumberLabel(episode: Pick<Episode, "number" | "lastNumber">): string | undefined {
  const numbers = episodeNumbers(episode);
  if (numbers === undefined) return undefined;
  return spansNumbers(episode) ? words["episode.untitledNumbers"]({ numbers }) : words["format.episodeUntitled"]({ episode: numbers });
}

// An episode with a number and a name of its own: shown "1 · The Crossing", heard "Episode 1, The Crossing". Any other
// is its title alone, "Episode 1" or "Pilot", so nothing is said twice.
export function episodeCaptions(episode: Pick<Episode, "number" | "lastNumber" | "name">): { shown: string; heard: string } {
  const numbers = episodeNumbers(episode);
  const label = episodeNumberLabel(episode);
  const name = episodeTitle(episode);
  if (numbers === undefined || label === undefined || !untrusted(episode.name)) return { shown: name, heard: name };
  return { shown: words["format.factPair"]({ first: numbers, rest: name }), heard: `${label}, ${name}` };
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
