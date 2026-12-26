import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { askPlayability, noneRuledOut, type CannotPlayHere } from "../data/playability.ts";
import { deviceStatement } from "../player/deviceStatement.ts";
import { failedHere } from "../player/failedHere.ts";
import { followPrimaryPress, primaryButton } from "./playPress.ts";
import { subtitlesOff } from "./subtitleChoices.ts";

type SetPick = Dispatch<SetStateAction<string | undefined>>;

// A track pick belongs to the version that listed it: where Play moves to another, as a late answer makes it, the picks
// go. Off is no track of a version, so it stays.
export function useDroppedPicks(versionId: string | undefined, setAudio: SetPick, setSubtitles: SetPick) {
  const [shown, setShown] = useState(versionId);
  if (shown === versionId) return;
  setShown(versionId);
  setAudio(undefined);
  setSubtitles((now) => (now === subtitlesOff ? now : undefined));
}

interface Answered {
  titleId: string;
  cannot: CannotPlayHere;
}

// Which of the title's versions can't play here, asked once a visit. The page never waits for it.
export function usePlayability(titleId: string | undefined): CannotPlayHere {
  const [answer, setAnswer] = useState<Answered>();
  // What had focus as the answer was drawn, to see whether the answer took it away.
  const focused = useRef<Element | null>(null);
  const press = useRef<ReturnType<typeof followPrimaryPress>>(undefined);

  // From the page's first draw: a show's Play is there before its episode's versions are known, and can be pressed.
  useLayoutEffect(() => {
    const following = followPrimaryPress();
    press.current = following;
    return () => following.stop();
  }, []);

  useEffect(() => {
    if (titleId === undefined) return;
    const leaving = new AbortController();
    async function ask(id: string) {
      // The device as Play states it, so the page never promises what Play would refuse.
      const cannot = await askPlayability(id, await deviceStatement(failedHere), leaving.signal);
      if (leaving.signal.aborted || cannot.size === 0) return;
      press.current?.afterPress(() => {
        if (leaving.signal.aborted) return;
        focused.current = document.activeElement;
        setAnswer({ titleId: id, cannot });
      });
    }
    ask(titleId).catch(() => {});
    return () => leaving.abort();
  }, [titleId]);

  // Where the answer took away what had focus, as Play giving way to the pill does, the primary button takes it.
  useLayoutEffect(() => {
    const had = focused.current;
    focused.current = null;
    if (!had || had.isConnected || document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>(primaryButton)?.focus({ preventScroll: true });
  }, [answer]);

  return answer !== undefined && answer.titleId === titleId ? answer.cannot : noneRuledOut;
}
