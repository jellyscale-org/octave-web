import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Icon } from "../components/Icons.tsx";
import { words } from "../words.ts";
import type { RefusedSound } from "./audioChoices.ts";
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

// The one place for a quiet note over the film: that it may stop soon, or that a chosen sound couldn't play. It takes no
// focus by itself and never touches the picture. Its region is always there, empty, so screen readers announce the
// words once, politely, as they arrive; Close sits outside it, so it is never read as part of them.
export function Notice({ notice, kind, refusedSound, onFocusHeld, onFocusLost }: {
  notice: NoticeHandle;
  kind: string;
  refusedSound: RefusedSound | undefined;
  onFocusHeld: (held: boolean) => void;
  onFocusLost: () => void;
}) {
  const { showing, besideBar, close } = notice;
  const previous = refusedSound?.previous;
  return (
    <div
      className="player-notice"
      onFocus={(event) => onFocusHeld(event.target.matches(":focus-visible"))}
      onBlur={() => onFocusHeld(false)}
    >
      <div className="player-notice__box">
        <div role="status" aria-live={besideBar ? "off" : "polite"}>
          {showing === "endsSoon" && (
            <Panel
              name="ends-soon"
              icon={<Icon name="clock" />}
              title={words["player.endsSoon.title"]()}
              body={words["player.endsSoon.body"]({ kind, ...serverAddress(window.location.host) })}
            />
          )}
          {showing === "refusedSound" && refusedSound && (
            <Panel
              name="refused-sound"
              icon={<span className="player-icon__glyph player-icon__glyph--info" aria-hidden="true" />}
              title={words["player.refusedSound.picked"]({ picked: refusedSound.picked })}
              body={previous === undefined ? undefined : words["player.refusedSound.playing"]({ previous })}
            />
          )}
        </div>
        {showing === "endsSoon" && <Close onPress={close} onFocusLost={onFocusLost} />}
      </div>
    </div>
  );
}
