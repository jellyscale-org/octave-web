import type { KeptPicks } from "../data/keptPicks.ts";
import type { PlayPicks } from "../data/playbacks.ts";
import { keptMatch } from "./keptMatch.ts";
import { tracksOfVersions } from "./languageHints.ts";
import type { KeptIds, PlaybackServer, PlaybackTarget } from "./playbackSessionTypes.ts";

// What the profile keeps for this film or show, as one visit to the player uses and changes it.
export function keptChoices(target: PlaybackTarget, server: PlaybackServer, signal: AbortSignal, changed: () => void) {
  const titleId = target.picksTitleId ?? target.titleId;
  let asked: Promise<KeptPicks> | undefined;
  let ids: KeptIds = {};

  function ask(): Promise<KeptPicks> {
    asked ??= server.keptPicks(titleId, signal).catch(() => {
      asked = undefined;
      return {};
    });
    return asked;
  }

  // The subtitle tracks of each version that might play: only those of the version holding the sound, where one does.
  function subtitleTracks(versionId: string | undefined, sound: string | undefined) {
    const holding = target.audioOf?.find((version) => version.tracks.some((track) => track.id === sound));
    return tracksOfVersions(target.subtitlesOf, versionId ?? holding?.versionId);
  }

  return {
    ids: () => ids,
    // The tracks of this film the profile keeps, of each kind Play takes an exact track of. The subtitle is looked for
    // once the sound Play sends is settled, in the version holding it.
    async find(takes: PlayPicks, versionId: string | undefined) {
      const kept: KeptPicks = takes.audio || takes.subtitles ? await ask() : {};
      const audio = takes.audio ? keptMatch(kept.audio, tracksOfVersions(target.audioOf, versionId)) : undefined;
      return {
        audio,
        subtitlesFor(sound: string | undefined): string | undefined {
          const subtitles = takes.subtitles ? keptMatch(kept.subtitles, subtitleTracks(versionId, sound)) : undefined;
          ids = { audio, subtitles };
          return subtitles;
        },
      };
    },
    // Keeps the viewer's choice, or with null keeps no subtitle. A track the title doesn't list can't be kept.
    async keep(kind: keyof KeptIds, trackId: string | null): Promise<void> {
      const versions = kind === "audio" ? target.audioOf : target.subtitlesOf;
      const track = trackId === null ? null : versions?.flatMap((version) => version.tracks).find((listed) => listed.id === trackId);
      if (track === undefined) return;
      if (!(await server.keepPick(titleId, kind === "audio" ? "audio" : "subtitle", track))) return;
      // The next Play reads it afresh.
      asked = undefined;
      ids = { ...ids, [kind]: track?.derived === true ? undefined : track?.id };
      changed();
    },
  };
}
