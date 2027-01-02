import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Episode, FilmDetails, Season, Track, Version } from "../contract/models.ts";
import { episodeAction, episodeTitle, markAction, resumeAction } from "./episodeWords.ts";
import {
  episodeNotReady,
  lengthMinutes,
  namedTracks,
  notReadyVersions,
  orderedEpisodes,
  orderedSeasons,
  readyVersions,
  seasonAt,
  seasonLabel,
  versionNames,
  versionProblem,
} from "./titleDetails.ts";
import { soundNames } from "./soundNames.ts";

interface ContractDocument {
  paths: Record<string, { get: { responses: Record<string, { content?: { "application/json"?: { examples?: Record<string, { value: unknown }> } } }> } }>;
}

const contract: ContractDocument = JSON.parse(readFileSync(new URL("../../spec/contract/contract.json", import.meta.url), "utf8"));
const film = contract.paths["/api/{version}/titles/{titleId}"]?.get.responses["200"]?.content?.["application/json"]?.examples?.film?.value as FilmDetails;

function track(fields: Partial<Track>): Track {
  return {
    id: "track", kind: "audio", codec: "aac", language: "eng", title: null, channels: 2, text: false, image: false,
    beside: false, default: false, forced: false, hearingImpaired: false, audioDescription: false, commentary: false, ...fields,
  };
}

function version(width: number, hdr = "sdr"): Version {
  return { id: `v${width}`, state: "ready", lengthMs: 6_000_000, chapters: [], tracks: [], picture: { codec: "hevc", width, height: 0, hdr } };
}

function subtitleNames(...tracks: Track[]): string[] {
  return namedTracks({ ...version(1920), tracks }, "subtitle", "und").map((named) => named.name);
}

function audioRows(tracks: Track[]): string[] {
  return soundNames(tracks).map((row) => row.label);
}

function episode(fields: Partial<Episode>): Episode {
  return {
    id: "episode", number: 1, lastNumber: null, name: null, ready: true, seasonName: null, seasonNumber: 1,
    seasonSpecials: false, showName: "The Harbour", ...fields,
  };
}

test("the contract's film plays its one ready version, named by its picture, and says why the other can't", () => {
  const ready = readyVersions(film.versions);
  assert.equal(ready.length, 1);
  assert.deepEqual(versionNames(ready, false), ["4K"]);
  assert.deepEqual(versionNames(ready, true), ["4K HDR10"]);
  assert.equal(lengthMinutes(ready[0]), 95);
  assert.deepEqual(notReadyVersions(film.versions).map(versionProblem), ["Couldn’t be read. It will be tried again."]);
  assert.deepEqual(namedTracks(ready[0], "audio").map((named) => named.name), ["English 7.1, Dolby TrueHD Atmos", "English 7.1, DTS-HD MA", "English stereo, AAC", "English 5.1, Dolby Digital Plus Atmos"]);
  assert.deepEqual(namedTracks(ready[0], "subtitle").map((named) => named.name), ["English · Deaf & hard of hearing"]);
});

test("a version's size is named by the server's rule, where either side is enough", () => {
  const cases: [number, number, string][] = [
    [3600, 0, "4K"], [0, 2000, "4K"], [3840, 1600, "4K"],
    [3599, 1999, "1080p"], [1800, 0, "1080p"], [0, 1000, "1080p"], [1440, 1080, "1080p"], [1920, 800, "1080p"],
    [1799, 999, "720p"], [1200, 0, "720p"], [0, 680, "720p"],
    [1199, 679, "SD"],
  ];
  for (const [width, height, name] of cases) {
    assert.deepEqual(versionNames([{ ...version(width), picture: { codec: "h264", width, height, hdr: "sdr" } }], false), [name], `${width} by ${height}`);
  }
});

test("versions alike are numbered in the server's order, and each kind not ready says why", () => {
  assert.deepEqual(versionNames([version(1920), version(3840, "dolby-vision"), version(1920), version(1280), version(720)], true), [
    "1080p", "4K Dolby Vision", "1080p (2)", "720p", "SD",
  ]);
  const problems = [
    { state: "waiting" }, { state: "failed", reason: "limit" }, { state: "failed", reason: "not-a-video" },
    { state: "failed", reason: "no-picture" }, { state: "unsupported" },
  ].map((fields) => versionProblem({ ...version(0), ...fields, lengthMs: null, picture: null, tracks: null, chapters: null }));
  assert.deepEqual(problems, ["Not ready yet", "Couldn’t be read in full", "Not a video", "Has no picture", "A disc image or folder, which can’t play here"]);
  assert.equal(lengthMinutes({ ...version(0), lengthMs: null }), undefined);
});

test("tracks named alike are numbered, never named by the file's title", () => {
  const names = audioRows([
    track({ channels: 6 }),
    track({ channels: 6, title: " Director’s\ncommentary " }),
    track({ channels: 6 }),
    track({ language: null, channels: 1 }),
    track({ language: "fre", channels: 2, audioDescription: true }),
    track({ language: "spa", commentary: true }),
  ]);
  assert.deepEqual(names, [
    "English 5.1, AAC", "English 5.1, AAC (2)", "English 5.1, AAC (3)", "Unknown language mono, AAC",
    "French stereo, AAC, audio description", "Commentary",
  ]);
  assert.deepEqual(subtitleNames(track({ kind: "subtitle", channels: null, forced: true })), ["English · Signs & foreign"]);
});

test("subtitle marks compose in order and one mark or none keeps its label", () => {
  assert.deepEqual(subtitleNames(
    track({ kind: "subtitle", channels: null }),
    track({ kind: "subtitle", channels: null, forced: true }),
    track({ kind: "subtitle", channels: null, hearingImpaired: true }),
    track({ kind: "subtitle", channels: null, forced: true, hearingImpaired: true }),
  ), [
    "English",
    "English · Signs & foreign",
    "English · Deaf & hard of hearing",
    "English · Signs & foreign, deaf & hard of hearing",
  ]);
});

test("audio purposes compose in order, and sound says for hard of hearing", () => {
  assert.deepEqual(audioRows([
    track({ audioDescription: true }),
    track({ hearingImpaired: true }),
    track({ audioDescription: true, hearingImpaired: true }),
  ]), [
    "English stereo, AAC, audio description",
    "English stereo, AAC, for hard of hearing",
    "English stereo, AAC, audio description, for hard of hearing",
  ]);
});

test("a lone region reads plainly, a differing variant tells tracks apart, and alike tracks are numbered", () => {
  assert.deepEqual(audioRows([track({ language: "por-BR", channels: null })]), ["Portuguese, AAC"]);
  assert.deepEqual(audioRows([
    track({ language: "por-BR", channels: null }),
    track({ language: "por-PT", channels: null }),
  ]), ["Brazilian Portuguese, AAC", "European Portuguese, AAC"]);
  assert.deepEqual(subtitleNames(
    track({ kind: "subtitle", channels: null, language: "zho-Hant" }),
    track({ kind: "subtitle", channels: null, language: "zho-Hans" }),
  ), ["Chinese (Simplified)", "Chinese (Traditional)"]);
  assert.deepEqual(audioRows([
    track({ language: "por-BR", channels: null }),
    track({ language: "por-BR", channels: null, title: " Director’s notes " }),
  ]), ["Portuguese, AAC", "Portuguese, AAC (2)"]);
  assert.deepEqual(audioRows([
    track({ language: "por-BR", channels: null }),
    track({ language: "por-BR", channels: null }),
  ]), ["Portuguese, AAC", "Portuguese, AAC (2)"]);
});

test("in one language and purpose a subtitle of text is listed before one of pictures, whose text copy stays under it", () => {
  const drawn = { kind: "subtitle", channels: null, codec: "hdmv_pgs_subtitle", text: false, image: true } as const;
  const listed = namedTracks({
    ...version(1920), tracks: [
      track({ ...drawn, id: "drawn" }),
      track({ ...drawn, id: "signs", forced: true }),
      track({ id: "written", kind: "subtitle", codec: "subrip", channels: null, text: true }),
      track({ id: "copy", kind: "subtitle", codec: "subrip", channels: null, text: true, derivedFrom: "drawn" }),
    ],
  }, "subtitle", "und");
  assert.deepEqual(listed.map((named) => named.track.id), ["written", "drawn", "copy", "signs"]);
});

test("subtitles sort by the name shown, while audio keeps the server's order", () => {
  const versionWithTracks = {
    ...version(1920),
    tracks: [
      track({ kind: "subtitle", channels: null, language: "spa" }),
      track({ kind: "subtitle", channels: null, language: "eng" }),
      track({ language: "spa", channels: 2 }),
      track({ language: "eng", channels: 2 }),
    ],
  };
  assert.deepEqual(namedTracks(versionWithTracks, "subtitle").map((named) => named.name), ["English", "Spanish"]);
  assert.deepEqual(namedTracks(versionWithTracks, "audio").map((named) => named.name), ["Spanish stereo, AAC", "English stereo, AAC"]);

  const alike = {
    ...version(1920),
    tracks: [
      track({ kind: "subtitle", channels: null, language: "spa" }),
      track({ kind: "subtitle", channels: null, language: "eng" }),
      track({ kind: "subtitle", channels: null, language: "eng", codec: "ass" }),
    ],
  };
  assert.deepEqual(namedTracks(alike, "subtitle").map((named) => named.name), ["English", "English (2)", "Spanish"]);

  const variants = {
    ...version(1920),
    tracks: [
      track({ kind: "subtitle", channels: null, language: "por-PT" }),
      track({ kind: "subtitle", channels: null, language: "por-BR" }),
    ],
  };
  assert.deepEqual(namedTracks(variants, "subtitle").map((named) => named.name), [
    "Portuguese (Brazil)", "Portuguese (Portugal)",
  ]);
});

test("an English interface puts English subtitles first by language code, never by file title", () => {
  const withEarlier = {
    ...version(1920),
    tracks: [
      track({ id: "albanian", kind: "subtitle", channels: null, language: "sqi", title: "English" }),
      track({ id: "arabic", kind: "subtitle", channels: null, language: "ara" }),
      track({ id: "english", kind: "subtitle", channels: null, language: "eng" }),
      track({ id: "deaf", kind: "subtitle", channels: null, language: "eng", hearingImpaired: true }),
      track({ id: "french", kind: "subtitle", channels: null, language: "fra" }),
    ],
  };
  const names = (interfaceCode: string) => namedTracks(withEarlier, "subtitle", interfaceCode).map((named) => [named.track.id, named.name]);
  assert.deepEqual(names("en-US"), [
    ["english", "English"],
    ["deaf", "English · Deaf & hard of hearing"],
    ["albanian", "Albanian"],
    ["arabic", "Arabic"],
    ["french", "French"],
  ]);
  assert.deepEqual(names("und"), [
    ["albanian", "Albanian"],
    ["arabic", "Arabic"],
    ["english", "English"],
    ["deaf", "English · Deaf & hard of hearing"],
    ["french", "French"],
  ]);
  assert.deepEqual(names("jpn"), names("und"));
});

test("episodes say their numbers, their own name, or that they have none, and the action names what plays", () => {
  assert.equal(episodeTitle(episode({ number: 4, lastNumber: 5 })), "Episodes 4 and 5");
  assert.equal(episodeTitle(episode({ number: 4, lastNumber: 6 })), "Episodes 4 to 6");
  assert.equal(episodeTitle(episode({ number: 4 })), "Episode 4");
  assert.equal(episodeTitle(episode({ number: null })), "Unnumbered episode");
  assert.equal(episodeTitle(episode({ number: null, name: "Pilot" })), "\u2068Pilot\u2069");
  assert.equal(episodeAction(episode({ number: 4 }), true), "Resume episode 4");
  assert.equal(episodeAction(episode({ number: 4 }), false, { number: 2, specials: false }), "Play season 2, episode 4");
  assert.equal(episodeAction(episode({ number: 4, lastNumber: 5 }), true), "Resume episodes 4 and 5");
  assert.equal(episodeAction(episode({ number: null, name: "Pilot" }), true), "Resume “\u2068Pilot\u2069”");
  assert.equal(episodeAction(episode({ number: null }), false), "Play the unnumbered episode");
  assert.equal(episodeNotReady(episode({ number: 4 })), "Episode 4 isn’t ready to play yet.");
  assert.equal(episodeAction(episode({ number: 1 }), true, { number: 0, specials: true }), "Resume Specials, episode 1");
});

test("Resume names a started episode by its own name, and otherwise says what the episode's action does", () => {
  assert.equal(resumeAction(episode({ number: 2, name: "Low Tide\u202E" }), true), "Resume \u2068Low Tide\u2069");
  assert.equal(resumeAction(episode({ number: 2, name: "\u202E" }), true), "Resume episode 2");
  assert.equal(resumeAction(episode({ number: 2, name: "Low Tide" }), false), "Play episode 2");
  assert.equal(resumeAction(episode({ number: 1, name: null }), true, { number: 0, specials: true }), "Resume Specials, episode 1");
});

test("marking names the episode a show's card acts on by its number, and one without a plain number by no number at all", () => {
  assert.equal(markAction(episode({ number: 4, name: "Low Tide" })), "Mark episode 4 as watched");
  assert.equal(markAction(episode({ number: 4, lastNumber: 5 })), "Mark episodes 4 and 5 as watched");
  assert.equal(markAction(episode({ number: null, name: "Pilot" })), "Mark as watched");
  assert.equal(markAction({ ...episode({ number: 1 }), seasonSpecials: true }), "Mark as watched");
});

test("names the server sends are cleaned of controls and isolated, alone and inside sentences", () => {
  const spoofed = "Pilot\u202E\u0000 txet";
  const hebrew = "\u05E4\u05D9\u05D9\u05DC\u05D5\u05D8";
  assert.equal(episodeTitle(episode({ name: spoofed })), "\u2068Pilot txet\u2069");
  assert.equal(episodeAction(episode({ number: null, name: hebrew }), true), `Resume “\u2068${hebrew}\u2069”`);
  assert.equal(episodeNotReady(episode({ number: null, name: "\u202E" })), "The unnumbered episode isn’t ready to play yet.");
  assert.equal(seasonLabel({ name: `${hebrew}\u2066`, number: 2, specials: false }), `\u2068${hebrew}\u2069`);
  assert.deepEqual(audioRows([track({ channels: 6 }), track({ channels: 6, commentary: true, title: "\u202Bשמע\u202C" })]), ["English 5.1, AAC", "Commentary: \u2068שמע\u2069"]);
});

test("unnumbered episodes follow the numbered ones, specials come last, and an address finds its season", () => {
  const order = orderedEpisodes([episode({ id: "pilot", number: null }), episode({ id: "two", number: 2 }), episode({ id: "one", number: 1 })]);
  assert.deepEqual(order.map((item) => item.id), ["one", "two", "pilot"]);
  const seasons: Season[] = [
    { id: "specials", number: 0, name: null, specials: true, episodes: [] },
    { id: "one", number: 1, name: null, specials: false, episodes: [] },
    { id: "three", number: 3, name: "The Last Winter", specials: false, episodes: [] },
  ];
  const ordered = orderedSeasons(seasons);
  assert.deepEqual(ordered.map(seasonLabel), ["Season 1", "\u2068The Last Winter\u2069", "Specials"]);
  assert.equal(seasonAt(ordered, "2")?.id, "one");
  assert.equal(seasonAt(ordered, "specials")?.id, "specials");
  assert.equal(seasonAt(ordered, undefined)?.id, "one");
});
