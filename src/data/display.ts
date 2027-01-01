import { words } from "../words.ts";
import { isolate } from "./untrusted.ts";

// Keys whose word needs no values: headings and one-line copy.
export type PlainWordKey = {
  [Key in keyof typeof words]: Parameters<(typeof words)[Key]> extends [] ? Key : never;
}[keyof typeof words];

export interface Place {
  durationMinutes: number;
  leftMinutes: number;
  // The share played, from 0 to 1, where it is known more finely than whole minutes.
  played?: number;
  season?: number;
  episode?: number;
}

// The progress is drawn only when the server knows the length, on the same clock as the place, so a title only just
// started still shows its sliver; the minutes left never pass the length as rounded.
export function placeOf(entry: { positionMs: number; lengthMs: number | null }): Place | undefined {
  if (entry.lengthMs === null || entry.lengthMs <= 0 || entry.positionMs <= 0) return undefined;
  const leftMs = Math.max(0, entry.lengthMs - entry.positionMs);
  const durationMinutes = Math.max(1, Math.round(entry.lengthMs / 60_000));
  const played = Math.min(1, entry.positionMs / entry.lengthMs);
  return { durationMinutes, leftMinutes: Math.min(durationMinutes, Math.ceil(leftMs / 60_000)), played };
}

export interface Person {
  name: string;
  role: string;
  hasPhoto?: boolean;
  seed: number;
  // How a title page's credits name them: among those starring, or as its director.
  credit?: "star" | "director";
}

export interface Episode {
  number: number;
  name?: string;
  note?: string;
  minutes: number;
  seed: number;
  // A 16:9 still's address; without one the row keeps the placeholder tone.
  still?: string;
  place?: Place;
  watched?: boolean;
  isNew?: boolean;
}

export interface EpisodeAt {
  season: Season;
  episode: Episode;
}

export interface Season {
  number?: number;
  episodes: readonly Episode[];
}

// Picture addresses: a 16:9 picture and a 2:3 poster, each optional.
export interface TitleArt {
  wide?: string;
  poster?: string;
  // In place of a wide picture, one that already shows the title in its art, with its size: a stage alone draws it.
  lettered?: { address: string; width: number; height: number };
}

export interface DisplayTitle {
  id: string;
  art?: TitleArt;
  name: string;
  kind: "film" | "show";
  year: number;
  minutes: number;
  seed: number;
  // A film's cut or part, as the server words it, cleaned; shows have none.
  label?: string;
  note?: string;
  genre?: string;
  // A sample's own studio, as a server's enrichment would give it.
  studio?: string;
  // A 4K HDR version besides the 1080p one.
  uhd?: boolean;
  place?: Place;
  originalTitle?: string;
  audio?: string;
  subtitles?: string;
  audioTracks?: readonly string[];
  subtitleTracks?: readonly string[];
  people?: readonly Person[];
  watched?: boolean;
  seasons?: readonly Season[];
  added?: number;
  // Known only from the server's list: no running time, seasons or history; its page asks the server for the rest.
  listOnly?: boolean;
  // A server's Continue watching entry: what Play starts (the film, or the show's episode), whether it was
  // started, and the running time of what it starts, where known.
  resume?: { playId: string; started: boolean; minutes?: number; episode?: ResumeEpisode };
}

// The episode a show's entry plays: "S2 E4" for its card's name, "Season 2, episode 4" where it sits (none for a
// special or an episode with no number), Play's or Resume's words, the words that mark it as watched and that start it
// over, and whether it is a special.
export interface ResumeEpisode {
  short: string;
  where?: string;
  action: string;
  mark: string;
  startOver: string;
  special: boolean;
}

// A show can be in Continue watching twice, for its regular episodes and at a special. Its card stays the same one as the
// show moves to its next episode.
export function cardKey(title: DisplayTitle): string {
  return title.resume?.episode?.special ? title.resume.playId : title.id;
}

export interface HomeRow {
  id: string;
  // A genre row is headed by its genre, ready to show.
  heading: PlainWordKey | { genre: string };
  layout: "wide" | "poster";
  titles: readonly DisplayTitle[];
}

// Name order leaves out a leading article, as the server's does; a name that is only an article keeps it.
export function withoutArticle(name: string): string {
  // ASCII letters spelled out, so no locale or case folding can match another character.
  return name.replace(/^(?:[Tt][Hh][Ee]|[Aa][Nn]?)\p{White_Space}+/u, "") || name;
}

// The letter a card without a picture shows: the first code point after a leading article, as written.
export function cardLetter(name: string): string {
  return Array.from(withoutArticle(name))[0] ?? "";
}

export function timeLeft(place: Place): string {
  if (place.leftMinutes < 60) return words["format.minutesLeft"]({ minutes: String(place.leftMinutes) });
  const hours = String(Math.floor(place.leftMinutes / 60));
  const minutes = String(place.leftMinutes % 60);
  return words["format.hoursMinutesLeft"]({ hours, minutes });
}

export function durationWord(minutes: number): string {
  return words["format.duration"]({ hours: Math.floor(minutes / 60), minutes: String(minutes % 60) });
}

// Facts joined by middle dots, each only where known.
export function dotted(facts: readonly (string | undefined)[]): string {
  const known = facts.filter((fact): fact is string => Boolean(fact));
  return known.slice(1).reduce((line, fact) => words["format.factPair"]({ first: line, rest: fact }), known[0] ?? "");
}

interface Facts {
  kind: "film" | "show";
  year: number | null;
  // A film's running time, or a show's seasons.
  extent?: string;
}

// The fact line, each fact only where reported: "Film · 2022 · 1 h 43 min"; "Show · 2018 · 3 seasons". Genres show as chips.
export function factLine({ kind, year, extent }: Facts): string {
  const kindWord = kind === "film" ? words["title.kindFilm"]() : words["title.kindShow"]();
  return dotted([kindWord, year === null ? undefined : String(year), extent]);
}

interface PhoneFacts {
  genres: readonly string[];
  year: number | null;
  // A show's seasons.
  extent?: string;
}

// The one plain line under a title on a phone, each fact only where reported: "Science Fiction, Adventure · 2021". It names
// no kind and no running time.
export function phoneFactLine({ genres, year, extent }: PhoneFacts): string {
  const genreList = genres.map((genre) => isolate(genre)).join(", ");
  return dotted([genreList, year === null ? undefined : String(year), extent]);
}

// Where Play goes: a server's Continue watching entry plays its own film or episode from the server's place.
export function watchPath(title: DisplayTitle): string {
  return `/watch/${title.resume?.playId ?? title.id}`;
}

// Play carries on, rather than starts, a title with a place.
export function resumes(title: DisplayTitle, hasPlace: boolean): boolean {
  return hasPlace || Boolean(title.resume?.started);
}

export function titleMeta(title: DisplayTitle, hasPlace = true): string {
  if (title.resume?.episode) return title.resume.episode.short;
  if (title.listOnly) return posterMeta(title);
  const place = hasPlace ? title.place : undefined;
  if (place?.season !== undefined && place.episode !== undefined) {
    return words["format.episodeShort"]({ season: place.season, episode: place.episode });
  }
  if (title.kind === "film") return durationWord(title.minutes);
  return words["format.seasonCount"]({ count: title.seasons?.length ?? 1 });
}

// The name, the meta, a film's label, its picture mark and the time left, in the order the card shows them.
export function cardName(title: DisplayTitle, hasPlace = true, mark?: string): string {
  const meta = titleMeta(title, hasPlace);
  const named = meta ? `${title.name} ${meta}` : title.name;
  const left = title.place && hasPlace ? timeLeft(title.place) : undefined;
  return [named, title.label, mark, left].filter(Boolean).join(", ");
}

export function episodeName(episode: Episode): string {
  return episode.name ?? words["format.episodeUntitled"]({ episode: episode.number });
}

export function episodeKey(title: DisplayTitle, season: Season, episode: Episode): string {
  return `${title.id}@${season.number ?? "specials"}.${episode.number}`;
}

export function nextEpisode(title: DisplayTitle): { season: Season; episode: Episode } | undefined {
  for (const season of title.seasons ?? []) {
    const current = season.episodes.find((episode) => episode.place);
    if (current) return { season, episode: current };
  }
  const [first] = title.seasons ?? [];
  const [firstEpisode] = first?.episodes ?? [];
  if (!first || !firstEpisode) return undefined;
  return { season: first, episode: firstEpisode };
}

export function placeEpisode(title: DisplayTitle): { season: Season; episode: Episode } | undefined {
  const place = title.place;
  if (place?.season === undefined || place.episode === undefined) return undefined;
  const season = title.seasons?.find((item) => item.number === place.season);
  const episode = season?.episodes.find((item) => item.number === place.episode);
  return season && episode ? { season, episode } : undefined;
}

// A poster in Films or Shows says the year of a film and the seasons of a show.
// A fact the server didn't report is left out.
export function posterMeta(title: DisplayTitle): string {
  if (title.listOnly) return title.year ? String(title.year) : "";
  if (title.kind === "film") return title.year ? String(title.year) : "";
  return words["format.seasonCount"]({ count: title.seasons?.length ?? 1 });
}
