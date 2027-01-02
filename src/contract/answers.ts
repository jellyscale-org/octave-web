import { actions, service, type Action, type AudioHLSRendition, type Chapter, type Chosen, type DeliveredPicture, type ContinueWatching, type ContinueWatchingEntry, type Device as PinnedDevice, type Episode, type EpisodeDetails as PinnedEpisodeDetails, type Film, type FilmDetails as PinnedFilmDetails, type FilmList, type How as PinnedHow, type HowSound, type Identity, type IdentityVersion, type KeptChoice, type LanguagePreferencesRequest, type LetterList, type LetterListLetter, type LibraryFilters, type Me, type PlayabilityAnswer, type PlayableHere, type PlayableVersion, type Picture, type PictureFormat, type UnconvertedPicturesAnswer, type Playback as PinnedPlayback, type PlaybackDelivery as PinnedDelivery, type Profile as PinnedProfile, type Refusal, type Rendition, type SearchEntry, type SearchResults, type Season, type SeasonDetails, type Show, type ShowContinueEpisode, type ShowDetails as PinnedShowDetails, type ShowList, type SignedInDevice as PinnedSignedInDevice, type SubtitleWishes, type Track, type TrackDelivery, type TrackPicks, type TvApproval, type TvSignIn, type TvSignInWaiting, type Version, type WidePicture, type WouldPlayAnswer } from "./models.ts";

// What the app can do without is optional here, so an answer that leaves it out still reads.
export type ShownPicture = Omit<DeliveredPicture, "rangePreservation"> & { rangePreservation?: string };
export type How = Omit<PinnedHow, "picture"> & { picture: ShownPicture };
export type Playback = Omit<PinnedPlayback, "how" | "renditionId"> & { how: How; renditionId?: string };
export type PlaybackDelivery = Omit<PinnedDelivery, "how" | "selectedSubtitleTrackId"> & { how: How; selectedSubtitleTrackId?: string | null };
type OptionalIn<Pinned, Name extends keyof Pinned> = Omit<Pinned, Name> & Partial<Pick<Pinned, Name>>;
export type FilmDetails = OptionalIn<PinnedFilmDetails, "lengthMs" | "positionMs" | "watched">;
export type EpisodeDetails = OptionalIn<PinnedEpisodeDetails, "lengthMs" | "positionMs" | "watched">;
export type ShowDetails = OptionalIn<PinnedShowDetails, "continueEpisode">;
export type Profile = OptionalIn<PinnedProfile, "limited" | "pinRequired" | "protected">;
export interface ProfileList { profiles: readonly Profile[] }
// The app has no household PIN, so it reads nothing of one from a device.
export type SignedInDevice = Omit<PinnedSignedInDevice, "pinRequired" | "shared">;
export interface DeviceList { devices: readonly SignedInDevice[] }
export interface WebDevice { device: SignedInDevice }
export type Device = Omit<PinnedDevice, "device"> & { device?: SignedInDevice };

export function object(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${name} is not an object`);
  }
  return value as Record<string, unknown>;
}

export function array(value: unknown, name: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${name} is not an array`);
  return value;
}

export function text(value: unknown, name: string): string {
  if (typeof value !== "string") throw new Error(`${name} is not a string`);
  return value;
}

export function bool(value: unknown, name: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${name} is not a boolean`);
  return value;
}

export function wholeNumber(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) throw new Error(`${name} is not a whole number`);
  return value;
}

export function numberValue(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${name} is not a number`);
  return value;
}

// The contract matches body field names in any capitals. Two matches are ambiguous, so neither is trusted.
export function field(entry: Record<string, unknown>, name: string): unknown {
  const matches = Object.entries(entry).filter(([key]) => key.toLowerCase() === name.toLowerCase());
  if (matches.length > 1) throw new Error(`${name} appears more than once in different capitals`);
  return matches[0]?.[1];
}

// Anything that does not name jellyscale is a foreign answer, to be judged by its HTTP status.
function jellyscaleAnswer(body: unknown, name: string): Record<string, unknown> {
  const answer = object(body, name);
  if (field(answer, "service") !== service) throw new Error(`${name} is not from ${service}`);
  return answer;
}

export function texts(value: unknown, name: string): string[] {
  return array(value, name).map((item) => text(item, name));
}

function identityVersion(value: unknown): IdentityVersion {
  const entry = object(value, "a version");
  return {
    version: text(field(entry, "version"), "version.version"),
    operations: texts(field(entry, "operations"), "version.operations"),
  };
}

export function decodeIdentity(body: unknown): Identity {
  const answer = jellyscaleAnswer(body, "the identity answer");
  return {
    service,
    release: text(field(answer, "release"), "release"),
    versions: array(field(answer, "versions"), "versions").map(identityVersion),
  };
}

export function decodeRefusal(body: unknown): Refusal {
  const answer = jellyscaleAnswer(body, "the refusal");
  const action = field(answer, "action");
  const playsWithout = field(answer, "playsWithout");
  return {
    service,
    reason: text(field(answer, "reason"), "reason"),
    action: typeof action === "string" ? action : "retry",
    ...(Array.isArray(playsWithout) ? { playsWithout: playsWithout.filter((name): name is string => typeof name === "string") } : {}),
  };
}

export function decodeMe(body: unknown): Me {
  const answer = object(body, "the me answer");
  const accountName = field(answer, "accountName");
  const me = { isOperator: bool(field(answer, "isOperator"), "isOperator") };
  // Omitted when the account has none; an empty one says no more than that.
  if (accountName === undefined || accountName === null || accountName === "") return me;
  return { ...me, accountName: text(accountName, "accountName") };
}

function signedInDevice(value: unknown): SignedInDevice {
  const entry = object(value, "a device");
  const name = field(entry, "name");
  return {
    id: text(field(entry, "id"), "device.id"),
    app: text(field(entry, "app"), "device.app"),
    name: name === null ? null : text(name, "device.name"),
    signedInAt: text(field(entry, "signedInAt"), "device.signedInAt"),
    lastUsedAt: text(field(entry, "lastUsedAt"), "device.lastUsedAt"),
    current: bool(field(entry, "current"), "device.current"),
  };
}

export function decodeDevice(body: unknown): Device {
  const answer = object(body, "the device answer");
  const device = field(answer, "device");
  const credential = text(field(answer, "credential"), "credential");
  if (device === undefined || device === null) return { credential };
  return { credential, device: signedInDevice(device) };
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A list row without a UUID id can't be addressed as one path segment, so it is dropped rather than offered a control.
function listedDevice(value: unknown): SignedInDevice | null {
  const entry = object(value, "a device");
  const id = field(entry, "id");
  if (typeof id !== "string" || !uuidPattern.test(id)) return null;
  return signedInDevice(entry);
}

export function decodeDeviceList(body: unknown): DeviceList {
  const answer = object(body, "the device list");
  const devices: SignedInDevice[] = [];
  const seen = new Set<string>();
  for (const value of array(field(answer, "devices"), "devices")) {
    const device = listedDevice(value);
    if (device === null) continue;
    const key = device.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    devices.push(device);
  }
  return { devices };
}

export function decodeWebDevice(body: unknown): WebDevice {
  const answer = object(body, "the web device answer");
  return { device: signedInDevice(field(answer, "device")) };
}

// A profile alone, as adding or renaming one answers.
export function decodeProfile(value: unknown): Profile {
  const entry = object(value, "a profile");
  const limited = field(entry, "limited");
  const pinRequired = field(entry, "pinRequired");
  const isProtected = field(entry, "protected");
  return {
    id: text(field(entry, "id"), "profile.id"),
    name: text(field(entry, "name"), "profile.name"),
    current: bool(field(entry, "current"), "profile.current"),
    ...(absent(limited) ? {} : { limited: bool(limited, "profile.limited") }),
    ...(absent(pinRequired) ? {} : { pinRequired: bool(pinRequired, "profile.pinRequired") }),
    ...(absent(isProtected) ? {} : { protected: bool(isProtected, "profile.protected") }),
  };
}

export function decodeProfileList(body: unknown): ProfileList {
  const answer = object(body, "the profile list");
  return { profiles: array(field(answer, "profiles"), "profiles").map(decodeProfile) };
}

function playableHere(value: unknown): PlayableHere {
  const entry = object(value, "a playability answer");
  const playable = bool(field(entry, "playable"), "playableHere.playable");
  const reason = field(entry, "reason");
  const action = field(entry, "action");
  const renditions = field(entry, "renditions");
  if (playable) {
    if (reason !== undefined || action !== undefined) throw new Error("playableHere.playable is true but a reason or action is present");
    if (renditions === undefined) return { playable };
    return { playable, renditions: array(renditions, "playableHere.renditions").map(rendition) };
  }
  if (renditions !== undefined) throw new Error("playableHere.playable is false but renditions is present");
  return {
    playable,
    reason: text(reason, "playableHere.reason"),
    action: text(action, "playableHere.action"),
  };
}

export function decodeTrackPicks(body: unknown): TrackPicks {
  const answer = object(body, "the track picks");
  const audioTrackId = field(answer, "audioTrackId");
  const subtitleTrackId = field(answer, "subtitleTrackId");
  return {
    audioTrackId: audioTrackId === null ? null : text(audioTrackId, "trackPicks.audioTrackId"),
    subtitleTrackId: subtitleTrackId === null ? null : text(subtitleTrackId, "trackPicks.subtitleTrackId"),
    subtitlesOff: bool(field(answer, "subtitlesOff"), "trackPicks.subtitlesOff"),
  };
}

function playableVersion(value: unknown): PlayableVersion {
  const entry = object(value, "a playable version");
  return {
    id: text(field(entry, "id"), "playableVersion.id"),
    playableHere: playableHere(field(entry, "playableHere")),
  };
}

// What became of the tracks the profile keeps, where the answer says.
function keptChoice(answer: Record<string, unknown>): { keptChoice?: KeptChoice } {
  const value = field(answer, "keptChoice");
  return absent(value) ? {} : { keptChoice: saidOf(value, ["audio", "audioTrackId", "subtitles", "subtitleTrackId"], "keptChoice") };
}

function wouldPlayAnswer(value: unknown): WouldPlayAnswer {
  const entry = object(value, "wouldPlay");
  return {
    versionId: text(field(entry, "versionId"), "wouldPlay.versionId"),
    ...saidOf(entry, ["selectedAudioTrackId", "selectedSubtitleTrackId"], "wouldPlay"),
    ...keptChoice(entry),
  };
}

export function decodePlayabilityAnswer(body: unknown): PlayabilityAnswer {
  const answer = object(body, "the playability answer");
  const wouldPlay = field(answer, "wouldPlay");
  return {
    versions: array(field(answer, "versions"), "versions").map(playableVersion),
    ...(absent(wouldPlay) ? {} : { wouldPlay: wouldPlayAnswer(wouldPlay) }),
  };
}

// Read in the request's shape, where either language may be left out.
export function decodeLanguagePreferences(body: unknown): LanguagePreferencesRequest {
  const answer = object(body, "the language preferences");
  const preferredAudioLanguage = field(answer, "preferredAudioLanguage");
  const preferredSubtitleLanguage = field(answer, "preferredSubtitleLanguage");
  return {
    audioMode: text(field(answer, "audioMode"), "audioMode"),
    subtitleMode: text(field(answer, "subtitleMode"), "subtitleMode"),
    ...(preferredAudioLanguage === undefined
      ? {}
      : { preferredAudioLanguage: preferredAudioLanguage === null ? null : text(preferredAudioLanguage, "preferredAudioLanguage") }),
    ...(preferredSubtitleLanguage === undefined
      ? {}
      : { preferredSubtitleLanguage: preferredSubtitleLanguage === null ? null : text(preferredSubtitleLanguage, "preferredSubtitleLanguage") }),
  };
}

function widePicture(value: unknown): WidePicture | null {
  if (value === null) return null;
  const picture = object(value, "a wide picture");
  return {
    link: text(field(picture, "link"), "widePicture.link"),
    width: wholeNumber(field(picture, "width"), "widePicture.width"),
    height: wholeNumber(field(picture, "height"), "widePicture.height"),
    lettering: bool(field(picture, "lettering"), "widePicture.lettering"),
  };
}

function pictureFormat(value: unknown): PictureFormat {
  const entry = object(value, "a picture format");
  const without = field(entry, "withoutDolbyVision");
  return {
    size: text(field(entry, "size"), "pictureFormat.size"),
    hdr: text(field(entry, "hdr"), "pictureFormat.hdr"),
    ...(without === undefined ? {} : { withoutDolbyVision: text(without, "pictureFormat.withoutDolbyVision") }),
  };
}

// A title's own picture facts, on a list.
function ownFormats(entry: Record<string, unknown>): { pictureFormats?: PictureFormat[] } {
  const formats = field(entry, "pictureFormats");
  return absent(formats) ? {} : { pictureFormats: array(formats, "pictureFormats").map(pictureFormat) };
}

export function decodeUnconvertedPictures(body: unknown): UnconvertedPicturesAnswer {
  const answer = object(body, "the unconverted pictures");
  return {
    titles: array(field(answer, "titles"), "titles").map((value) => {
      const entry = object(value, "a title's pictures");
      return {
        id: text(field(entry, "id"), "title.id"),
        pictureFormats: array(field(entry, "pictureFormats"), "pictureFormats").map(pictureFormat),
      };
    }),
  };
}

function film(value: unknown): Film {
  const entry = object(value, "a film");
  const watched = field(entry, "watched");
  const label = field(entry, "label");
  const year = field(entry, "year");
  const poster = field(entry, "poster");
  return {
    id: text(field(entry, "id"), "film.id"),
    name: text(field(entry, "name"), "film.name"),
    label: label === null ? null : text(label, "film.label"),
    year: year === null ? null : wholeNumber(year, "film.year"),
    poster: poster === null ? null : text(poster, "film.poster"),
    widePicture: widePicture(field(entry, "widePicture")),
    ...(absent(watched) ? {} : { watched: bool(watched, "film.watched") }),
    ...ownFormats(entry),
  };
}

function show(value: unknown): Show {
  const entry = object(value, "a show");
  const year = field(entry, "year");
  const poster = field(entry, "poster");
  return {
    id: text(field(entry, "id"), "show.id"),
    name: text(field(entry, "name"), "show.name"),
    year: year === null ? null : wholeNumber(year, "show.year"),
    poster: poster === null ? null : text(poster, "show.poster"),
    widePicture: widePicture(field(entry, "widePicture")),
  };
}

function letter(value: unknown): LetterListLetter {
  const entry = object(value, "a letter");
  return {
    letter: text(field(entry, "letter"), "letter.letter"),
    from: text(field(entry, "from"), "letter.from"),
  };
}

// Each entry is exactly one of a film and a show; one that is neither, or both, is no title this app can show, and
// is left out rather than failing the whole page.
function searchEntry(value: unknown): SearchEntry[] {
  const entry = object(value, "a search entry");
  const filmValue = field(entry, "film");
  const showValue = field(entry, "show");
  if (filmValue !== undefined && showValue === undefined) return [{ film: film(filmValue) }];
  if (showValue !== undefined && filmValue === undefined) return [{ show: show(showValue) }];
  return [];
}

export function decodeSearchResults(body: unknown): SearchResults {
  const answer = object(body, "the search results");
  const next = field(answer, "next");
  return {
    entries: array(field(answer, "entries"), "entries").flatMap(searchEntry),
    next: next === null ? null : text(next, "next"),
  };
}

export function decodeFilmList(body: unknown): FilmList {
  const answer = object(body, "the film list");
  const next = field(answer, "next");
  return {
    films: array(field(answer, "films"), "films").map(film),
    next: next === null ? null : text(next, "next"),
  };
}

export function decodeShowList(body: unknown): ShowList {
  const answer = object(body, "the show list");
  const next = field(answer, "next");
  return {
    shows: array(field(answer, "shows"), "shows").map(show),
    next: next === null ? null : text(next, "next"),
  };
}

export function decodeLetterList(body: unknown): LetterList {
  const answer = object(body, "the letter list");
  return { letters: array(field(answer, "letters"), "letters").map(letter) };
}

// Only the genres are read; the languages are for filters this app doesn't offer yet.
export function decodeLibraryFilters(body: unknown): Pick<LibraryFilters, "genres"> {
  const answer = object(body, "the filters");
  return { genres: texts(field(answer, "genres"), "genres") };
}

function picture(value: unknown): Picture {
  const entry = object(value, "a picture");
  return {
    codec: text(field(entry, "codec"), "picture.codec"),
    width: wholeNumber(field(entry, "width"), "picture.width"),
    height: wholeNumber(field(entry, "height"), "picture.height"),
    hdr: text(field(entry, "hdr"), "picture.hdr"),
  };
}

function track(value: unknown): Track {
  const entry = object(value, "a track");
  const channels = field(entry, "channels");
  const language = field(entry, "language");
  const title = field(entry, "title");
  const profile = field(entry, "profile");
  const atmos = field(entry, "atmos");
  const original = field(entry, "original");
  const originalSource = field(entry, "originalSource");
  const derivedFrom = field(entry, "derivedFrom");
  return {
    id: text(field(entry, "id"), "track.id"),
    kind: text(field(entry, "kind"), "track.kind"),
    codec: text(field(entry, "codec"), "track.codec"),
    language: language === null ? null : text(language, "track.language"),
    title: title === null ? null : text(title, "track.title"),
    channels: channels === null ? null : wholeNumber(channels, "track.channels"),
    text: bool(field(entry, "text"), "track.text"),
    image: bool(field(entry, "image"), "track.image"),
    beside: bool(field(entry, "beside"), "track.beside"),
    default: bool(field(entry, "default"), "track.default"),
    forced: bool(field(entry, "forced"), "track.forced"),
    hearingImpaired: bool(field(entry, "hearingImpaired"), "track.hearingImpaired"),
    audioDescription: bool(field(entry, "audioDescription"), "track.audioDescription"),
    commentary: bool(field(entry, "commentary"), "track.commentary"),
    // Both are optional: absent means the server made no claim about the track's profile or Atmos.
    ...(profile === undefined ? {} : { profile: text(profile, "track.profile") }),
    ...(atmos === undefined ? {} : { atmos: bool(atmos, "track.atmos") }),
    // Also optional: absent means the server made no claim that the track is the original sound, or a converted copy.
    ...(original === undefined ? {} : { original: bool(original, "track.original") }),
    ...(originalSource === undefined ? {} : { originalSource: text(originalSource, "track.originalSource") }),
    ...(derivedFrom === undefined ? {} : { derivedFrom: text(derivedFrom, "track.derivedFrom") }),
  };
}

function chapter(value: unknown): Chapter {
  const entry = object(value, "a chapter");
  const name = field(entry, "name");
  const picture = field(entry, "picture");
  return {
    startMs: wholeNumber(field(entry, "startMs"), "chapter.startMs"),
    name: name === null ? null : text(name, "chapter.name"),
    picture: picture === null ? null : text(picture, "chapter.picture"),
    pictureState: text(field(entry, "pictureState"), "chapter.pictureState"),
  };
}

function version(value: unknown): Version {
  const entry = object(value, "a version");
  const lengthMs = field(entry, "lengthMs");
  const pictureValue = field(entry, "picture");
  const tracks = field(entry, "tracks");
  const chapters = field(entry, "chapters");
  const reason = field(entry, "reason");
  const decoded: Version = {
    id: text(field(entry, "id"), "version.id"),
    state: text(field(entry, "state"), "version.state"),
    lengthMs: lengthMs === null ? null : wholeNumber(lengthMs, "version.lengthMs"),
    picture: pictureValue === null ? null : picture(pictureValue),
    tracks: tracks === null ? null : array(tracks, "version.tracks").map(track),
    chapters: chapters === null ? null : array(chapters, "version.chapters").map(chapter),
  };
  if (reason === undefined) return decoded;
  return { ...decoded, reason: text(reason, "version.reason") };
}

// What a season's list says of an episode besides, each left out where there is none.
function listedFacts(entry: Record<string, unknown>): Pick<Episode, "description" | "lengthMs" | "still"> {
  const description = field(entry, "description");
  const lengthMs = field(entry, "lengthMs");
  const still = field(entry, "still");
  return {
    ...(absent(description) ? {} : { description: text(description, "episode.description") }),
    ...(absent(lengthMs) ? {} : { lengthMs: wholeNumber(lengthMs, "episode.lengthMs") }),
    ...(absent(still) ? {} : { still: text(still, "episode.still") }),
  };
}

function episode(value: unknown): Episode {
  const entry = object(value, "an episode");
  const lastNumber = field(entry, "lastNumber");
  const name = field(entry, "name");
  const number = field(entry, "number");
  const seasonName = field(entry, "seasonName");
  const watched = field(entry, "watched");
  return {
    id: text(field(entry, "id"), "episode.id"),
    number: number === null ? null : wholeNumber(number, "episode.number"),
    lastNumber: lastNumber === null ? null : wholeNumber(lastNumber, "episode.lastNumber"),
    name: name === null ? null : text(name, "episode.name"),
    seasonNumber: wholeNumber(field(entry, "seasonNumber"), "episode.seasonNumber"),
    seasonSpecials: bool(field(entry, "seasonSpecials"), "episode.seasonSpecials"),
    seasonName: seasonName === null ? null : text(seasonName, "episode.seasonName"),
    showName: text(field(entry, "showName"), "episode.showName"),
    ready: bool(field(entry, "ready"), "episode.ready"),
    ...(absent(watched) ? {} : { watched: bool(watched, "episode.watched") }),
    ...ownFormats(entry),
    ...listedFacts(entry),
  };
}

function season(value: unknown): Season {
  const entry = object(value, "a season");
  const name = field(entry, "name");
  return {
    id: text(field(entry, "id"), "season.id"),
    number: wholeNumber(field(entry, "number"), "season.number"),
    specials: bool(field(entry, "specials"), "season.specials"),
    name: name === null ? null : text(name, "season.name"),
    episodes: array(field(entry, "episodes"), "season.episodes").map(episode),
  };
}

// A film's entry names the film; a show's names the show and the episode to play.
function continueWatchingEntry(value: unknown): ContinueWatchingEntry {
  const entry = object(value, "a continue watching entry");
  const filmValue = field(entry, "film");
  const showValue = field(entry, "show");
  const episodeValue = field(entry, "episode");
  const lengthMs = field(entry, "lengthMs");
  return {
    ...(filmValue === undefined ? {} : { film: film(filmValue) }),
    ...(showValue === undefined ? {} : { show: show(showValue) }),
    ...(episodeValue === undefined ? {} : { episode: episode(episodeValue) }),
    positionMs: wholeNumber(field(entry, "positionMs"), "entry.positionMs"),
    lengthMs: lengthMs === null ? null : wholeNumber(lengthMs, "entry.lengthMs"),
  };
}

export function decodeContinueWatching(body: unknown): ContinueWatching {
  const answer = object(body, "the continue watching list");
  const next = field(answer, "next");
  return {
    entries: array(field(answer, "entries"), "entries").map(continueWatchingEntry),
    next: next === null ? null : text(next, "next"),
  };
}

// Enrichment facts are optional: kept only when the answer carries one, a null read as none.
function enrichedFacts(entry: Record<string, unknown>, prefix: string) {
  const description = field(entry, "description");
  const genres = field(entry, "genres");
  const director = field(entry, "director");
  const cast = field(entry, "cast");
  const rating = field(entry, "rating");
  const studio = field(entry, "studio");
  return {
    ...(absent(description) ? {} : { description: text(description, `${prefix}.description`) }),
    ...(absent(genres) ? {} : { genres: texts(genres, `${prefix}.genres`) }),
    ...(absent(director) ? {} : { director: text(director, `${prefix}.director`) }),
    ...(absent(cast) ? {} : { cast: texts(cast, `${prefix}.cast`) }),
    ...(absent(rating) ? {} : { rating: numberValue(rating, `${prefix}.rating`) }),
    ...(absent(studio) ? {} : { studio: text(studio, `${prefix}.studio`) }),
  };
}

// Where the person is in the title. An unknown length is null, as the server gives it.
function placeFacts(entry: Record<string, unknown>, prefix: string) {
  const lengthMs = field(entry, "lengthMs");
  const positionMs = field(entry, "positionMs");
  const watched = field(entry, "watched");
  return {
    ...(lengthMs === undefined ? {} : { lengthMs: lengthMs === null ? null : wholeNumber(lengthMs, `${prefix}.lengthMs`) }),
    ...(absent(positionMs) ? {} : { positionMs: wholeNumber(positionMs, `${prefix}.positionMs`) }),
    ...(absent(watched) ? {} : { watched: bool(watched, `${prefix}.watched`) }),
  };
}

export function decodeFilmDetails(body: unknown): FilmDetails {
  const answer = object(body, "the film details");
  const label = field(answer, "label");
  const year = field(answer, "year");
  const poster = field(answer, "poster");
  return {
    id: text(field(answer, "id"), "film.id"),
    kind: text(field(answer, "kind"), "film.kind"),
    name: text(field(answer, "name"), "film.name"),
    label: label === null ? null : text(label, "film.label"),
    year: year === null ? null : wholeNumber(year, "film.year"),
    poster: poster === null ? null : text(poster, "film.poster"),
    widePicture: widePicture(field(answer, "widePicture")),
    ready: bool(field(answer, "ready"), "film.ready"),
    versions: array(field(answer, "versions"), "film.versions").map(version),
    ...placeFacts(answer, "film"),
    ...enrichedFacts(answer, "film"),
  };
}

function continueEpisode(value: unknown): ShowContinueEpisode | null {
  if (value === null) return null;
  const entry = object(value, "the episode to continue");
  const lengthMs = field(entry, "lengthMs");
  return {
    episode: episode(field(entry, "episode")),
    positionMs: wholeNumber(field(entry, "positionMs"), "continueEpisode.positionMs"),
    lengthMs: lengthMs === null ? null : wholeNumber(lengthMs, "continueEpisode.lengthMs"),
  };
}

export function decodeShowDetails(body: unknown): ShowDetails {
  const answer = object(body, "the show details");
  const year = field(answer, "year");
  const poster = field(answer, "poster");
  const creator = field(answer, "creator");
  const next = field(answer, "continueEpisode");
  return {
    id: text(field(answer, "id"), "show.id"),
    kind: text(field(answer, "kind"), "show.kind"),
    name: text(field(answer, "name"), "show.name"),
    year: year === null ? null : wholeNumber(year, "show.year"),
    poster: poster === null ? null : text(poster, "show.poster"),
    widePicture: widePicture(field(answer, "widePicture")),
    seasons: array(field(answer, "seasons"), "show.seasons").map(season),
    ...(next === undefined ? {} : { continueEpisode: continueEpisode(next) }),
    ...(absent(creator) ? {} : { creator: text(creator, "show.creator") }),
    ...enrichedFacts(answer, "show"),
  };
}

export function decodeSeasonDetails(body: unknown): SeasonDetails {
  const answer = object(body, "the season details");
  const name = field(answer, "name");
  return {
    id: text(field(answer, "id"), "season.id"),
    kind: text(field(answer, "kind"), "season.kind"),
    number: wholeNumber(field(answer, "number"), "season.number"),
    specials: bool(field(answer, "specials"), "season.specials"),
    name: name === null ? null : text(name, "season.name"),
    episodes: array(field(answer, "episodes"), "season.episodes").map(episode),
    showId: text(field(answer, "showId"), "season.showId"),
    showName: text(field(answer, "showName"), "season.showName"),
  };
}

export function decodeEpisodeDetails(body: unknown): EpisodeDetails {
  const answer = object(body, "the episode details");
  const lastNumber = field(answer, "lastNumber");
  const name = field(answer, "name");
  const number = field(answer, "number");
  const seasonName = field(answer, "seasonName");
  const still = field(answer, "still");
  return {
    id: text(field(answer, "id"), "episode.id"),
    kind: text(field(answer, "kind"), "episode.kind"),
    number: number === null ? null : wholeNumber(number, "episode.number"),
    lastNumber: lastNumber === null ? null : wholeNumber(lastNumber, "episode.lastNumber"),
    name: name === null ? null : text(name, "episode.name"),
    seasonNumber: wholeNumber(field(answer, "seasonNumber"), "episode.seasonNumber"),
    seasonSpecials: bool(field(answer, "seasonSpecials"), "episode.seasonSpecials"),
    seasonName: seasonName === null ? null : text(seasonName, "episode.seasonName"),
    showName: text(field(answer, "showName"), "episode.showName"),
    ready: bool(field(answer, "ready"), "episode.ready"),
    showId: text(field(answer, "showId"), "episode.showId"),
    seasonId: text(field(answer, "seasonId"), "episode.seasonId"),
    versions: array(field(answer, "versions"), "episode.versions").map(version),
    ...(absent(still) ? {} : { still: text(still, "episode.still") }),
    ...placeFacts(answer, "episode"),
    ...enrichedFacts(answer, "episode"),
  };
}

function chosen(value: unknown): Chosen {
  const entry = object(value, "a chosen version");
  return {
    asked: text(field(entry, "asked"), "chosen.asked"),
    because: text(field(entry, "because"), "chosen.because"),
  };
}

// With a re-encoded picture, the film's own picture is said too.
function howPicture(value: unknown): ShownPicture {
  const entry = object(value, "how.picture");
  const filmCodec = field(entry, "filmCodec");
  const filmHeight = field(entry, "filmHeight");
  const filmWidth = field(entry, "filmWidth");
  const rangePreservation = field(entry, "rangePreservation");
  const sourceProfile = field(entry, "sourceProfile");
  const enhancementLayer = field(entry, "enhancementLayer");
  const deliveredProfile = field(entry, "deliveredProfile");
  return {
    sent: text(field(entry, "sent"), "picture.sent"),
    codec: text(field(entry, "codec"), "picture.codec"),
    width: wholeNumber(field(entry, "width"), "picture.width"),
    height: wholeNumber(field(entry, "height"), "picture.height"),
    hdr: text(field(entry, "hdr"), "picture.hdr"),
    shown: text(field(entry, "shown"), "picture.shown"),
    ...(absent(filmCodec) ? {} : { filmCodec: text(filmCodec, "picture.filmCodec") }),
    ...(absent(filmHeight) ? {} : { filmHeight: wholeNumber(filmHeight, "picture.filmHeight") }),
    ...(absent(filmWidth) ? {} : { filmWidth: wholeNumber(filmWidth, "picture.filmWidth") }),
    ...(absent(rangePreservation) ? {} : { rangePreservation: text(rangePreservation, "picture.rangePreservation") }),
    ...(absent(sourceProfile) ? {} : { sourceProfile: text(sourceProfile, "picture.sourceProfile") }),
    ...(absent(enhancementLayer) ? {} : { enhancementLayer: text(enhancementLayer, "picture.enhancementLayer") }),
    ...(absent(deliveredProfile) ? {} : { deliveredProfile: text(deliveredProfile, "picture.deliveredProfile") }),
  };
}

function rendition(value: unknown): Rendition {
  const entry = object(value, "a rendition");
  return {
    id: text(field(entry, "id"), "rendition.id"),
    delivery: text(field(entry, "delivery"), "rendition.delivery"),
    // A rendition's picture is never compared by what it keeps of the range.
    picture: howPicture(field(entry, "picture")) as DeliveredPicture,
  };
}

function absent(value: unknown): value is undefined | null {
  return value === undefined || value === null;
}

// The texts an entry has of these names, each left out where the answer leaves it out.
function saidOf<Name extends string>(value: unknown, names: readonly Name[], of: string): { [Key in Name]?: string } {
  const entry = object(value, of);
  const said: { [Key in Name]?: string } = {};
  for (const name of names) {
    const word = field(entry, name);
    if (!absent(word)) said[name] = text(word, `${of}.${name}`);
  }
  return said;
}

// With hls, the sound also says what the player gets and what the film has.
function howSound(value: unknown): HowSound {
  const entry = object(value, "how.sound");
  const channels = field(entry, "channels");
  const codec = field(entry, "codec");
  const filmChannels = field(entry, "filmChannels");
  const filmCodec = field(entry, "filmCodec");
  return {
    sent: text(field(entry, "sent"), "how.sound.sent"),
    ...(absent(channels) ? {} : { channels: wholeNumber(channels, "how.sound.channels") }),
    ...(absent(codec) ? {} : { codec: text(codec, "how.sound.codec") }),
    ...(absent(filmChannels) ? {} : { filmChannels: wholeNumber(filmChannels, "how.sound.filmChannels") }),
    ...(absent(filmCodec) ? {} : { filmCodec: text(filmCodec, "how.sound.filmCodec") }),
  };
}

function how(value: unknown): How {
  const entry = object(value, "how");
  return {
    as: text(field(entry, "as"), "how.as"),
    picture: howPicture(field(entry, "picture")),
    sound: howSound(field(entry, "sound")),
    why: texts(field(entry, "why"), "how.why"),
  };
}

function audioRendition(value: unknown): AudioHLSRendition {
  const entry = object(value, "an audio rendition");
  return {
    hlsRenditionId: text(field(entry, "hlsRenditionId"), "rendition.hlsRenditionId"),
    groupId: text(field(entry, "groupId"), "rendition.groupId"),
    name: text(field(entry, "name"), "rendition.name"),
    codec: text(field(entry, "codec"), "rendition.codec"),
    channels: wholeNumber(field(entry, "channels"), "rendition.channels"),
  };
}

function trackDelivery(value: unknown): TrackDelivery {
  const entry = object(value, "a track delivery");
  const fileOrder = field(entry, "fileOrder");
  const reason = field(entry, "reason");
  const link = field(entry, "link");
  const renditions = field(entry, "hlsRenditions");
  return {
    trackId: text(field(entry, "trackId"), "track.trackId"),
    delivery: text(field(entry, "delivery"), "track.delivery"),
    fileOrder: fileOrder === null ? null : wholeNumber(fileOrder, "track.fileOrder"),
    reason: reason === null ? null : text(reason, "track.reason"),
    ...(absent(link) ? {} : { link: text(link, "track.link") }),
    ...(absent(renditions) ? {} : { hlsRenditions: array(renditions, "track.hlsRenditions").map(audioRendition) }),
  };
}

// What became of the subtitle language and the signs asked for, where the answer says.
function subtitleWishes(answer: Record<string, unknown>): { subtitleWishes?: SubtitleWishes } {
  const value = field(answer, "subtitleWishes");
  return absent(value) ? {} : { subtitleWishes: saidOf(value, ["language", "languageTrackId", "signs", "signsTrackId"], "subtitleWishes") };
}

export function decodePlayback(body: unknown): Playback {
  const answer = object(body, "the playback");
  const instead = field(answer, "chosen");
  const streamStartMs = field(answer, "streamStartMs");
  const selectedAudioTrackId = field(answer, "selectedAudioTrackId");
  const selectedSubtitleTrackId = field(answer, "selectedSubtitleTrackId");
  const renditionId = field(answer, "renditionId");
  return {
    id: text(field(answer, "id"), "playback.id"),
    titleId: text(field(answer, "titleId"), "playback.titleId"),
    versionId: text(field(answer, "versionId"), "playback.versionId"),
    chosen: instead === null ? null : chosen(instead),
    ...(absent(renditionId) ? {} : { renditionId: text(renditionId, "playback.renditionId") }),
    delivery: text(field(answer, "delivery"), "playback.delivery"),
    link: text(field(answer, "link"), "playback.link"),
    mimeType: text(field(answer, "mimeType"), "playback.mimeType"),
    lengthMs: wholeNumber(field(answer, "lengthMs"), "playback.lengthMs"),
    fileStartMs: wholeNumber(field(answer, "fileStartMs"), "playback.fileStartMs"),
    startMs: wholeNumber(field(answer, "startMs"), "playback.startMs"),
    ...(absent(streamStartMs) ? {} : { streamStartMs: wholeNumber(streamStartMs, "playback.streamStartMs") }),
    ...(absent(selectedAudioTrackId) ? {} : { selectedAudioTrackId: text(selectedAudioTrackId, "playback.selectedAudioTrackId") }),
    ...(absent(selectedSubtitleTrackId) ? {} : { selectedSubtitleTrackId: text(selectedSubtitleTrackId, "playback.selectedSubtitleTrackId") }),
    ...subtitleWishes(answer),
    ...keptChoice(answer),
    how: how(field(answer, "how")),
    audio: array(field(answer, "audio"), "playback.audio").map(trackDelivery),
    subtitles: array(field(answer, "subtitles"), "playback.subtitles").map(trackDelivery),
    reportEveryMs: wholeNumber(field(answer, "reportEveryMs"), "playback.reportEveryMs"),
    endsAfterSilenceMs: wholeNumber(field(answer, "endsAfterSilenceMs"), "playback.endsAfterSilenceMs"),
  };
}

export function decodePlaybackDelivery(body: unknown): PlaybackDelivery {
  const answer = object(body, "the delivery");
  const sound = field(answer, "selectedAudioTrackId");
  const subtitle = field(answer, "selectedSubtitleTrackId");
  return {
    revision: wholeNumber(field(answer, "revision"), "delivery.revision"),
    versionId: text(field(answer, "versionId"), "delivery.versionId"),
    selectedAudioTrackId: sound === null ? null : text(sound, "delivery.selectedAudioTrackId"),
    ...(subtitle === undefined ? {} : { selectedSubtitleTrackId: subtitle === null ? null : text(subtitle, "delivery.selectedSubtitleTrackId") }),
    ...subtitleWishes(answer),
    how: how(field(answer, "how")),
  };
}

export function decodeTvSignIn(body: unknown): TvSignIn {
  const answer = object(body, "the TV sign-in");
  return {
    code: text(field(answer, "code"), "tvSignIn.code"),
    expiresAt: text(field(answer, "expiresAt"), "tvSignIn.expiresAt"),
    pollAfter: wholeNumber(field(answer, "pollAfter"), "tvSignIn.pollAfter"),
    approveAt: text(field(answer, "approveAt"), "tvSignIn.approveAt"),
  };
}

export function decodeTvSignInWaiting(body: unknown): TvSignInWaiting {
  const answer = object(body, "the waiting TV sign-in");
  return {
    expiresAt: text(field(answer, "expiresAt"), "tvSignIn.expiresAt"),
    pollAfter: wholeNumber(field(answer, "pollAfter"), "tvSignIn.pollAfter"),
  };
}

export function decodeTvApproval(body: unknown): TvApproval {
  const answer = object(body, "the TV approval");
  const name = field(answer, "name");
  return {
    code: text(field(answer, "code"), "tvApproval.code"),
    app: text(field(answer, "app"), "tvApproval.app"),
    name: name === null ? null : text(name, "tvApproval.name"),
    expiresAt: text(field(answer, "expiresAt"), "tvApproval.expiresAt"),
  };
}

export function nextAction(refusal: Refusal): Action {
  return actions.find((action) => action === refusal.action) ?? "retry";
}
