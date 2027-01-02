import type { Playback } from "../contract/answers.ts";
import type { SubtitleWishes } from "../contract/models.ts";
import type { CatalogResult } from "../data/catalog.ts";
import { primaryLanguage } from "./labels.ts";
import { trackRefused } from "./playbackAnswer.ts";

// How long a film waits on the second Play that names its signs. A server answers the Play just before it in a round
// trip, so only one in trouble takes this long, and the film then starts without them.
export const forcedLimitMs = 1500;

interface SubtitleRow {
  readonly id: string;
  readonly language?: string;
  readonly forced?: boolean;
  readonly textCopy?: boolean;
  readonly disabled?: boolean;
}

// The subtitle C turns on: the one last played, else the full track in the sound's language, else the first full one.
// Signs that showed by themselves are not one the viewer had on, so they come back only where there is no full track to
// turn on instead. A text copy is never turned on for them.
export function subtitleForC(rows: readonly SubtitleRow[], lastPlayed: string | undefined, handPicked: ReadonlySet<string>, sound: string | undefined): string | undefined {
  const playable = rows.filter((row) => !row.disabled);
  const last = playable.find((row) => row.id === lastPlayed);
  if (last && (!last.forced || handPicked.has(last.id))) return last.id;
  const full = playable.filter((row) => !row.forced && !row.textCopy);
  const language = primaryLanguage(sound);
  return (full.find((row) => language !== undefined && primaryLanguage(row.language) === language) ?? full[0] ?? last)?.id;
}

// The signs in the sound's language, which a kept Off hides and only C can bring back.
export function signsHeldOff(rows: readonly SubtitleRow[], sound: string | undefined): string | undefined {
  const language = primaryLanguage(sound);
  return rows.find((row) => row.forced && !row.disabled && !row.textCopy && language !== undefined && primaryLanguage(row.language) === language)?.id;
}

// The answer, or nothing once the wait is over.
function answeredWithin<Answer>(answer: Promise<Answer>, ms: number): Promise<Answer | undefined> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    void answer.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

// The answer a film plays from, with the subtitle the server can't send, or only didn't, where it was to show by itself.
export interface Answered {
  readonly playback: Playback;
  readonly refused?: string;
  readonly missed?: string;
}

export interface SecondPlay {
  // Play again for the answered version, sound and place, naming the signs.
  readonly ask: (signs: string) => Promise<CatalogResult<Playback>>;
  readonly playable: (answer: CatalogResult<Playback>) => boolean;
  readonly current: () => boolean;
  readonly end: (id: string) => void;
}

// The server's reasons for not sending a track that no new Play changes.
const neverSent: ReadonlySet<string | null | undefined> = new Set(["cannot-play", "player-cannot-show"]);

// Whether no new Play would send this subtitle either.
export function isNeverSent({ subtitles }: Playback, id: string): boolean {
  return neverSent.has(subtitles.find((track) => track.trackId === id)?.reason);
}

// What the server was to show by itself and says it didn't send, the signs before a subtitle in the saved language.
export function notDelivered({ language, languageTrackId, signs, signsTrackId }: SubtitleWishes = {}): { id: string; isSigns: boolean } | undefined {
  if (signs === "not-delivered" && signsTrackId !== undefined) return { id: signsTrackId, isSigns: true };
  if (language === "not-delivered" && languageTrackId !== undefined) return { id: languageTrackId, isSigns: false };
  return undefined;
}

// The answer with its signs. Where the server has yet to make them ready, Play is asked once more, naming them, while
// nothing of the first is opened; the film plays from the first answer whenever the second doesn't come back,
// promptly, with the signs. Ones already refused are not asked for again.
export async function withSigns(playback: Playback, alreadyRefused: ReadonlySet<string>, plays: SecondPlay): Promise<Answered> {
  const unsent = notDelivered(playback.subtitleWishes);
  if (unsent === undefined || playback.selectedSubtitleTrackId !== undefined) return { playback };
  const { id, isSigns } = unsent;
  const reason = playback.subtitles.find((track) => track.trackId === id)?.reason;
  if (isNeverSent(playback, id) || alreadyRefused.has(id)) return { playback, refused: id };
  if (!isSigns || reason !== "not-yet") return { playback, missed: id };
  const asking = plays.ask(id);
  const answer = await answeredWithin(asking, forcedLimitMs).catch(() => undefined);
  if (answer?.kind === "ok" && answer.value.selectedSubtitleTrackId === id && plays.current() && plays.playable(answer)) {
    plays.end(playback.id);
    return { playback: answer.value };
  }
  void asking.then((late) => late.kind === "ok" && plays.end(late.value.id), () => undefined);
  if (answer !== undefined && trackRefused(answer)) return { playback, refused: id };
  return { playback, missed: id };
}
