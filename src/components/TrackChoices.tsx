import { useEffect, useState, type ReactNode } from "react";
import type { NamedTrack } from "../data/titleDetails.ts";
import { words } from "../words.ts";
import type { Choice } from "./ChoiceMenu.tsx";
import { ErrorLine } from "./States.tsx";

export const subtitlesOff = "off";

// The track that will play: the one chosen, else the file's default, else the first.
export function chosenTrack(tracks: readonly NamedTrack[], chosen: string | undefined): NamedTrack | undefined {
  return tracks.find((named) => named.track.id === chosen) ?? tracks.find((named) => named.track.default) ?? tracks[0];
}

// Subtitles are off unless chosen, or the file turns one on.
export function chosenSubtitle(tracks: readonly NamedTrack[], chosen: string | undefined): string {
  if (chosen === subtitlesOff) return subtitlesOff;
  return (tracks.find((named) => named.track.id === chosen) ?? tracks.find((named) => named.track.default))?.track.id ?? subtitlesOff;
}

// Whether the display shows HDR: only then is a version named by it.
export function useDisplayShowsHdr(): boolean {
  const query = "(dynamic-range: high)";
  const [shows, setShows] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setShows(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return shows;
}

export interface ChoiceRowProps {
  label: string;
  value: string;
  choices: readonly Choice[];
  onPick: (id: string) => void;
}

interface TrackRowsProps {
  audio: readonly NamedTrack[];
  subtitles: readonly NamedTrack[];
  chosenAudio: string | undefined;
  chosenSubtitles: string | undefined;
  onAudio: (id: string) => void;
  onSubtitles: (id: string) => void;
  // How each choice is drawn.
  Row: (props: ChoiceRowProps) => ReactNode;
}

// Audio and Subtitles, as the version that will play has them.
export function TrackRows({ audio, subtitles, chosenAudio, chosenSubtitles, onAudio, onSubtitles, Row }: TrackRowsProps) {
  const playingAudio = chosenTrack(audio, chosenAudio);
  const subtitle = chosenSubtitle(subtitles, chosenSubtitles);
  const off = words["tracks.off"]();
  const subtitleName = subtitles.find((named) => named.track.id === subtitle)?.name ?? off;
  return (
    <>
      {playingAudio && (
        <Row
          label={words["heading.audio"]()}
          value={playingAudio.name}
          choices={audio.map((named) => ({ id: named.track.id, label: named.name, selected: named === playingAudio }))}
          onPick={onAudio}
        />
      )}
      {audio.length > 0 && (
        <Row
          label={words["heading.subtitles"]()}
          value={subtitles.length === 0 ? words["details.noSubtitlesInFile"]() : subtitleName}
          choices={subtitles.length === 0 ? [] : [
            { id: subtitlesOff, label: off, selected: subtitle === subtitlesOff },
            ...subtitles.map((named) => ({ id: named.track.id, label: named.name, selected: named.track.id === subtitle })),
          ]}
          onPick={onSubtitles}
        />
      )}
    </>
  );
}

// The room Audio and Subtitles take while the episode's own answer is on its way, so nothing below moves when it
// comes. They hold the room only and are never seen, while Play beside them can already be used.
export function TrackChoicesWaiting() {
  return (
    <div className="card-choices card-choices--waiting" aria-hidden="true">
      <span className="card-choice card-choice--fixed">{words["heading.audio"]()}</span>
      <span className="card-choice card-choice--fixed">{words["heading.subtitles"]()}</span>
    </div>
  );
}

// Where Audio and Subtitles would be when the episode's own answer didn't come: the line and Try again, which waits
// while it asks. The page around it works, so it takes no focus; it is said again each time asking again fails.
export function TracksProblem({ retrying, onRetry }: { retrying: boolean; onRetry: () => void }) {
  const [tries, setTries] = useState({ retrying, failures: 0 });
  if (tries.retrying !== retrying) setTries({ retrying, failures: retrying ? tries.failures : tries.failures + 1 });
  return (
    <ErrorLine className="card-choices__problem" line={words["error.loadTracks"]()} saying={tries.failures}>
      <span className="visually-hidden" role="status">{retrying ? words["state.loading"]() : ""}</span>
      <button className="button button--secondary" type="button" aria-disabled={retrying || undefined} onClick={retrying ? undefined : onRetry}>
        {words["action.tryAgain"]()}
      </button>
    </ErrorLine>
  );
}
