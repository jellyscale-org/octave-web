import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { cleanedFact } from "../data/titleFacts.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";

export interface MatchTitle {
  id: string;
  kind: "film" | "show";
  name: string;
  // How much of a show the server holds.
  seasons?: number;
  episodes?: number;
}

type MatchWindow = typeof import("../match/MatchWindow.tsx").MatchWindow;

// What a title is shown as once its match changed.
interface ShownAs {
  title?: string;
  year?: number;
}

function nowShown({ title, year }: ShownAs): string {
  const name = cleanedFact(title);
  if (name === undefined) return "";
  return year === undefined ? words["match.nowShown"]({ title: name }) : words["match.nowShownYear"]({ title: name, year: String(year) });
}

// The window that corrects a title's match. Its code is loaded only as it opens, so no one else pays for it.
// `drawn` is the window; `said` is what a screen reader hears once the title has changed.
export function useMatchWindow(title: MatchTitle, opener: RefObject<HTMLElement | null>): { open: () => void; drawn: ReactNode; said: string } {
  const viewer = useViewer();
  const [Shown, setShown] = useState<MatchWindow>();
  const [said, setSaid] = useState("");
  const wasOpen = useRef(false);

  // Focus goes back to More, or where More has gone to Play, once the window no longer covers the page.
  useLayoutEffect(() => {
    const closed = wasOpen.current && !Shown;
    wasOpen.current = Shown !== undefined;
    if (!closed) return;
    const back = opener.current ?? document.querySelector<HTMLElement>('[data-focus-key="title/primary"]') ?? document.querySelector("h1");
    back?.focus({ preventScroll: true });
  }, [Shown, opener]);

  async function open() {
    setSaid("");
    try {
      const { MatchWindow } = await import("../match/MatchWindow.tsx");
      setShown(() => MatchWindow);
    } catch {
      viewer.notify(words["match.toastNotOpened"]({ window: words["match.choose"]({ kind: title.kind }) }));
    }
  }

  return {
    open: () => void open(),
    // Outside the page's own element, whose title colors its words and whose first load hides placeholders.
    drawn: Shown ? createPortal(<Shown title={title} onClose={() => setShown(undefined)} onChanged={(shownAs) => setSaid(nowShown(shownAs))} />, document.body) : null,
    said,
  };
}
