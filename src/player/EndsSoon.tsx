import { Icon } from "../components/Icons.tsx";
import { words } from "../words.ts";
import { serverAddress } from "./tooSlow.ts";

// A quiet note, over the film, that the conversion has fallen behind and the film may stop. It has no button and takes no
// focus, shows with the bar shown or hidden, and never touches the picture. Its region is always there, empty, so
// screen readers announce the words once, politely, as they arrive.
export function EndsSoon({ shown, kind }: { shown: boolean; kind: string }) {
  return (
    <div className="player-notice" role="status">
      {shown && (
        <div className="player-notice__panel">
          <Icon name="clock" />
          <p className="player-notice__title">{words["player.endsSoon.title"]()}</p>
          <p className="player-notice__body">{words["player.endsSoon.body"]({ kind, ...serverAddress(window.location.host) })}</p>
        </div>
      )}
    </div>
  );
}
