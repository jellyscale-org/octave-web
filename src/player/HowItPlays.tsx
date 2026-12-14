import type { How } from "../contract/models.ts";
import { words } from "../words.ts";
import { convertedSound } from "./audioChoices.ts";
import type { EngineFacts, Tracks } from "./engine.ts";
import { Popover } from "./Popover.tsx";
import type { VideoState } from "./useVideoState.ts";

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });
const megabits = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const parts = new Intl.ListFormat("en", { type: "conjunction" });

// A part the server names any way but as-it-is is shown as converted, as the contract asks of a value it doesn't know.
const sentAsItIs = (sent: string) => sent === "as-it-is";

function picture(state: VideoState, asItIs: boolean): string | undefined {
  if (!state.width || !state.height) return undefined;
  const resolution = `${state.width} × ${state.height}`;
  return asItIs ? words["info.asItIs"]({ resolution }) : resolution;
}

function chosenLabel(options: Tracks["audio"], id: string | undefined): string | undefined {
  return options.find((option) => option.id === id)?.label;
}

// What the server converted, in words; Unknown where it says the film is converted but names no part.
function convertedParts(how: How | undefined): string {
  if (!how) return words["info.unknown"]();
  const converted = [
    { sent: how.container.sent, word: words["info.convertedKindOfFile"]() },
    { sent: how.picture.sent, word: words["info.convertedPicture"]() },
    { sent: how.sound.sent, word: words["info.convertedSound"]() },
  ].filter((part) => !sentAsItIs(part.sent));
  if (converted.length === 0) return words["info.unknown"]();
  return parts.format(converted.map((part) => part.word));
}

// Any fact neither the player nor the server reported says Unknown. HDR is left out: no display report is read yet.
// The title shows whole here, where the band stops it at one line.
export function HowItPlays({ title, episode, state, facts, tracks, asItIs, how, convertedAtmos, onClose }: {
  title: string;
  episode: string | undefined;
  state: VideoState;
  facts: EngineFacts;
  tracks: Tracks;
  asItIs: boolean;
  how: How | undefined;
  convertedAtmos?: boolean;
  onClose: () => void;
}) {
  const unknown = words["info.unknown"]();
  const subtitles = tracks.subtitleId === undefined ? words["tracks.off"]() : chosenLabel(tracks.subtitles, tracks.subtitleId);
  const pictureAsItIs = how ? sentAsItIs(how.picture.sent) : asItIs;
  const rows: [string, string | undefined][] = [
    [words["info.picture"](), picture(state, pictureAsItIs)],
    [words["heading.audio"](), chosenLabel(tracks.audio, tracks.audioId) ?? convertedSound(how, convertedAtmos === true)],
    [words["heading.subtitles"](), subtitles],
    [words["info.frameRate"](), facts.frameRate ? words["info.frameRateValue"]({ rate: number.format(facts.frameRate) }) : undefined],
    [words["info.connection"](), facts.bitsPerSecond ? words["info.connectionValue"]({ rate: megabits.format(facts.bitsPerSecond / 1e6) }) : undefined],
  ];
  return (
    <Popover name="info" label={words["heading.howItPlays"]()} onClose={onClose}>
      <p className="player-sheet__title">{title}</p>
      {episode && <p className="player-sheet__note">{episode}</p>}
      <p className="player-sheet__how">{asItIs ? words["player.playingAsItIs"]() : words["player.convertedFor"]({ what: convertedParts(how) })}</p>
      <dl className="player-facts">
        {rows.map(([name, value]) => (
          <div key={name} className="player-facts__row">
            <dt>{name}</dt>
            <dd>{value ?? unknown}</dd>
          </div>
        ))}
      </dl>
    </Popover>
  );
}
