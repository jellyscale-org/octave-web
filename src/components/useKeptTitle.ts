import { useEffect, useState } from "react";
import type { Track, Version } from "../contract/models.ts";
import { keepPick, keptWith, loadKeptPicks, type KeptPicks } from "../data/keptPicks.ts";
import type { Languages } from "../data/languagePreferences.ts";
import { playLanguages, type PlayPicks } from "../data/playbacks.ts";
import type { TrackKind } from "../data/preferences.ts";
import { namedTracks, sayingOriginal, withTrack, type NamedTrack } from "../data/titleDetails.ts";
import { forcedAhead } from "../player/forcedSubtitles.ts";
import { keptMatch } from "../player/keptMatch.ts";
import { foreseenSubtitle, originalSound, savedSound, tracksByVersion, tracksOfVersions } from "../player/languageHints.ts";
import { subtitlesOff } from "./subtitleChoices.ts";

interface PlayFacts {
  takes: PlayPicks;
  kept: KeptPicks;
  languages?: Languages;
}

async function playFacts(titleId: string, asked: Promise<PlayPicks>, signal: AbortSignal): Promise<PlayFacts> {
  const takes = await asked;
  const [kept, languages] = await Promise.all([
    loadKeptPicks(titleId, signal),
    takes.keepsLanguages ? playLanguages(signal) : undefined,
  ]);
  return { takes, kept, languages };
}

interface Picked {
  audio: string | undefined;
  subtitle: string | undefined;
}

// What a Play of this page would start, decided as the player decides it: the pick made here, then the kept choice,
// then the profile's languages, then the signs of the sound.
function willAsk({ takes, kept, languages }: PlayFacts, versions: readonly Version[], versionId: string | undefined, picked: Picked) {
  const tracksOf = (kind: Track["kind"], of = versionId) => tracksOfVersions(tracksByVersion(versions, kind), of);
  const audio = takes.audio ? picked.audio ?? keptMatch(kept.audio, tracksOf("audio")) ?? savedSound(languages?.audio, tracksOf("audio")) : undefined;
  // Play looks for the subtitle in the version holding the sound, so one that version lacks is not named.
  const holding = versionId ?? versions.find((version) => version.tracks?.some((track) => track.id === audio))?.id;
  const chosen = picked.subtitle ?? (takes.subtitles ? keptMatch(kept.subtitles, tracksOf("subtitle", holding)) : undefined);
  if (chosen !== undefined) return { audio, subtitles: chosen };
  // Play doesn't say which version it would choose before it chooses, so the first listed stands for it.
  const expected = versions.find((version) => version.id === holding) ?? versions[0];
  const hinted = foreseenSubtitle(
    {
      languages,
      fields: { audio: takes.audioHint, subtitles: takes.subtitleHint },
      audioPick: audio,
      subtitlePick: undefined,
      subtitlesChosen: false,
      audioTracks: tracksOfVersions(tracksByVersion(versions, "audio"), undefined),
    },
    expected?.tracks ?? [],
  );
  if (hinted !== undefined || !takes.subtitles) return { audio, subtitles: hinted };
  const title = { audioOf: tracksByVersion(versions, "audio"), subtitlesOf: tracksByVersion(versions, "subtitle") };
  return { audio, subtitles: forcedAhead(title, expected?.id, audio, languages?.audio ?? undefined) };
}

// The rows a page offers of one kind: the shown version's, and the track Play asks for where only another version has
// it, so the choice in use can always be seen and picked again.
function offered(versions: readonly Version[], version: Version | undefined, kind: TrackKind, asked: string | undefined) {
  const shown = namedTracks(version, kind, undefined, [asked]);
  if (asked === undefined || shown.some((entry) => entry.track.id === asked)) return shown;
  const own = namedTracks(versions.find((other) => other.tracks?.some((track) => track.id === asked)), kind, undefined, [asked]);
  const at = own.findIndex((entry) => entry.track.id === asked);
  const added = own[at];
  if (!added) return shown;
  // Each file names its own tracks, so a row here may already read the same: it then stands for the one Play asks for.
  if (shown.some((entry) => entry.name === added.name)) return shown.map((entry) => (entry.name === added.name ? added : entry));
  return withTrack(shown, added, at);
}

// The word goes on once the rows are settled, so a sound two files name alike still takes one row. Each row is judged
// by the sounds of the file it comes from.
function originalsSaid(versions: readonly Version[], rows: readonly NamedTrack[]): NamedTrack[] {
  return rows.map(({ track, name }) => {
    const listed = versions.find((version) => version.tracks?.some((other) => other.id === track.id))?.tracks ?? [];
    return { track, name: sayingOriginal(name, track, listed) };
  });
}

// What a title page shows and keeps of a film's or a show's tracks. No titleId, as for a sample, reads and keeps
// nothing. Pending until the profile's choice is known, so a picker never changes under the viewer.
export function useKeptTitle(titleId: string | undefined, versions: readonly Version[], versionId: string | undefined, picked: Picked, takes: Promise<PlayPicks> | undefined) {
  const [facts, setFacts] = useState<PlayFacts | "unread">();

  useEffect(() => {
    if (titleId === undefined || takes === undefined) return;
    const leaving = new AbortController();
    playFacts(titleId, takes, leaving.signal).then(setFacts, () => {
      if (!leaving.signal.aborted) setFacts("unread");
    });
    return () => leaving.abort();
  }, [titleId, takes]);

  // A pick made here is kept as the player's is. Off is no track of the list, so it keeps none.
  function keep(kind: TrackKind, listed: readonly NamedTrack[], id: string) {
    if (titleId === undefined) return;
    const track = listed.find((named) => named.track.id === id)?.track ?? null;
    // Once saved it is what another version shows too, as Play asks for it; a save that fails changes nothing kept.
    void keepPick(titleId, kind, track).then((saved) => {
      if (saved) setFacts((now) => (now === undefined || now === "unread" ? now : { ...now, kept: keptWith(now.kept, kind, track) }));
    });
  }

  const known = facts === undefined || facts === "unread" ? undefined : willAsk(facts, versions, versionId, picked);
  const asked = { audio: known?.audio, subtitle: known?.subtitles };
  const rows = (kind: TrackKind, shown: Version | undefined) => originalsSaid(versions, offered(versions, shown, kind, asked[kind]));
  const saved = facts === undefined || facts === "unread" ? undefined : facts.languages?.audio;
  // The sound Play starts with in the version shown: the one asked for, else one the server prefers to the default.
  const plays = (shown: Version | undefined) => known?.audio ?? originalSound(saved, shown?.tracks?.filter((track) => track.kind === "audio") ?? []);
  // Play starts no subtitle but these, so none is Off; a sample keeps the file's default.
  const subtitles = titleId === undefined ? undefined : known?.subtitles ?? subtitlesOff;
  return { pending: titleId !== undefined && facts === undefined, plays, subtitles, rows, keep };
}
