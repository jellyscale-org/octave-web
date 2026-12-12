import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type Ref } from "react";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";

// Loading, empty and error states, shared by every screen. Each takes its words from the screen that shows it; the
// placeholders' wait is usePatience.

// A still block in the placeholder tone, in the shape of what it stands for. It never shimmers and holds no words.
export function Placeholder({ className }: { className: string }) {
  return <span className={`placeholder ${className}`} />;
}

interface EmptyStateProps extends ComponentProps<"div"> {
  heading: string;
  line?: string;
  // A button, only where the viewer can change what is shown.
  children?: ReactNode;
}

// What's missing in plain words, then how things get there. Its heading sits under the page's own.
export function EmptyState({ heading, line, children, className, ...rest }: EmptyStateProps) {
  return (
    <div className={className ? `empty-state ${className}` : "empty-state"} {...rest}>
      <h2 className="empty-state__heading">{heading}</h2>
      {line && <p className="empty-state__line">{line}</p>}
      {children}
    </div>
  );
}

interface ErrorLineProps extends ComponentProps<"div"> {
  line: string;
  // The way forward, where the viewer has one to press; otherwise the line itself says it.
  children?: ReactNode;
  // The line, which can take focus when there is nothing to press.
  messageRef?: Ref<HTMLParagraphElement>;
  // A new value draws the line afresh, so the same words are announced again.
  saying?: number;
}

// A part that failed, in its own place: the alert icon, one line and its action. The rest of the page works. Only the
// line is the alert, so its action is announced once, as it is reached.
export function ErrorLine({ line, children, className, messageRef, saying, ...rest }: ErrorLineProps) {
  return (
    <div className={className ? `error-line ${className}` : "error-line"} {...rest}>
      <p className="error-line__words" role="alert" tabIndex={-1} ref={messageRef}>
        <Icon name="alert" />
        <span key={saying}>{line}</span>
      </p>
      {children}
    </div>
  );
}

// The player's wait: a faint track and a turning quarter arc in the text tone, never rose, with no words on screen.
// The wait is heard from a status that is always there, so it is announced as it starts.
export function BufferingRing({ shown }: { shown: boolean }) {
  return (
    <>
      <span className="visually-hidden" role="status">{shown ? words["state.buffering"]() : ""}</span>
      {shown && (
        <div className="buffering" aria-hidden="true">
          <svg className="buffering__ring" viewBox="0 0 96 96">
            <circle className="buffering__track" cx="48" cy="48" r="44" />
            <path className="buffering__arc" d="M48,4 A44,44 0 0 1 92,48" />
          </svg>
        </div>
      )}
    </>
  );
}

function overlaps(one: DOMRect, other: DOMRect): boolean {
  return one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom;
}

// Below everything the page holds, and clear of its controls fixed at the window's foot.
function clearOfWords(page: HTMLElement, mark: HTMLElement): boolean {
  const box = mark.getBoundingClientRect();
  if (page.getBoundingClientRect().bottom > box.top) return false;
  const fixed = [...page.querySelectorAll<HTMLElement>("*")].filter((part) => part !== mark && getComputedStyle(part).position === "fixed");
  return fixed.every((part) => !overlaps(part.getBoundingClientRect(), box));
}

// A screen with no title sits on the neutral ground, with the wordmark very large and faint as its only decoration.
// It stays at the window's foot, and steps aside wherever the words above would reach it.
export function FaintWordmark() {
  const mark = useRef<HTMLSpanElement>(null);
  const [clear, setClear] = useState(true);

  useLayoutEffect(() => {
    const element = mark.current;
    const page = element?.parentElement;
    if (!element || !page) return;
    const check = () => setClear(clearOfWords(page, element));
    check();
    const observer = new ResizeObserver(check);
    observer.observe(page);
    window.addEventListener("resize", check);
    window.addEventListener("scroll", check, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", check);
      window.removeEventListener("scroll", check);
    };
  }, []);

  return <span className="faint-wordmark" aria-hidden="true" data-clear={clear ? "" : undefined} ref={mark} />;
}
