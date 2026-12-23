import { useEffect, useState } from "react";
import type { Track, Version } from "../contract/models.ts";
import { keepPick, loadKeptPicks, type KeptPicks } from "../data/keptPicks.ts";
import type { Languages } from "../data/languagePreferences.ts";
import { playLanguages, playTakesPicks, type PlayPicks } from "../data/playbacks.ts";
import type { TrackKind } from "../data/preferences.ts";
import type { NamedTrack } from "../data/titleDetails.ts";
import { keptMatch } from "../player/keptMatch.ts";
import { savedSound, tracksByVersion, tracksOfVersions } from "../player/languageHints.ts";

interface PlayFacts {
  takes: PlayPicks;
  kept: KeptPicks;
  languages?: Languages;
}

async function playFacts(titleId: string, signal: AbortSignal): Promise<PlayFacts> {
  const takes = await playTakesPicks(signal);
  const [kept, languages] = await Promise.all([
    takes.keepsTrackPicks ? loadKeptPicks(titleId, signal) : {},
    takes.audio && takes.keepsLanguages ? playLanguages(signal) : undefined,
  ]);
  return { takes, kept, languages };
}

// The tracks a Play with no pick made here would ask for, as the player asks: the kept choice, then for sound the
// profile's language. A subtitle's language is only a hint the server may not meet, so none is foreseen from it.
function willAsk({ takes, kept, languages }: PlayFacts, versions: readonly Version[], versionId: string | undefined) {
  const tracksOf = (kind: Track["kind"]) => tracksOfVersions(tracksByVersion(versions, kind), versionId);
  return {
    audio: takes.audio ? keptMatch(kept.audio, tracksOf("audio")) ?? savedSound(languages?.audio, tracksOf("audio")) : undefined,
    subtitles: takes.subtitles ? keptMatch(kept.subtitles, tracksOf("subtitle")) : undefined,
  };
}

// What a title page shows and keeps of a film's or a show's tracks. No titleId, as for a sample, reads and keeps
// nothing. Pending until the profile's choice is known, so a picker never changes under the viewer.
export function useKeptTitle(titleId: string | undefined, versions: readonly Version[], versionId: string | undefined) {
  const [facts, setFacts] = useState<PlayFacts | "unread">();

  useEffect(() => {
    if (titleId === undefined) return;
    const leaving = new AbortController();
    playFacts(titleId, leaving.signal).then(setFacts, () => {
      if (!leaving.signal.aborted) setFacts("unread");
    });
    return () => leaving.abort();
  }, [titleId]);

  // A pick made here is kept as the player's is. Off is no track of the list, so it keeps none.
  function keep(kind: TrackKind, listed: readonly NamedTrack[], id: string) {
    if (titleId === undefined) return;
    void keepPick(titleId, kind, listed.find((named) => named.track.id === id)?.track ?? null);
  }

  const known = facts === undefined || facts === "unread" ? undefined : willAsk(facts, versions, versionId);
  return { pending: titleId !== undefined && facts === undefined, audio: known?.audio, subtitles: known?.subtitles, keep };
}
