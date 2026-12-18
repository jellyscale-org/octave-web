import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type Ref, type RefObject } from "react";
import { breakpoints } from "../breakpoints.generated.ts";
import { words } from "../words.ts";
import { holdCuesAbove, stylesMoveCaptions } from "./cuesAbove.ts";
import { IconButton } from "./IconButton.tsx";

interface TabPlace {
  panel: HTMLElement | null;
  done: HTMLElement | null;
  initialFocus: string | undefined;
}

// A sheet keeps focus inside: Tab goes round between the choices and Close instead of leaving. Where Close is not
// drawn, beside the button, Tab closes the menu.
function tabTarget({ panel, done, initialFocus }: TabPlace): HTMLElement | null {
  const choice = (initialFocus ? panel?.querySelector<HTMLElement>(initialFocus) : null) ?? panel;
  if (document.activeElement === done) return choice;
  if (!done || done.getClientRects().length === 0) return null;
  return done;
}

// Under 320 px tall the menu would show one row and lose its headings, so it is a sheet the window's whole height,
// over the bands and the bar; it covers the picture on purpose, so no caption rises above it.
export const fullHeightQuery = "(height < 320px)";

// Under 600 px wide, or under 320 px tall, a menu is a bottom sheet over a scrim, and modal: the rest of the player
// waits until it closes.
const sheetQuery = `(max-width: ${breakpoints["ref.breakpoint.width.menu-sheet-max"]}), ${fullHeightQuery}`;

// Whether a menu shows as the bottom sheet.
export function useSheet(): boolean {
  return useMedia(sheetQuery);
}

function useMedia(media: string): boolean {
  const subscribe = useCallback((change: () => void) => {
    const query = window.matchMedia(media);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, [media]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(media).matches);
}

// Beside its button the menu's foot is level with the title row's; where it would cover the title or the episode,
// it rises above that row, and in a short window its list scrolls.
function useClearOfTitle(panel: RefObject<HTMLElement | null>, active: boolean): number | undefined {
  const [raise, setRaise] = useState<number>();
  useLayoutEffect(() => {
    const menu = panel.current;
    const bar = menu?.closest<HTMLElement>(".player-panel");
    const foot = menu?.closest<HTMLElement>(".player-panel__foot");
    if (!menu || !bar || !foot || !active) return setRaise(undefined);
    // Measured, not worked out: how far above the menu's anchor the title row starts. The row is looked up each
    // time, because a short screen moves it out of the bar into the top band, and the bar's size changes with it.
    const place = () => {
      const names = bar.querySelector<HTMLElement>(".player-panel__names");
      if (!names) return setRaise(undefined);
      const box = menu.getBoundingClientRect();
      const crowded = [...names.children].some((line) => {
        const words = line.getBoundingClientRect();
        return words.width > 0 && words.left < box.right && words.right > box.left;
      });
      setRaise(crowded ? foot.getBoundingClientRect().top - names.getBoundingClientRect().top : undefined);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(bar);
    observer.observe(foot);
    return () => observer.disconnect();
  }, [panel, active]);
  return raise;
}

// The line the captions stay above: the menu's top. Where the short menu took the caption's room to keep its
// headings and two rows (tracks.css), the captions still rise above it if they fit between it and the top band,
// in the band's fading scrim if need be; where lines at the top show, only if those and the foot lines all fit below
// the band; where they don't, they stay above the menu's foot and it covers them, so a line at the top is never
// pushed behind the band.
function captionLine(menu: HTMLElement, player: HTMLElement): number {
  const box = menu.getBoundingClientRect();
  const band = player.querySelector(".player-top--short");
  if (!band) return box.top;
  // Read in pixels where the browser registers it (short.css); unread, the captions stay above the menu as before.
  const style = getComputedStyle(player);
  const room = parseFloat(style.getPropertyValue("--caption-room"));
  if (!Number.isFinite(room)) return box.top;
  // The caption's room less the scrim's fade below the band, which the caption may sit in.
  const least = room - parseFloat(style.getPropertyValue("--sys-space-l"));
  // Where lines at the top show, the room those and the lines at the foot need above the menu is known (topCues.ts).
  const needed = parseFloat(style.getPropertyValue("--top-cues-room"));
  if (Number.isFinite(needed)) return box.top >= needed - 1 ? box.top : box.bottom;
  const fits = box.top - band.getBoundingClientRect().bottom >= least - 1;
  return fits ? box.top : box.bottom;
}

// While a menu is open the captions rise above it as they rise above the bar, so a subtitle choice can be seen
// at once: by the page's styles where they reach (player.css), else by moving the cues themselves (cuesAbove.ts).
function useCaptionsAbove(panel: RefObject<HTMLElement | null>, active: boolean, raise: number | undefined) {
  useLayoutEffect(() => {
    const menu = panel.current;
    const player = menu?.closest<HTMLElement>(".player");
    if (!menu || !player || !active) return;
    const video = player.querySelector("video");
    const gap = parseFloat(getComputedStyle(menu).getPropertyValue("--sys-space-s")) || 0;
    const line = () => captionLine(menu, player);
    if (video && !stylesMoveCaptions()) return holdCuesAbove(video, menu, gap, line);
    const place = () => player.style.setProperty("--menu-lift", `${player.clientHeight - line()}px`);
    place();
    const observer = new ResizeObserver(place);
    observer.observe(menu);
    observer.observe(player);
    player.addEventListener("topcuesroom", place);
    return () => {
      observer.disconnect();
      player.removeEventListener("topcuesroom", place);
      player.style.removeProperty("--menu-lift");
    };
  }, [panel, active, raise]);
}

// Scrolls the panel, and nothing around it, just enough to show the control in focus whole.
function showFocused(box: HTMLElement) {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || focused === box || !box.contains(focused)) return;
  const room = box.getBoundingClientRect();
  const place = focused.getBoundingClientRect();
  // Whole pixels, rounded away from the edge, so a fraction of the row is never left out.
  if (place.top < room.top) return box.scrollBy({ top: Math.floor(place.top - room.top) });
  if (place.bottom > room.bottom) box.scrollBy({ top: Math.ceil(place.bottom - room.bottom) });
}

// A menu's sheet head: a handle, the heading and a round Close. Beside its button the menu draws none of it, but its
// heading still names it.
function SheetHead({ id, label, done, onClose }: { id: string; label: string; done: Ref<HTMLButtonElement>; onClose: () => void }) {
  return (
    <div className="player-menu__head">
      <span className="player-menu__handle" aria-hidden="true" />
      <h2 className="player-menu__heading" id={id}>{label}</h2>
      <IconButton className="player-menu__close" icon="close" label={words["action.close"]()} onPress={onClose} ref={done} />
    </div>
  );
}

// A menu above its button, with no heading or Close, or a bottom sheet from the foot under 600 px wide or 320 px tall.
// It takes focus when it opens; Close, Escape, Tab past its end or a click anywhere outside closes it, and focus returns
// to the button. The click outside lands on a catcher over the picture, so it never also plays or pauses. Arrow keys
// inside it are its own.
export function Popover({ name, label, onClose, children, initialFocus }: {
  name: "tracks" | "info";
  label: string;
  onClose: () => void;
  children: ReactNode;
  initialFocus?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const sheet = useSheet();
  const fullHeight = useMedia(fullHeightQuery);
  const raise = useClearOfTitle(panel, !sheet);
  useCaptionsAbove(panel, !fullHeight, raise);

  // Crossing 600 px wide or 320 px tall reshapes the menu, and Close is the sheet's alone: focus that was lost with
  // it goes to the first row, so the keyboard never ends up outside the open menu.
  const shape = `${sheet} ${fullHeight}`;
  const layout = useRef(shape);
  useEffect(() => {
    if (layout.current === shape) return;
    layout.current = shape;
    const focused = document.activeElement;
    const kept = focused instanceof HTMLElement && panel.current?.contains(focused) && focused.getClientRects().length > 0;
    if (kept) return;
    const first = initialFocus ? panel.current?.querySelector<HTMLElement>(initialFocus) : null;
    (first ?? panel.current)?.focus();
  }, [shape, initialFocus]);

  // However the window reshapes the panel, the control in focus stays in view; and the panel says whether it scrolls,
  // where Subtitles' Off, kept at the top, is set apart from the tracks under it (tracks.css).
  useEffect(() => {
    const box = panel.current;
    if (!box) return;
    const observer = new ResizeObserver(() => {
      box.toggleAttribute("data-scrolls", box.scrollHeight - box.clientHeight > 1);
      showFocused(box);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const opener = document.activeElement;
    const target = initialFocus ? panel.current?.querySelector<HTMLElement>(initialFocus) : null;
    (target ?? panel.current)?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [initialFocus]);

  return (
    <>
      <div className="player-scrim player-scrim--menu" aria-hidden="true" onClick={onClose} />
      <div
        ref={panel}
        className={`player-menu player-menu--${name}`}
        role="dialog"
        aria-labelledby={heading}
        aria-modal={sheet ? true : undefined}
        data-raised={raise === undefined ? undefined : ""}
        style={raise === undefined ? undefined : { "--names-block-size": `${raise}px` } as CSSProperties}
        // A panel with no row to focus is a stop of its own, so the keyboard can scroll facts that take no focus.
        tabIndex={initialFocus ? -1 : 0}
        data-own-arrows=""
        onKeyDown={(event) => {
          if (event.key !== "Escape" && event.key !== "Tab") return;
          event.preventDefault();
          event.stopPropagation();
          const place = { panel: panel.current, done: done.current, initialFocus };
          const next = event.key === "Tab" ? tabTarget(place) : null;
          if (next) next.focus();
          else onClose();
        }}
      >
        <SheetHead id={heading} label={label} done={done} onClose={onClose} />
        {children}
      </div>
    </>
  );
}
