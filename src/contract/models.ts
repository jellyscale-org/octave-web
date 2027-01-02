// Generated from spec/contract/contract.json by tools/generate.mjs. Do not edit.

export interface ApplyTitleMatchRequest {
  matchVersion: string;
  provider?: string;
  providerId: string;
}

export interface AudioCapability {
  codec: string;
  maxChannels: number;
}

export interface AudioHLSRendition {
  channels: number;
  codec: string;
  groupId: string;
  hlsRenditionId: string;
  name: string;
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
  picture: string | null;
  pictureState: string;
  startMs: number;
}

export interface Chosen {
  asked: string;
  because: string;
}

export interface CollectionItemRequest {
  titleId: string;
}

export interface CollectionNameRequest {
  name: string;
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

export interface CurrentMatch {
  cast?: readonly string[];
  creator?: string;
  description?: string;
  director?: string;
  genres?: readonly string[];
  originalTitle?: string;
  poster?: string;
  providerId: string;
  rating?: number;
  runtimeMs?: number;
  studio?: string;
  title?: string;
  year?: number;
}

export interface DeliveredPicture {
  codec: string;
  deliveredProfile?: string;
  enhancementLayer?: string;
  filmCodec?: string;
  filmHeight?: number;
  filmWidth?: number;
  hdr: string;
  height: number;
  rangePreservation: string;
  sent: string;
  shown: string;
  sourceProfile?: string;
  transform?: string;
  width: number;
}

export interface Device {
  credential: string;
  device: SignedInDevice;
}

export interface DeviceList {
  devices: readonly SignedInDevice[];
}

export interface DeviceRequest {
  code: string;
  name?: string;
  verifier: string;
}

export interface DeviceSharedRequest {
  shared: boolean;
}

export interface DeviceStatementFile {
  choosesAudio: boolean;
  containers: readonly string[];
  subtitlesByContainer?: Readonly<Record<string, readonly string[]>>;
}

export interface DeviceStatementHl {
  audio?: readonly AudioCapability[];
  video?: readonly VideoCapability[];
}

export interface DeviceStatementSubtitle {
  externalBitmap?: readonly string[];
  externalText?: readonly string[];
  unselectedText?: boolean;
}

export interface DeviceStatement {
  audio: readonly AudioCapability[];
  cannotPlay?: readonly CannotPlay[];
  delivery: readonly string[];
  failedTransformations?: readonly FailedTransformation[];
  file?: DeviceStatementFile;
  hls?: DeviceStatementHl;
  subtitles?: DeviceStatementSubtitle;
  video: readonly VideoCapability[];
}

export interface DolbyVisionTransformation {
  containers: readonly string[];
  enhancementLayers?: readonly string[];
  from: string;
  to: string;
}

export interface Episode {
  description?: string;
  id: string;
  lastNumber: number | null;
  lengthMs?: number;
  name: string | null;
  number: number | null;
  pictureFormats?: readonly PictureFormat[];
  ready: boolean;
  seasonName: string | null;
  seasonNumber: number;
  seasonSpecials: boolean;
  showName: string;
  still?: string;
  watched?: boolean;
}

export interface EpisodeDetails {
  cast?: readonly string[];
  description?: string;
  director?: string;
  genres?: readonly string[];
  id: string;
  kind: string;
  lastNumber: number | null;
  lengthMs: number | null;
  name: string | null;
  number: number | null;
  positionMs: number;
  rating?: number;
  ready: boolean;
  seasonId: string;
  seasonName: string | null;
  seasonNumber: number;
  seasonSpecials: boolean;
  showId: string;
  showName: string;
  still?: string;
  studio?: string;
  versions: readonly Version[];
  watched: boolean;
}

export interface FailedTransformation {
  from: string;
  reason?: string;
  to: string;
  versionId: string;
}

export interface FileId {
  clashes: boolean;
  imdbId?: string;
  providerId?: string;
  title?: string;
  tmdbId?: string;
  year?: number;
}

export interface Film {
  id: string;
  label: string | null;
  name: string;
  pictureFormats?: readonly PictureFormat[];
  poster: string | null;
  watched?: boolean;
  widePicture: WidePicture | null;
  year: number | null;
}

export interface FilmDetails {
  cast?: readonly string[];
  description?: string;
  director?: string;
  genres?: readonly string[];
  id: string;
  kind: string;
  label: string | null;
  lengthMs: number | null;
  name: string;
  positionMs: number;
  poster: string | null;
  rating?: number;
  ready: boolean;
  studio?: string;
  versions: readonly Version[];
  watched: boolean;
  widePicture: WidePicture | null;
  year: number | null;
}

export interface FilmList {
  films: readonly Film[];
  next: string | null;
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
  picture: DeliveredPicture;
  sound: HowSound;
  why: readonly string[];
}

export interface IdentityVersionMaximum {
  height: number;
  width: number;
}

export interface IdentityVersion {
  maximums?: Readonly<Record<string, Readonly<Record<string, IdentityVersionMaximum>>>>;
  minimums?: Readonly<Record<string, Readonly<Record<string, number>>>>;
  operations: readonly string[];
  version: string;
}

export interface Identity {
  release: string;
  service: string;
  versions: readonly IdentityVersion[];
}

export interface KeptChoice {
  audio?: string;
  audioTrackId?: string;
  subtitleTrackId?: string;
  subtitles?: string;
}

export interface LanguagePreferences {
  audioMode: string;
  preferredAudioLanguage: string | null;
  preferredSubtitleLanguage: string | null;
  subtitleMode: string;
}

export interface LanguagePreferencesRequest {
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

export interface LibraryFilters {
  audioLanguages: readonly string[];
  genres: readonly string[];
  subtitleLanguages: readonly string[];
}

export interface ManagementSession {
  managementUntil?: string;
  pinLockoutReset: boolean;
}

export interface ManagementSessionRequest {
  proof: string;
}

export interface MatchSuggestion {
  cast?: readonly string[];
  creator?: string;
  description?: string;
  director?: string;
  episodeCount?: number;
  id: string;
  originalTitle?: string;
  poster?: string;
  runtimeMs: number | null;
  seasonCount?: number;
  title: string;
  year: number | null;
}

export interface Me {
  accountName?: string;
  isOperator: boolean;
}

export interface PersonalCollection {
  createdAt: string;
  id: string;
  items: readonly SearchEntry[];
  name: string;
  updatedAt: string;
}

export interface PersonalCollectionList {
  collections: readonly PersonalCollectionSummary[];
}

export interface PersonalCollectionSummary {
  createdAt: string;
  id: string;
  itemCount: number;
  name: string;
  updatedAt: string;
}

export interface Picture {
  codec: string;
  hdr: string;
  height: number;
  width: number;
}

export interface PictureFormat {
  hdr: string;
  overServerLimit?: boolean;
  size: string;
  withoutDolbyVision?: string;
}

export interface PinRequest {
  pin: string;
}

export interface PlayRequestMaxPicture {
  height: number;
  width: number;
}

export interface PlayRequest {
  audioTrackId?: string;
  device: DeviceStatement;
  maxBitrate?: number;
  maxPicture?: PlayRequestMaxPicture;
  preferredAudioLanguage?: string;
  preferredSubtitleLanguage?: string;
  renditionId?: string;
  showSigns?: boolean;
  startMs?: number;
  subtitleMode?: string;
  subtitleTrackId?: string;
  subtitlesOff?: boolean;
  titleId: string;
  versionId?: string;
}

export interface PlayabilityAnswer {
  versions: readonly PlayableVersion[];
  wouldPlay?: WouldPlayAnswer;
}

export interface PlayabilityRequest {
  device: DeviceStatement;
  wouldPlay?: WouldPlayRequest;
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
  keptChoice?: KeptChoice;
  lengthMs: number;
  link: string;
  mimeType: string;
  renditionId: string;
  reportEveryMs: number;
  selectedAudioTrackId?: string;
  selectedSubtitleTrackId?: string;
  startMs: number;
  streamStartMs?: number;
  subtitleWishes?: SubtitleWishes;
  subtitles: readonly TrackDelivery[];
  titleId: string;
  versionId: string;
}

export interface PlaybackDelivery {
  how: How;
  revision: number;
  selectedAudioTrackId: string | null;
  selectedSubtitleTrackId: string | null;
  subtitleWishes?: SubtitleWishes;
  versionId: string;
}

export interface PlaybackReport {
  hlsRenditionId?: string;
  paused: boolean;
  positionMs: number;
}

export interface Profile {
  current: boolean;
  id: string;
  limited: boolean;
  name: string;
  pinRequired: boolean;
  protected: boolean;
}

export interface ProfileApprovalEntry {
  decidedAt: string;
  decision: string;
  kind: string;
  label: string | null;
  name: string;
  poster: string | null;
  seasonNumber?: number;
  showId?: string;
  showName?: string;
  specials?: boolean;
  titleId: string;
  widePicture: WidePicture | null;
  year: number | null;
}

export interface ProfileApprovalList {
  approvals: readonly ProfileApprovalEntry[];
  next: string | null;
}

export interface ProfileLimitsRequest {
  limited: boolean;
}

export interface ProfileList {
  profiles: readonly Profile[];
}

export interface ProfileName {
  name: string;
}

export interface ProfileSelection {
  pin?: string;
  profileId: string;
}

export interface ProtectionStatus {
  householdGuard: string;
  limited: boolean;
  lockedUntil?: string;
  managementPeriodSeconds: number;
  managementUntil?: string;
  maxPinDelaySeconds: number;
  pinEnabled: boolean;
  pinRequired: boolean;
  shared: boolean;
  sharedIdleSeconds: number;
}

export interface Refusal {
  action: string;
  playsWithout?: readonly string[];
  reason: string;
  service: string;
}

export interface RemovePinRequest {
  proof?: string;
}

export interface Rendition {
  delivery: string;
  id: string;
  picture: DeliveredPicture;
}

export interface ReorderCollectionRequest {
  titleIds: readonly string[];
}

export interface RevokeProfileApprovalsRequest {
  titleIds: readonly string[];
}

export interface RevokeProfileApprovalsResult {
  removed: number;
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

export interface SetProfileApprovalsRequest {
  decision: string;
  titleIds: readonly string[];
}

export interface SetProfileApprovalsResult {
  decision: string;
  updated: number;
}

export interface Show {
  id: string;
  name: string;
  poster: string | null;
  widePicture: WidePicture | null;
  year: number | null;
}

export interface ShowContinueEpisode {
  episode: Episode;
  lengthMs: number | null;
  positionMs: number;
}

export interface ShowDetails {
  cast?: readonly string[];
  continueEpisode: ShowContinueEpisode | null;
  creator?: string;
  description?: string;
  genres?: readonly string[];
  id: string;
  kind: string;
  name: string;
  poster: string | null;
  rating?: number;
  seasons: readonly Season[];
  studio?: string;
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
  pinRequired: boolean;
  shared: boolean;
  signedInAt: string;
}

export interface SubtitleWishes {
  language?: string;
  languageTrackId?: string;
  signs?: string;
  signsTrackId?: string;
}

export interface TitleMatch {
  chosenByHand: boolean;
  currentMatch: CurrentMatch | null;
  fileCount: number | null;
  fileId: FileId | null;
  fileName: string | null;
  folderName: string | null;
  kind: string;
  matchVersion: string;
  name: string;
  providerName: string;
  runtimeMs: number | null;
  titleId: string;
  year: number | null;
}

export interface TitleMatchSuggestions {
  kind: string;
  providerName: string;
  query: string;
  suggestions: readonly MatchSuggestion[];
  titleId: string;
  year: number | null;
}

export interface TitleWatchedRequest {
  watched: boolean;
}

export interface Track {
  atmos?: boolean;
  audioDescription: boolean;
  beside: boolean;
  channels: number | null;
  codec: string;
  commentary: boolean;
  default: boolean;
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
  signsAndSongs?: boolean;
  text: boolean;
  title: string | null;
}

export interface TrackDelivery {
  automaticSubtitleNeedsNewPlay?: boolean;
  automaticSubtitleTrackId?: string;
  delivery: string;
  fileOrder: number | null;
  hlsRenditions?: readonly AudioHLSRendition[];
  link?: string;
  reason: string | null;
  trackId: string;
}

export interface TrackPicks {
  audioTrackId: string | null;
  subtitleTrackId: string | null;
  subtitlesOff: boolean;
}

export interface TrackPicksRequest {
  audioTrackId?: string | null;
  subtitleTrackId?: string | null;
  subtitlesOff?: boolean;
}

export interface TvApproval {
  app: string;
  code: string;
  expiresAt: string;
  name: string | null;
}

export interface TvApprovalRequest {
  pin?: string;
  profileId?: string;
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

export interface UnconvertedPictures {
  id: string;
  pictureFormats: readonly PictureFormat[];
}

export interface UnconvertedPicturesAnswer {
  titles: readonly UnconvertedPictures[];
}

export interface UnconvertedPicturesRequest {
  device: DeviceStatement;
  preferredAudioLanguage?: string;
  preferredSubtitleLanguage?: string;
  titleIds: readonly string[];
}

export interface UnreviewedTitleEntry {
  kind: string;
  label: string | null;
  name: string;
  poster: string | null;
  reason: string;
  seasonNumber?: number;
  showId?: string;
  showName?: string;
  specials?: boolean;
  titleId: string;
  unreviewedVersionCount?: number;
  widePicture: WidePicture | null;
  year: number | null;
}

export interface UnreviewedTitleList {
  entries: readonly UnreviewedTitleEntry[];
  next: string | null;
}

export interface Version {
  chapters: readonly Chapter[] | null;
  id: string;
  lengthMs: number | null;
  overServerLimit?: boolean;
  picture: Picture | null;
  reason?: string;
  state: string;
  tracks: readonly Track[] | null;
}

export interface VideoCapability {
  codec: string;
  dolbyVisionProfiles?: readonly number[];
  dolbyVisionTransformations?: readonly DolbyVisionTransformation[];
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

export interface WouldPlayAnswer {
  keptChoice?: KeptChoice;
  selectedAudioTrackId?: string;
  selectedSubtitleTrackId?: string;
  versionId: string;
}

export interface WouldPlayRequestMaxPicture {
  height: number;
  width: number;
}

export interface WouldPlayRequest {
  audioTrackId?: string;
  maxBitrate?: number;
  maxPicture?: WouldPlayRequestMaxPicture;
  preferredAudioLanguage?: string;
  preferredSubtitleLanguage?: string;
  showSigns?: boolean;
  subtitleMode?: string;
  subtitleTrackId?: string;
  subtitlesOff?: boolean;
  versionId?: string;
}

export const service = "jellyscale";
export const actions = ["ask-operator", "check-address", "choose-another", "enter-pin", "play-again", "reload", "reload-playlist", "retry", "sign-in", "sign-in-again", "switch-profile", "update-app"] as const;
export type Action = (typeof actions)[number];
export const reasons = ["access-changed", "account-off", "account-stream-limit", "cannot-approve", "cannot-convert-now", "cannot-play-yet", "code-ended", "collection-changed", "collection-full", "collection-not-found", "conversion-stopped", "data-cap-not-met", "device-cannot-play", "device-not-found", "failed", "film-changed", "film-gone", "film-unreadable", "invalid-range", "invalid-request", "last-person", "limited-profile", "list-changed", "machines-busy", "machines-too-slow", "management-required", "match-changed", "match-not-found", "metadata-provider-not-configured", "metadata-provider-unavailable", "name-not-valid", "name-taken", "no-access", "not-allowed", "not-offered", "not-ready", "not-signed-in", "operator-required", "permission-left-out", "picture-limit-not-met", "picture-not-found", "pin-invalid", "pin-not-valid", "pin-rate-limited", "pin-required", "playback-ended", "proof-other-person", "provider-cannot-renew", "provider-did-not-ask", "provider-refused", "provider-unavailable", "rendition-unavailable", "request-timed-out", "server-picture-limit-not-met", "sign-in-ended", "stream-moved", "subtitle-preparing", "title-not-found", "too-busy", "too-many-codes", "too-many-collections", "too-many-people", "track-not-found", "track-unavailable", "unavailable", "unknown-address", "version-not-found", "version-not-served", "wrong-origin"] as const;
