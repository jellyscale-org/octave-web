import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track, Version } from "../contract/models.ts";
import { everySubtitle, namedTracks } from "./titleDetails.ts";

function subtitle(id: string, language: string | null, title: string | null = null, marks: Partial<Track> = {}): Track {
  return {
    id, kind: "subtitle", codec: "subrip", channels: null, language, title, default: false, forced: false,
    hearingImpaired: false, audioDescription: false, commentary: false, beside: false, image: false, text: true, ...marks,
  };
}

function version(...tracks: Track[]): Version {
  return { id: "version", state: "ready", lengthMs: null, picture: null, chapters: null, tracks };
}

// "und" keeps the list from putting the interface's language first.
const names = (...tracks: Track[]) => namedTracks(version(...tracks), "subtitle", "und").map((named) => named.name);
const listed = (tracks: Track[], inUse: string[] = []) =>
  namedTracks(version(...tracks), "subtitle", "und", inUse).map((named) => [named.track.id, named.name]);

test("Spider-Verse's Spanish tracks read apart by region and commentary", () => {
  assert.deepEqual(names(
    subtitle("castilian", "spa", "Spanish (Castilian)"),
    subtitle("latin", "spa", "Spanish (Latin American)"),
    subtitle("castilian-talk", "spa", "Spanish (Castilian) (Commentary)", { commentary: true }),
    subtitle("latin-talk", "spa", "Spanish (Latin American) (Commentary)", { commentary: true }),
  ), ["Spanish (Spain)", "Spanish (Latin America)", "Spanish (Spain) · Commentary", "Spanish (Latin America) · Commentary"]);
});

test("Futurama's tracks read apart by a purpose and a region only their titles give", () => {
  assert.deepEqual(names(
    subtitle("english", "eng"),
    subtitle("english-sdh", "eng", "SDH"),
    subtitle("latin", "spa", "Latin American"),
    subtitle("spain", "spa", "European"),
    subtitle("brazil", "por", "Brazilian"),
    subtitle("portugal", "por", "European"),
  ), [
    "English", "English · Deaf & hard of hearing", "Portuguese (Brazil)", "Portuguese (Portugal)",
    "Spanish (Latin America)", "Spanish (Spain)",
  ]);
});

test("a track is named for signs by the server's field, the file's mark or a title saying forced, never one denying it", () => {
  const named = (title: string, marks: Partial<Track> = {}) => names(subtitle("titled", "eng", title, marks))[0];
  assert.equal(named("Lettering", { signsAndSongs: true }), "English · Signs & foreign");
  assert.equal(named("Anything", { forced: true }), "English · Signs & foreign");
  assert.equal(named("English (Forced)"), "English · Signs & foreign");
  for (const title of ["Non-Forced", "Not forced", "Full + Signs", "Songs"]) assert.equal(named(title), "English", title);
});

// The exact titles of Superman's tracks on the test server are not recorded: these are modeled on what they name.
const superman = [
  subtitle("english", "eng", "English (United States)"),
  subtitle("deaf", "eng", "English (United States) SDH", { hearingImpaired: true }),
  subtitle("deaf-again", "eng", "English (United States) SDH", { hearingImpaired: true }),
  subtitle("latin", "spa", "Spanish (Latin America)"),
  subtitle("spanish", "spa", "Spanish"),
  subtitle("latin-deaf", "spa", "Spanish (Latin America) SDH", { hearingImpaired: true }),
];

test("Superman's identical pair is one row, a region all share is left out, and one only some have is shown", () => {
  assert.deepEqual(listed(superman), [
    ["english", "English"],
    ["deaf", "English · Deaf & hard of hearing"],
    ["latin", "Spanish (Latin America)"],
    ["spanish", "Spanish"],
    ["latin-deaf", "Spanish (Latin America) · Deaf & hard of hearing"],
  ]);
});

test("a hidden duplicate in use takes the first one's place, and every id still has its row's name", () => {
  assert.deepEqual(listed(superman, ["deaf-again"])[1], ["deaf-again", "English · Deaf & hard of hearing"]);
  assert.equal(listed(superman, ["deaf-again"]).length, 5);
  const every = everySubtitle(version(...superman)).map((named) => [named.track.id, named.name]);
  assert.deepEqual(every.filter(([id]) => id?.startsWith("deaf")), [
    ["deaf", "English · Deaf & hard of hearing"],
    ["deaf-again", "English · Deaf & hard of hearing"],
  ]);
});

test("three alike tracks are one row, and rows alike that differ in language, flags, format or title are numbered", () => {
  assert.deepEqual(names(subtitle("one", "eng"), subtitle("two", "eng"), subtitle("three", "eng")), ["English"]);
  assert.deepEqual(names(
    subtitle("plain", "eng"),
    subtitle("other-format", "eng", null, { codec: "ass" }),
    subtitle("other-title", "eng", "Retimed"),
    subtitle("default", "eng", null, { default: true }),
    subtitle("sidecar", "eng", null, { beside: true }),
  ), ["English", "English (2)", "English (3)", "English (4)", "English (5)"]);
});

test("a title is never shown, and only whole words of the fixed list are read from it", () => {
  assert.deepEqual(names(
    subtitle("file", "fra", "movie.fre.PGS.srt"),
    subtitle("hispanic", "spa", "Hispanic Chile Spainish"),
    subtitle("german", "deu", "European"),
  ), ["French", "German", "Spanish"]);
  assert.deepEqual(names(subtitle("latin", "spa", "[LATIN-AMERICAN]_forced"), subtitle("spain", "spa", "castellano")), [
    "Spanish (Latin America) · Signs & foreign", "Spanish (Spain)",
  ]);
  assert.deepEqual(names(subtitle("both", "spa", "Castilian / Latino"), subtitle("none", "spa")), ["Spanish", "Spanish (2)"]);
});

test("right-to-left words and hidden direction marks around or inside a clue don't hide it", () => {
  assert.deepEqual(names(subtitle("hebrew", "heb", "‫כתוביות SDH‬")), ["Hebrew · Deaf & hard of hearing"]);
  assert.deepEqual(names(subtitle("marked", "ara", "العربية SD‏H")), ["Arabic · Deaf & hard of hearing"]);
});

test("each purpose word reads as its purpose, on a lone track too, joined to the flags", () => {
  for (const word of ["SDH", "CC", "hi"]) assert.deepEqual(names(subtitle("one", "eng", word)), ["English · Deaf & hard of hearing"]);
  assert.deepEqual(names(subtitle("one", "eng", "Forced")), ["English · Signs & foreign"]);
  assert.deepEqual(names(subtitle("one", "eng", "Director Commentary")), ["English · Commentary"]);
  assert.deepEqual(names(subtitle("one", "eng", "SDH Signs", { commentary: true, signsAndSongs: true })), [
    "English · Signs & foreign, deaf & hard of hearing, commentary",
  ]);
});

test("a region in the language code is used before one in the title, and a lone or shared one is left out", () => {
  assert.deepEqual(names(subtitle("latin", "spa-419", "Castilian"), subtitle("spain", "spa-ES", "Latino")), [
    "Spanish (Latin America)", "Spanish (Spain)",
  ]);
  assert.deepEqual(names(subtitle("lone", "por-BR", "European")), ["Portuguese"]);
  assert.deepEqual(names(subtitle("one", "eng-US"), subtitle("two", "eng", "United States SDH")), [
    "English · Deaf & hard of hearing", "English",
  ]);
  assert.deepEqual(names(subtitle("canada", "fra", "Canadian"), subtitle("france", "fra", "Parisian")), [
    "French (Canada)", "French (France)",
  ]);
  assert.deepEqual(names(subtitle("kingdom", "eng-GB"), subtitle("states", "eng-US")), [
    "English (United Kingdom)", "English (United States)",
  ]);
});

test("Chinese tracks show the form or region that tells them apart", () => {
  assert.deepEqual(names(subtitle("yue", "zho-Hant", "Cantonese"), subtitle("cmn", "zho-Hans", "Mandarin")), [
    "Chinese (Mandarin, Simplified)", "Chinese (Cantonese, Traditional)",
  ]);
  assert.deepEqual(names(subtitle("simplified", "chi", "Simplified"), subtitle("traditional", "zho", "Traditional")), [
    "Chinese (Simplified)", "Chinese (Traditional)",
  ]);
  assert.deepEqual(names(subtitle("hong-kong", "zho-HK"), subtitle("taiwan", "zho", "Taiwan")), [
    "Chinese (Taiwan)", "Chinese (Hong Kong)",
  ]);
  assert.deepEqual(names(subtitle("lone", "zho-Hant", "Cantonese")), ["Chinese"]);
  assert.deepEqual(names(subtitle("english", "eng", "Mandarin Taiwan"), subtitle("plain", "eng", "Retimed")), ["English", "English (2)"]);
});

test("a code that names a spoken form of Chinese always says it, and keeps the row where its code puts it", () => {
  assert.deepEqual(names(subtitle("one", "yue")), ["Chinese (Cantonese)"]);
  assert.deepEqual(names(subtitle("one", "cmn")), ["Chinese (Mandarin)"]);
  // The row stays where "Cantonese" sorts, ahead of the other Chinese ones.
  assert.deepEqual(names(subtitle("czech", "ces"), subtitle("plain", "zho"), subtitle("yue", "yue-Hant"), subtitle("simple", "zho-Hans")), [
    "Chinese (Cantonese, Traditional)", "Chinese", "Chinese (Simplified)", "Czech",
  ]);
  assert.deepEqual(names(subtitle("yue", "yue", "Traditional"), subtitle("simple", "zho-Hans")), [
    "Chinese (Cantonese, Traditional)", "Chinese (Simplified)",
  ]);
  assert.deepEqual(names(subtitle("code", "cmn"), subtitle("title", "zho", "Mandarin")), ["Chinese (Mandarin)", "Chinese (Mandarin) (2)"]);
});

test("a text copy takes its picture track's name and says it is one", () => {
  const pictures = { codec: "hdmv_pgs_subtitle", image: true, text: false };
  assert.deepEqual(names(
    subtitle("pictures", "spa", "Latin American", pictures),
    subtitle("copy", "spa", null, { codec: "webvtt", derivedFrom: "pictures" }),
    subtitle("spain", "spa", "European"),
  ), ["Spanish (Spain)", "Spanish (Latin America)", "Spanish (Latin America) · Text copy"]);
});

const secondPicture = subtitle("second", "spa", null, { codec: "dvd_subtitle", image: true, text: false });
const spanishPictures = [subtitle("first", "spa", null, { codec: "hdmv_pgs_subtitle", image: true, text: false }), secondPicture];
const copyOf = (derivedFrom: string, id = `copy-of-${derivedFrom}`) => subtitle(id, "spa", null, { codec: "webvtt", derivedFrom });

test("a text copy takes its own picture track's number, whatever order the copies come in", () => {
  assert.deepEqual(names(...spanishPictures, copyOf("second")), ["Spanish", "Spanish (2)", "Spanish (2) · Text copy"]);
  assert.deepEqual(listed([...spanishPictures, copyOf("second"), copyOf("first")]), [
    ["first", "Spanish"], ["second", "Spanish (2)"],
    ["copy-of-second", "Spanish (2) · Text copy"], ["copy-of-first", "Spanish · Text copy"],
  ]);
});

test("a copy of a hidden duplicate is named for the duplicate's row, and copies are numbered only where they read the same", () => {
  const twin = { ...secondPicture, id: "second-twin" };
  assert.deepEqual(names(...spanishPictures, twin, copyOf("second-twin")), ["Spanish", "Spanish (2)", "Spanish (2) · Text copy"]);
  assert.deepEqual(names(...spanishPictures, copyOf("second"), { ...copyOf("second", "other-format"), codec: "subrip" }), [
    "Spanish", "Spanish (2)", "Spanish (2) · Text copy", "Spanish (2) · Text copy (2)",
  ]);
});

test("a text copy whose picture track is missing is named from its own facts", () => {
  assert.deepEqual(names(subtitle("plain", "spa"), copyOf("gone")), ["Spanish", "Spanish · Text copy"]);
  assert.deepEqual(names(copyOf("gone"), { ...copyOf("lost"), codec: "subrip" }), ["Spanish · Text copy", "Spanish · Text copy (2)"]);
});

test("a script or region the platform only calls unknown is left out, and Macao is named as shortly as Hong Kong", () => {
  assert.deepEqual(names(subtitle("unknown", "zho-Zzzz"), subtitle("simple", "zho-Hans")), ["Chinese", "Chinese (Simplified)"]);
  assert.deepEqual(names(subtitle("macao", "zho-MO"), subtitle("hong-kong", "zho-HK")), ["Chinese (Hong Kong)", "Chinese (Macao)"]);
});

test("a clue read from a title never moves a row, and a track with no language still says its purpose", () => {
  assert.deepEqual(listed([subtitle("sdh", "eng", "SDH"), subtitle("plain", "eng")]).map(([id]) => id), ["sdh", "plain"]);
  // A region the title shares with another track's code leaves the label, but the row stays where the codes put it.
  const order = (title: string | null) => listed([subtitle("states", "eng-US"), subtitle("plain", "eng", title)]).map(([id]) => id);
  assert.deepEqual(order("United States"), order(null));
  assert.deepEqual(names(subtitle("unknown", null, "Spain SDH"), subtitle("also", "und", "Latino")), [
    "Unknown language · Deaf & hard of hearing", "Unknown language",
  ]);
});
