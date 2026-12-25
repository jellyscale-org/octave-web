import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Icon } from "../components/Icons.tsx";
import { words } from "../words.ts";
import { IconButton } from "./IconButton.tsx";
import { serverAddress } from "./tooSlow.ts";
import type { NoticeHandle } from "./useNotice.ts";

function Panel({ name, icon, title, body }: { name: string; icon: ReactNode; title: string; body?: string }) {
  return (
    <div className={`player-notice__panel player-notice__panel--${name}`}>
      {icon}
      <p className="player-notice__title">{title}</p>
      {body !== undefined && <p className="player-notice__body">{body}</p>}
    </div>
  );
}

// However the notice goes, a keyboard on its Close is handed on rather than lost, and a pointer on it, which a browser
// may never say has left, lets the bar go.
function Close({ onPress, onHeld, onFocusLost }: { onPress: () => void; onHeld: (held: boolean) => void; onFocusLost: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const letGo = useRef({ onHeld, onFocusLost });
  letGo.current = { onHeld, onFocusLost };
  useLayoutEffect(() => {
    const drawn = button.current;
    return () => {
      if (drawn?.matches(":hover")) letGo.current.onHeld(false);
      if (drawn !== null && document.activeElement === drawn) letGo.current.onFocusLost();
    };
  }, []);
  return <IconButton className="player-notice__close" icon="close" label={words["action.closeNotice"]()} onPress={onPress} ref={button} />;
}

const info = <span className="player-icon__glyph player-icon__glyph--info" aria-hidden="true" />;

// The one place for a quiet note over the film: that it may stop soon, that a chosen sound couldn't play, or that
// subtitles can't show or are still on their way. It takes no focus by itself and never touches the picture. Its region is always there and
// polite, so screen readers announce the words once, as they arrive. The warning's copy beside the bar sits outside it,
// to be read and not announced again, as does Close, so it is never read as part of the words. Close holds the bar as
// the bar's own controls do.
export function Notice({ notice, kind, onHeld, onFocusLost }: {
  notice: NoticeHandle;
  kind: string;
  onHeld: (held: boolean) => void;
  onFocusLost: () => void;
}) {
  const { showing, besideBar, sound, lostTrack, slowTrack, close } = notice;
  const warning = showing === "endsSoon" && (
    <Panel
      name="ends-soon"
      icon={<Icon name="clock" />}
      title={words["player.endsSoon.title"]()}
      body={words["player.endsSoon.body"]({ kind, ...serverAddress(window.location.host) })}
    />
  );
  return (
    <div
      className="player-notice"
      onPointerEnter={() => onHeld(true)}
      onPointerLeave={() => onHeld(false)}
      onFocus={(event) => onHeld(event.target.matches(":focus-visible"))}
      onBlur={() => onHeld(false)}
    >
      <div className={showing ? "player-notice__box player-notice__box--shown" : "player-notice__box"}>
        <div role="status" aria-live="polite">
          {!besideBar && warning}
          {showing === "refusedSound" && sound && (
            <Panel
              name="note"
              icon={info}
              title={words["player.refusedSound.picked"]({ picked: sound.picked })}
              body={sound.previous === undefined ? undefined : words["player.refusedSound.playing"]({ previous: sound.previous })}
            />
          )}
          {showing === "lostSubtitles" && lostTrack !== undefined && (
            <Panel name="note" icon={info} title={words["player.lostSubtitles.title"]({ track: lostTrack })} body={words["player.lostSubtitles.body"]()} />
          )}
          {showing === "slowSubtitles" && slowTrack !== undefined && (
            <Panel name="note" icon={info} title={words["player.slowSubtitles.title"]({ track: slowTrack })} body={words["player.slowSubtitles.body"]()} />
          )}
          {showing === "smallWindow" && (
            <Panel name="note" icon={info} title={words["player.smallWindow.title"]()} body={words["player.smallWindow.body"]()} />
          )}
        </div>
        {besideBar && warning}
        {warning && <Close onPress={close} onHeld={onHeld} onFocusLost={onFocusLost} />}
      </div>
    </div>
  );
}
