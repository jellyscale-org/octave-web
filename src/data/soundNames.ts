import type { Track } from "../contract/models.ts";
import { knownLanguage, languageName, languageNames, withPurposes } from "../player/labels.ts";
import { words } from "../words.ts";
import { cleanName, isolate } from "./untrusted.ts";

// The one naming table for audio tracks: language, channels, format, then purpose. A commentary is named by who is
// speaking instead, in the words of its title, with the table's label beneath.

// The format each codec names; dts and ac3 are named by their profile, and any pcm_* is PCM.
const formats: Readonly<Record<string, () => string>> = {
  eac3: words["tracks.formatEac3"],
  truehd: words["tracks.formatTruehd"],
  aac: words["tracks.formatAac"],
  flac: words["tracks.formatFlac"],
  opus: words["tracks.formatOpus"],
  alac: words["tracks.formatAlac"],
  mp3: words["tracks.formatMp3"],
  vorbis: words["tracks.formatVorbis"],
};

// The profile ffprobe reports names DTS more precisely than the codec, which calls DTS:X and DTS-HD MA plain DTS.
function dtsFormat(profile: string | undefined): string {
  if (profile?.includes("DTS:X")) return words["tracks.formatDtsX"]();
  if (profile === "DTS-HD MA") return words["tracks.formatDtsHdMa"]();
  if (profile === "DTS-HD HRA") return words["tracks.formatDtsHdHra"]();
  return words["tracks.formatDts"]();
}

// Dolby Digital EX only where the profile names it, never from 6.1 channels.
function ac3Format(profile: string | undefined): string {
  const named = profile?.split(/[^A-Za-z]+/).includes("EX") === true;
  return named ? words["tracks.formatAc3Ex"]() : words["tracks.formatAc3"]();
}

// The format a codec and its profile name; none for a codec the design doesn't name, so no codec id shows raw.
export function formatName(codec: string | undefined, profile?: string): string | undefined {
  if (codec === undefined) return undefined;
  if (codec === "dts") return dtsFormat(profile);
  if (codec === "ac3") return ac3Format(profile);
  if (codec.startsWith("pcm_")) return words["tracks.formatPcm"]();
  if (!Object.hasOwn(formats, codec)) return undefined;
  return formats[codec]?.();
}

const atmosCodecs = new Set(["truehd", "eac3"]);

// Only Dolby TrueHD and Dolby Digital Plus carry Atmos. The server's atmos field decides, false included; where it
// says nothing, a profile that names Atmos does. Nothing is read from a track's title.
export function hasAtmos(track: Track): boolean {
  if (!atmosCodecs.has(track.codec)) return false;
  if (typeof track.atmos === "boolean") return track.atmos;
  return track.profile?.includes("Atmos") === true;
}

// "Dolby TrueHD Atmos"; none for a format the design doesn't name.
export function formatOf(track: Track): string | undefined {
  const format = formatName(track.codec, track.profile);
  if (!format || !hasAtmos(track)) return format;
  return words["tracks.formatAtmos"]({ format });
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

// A commentary's purpose is said by its first line, so the table leaves it out.
function tableName(track: Track, language: string): string {
  const withChannels = track.channels !== null && track.channels > 0
    ? words["tracks.withChannels"]({ language, channels: channelWords(track.channels) })
    : language;
  const format = formatOf(track);
  const named = format ? words["tracks.withFormat"]({ name: withChannels, format }) : withChannels;
  return withPurposes(named, { audioDescription: track.audioDescription, forHardOfHearing: track.hearingImpaired });
}

const letters = [..."abcdefghijklmnopqrstuvwxyz"];
// Every language the platform names by two letters.
const platformLanguages = new Set(letters.flatMap((first) => letters.flatMap((second) => knownLanguage(first + second) ?? [])));

// What a title says of the sound itself: a language, a format, a channel count, a sample or bit rate, a dialogue level.
const soundDetail = [
  String.raw`\d+(?:[.,]\d+)?[ -]?(?:[km]bps|[km]b/s|k?hz|ch(?:annels?)?|bits?|db)`,
  String.raw`(?:dn|dialnorm|dialog(?:ue)? (?:normali[sz]ation|level))(?: ?-?\d+)?(?: ?db)?`,
  String.raw`(?:dolby|digital|plus|truehd|atmos|dts(?:-?hd)?(?:[ :]?(?:ma|hra|x))?|e-?ac-?3|ac-?3|dd\+?|ddp|aac|flac|opus|alac|mp[23]|vorbis|l?pcm)(?: ?\d\.\d)?`,
  String.raw`\d\.\d|dual|mono|stereo|surround|master|audio|core|mpeg|lc|ex`,
  String.raw`(?:${[...platformLanguages, "Cantonese", "Mandarin"].join("|")})(?: \([a-z]{2}\))?`,
].join("|");

const wholeWords = (alternatives: string) => new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${alternatives})(?![\p{L}\p{N}])`, "giu");

const soundDetails = wholeWords(soundDetail);
const namesNobody = wholeWords("commentary|audio|track");

// A three-letter language code counts only alone and in one case, as "Ben" and "Sam" are codes too.
const isCode = (part: string) => /^(?:[a-z]{3}|[A-Z]{3})$/.test(part) && knownLanguage(part) !== undefined;

const onlySound = (part: string) => isCode(part) || !/[\p{L}\p{N}]/u.test(part.replace(soundDetails, " "));

const bracketed = /\s*(?:\(([^()]*)\)|\[([^[\]]*)\])/g;
// Between parts, never inside a bracket, so no name ends with half of one.
const betweenParts = / \/ (?![^()[\]]*[)\]])/;

// The title's words without its sound details; none where what is left names nobody.
function speakerWords(title: string | null | undefined): string | undefined {
  const spoken = cleanName(title ?? "").replace(bracketed, (group: string, round?: string, square?: string) =>
    (round ?? square ?? "").split(" / ").every(onlySound) ? "" : group);
  const kept = spoken.split(betweenParts).filter((part) => !onlySound(part)).join(" / ");
  return /\p{L}/u.test(kept.replace(soundDetails, " ").replace(namesNobody, " ")) ? kept : undefined;
}

function speakerLine(title: string | null | undefined, place: number, commentaries: number): string {
  const speaker = speakerWords(title);
  if (speaker === undefined && commentaries === 1) return words["tracks.commentaryAlone"]();
  if (speaker === undefined) return words["tracks.commentaryNumbered"]({ number: place });
  if (/commentary/i.test(speaker)) return isolate(speaker);
  return words["tracks.commentaryPrefixed"]({ words: isolate(speaker) });
}

export interface SoundName {
  track: Track;
  label: string;
  // The table's label, beneath a commentary's first line.
  detail?: string;
  // A commentary's first line as shown, before any number tells it from an equal one.
  line?: string;
}

// The audio tracks of one version in its file's order, numbered where two read the same, both lines compared.
export function soundNames(tracks: readonly Track[]): SoundName[] {
  const languages = languageNames(tracks.map((track) => track.language));
  const commentaries = tracks.filter((track) => track.commentary);
  const seen = new Map<string, number>();
  return tracks.map((track, index) => {
    const table = tableName(track, languages[index] ?? languageName(track.language));
    const label = track.commentary ? speakerLine(track.title, commentaries.indexOf(track) + 1, commentaries.length) : table;
    const detail = track.commentary ? table : undefined;
    // Compared as shown, without the marks that isolate a title's words.
    const line = label.replace(/[\u2068\u2069]/g, "");
    const alike = `${line}\n${detail}`;
    const count = (seen.get(alike) ?? 0) + 1;
    seen.set(alike, count);
    return { track, label: count === 1 ? label : words["tracks.numbered"]({ name: label, number: count }), ...(detail && { detail, line }) };
  });
}
