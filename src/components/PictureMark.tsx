import { useLayoutEffect, useRef, useState } from "react";

// A line's last part. One that comes after the line was drawn fades in, and stays out where it would start a new line,
// which would move what is below, until the line is next drawn.
export function PictureMark({ mark, dot }: { mark: string | undefined; dot: boolean }) {
  const [late] = useState(mark === undefined);
  const span = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const element = span.current;
    const line = element?.parentElement;
    if (!late || !element || !line) return;
    element.hidden = false;
    const tall = line.offsetHeight;
    element.hidden = true;
    element.hidden = tall > line.offsetHeight;
  }, [late, mark]);

  if (!mark) return null;
  // The break, where one is needed, falls before the mark, never inside it.
  return (
    <span ref={span} className={late ? "picture-mark picture-mark--late" : "picture-mark"}>
      {dot && " · "}
      <span className="picture-mark__words">{mark}</span>
    </span>
  );
}
