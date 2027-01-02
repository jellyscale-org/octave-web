import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Icon } from "../components/Icons.tsx";
import { words } from "../words.ts";
import { IconButton } from "./IconButton.tsx";
import { serverAddress } from "./tooSlow.ts";
import type { NoticeHandle } from "./useNotice.ts";

// `clamped` holds each line to two, for a track name the file made long. A screen reader still gets it whole.
function Panel({ name, icon, title, body, clamped }: { name: string; icon: ReactNode; title: string; body?: string; clamped?: boolean }) {
  return (
    <div className={`player-notice__panel player-notice__panel--${name}${clamped ? " player-notice__panel--clamped" : ""}`}>
      {icon}
      <p className="player-notice__title">{title}</p>
      {body !== undefined && <p className="player-notice__body">{body}</p>}
    </div>
  );
}

// However the notice goes, a keyboard on its Close is handed on rather than lost.
function Close({ onPress, onFocusLost }: { onPress: () => void; onFocusLost: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const handOn = useRef(onFocusLost);
  handOn.current = onFocusLost;
  useLayoutEffect(() => {
    const drawn = button.current;
    return () => {
      if (drawn !== null && document.activeElement === drawn) handOn.current();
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
export function Notice({ notice, kind, onFocusLost }: {
  notice: NoticeHandle;
  kind: string;
  onFocusLost: () => void;
}) {
  const { showing, besideBar, sound, lost, slowTrack, close } = notice;
  const warning = showing === "endsSoon" && (
    <Panel
      name="ends-soon"
      icon={<Icon name="clock" />}
      title={words["player.endsSoon.title"]()}
      body={words["player.endsSoon.body"]({ kind, ...serverAddress(window.location.host) })}
    />
  );
  return (
    <div className="player-notice">
      <div className={showing ? "player-notice__box player-notice__box--shown" : "player-notice__box"}>
        <div role="status" aria-live="polite">
          {!besideBar && warning}
          {showing === "refusedSound" && sound && (
            <Panel
              name="note"
              clamped
              icon={info}
              title={words["player.refusedSound.picked"]({ picked: sound.picked })}
              body={sound.previous === undefined ? undefined : words["player.refusedSound.playing"]({ previous: sound.previous })}
            />
          )}
          {showing === "lostSubtitles" && lost && (
            <Panel
              name="note"
              icon={info}
              title={words["player.lostSubtitles.title"]({ track: lost.track })}
              body={lost.instead === undefined ? words["player.lostSubtitles.body"]() : words["player.lostSubtitles.showing"]({ track: lost.instead })}
            />
          )}
          {showing === "slowSubtitles" && slowTrack !== undefined && (
            <Panel name="note" icon={info} title={words["player.slowSubtitles.title"]({ track: slowTrack })} body={words["player.slowSubtitles.body"]()} />
          )}
          {showing === "smallWindow" && (
            <Panel name="note" icon={info} title={words["player.smallWindow.title"]()} body={words["player.smallWindow.body"]()} />
          )}
        </div>
        {besideBar && warning}
        {warning && <Close onPress={close} onFocusLost={onFocusLost} />}
      </div>
    </div>
  );
}
