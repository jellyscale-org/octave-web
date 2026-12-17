import type { DisplayTitle, Episode, HomeRow, Place, Season, TitleArt } from "./display.ts";
import copperSkyWide from "./sample-art/b-copper-sky.webp";
import glasshouseWide from "./sample-art/b-glasshouse.webp";
import longQuietWide from "./sample-art/b-long-quiet.webp";
import nineWintersWide from "./sample-art/b-nine-winters.webp";
import saltmarshWide from "./sample-art/b-saltmarsh.webp";
import signalFiresWide from "./sample-art/b-signal-fires.webp";
import stillCrossing from "./sample-art/e-saltmarsh-4.webp";
import stillNightFrequency from "./sample-art/e-saltmarsh-1.webp";
import stillDeadAir from "./sample-art/e-saltmarsh-3.webp";
import stillStormSignal from "./sample-art/e-saltmarsh-5.webp";
import stillListener from "./sample-art/e-saltmarsh-2.webp";
import cartographerPoster from "./sample-art/p-cartographer.webp";
import harbourLightsPoster from "./sample-art/p-harbour-lights.webp";
import humPoster from "./sample-art/p-hum.webp";
import ironwoodPoster from "./sample-art/p-ironwood.webp";
import laundromatPoster from "./sample-art/p-laundromat.webp";
import marrowBayPoster from "./sample-art/p-marrow-bay.webp";
import paperLanternsPoster from "./sample-art/p-paper-lanterns.webp";
import signalFiresPoster from "./sample-art/p-signal-fires.webp";
import understudiesPoster from "./sample-art/p-understudies.webp";
import velvetStaticPoster from "./sample-art/p-velvet-static.webp";

// Invented titles and invented art (see sample-art/README.md). Nothing here is a real film, show or picture.
function pictured(title: DisplayTitle, art: TitleArt): DisplayTitle {
  return { ...title, art };
}

function film(
  id: string,
  name: string,
  year: number,
  minutes: number,
  seed: number,
  note?: string,
  place?: Place,
): DisplayTitle {
  return { id, name, kind: "film", year, minutes, seed, note, place };
}

function show(
  id: string,
  name: string,
  year: number,
  minutes: number,
  seed: number,
  note?: string,
  place?: Place,
  seasons?: readonly Season[],
): DisplayTitle {
  return { id, name, kind: "show", year, minutes, seed, note, place, seasons };
}

function episode(
  number: number,
  minutes: number,
  seed: number,
  name?: string,
  note?: string,
  place?: Place,
  watched?: boolean,
  isNew?: boolean,
): Episode {
  return { number, minutes, seed, name, note, place, watched, isNew };
}

const saltmarshSeasons: readonly Season[] = [
  { number: 1, episodes: [episode(1, 51, 0, "Low Water", "The station loses its night voice.", undefined, true), episode(2, 50, 1, "A Long Wave", undefined, undefined, true)] },
  {
    number: 2,
    episodes: [
      { ...episode(1, 53, 2, "The Crossing", "A ferry brings a stranger into town."), still: stillCrossing },
      { ...episode(2, 49, 3, "Night Frequency", undefined, undefined, true), still: stillNightFrequency },
      { ...episode(3, 52, 4, "Dead Air"), still: stillDeadAir },
      { ...episode(4, 52, 5, "Storm Signal", "The storm cuts the coast road.", { durationMinutes: 52, leftMinutes: 38 }), still: stillStormSignal },
      { ...episode(5, 54, 0, "The Listener", undefined, undefined, false, true), still: stillListener },
    ],
  },
  { number: 3, episodes: [episode(1, 50, 1, "After the Storm", undefined, undefined, false, true)] },
];

const signalFiresSeasons: readonly Season[] = [
  {
    number: 1,
    episodes: [
      episode(1, 45, 4, "The Beacon"),
      episode(2, 44, 5, "Three Generations", "Messages cross the water.", { durationMinutes: 44, leftMinutes: 12 }),
      episode(3, 46, 2, "The Long Night"),
    ],
  },
  { number: 2, episodes: [episode(1, 45, 3, "A New Keep", undefined, undefined, false, true)] },
];

const underTheSameRoofSeasons: readonly Season[] = [
  {
    number: 3,
    episodes: [
      episode(1, 43, 0, "The Same Door", undefined, { durationMinutes: 43, leftMinutes: 21 }),
      episode(2, 42, 1, "Another Floor"),
    ],
  },
];

const fieldInWinterSeasons: readonly Season[] = [{ number: 1, episodes: [] }];

// Six seasons take the tabs past the point where a Season button takes over; the last has a very long episode title.
const cartographerNames: Record<number, string> = {
  0: "The First Map",
  5: "The Map That Was Drawn on the Back of the Last Letter Home Before the Snow Came",
};
const cartographerSeasons: readonly Season[] = Array.from({ length: 6 }, (_unused, index) => ({
  number: index + 1,
  episodes: [episode(1, 50 + index, index % 6, cartographerNames[index])],
}));

const winterShow = show("empty-show", "The Quiet Channel", 2026, 40, 3, "A station before its first broadcast.", undefined, [{ number: 1, episodes: [] }]);

const longQuiet = film(
  "the-long-quiet",
  "The Long Quiet",
  2023,
  116,
  1,
  "Two surveyors map a valley that is about to disappear under a new reservoir.",
  { durationMinutes: 116, leftMinutes: 24 },
);
longQuiet.art = { wide: longQuietWide };
longQuiet.originalTitle = "El largo silencio";
longQuiet.audio = "Spanish 5.1";
longQuiet.subtitles = "English";
longQuiet.audioTracks = ["Spanish 5.1", "English stereo"];
longQuiet.subtitleTracks = ["English", "French"];
longQuiet.people = [
  { name: "Imani Okafor", role: "Director", seed: 1, hasPhoto: true },
  { name: "Tomas Vidal", role: "Surveyor", seed: 4, hasPhoto: true },
  { name: "Ada Ferris", role: "Sound", seed: 2, hasPhoto: false },
];

const winterLight = film("winter-light", "Winter Light", 2019, 101, 5, undefined, { durationMinutes: 101, leftMinutes: 88 });
winterLight.watched = true;
winterLight.art = { wide: nineWintersWide };

const saltmarsh: DisplayTitle = {
  ...pictured(show("saltmarsh-radio", "Saltmarsh Radio", 2024, 52, 0,
    "A late-night voice on a coastal station keeps a town company through a long storm.",
    { durationMinutes: 52, leftMinutes: 38, season: 2, episode: 4 }, saltmarshSeasons), { wide: saltmarshWide }),
  genre: "Drama",
  audioTracks: ["English 5.1", "English stereo"],
  subtitleTracks: ["English", "French"],
  people: [
    { name: "Della Moreau", role: "Ida", seed: 0, credit: "star" },
    { name: "Kit Abernathy", role: "Rory", seed: 3, credit: "star" },
    { name: "Samuel Ostrowski", role: "The skipper", seed: 5, credit: "star" },
  ],
};

const glasshouse: DisplayTitle = {
  ...pictured(film("glasshouse", "Glasshouse", 2022, 103, 2,
    "A botanist inherits a greenhouse and the secrets its previous owner grew in it, and spends one wet autumn learning what the plants were kept alive for.",
    { durationMinutes: 103, leftMinutes: 51 }), { wide: glasshouseWide }),
  genre: "Drama",
  rating: 7.6,
  studio: "Fernhouse Pictures",
  uhd: true,
  audioTracks: ["English 5.1", "English stereo"],
  subtitleTracks: ["English", "French"],
  people: [
    { name: "Ines Halvorsen", role: "Edith", seed: 0, credit: "star" },
    { name: "Tomas Adeyemi", role: "Callum", seed: 1, credit: "star" },
    { name: "Ruth Calloway", role: "Mrs Pell", seed: 2, credit: "star" },
    { name: "Jonah Okafor", role: "The surveyor", seed: 3 },
    { name: "Signe Vahl", role: "Anna", seed: 4 },
    { name: "Mara Lindqvist", role: "Director", seed: 5, credit: "director" },
  ],
};

// A poster but no wide picture: its page's card has none behind the words.
const paperLanterns: DisplayTitle = {
  ...pictured(film("paper-lanterns", "Paper Lanterns", 2025, 107, 5,
    "A lantern maker’s three grown children come home for the festival she has run for forty years, and find she has quietly sold the workshop. Over one long weekend of paper, glue and old arguments they try to light every lantern she ever made, while the river town decides whether the festival goes on without her."),
  { poster: paperLanternsPoster }),
  audio: "English 5.1",
  subtitles: "English",
  audioTracks: ["English 5.1", "French 5.1"],
  subtitleTracks: ["English", "French"],
  people: [
    { name: "Hanne Mørk", role: "Lise", seed: 0, credit: "star" },
    { name: "Felix Arden", role: "Jon", seed: 1, credit: "star" },
    { name: "Priya Sandoval", role: "Meera", seed: 2, credit: "star" },
    { name: "Gideon Webb", role: "Aksel", seed: 3 },
    { name: "Odile Marchetti", role: "Director", seed: 4, credit: "director" },
  ],
};

export const sampleRows: readonly HomeRow[] = [
  {
    id: "continue-watching",
    heading: "heading.continueWatching",
    layout: "wide",
    titles: [
      saltmarsh,
      longQuiet,
      pictured(show("signal-fires", "Signal Fires", 2025, 44, 4,
        "A family of lighthouse keepers trades messages across three generations.",
        { durationMinutes: 44, leftMinutes: 12, season: 1, episode: 2 }, signalFiresSeasons), { wide: signalFiresWide, poster: signalFiresPoster }),
      glasshouse,
      pictured(film("copper-sky", "Copper Sky", 2021, 112, 4, undefined, { durationMinutes: 112, leftMinutes: 70 }), { wide: copperSkyWide }),
      // No picture at all: type cards.
      film("the-glass-sea", "The Glass Sea", 2020, 126, 2, undefined, { durationMinutes: 126, leftMinutes: 33 }),
      show("under-the-same-roof", "Under the Same Roof", 2022, 43, 0, undefined,
        { durationMinutes: 43, leftMinutes: 21, season: 3, episode: 1 }, underTheSameRoofSeasons),
      winterLight,
    ],
  },
  {
    id: "recently-added",
    heading: "heading.recentlyAdded",
    layout: "poster",
    titles: [
      // The newest title leads Home, and the reference's Home leads with Glasshouse, a wide picture. Northbound keeps
      // its place in the row as the type-card case.
      glasshouse,
      film("northbound", "Northbound", 2026, 98, 3),
      paperLanterns,
      show("a-field-in-winter", "A Field in Winter", 2024, 48, 2, undefined, undefined, fieldInWinterSeasons),
      pictured(film("harbour-lights", "Harbour Lights", 2026, 121, 0), { poster: harbourLightsPoster }),
      pictured(show("the-cartographer", "The Cartographer’s Daughter", 2023, 51, 4, undefined, undefined, cartographerSeasons), { poster: cartographerPoster }),
      film("blue-hour", "Blue Hour", 2025, 94, 1),
      pictured(show("low-tide", "Low Tide at Marrow Bay", 2026, 46, 5, undefined, undefined, [{ number: 1, episodes: [episode(1, 46, 5, "First Light")] }]), { poster: marrowBayPoster }),
      pictured(film("velvet-static", "Velvet Static", 2024, 89, 3), { poster: velvetStaticPoster }),
      // Also on Continue watching: one title can be in several rows.
      pictured(show("signal-fires", "Signal Fires", 2025, 44, 4, undefined,
        { durationMinutes: 44, leftMinutes: 12, season: 1, episode: 2 }, signalFiresSeasons), { wide: signalFiresWide, poster: signalFiresPoster }),
      winterShow,
      pictured(film("the-understudies", "The Understudies", 2017, 119, 5), { poster: understudiesPoster }),
      pictured(film("ironwood", "Ironwood", 2020, 104, 1), { poster: ironwoodPoster }),
      show("moon-through-cloud", "Moon Through Cloud", 2022, 45, 3),
      pictured(film("hum", "Hum", 2016, 132, 0), { poster: humPoster }),
      pictured(show("midnight-laundromat", "Midnight Laundromat", 2023, 50, 4), { poster: laundromatPoster }),
    ],
  },
];

export const allSampleTitles: readonly DisplayTitle[] = sampleRows.flatMap((row) => row.titles);

// More invented titles, enough to fill the browse grids and make them scroll.
interface BrowseDraft {
  name: string;
  kind: "film" | "show";
  year: number;
  minutes: number;
  watched?: boolean;
  left?: number;
}

const browseDrafts: readonly BrowseDraft[] = [
  { name: "7 Days South", kind: "film", year: 2026, minutes: 104, left: 37 },
  { name: "After the Flood", kind: "show", year: 2026, minutes: 47, left: 19 },
  { name: "Ash and Amber", kind: "film", year: 2024, minutes: 111 },
  { name: "Borrowed Time", kind: "film", year: 2018, minutes: 96, watched: true },
  { name: "The Brass Harbour", kind: "show", year: 2023, minutes: 49, left: 12 },
  { name: "Cedar Line", kind: "film", year: 2021, minutes: 118 },
  { name: "Copper Weather", kind: "film", year: 2025, minutes: 101 },
  { name: "Distant Lights", kind: "show", year: 2022, minutes: 44 },
  { name: "Dust on the Window", kind: "film", year: 2019, minutes: 107, watched: true },
  { name: "East of Here", kind: "film", year: 2020, minutes: 92 },
  { name: "Evening Ferry", kind: "show", year: 2024, minutes: 46, left: 28 },
  { name: "Fog Horn", kind: "film", year: 2017, minutes: 122 },
  { name: "Golden Hour", kind: "film", year: 2026, minutes: 99 },
  { name: "Halfway Down", kind: "show", year: 2021, minutes: 50 },
  { name: "Hollow Creek", kind: "film", year: 2023, minutes: 113, watched: true },
  { name: "Ice Bound", kind: "film", year: 2016, minutes: 88 },
  { name: "In the Long Grass", kind: "show", year: 2025, minutes: 45 },
  { name: "June Tide", kind: "film", year: 2022, minutes: 115 },
  { name: "Kestrel", kind: "film", year: 2024, minutes: 94, left: 61 },
  { name: "Lantern Bay", kind: "show", year: 2020, minutes: 48 },
  { name: "The Last Crossing", kind: "film", year: 2026, minutes: 127 },
  { name: "Marrow and Stone", kind: "film", year: 2019, minutes: 109 },
  { name: "Nighthawk", kind: "show", year: 2023, minutes: 52, left: 9 },
  { name: "Old Harbour", kind: "film", year: 2015, minutes: 103, watched: true },
  { name: "The Paper Orchard", kind: "film", year: 2021, minutes: 116 },
  { name: "Pilgrim's Wake", kind: "show", year: 2024, minutes: 47 },
  { name: "Quiet Rooms", kind: "film", year: 2018, minutes: 97 },
  { name: "Red Clay Road", kind: "film", year: 2025, minutes: 124, left: 43 },
  { name: "River Bend", kind: "show", year: 2022, minutes: 43 },
  { name: "Salt and Light", kind: "film", year: 2020, minutes: 108 },
  { name: "Stone Circle", kind: "film", year: 2026, minutes: 102 },
  { name: "Tide Tables", kind: "show", year: 2023, minutes: 46, watched: true },
  { name: "Uphill", kind: "film", year: 2017, minutes: 91 },
  { name: "Velvet Night", kind: "film", year: 2024, minutes: 119 },
  { name: "Waterline", kind: "show", year: 2021, minutes: 51, left: 33 },
  { name: "Winter Crossing", kind: "film", year: 2019, minutes: 105 },
  { name: "X Marks the Spot", kind: "film", year: 2025, minutes: 87 },
  { name: "Year of the Comet", kind: "show", year: 2022, minutes: 45 },
  { name: "Yarrow", kind: "film", year: 2016, minutes: 100 },
  { name: "Zero Hour", kind: "film", year: 2026, minutes: 112 },
];

const browseAudio = ["French", "Spanish", "English", "German"];
const browseSubtitles = ["English", "French", "Spanish"];

export const browseTitles: readonly DisplayTitle[] = browseDrafts.map((draft, index) => {
  const id = draft.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const title: DisplayTitle = {
    id: `browse-${id}`,
    name: draft.name,
    kind: draft.kind,
    year: draft.year,
    minutes: draft.minutes,
    seed: index % 6,
    added: browseDrafts.length - index,
    audio: browseAudio[index % browseAudio.length],
    subtitles: browseSubtitles[(index * 2) % browseSubtitles.length],
    watched: draft.watched,
    place: draft.left === undefined ? undefined : { durationMinutes: draft.minutes, leftMinutes: draft.left },
  };
  return title;
});

// The crowded collection's other cuts and parts of sample films, each with its label: one beside a film of the same
// name and year, a 55-character label, a label in Arabic, a cut and a part in one label, and a label with no year
// (year 0, as a server title with no year has).
const labeledFilms: readonly DisplayTitle[] = [
  { ...pictured(film("the-understudies-cut", "The Understudies", 2017, 131, 5), { poster: understudiesPoster }), label: "Director's Cut" },
  { ...pictured(film("velvet-static-restored", "Velvet Static", 2024, 96, 3), { poster: velvetStaticPoster }), label: "Extended Cut Restored from the Original Camera Negative" },
  { ...pictured(film("ironwood-extended", "Ironwood", 2020, 118, 1), { poster: ironwoodPoster }), label: "النسخة الممتدة" },
  { ...pictured(film("hum-part-two", "Hum", 2016, 128, 0), { poster: humPoster }), label: "Director's Cut Pt 2" },
  { ...pictured(film("harbour-lights-workprint", "Harbour Lights", 0, 120, 0), { poster: harbourLightsPoster }), label: "Workprint" },
];

// The design's crowded collection: `?crowd=12400` before the # adds that many invented films, and the labeled ones.
export function crowdTitles(): readonly DisplayTitle[] {
  const requested = Number(new URLSearchParams(window.location.search).get("crowd") ?? 0);
  const size = Math.max(0, Math.min(12_400, Math.floor(requested) || 0));
  if (size === 0) return [];
  return [...labeledFilms, ...crowdFilms(size)];
}

function crowdFilms(size: number): DisplayTitle[] {
  return Array.from({ length: size }, (_, index) => ({
    id: `crowd-${index}`,
    name: `${String.fromCharCode(65 + (index % 26))} Crowded Film ${index}`,
    kind: "film",
    year: 1950 + (index % 70),
    minutes: 90,
    seed: index % 6,
    added: -index,
    watched: index % 2 === 0,
  }));
}

// Invented people signed in on this browser: one by default, as the web holds one sign-in;
// `?people=3` before the # signs in up to three, as several sign-ins will. Only the first has a history.
const inventedPeople = [
  { id: "robin", name: "Robin" },
  { id: "sam", name: "Sam" },
  { id: "nour", name: "نور" },
];

export const sampleHistoryOwner = "robin";

export function samplePeople(): readonly { id: string; name: string }[] {
  const requested = Number(new URLSearchParams(window.location.search).get("people") ?? 1);
  const size = Math.max(1, Math.min(inventedPeople.length, Math.floor(requested) || 1));
  return inventedPeople.slice(0, size);
}

// This pretend server declares what it can do. A real server must say so too before these actions show.
export const sampleCapabilities = {
  placeActions: true,
  keepPlaceWhenMarking: true,
  markWholeShow: false,
};
