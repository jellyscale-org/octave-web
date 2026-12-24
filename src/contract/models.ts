// Generated from spec/contract/contract.json by tools/generate.mjs. Do not edit.

export interface AudioCapability {
  codec: string;
  maxChannels: number;
}

export interface BitmapCanvas {
  height: number;
  width: number;
}

export interface BitmapCue {
  endMs: number;
  forced: boolean;
  objects: readonly BitmapObject[];
  startMs: number;
  window: number;
}

export interface BitmapCueManifest {
  canvas: BitmapCanvas;
  complete: boolean;
  cues: readonly BitmapCue[];
  forced: boolean;
  readyWindows: readonly number[];
  windowCount: number;
  windowMs: number;
}

export interface BitmapObject {
  height: number;
  len: number;
  off: number;
  width: number;
  x: number;
  y: number;
}

export interface CannotPlay {
  picture?: string;
  reason?: string;
  trackId: string | null;
  versionId: string;
}

export interface Chapter {
  name: string | null;
  startMs: number;
}

export interface Chosen {
  asked: string;
  because: string;
}

export interface ContinueWatching {
  entries: readonly ContinueWatchingEntry[];
  next: string | null;
}

export interface ContinueWatchingEntry {
  episode?: Episode;
  film?: Film;
  lengthMs: number | null;
  positionMs: number;
  show?: Show;
}

export interface Device {
  credential: string;
  device?: SignedInDevice;
}

export interface DeviceList {
  devices: readonly SignedInDevice[];
}

export interface DeviceRequest {
  code: string;
  name?: string;
  verifier: string;
}

export interface DeviceStatementFile {
  choosesAudio?: boolean;
  containers?: readonly string[];
  subtitles?: readonly string[];
}

export interface DeviceStatementHl {
  audio?: readonly AudioCapability[];
  video?: readonly VideoCapability[];
}

export interface DeviceStatementSubtitle {
  externalBitmap?: readonly string[];
  externalText?: readonly string[];
}

export interface DeviceStatement {
  audio?: readonly AudioCapability[];
  cannotPlay?: readonly CannotPlay[];
  delivery?: readonly string[];
  file?: DeviceStatementFile;
  hls?: DeviceStatementHl;
  subtitles?: DeviceStatementSubtitle;
  video?: readonly VideoCapability[];
}

export interface Episode {
  id: string;
  lastNumber: number | null;
  name: string | null;
  number: number | null;
  ready: boolean;
  seasonName: string | null;
  seasonNumber: number;
  seasonSpecials: boolean;
  showName: string;
}

export interface EpisodeDetails {
  cast?: readonly string[] | null;
  description?: string | null;
  director?: string | null;
  genres?: readonly string[] | null;
  id: string;
  kind: string;
  lastNumber: number | null;
  name: string | null;
  number: number | null;
  rating?: number | null;
  ready: boolean;
  seasonId: string;
  seasonName: string | null;
  seasonNumber: number;
  seasonSpecials: boolean;
  showId: string;
  showName: string;
  still?: string | null;
  studio?: string | null;
  versions: readonly Version[];
}

export interface Film {
  id: string;
  label: string | null;
  name: string;
  poster: string | null;
  widePicture: WidePicture | null;
  year: number | null;
}

export interface FilmDetails {
  cast?: readonly string[] | null;
  description?: string | null;
  director?: string | null;
  genres?: readonly string[] | null;
  id: string;
  kind: string;
  label: string | null;
  name: string;
  poster: string | null;
  rating?: number | null;
  ready: boolean;
  studio?: string | null;
  versions: readonly Version[];
  widePicture: WidePicture | null;
  year: number | null;
}

export interface FilmList {
  films: readonly Film[];
  next: string | null;
}

export interface HowContainer {
  sent: string;
}

export interface HowPicture {
  codec: string;
  filmCodec?: string;
  filmHeight?: number;
  filmWidth?: number;
  hdr: string;
  height: number;
  rangePreservation?: string;
  sent: string;
  shown: string;
  width: number;
}

export interface HowSound {
  channels?: number;
  codec?: string;
  filmChannels?: number;
  filmCodec?: string;
  sent: string;
}

export interface How {
  as: string;
  container: HowContainer;
  picture: HowPicture;
  sound: HowSound;
  why: readonly string[];
}

export interface IdentityVersion {
  minimums?: Readonly<Record<string, Readonly<Record<string, number>>>>;
  operations: readonly string[];
  optionalFields?: Readonly<Record<string, readonly string[]>>;
  version: string;
}

export interface Identity {
  release: string;
  service: string;
  versions: readonly IdentityVersion[];
}

export interface LanguagePreferences {
  audioMode: string;
  preferredAudioLanguage?: string | null;
  preferredSubtitleLanguage?: string | null;
  subtitleMode: string;
}

export interface LetterListLetter {
  from: string;
  letter: string;
}

export interface LetterList {
  letters: readonly LetterListLetter[];
}

export interface Me {
  accountName?: string;
  isOperator: boolean;
}

export interface Picture {
  codec: string;
  hdr: string;
  height: number;
  width: number;
}

export interface PlayRequest {
  audioTrackId?: string;
  device: DeviceStatement;
  maxBitrate?: number;
  preferredAudioLanguage?: string;
  preferredSubtitleLanguage?: string;
  renditionId?: string;
  startMs?: number;
  subtitleTrackId?: string;
  titleId: string;
  versionId?: string;
}

export interface PlayabilityAnswer {
  versions: readonly PlayableVersion[];
}

export interface PlayabilityRequest {
  device: DeviceStatement;
}

export interface PlayableHere {
  action?: string;
  playable: boolean;
  reason?: string;
  renditions?: readonly Rendition[];
}

export interface PlayableVersion {
  id: string;
  playableHere: PlayableHere;
}

export interface Playback {
  audio: readonly TrackDelivery[];
  chosen: Chosen | null;
  delivery: string;
  endsAfterSilenceMs: number;
  fileStartMs: number;
  how: How;
  id: string;
  lengthMs: number;
  link: string;
  mimeType: string;
  rendition?: Rendition;
  reportEveryMs: number;
  selectedAudioTrackId?: string;
  selectedSubtitleTrackId?: string;
  startMs: number;
  streamStartMs?: number;
  subtitles: readonly TrackDelivery[];
  titleId: string;
  versionId: string;
}

export interface PlaybackReport {
  paused?: boolean;
  positionMs: number;
}

export interface Profile {
  current: boolean;
  id: string;
  name: string;
}

export interface ProfileList {
  profiles: readonly Profile[];
}

export interface ProfileName {
  name: string;
}

export interface ProfileSelection {
  profileId: string;
}

export interface Refusal {
  action: string;
  reason: string;
  service: string;
}

export interface Rendition {
  delivery: string;
  id: string;
  picture: RenditionPicture;
}

export interface RenditionPicture {
  codec: string;
  filmCodec?: string;
  filmHeight?: number;
  filmWidth?: number;
  hdr: string;
  height: number;
  rangePreservation?: string;
  sent: string;
  shown: string;
  width: number;
}

export interface SearchEntry {
  film?: Film;
  show?: Show;
}

export interface SearchResults {
  entries: readonly SearchEntry[];
  next: string | null;
}

export interface Season {
  episodes: readonly Episode[];
  id: string;
  name: string | null;
  number: number;
  specials: boolean;
}

export interface SeasonDetails {
  episodes: readonly Episode[];
  id: string;
  kind: string;
  name: string | null;
  number: number;
  showId: string;
  showName: string;
  specials: boolean;
}

export interface Show {
  id: string;
  name: string;
  poster: string | null;
  widePicture: WidePicture | null;
  year: number | null;
}

export interface ShowDetails {
  id: string;
  kind: string;
  name: string;
  poster: string | null;
  seasons: readonly Season[];
  widePicture: WidePicture | null;
  year: number | null;
}

export interface ShowList {
  next: string | null;
  shows: readonly Show[];
}

export interface SignedInDevice {
  app: string;
  current: boolean;
  id: string;
  lastUsedAt: string;
  name: string | null;
  signedInAt: string;
}

export interface Track {
  atmos?: boolean;
  audioDescription: boolean;
  beside: boolean;
  channels: number | null;
  codec: string;
  commentary: boolean;
  default: boolean;
  derived?: boolean;
  derivedFrom?: string;
  forced: boolean;
  hearingImpaired: boolean;
  id: string;
  image: boolean;
  kind: string;
  language: string | null;
  original?: boolean;
  originalSource?: string;
  profile?: string;
  text: boolean;
  title: string | null;
}

export interface TrackDelivery {
  delivery: string;
  fileOrder: number | null;
  link?: string;
  reason: string | null;
  trackId: string;
}

export interface TrackPicks {
  audioTrackId: string | null;
  subtitleTrackId: string | null;
}

export interface TrackPicksRequest {
  audioTrackId?: string | null;
  subtitleTrackId?: string | null;
}

export interface TvApproval {
  app: string;
  code: string;
  expiresAt: string;
  name: string | null;
}

export interface TvApprovalRequest {
  proof?: string;
}

export interface TvSignIn {
  approveAt: string;
  code: string;
  expiresAt: string;
  pollAfter: number;
}

export interface TvSignInFinish {
  code: string;
  verifier: string;
}

export interface TvSignInRequest {
  app: string;
  challenge: string;
  name?: string;
}

export interface TvSignInWaiting {
  expiresAt: string;
  pollAfter: number;
}

export interface Version {
  chapters: readonly Chapter[] | null;
  id: string;
  lengthMs: number | null;
  picture: Picture | null;
  reason?: string;
  state: string;
  tracks: readonly Track[] | null;
}

export interface VideoCapability {
  codec: string;
  dolbyVisionProfiles?: readonly number[];
  interlaced: boolean;
  maxFrameRate: number;
  maxHeight: number;
  maxLevel: number;
  maxWidth: number;
  profiles: readonly string[];
  ranges: readonly string[];
}

export interface WebDevice {
  device: SignedInDevice;
}

export interface WebSignInRequest {
  code: string;
  name?: string;
  pageKey: string;
}

export interface WidePicture {
  height: number;
  lettering: boolean;
  link: string;
  width: number;
}

export const service = "jellyscale";
export const actions = ["ask-operator", "check-address", "choose-another", "play-again", "reload", "retry", "sign-in", "update-app"] as const;
export type Action = (typeof actions)[number];
export const reasons = ["account-off", "account-stream-limit", "cannot-approve", "cannot-convert-now", "cannot-play-yet", "code-ended", "conversion-stopped", "data-cap-not-met", "device-cannot-play", "device-not-found", "failed", "film-changed", "film-gone", "film-unreadable", "invalid-range", "invalid-request", "last-person", "list-changed", "machines-busy", "machines-too-slow", "name-not-valid", "name-taken", "no-access", "not-allowed", "not-offered", "not-ready", "not-signed-in", "permission-left-out", "picture-not-found", "playback-ended", "proof-other-person", "provider-cannot-renew", "provider-did-not-ask", "provider-refused", "provider-unavailable", "rendition-unavailable", "request-timed-out", "sign-in-ended", "title-not-found", "too-busy", "too-many-codes", "too-many-people", "track-not-found", "track-unavailable", "unavailable", "unknown-address", "version-not-found", "version-not-served", "wrong-origin"] as const;
