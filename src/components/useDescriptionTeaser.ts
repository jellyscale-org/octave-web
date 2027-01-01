import { useCallback, useState, type RefCallback } from "react";

export interface DescriptionTeaser {
  // The stage doesn't show the whole description: its two lines cut it, or a short window leaves it out.
  cut: boolean;
  line: RefCallback<HTMLParagraphElement>;
}

// Judges the stage's copy of a description before it is painted, and again when its size or its font changes.
export function useDescriptionTeaser(description: string | undefined): DescriptionTeaser {
  const [cut, setCut] = useState(false);
  // Another description is another line to judge, though it may take the same room.
  const line = useCallback((box: HTMLParagraphElement | null) => {
    if (!box || !description) return undefined;
    const judge = () => setCut(box.clientHeight === 0 || box.scrollHeight > box.clientHeight + 1);
    judge();
    const observer = new ResizeObserver(judge);
    observer.observe(box);
    void document.fonts.ready.then(() => box.isConnected && judge());
    return () => observer.disconnect();
  }, [description]);
  return { cut, line };
}
