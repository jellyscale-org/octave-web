import type { EpisodeDetails, FilmDetails, ShowDetails } from "../contract/answers.ts";
import type { Episode as ServerEpisode, Track, Version } from "../contract/models.ts";
import type { DisplayTitle, EpisodeAt, Season } from "./display.ts";
import { episodeKey } from "./display.ts";
import { sampleLibrary } from "./home.ts";
import type { EnrichedFacts } from "./titleFacts.ts";

// A sample build's titles in the shape the server answers, so its pages are drawn the same way. The sample's own
// extras (pictures, notes, people, places) stay on its DisplayTitle.

const languageCodes: Record<string, string> = { English: "eng", French: "fra", Spanish: "spa", German: "deu", Japanese: "jpn" };
const channelCounts: Record<string, number> = { mono: 1, stereo: 2, "5.1": 6, "7.1": 8 };

// "Spanish 5.1" or "English": a language, then any channels.
function sampleTrack(text: string, kind: "audio" | "subtitle", index: number, chosen: boolean): Track {
  const [language = "", channels = ""] = text.split(" ");
  return {
    id: `${kind}-${index}`, kind, codec: kind === "audio" ? "eac3" : "subrip", language: languageCodes[language] ?? null, title: null,
    channels: kind === "audio" ? channelCounts[channels] ?? 6 : null, text: kind === "subtitle", image: false, beside: false,
    default: chosen, forced: false, hearingImpaired: false, audioDescription: false, commentary: false,
  };
}

function uniqueTexts(values: readonly (string | undefined)[]): string[] {
  const present = values.filter((value): value is string => Boolean(value));
  return present.filter((value, index) => present.indexOf(value) === index);
}

function sampleTracks(title: DisplayTitle): Track[] {
  const audio = uniqueTexts([title.audio, ...(title.audioTracks ?? [])]);
  const subtitles = uniqueTexts([title.subtitles, ...(title.subtitleTracks ?? [])]);
  const audioTracks = (audio.length > 0 ? audio : ["English 5.1"]).map((text, index) => sampleTrack(text, "audio", index, index === 0));
  return [...audioTracks, ...subtitles.map((text, index) => sampleTrack(text, "subtitle", index, text === title.subtitles))];
}

function sampleVersion(id: string, minutes: number, title: DisplayTitle): Version {
  return {
    id: `${id}/version`, state: "ready", lengthMs: minutes * 60_000, chapters: [], tracks: sampleTracks(title),
    picture: { codec: "hevc", width: 1920, height: 1080, hdr: "sdr" },
  };
}

// The 4K HDR version first, as a server lists its best.
function sampleVersions(title: DisplayTitle): Version[] {
  const hd = sampleVersion(title.id, title.minutes, title);
  if (!title.uhd) return [hd];
  const uhd: Version = { ...hd, id: `${title.id}/version-4k`, picture: { codec: "hevc", width: 3840, height: 2160, hdr: "hdr10" } };
  return [uhd, hd];
}

// A sample title's own note, genre and people, as the facts a server's enrichment gives: names only, the director apart.
export function sampleFacts(title: DisplayTitle): EnrichedFacts {
  const people = title.people ?? [];
  const directors = people.filter((person) => person.credit === "director").map((person) => person.name);
  return {
    description: title.note,
    genres: title.genre ? [title.genre] : undefined,
    director: directors.length > 0 ? directors.join(", ") : undefined,
    cast: people.filter((person) => person.credit !== "director").map((person) => person.name),
    studio: title.studio,
  };
}

function sampleFilm(title: DisplayTitle): FilmDetails & { kind: "film" } {
  return {
    kind: "film", id: title.id, name: title.name, label: title.label ?? null, poster: null, widePicture: null, ready: true,
    year: title.year || null, versions: sampleVersions(title), ...sampleFacts(title),
  };
}

function seasonNumber(season: Season): number {
  return season.number ?? 0;
}

function sampleEpisode(title: DisplayTitle, at: EpisodeAt): ServerEpisode {
  return {
    id: episodeKey(title, at.season, at.episode), number: at.episode.number, lastNumber: null, name: at.episode.name ?? null,
    ready: true, seasonName: null, seasonNumber: seasonNumber(at.season), seasonSpecials: at.season.number === undefined,
    showName: title.name, lengthMs: at.episode.minutes * 60_000,
  };
}

function sampleShow(title: DisplayTitle): ShowDetails & { kind: "show" } {
  const seasons = (title.seasons ?? []).map((season) => ({
    id: `${title.id}@${season.number ?? "specials"}`, number: seasonNumber(season), name: null,
    specials: season.number === undefined, episodes: season.episodes.map((episode) => sampleEpisode(title, { season, episode })),
  }));
  return { kind: "show", id: title.id, name: title.name, poster: null, widePicture: null, year: title.year, seasons, ...sampleFacts(title) };
}

// Each of a show's episodes by the id the server shape gives it.
export function sampleEpisodes(title: DisplayTitle): Map<string, EpisodeAt> {
  const found = new Map<string, EpisodeAt>();
  for (const season of title.seasons ?? []) {
    for (const episode of season.episodes) found.set(episodeKey(title, season, episode), { season, episode });
  }
  return found;
}

// One sample episode by the id the server shape gives it, with the show it belongs to: a player given a single episode
// reaches it this way, as the server's app does.
export function sampleEpisodeIn(id: string, historyOf: string | null): (EpisodeAt & { title: DisplayTitle }) | undefined {
  for (const title of sampleLibrary(historyOf)) {
    const at = sampleEpisodes(title).get(id);
    if (at) return { ...at, title };
  }
  return undefined;
}

function sampleEpisodeDetails(id: string, historyOf: string | null): (EpisodeDetails & { kind: "episode" }) | undefined {
  const at = sampleEpisodeIn(id, historyOf);
  if (!at) return undefined;
  const { title } = at;
  const { director, cast } = sampleFacts(title);
  return {
    ...sampleEpisode(title, at), kind: "episode", seasonId: `${title.id}@${at.season.number ?? "specials"}`, showId: title.id,
    versions: [sampleVersion(id, at.episode.minutes, title)], description: at.episode.note, director, cast,
  };
}

export type SampleDetails = ReturnType<typeof sampleFilm> | ReturnType<typeof sampleShow> | NonNullable<ReturnType<typeof sampleEpisodeDetails>>;

export function sampleDetails(id: string, historyOf: string | null): SampleDetails | undefined {
  const title = sampleLibrary(historyOf).find((item) => item.id === id);
  if (title) return title.kind === "film" ? sampleFilm(title) : sampleShow(title);
  return sampleEpisodeDetails(id, historyOf);
}
