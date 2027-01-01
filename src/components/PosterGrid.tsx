import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type Ref } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router";
import type { BrowseKind } from "../data/browse.ts";
import { letterOf, minutesToGo } from "../data/browse.ts";
import type { DisplayTitle } from "../data/display.ts";
import { durationWord, timeLeft } from "../data/display.ts";
import { noteCard } from "../data/serverLists.ts";
import { useViewer, type ViewerValue } from "../data/viewer.tsx";
import { words } from "../words.ts";
import { CardLabelLine, CardMeta } from "./CardMeta.tsx";
import { PlaceLine } from "./PlaceLine.tsx";
import { EmptyState } from "./States.tsx";
import { Picture, pictureName } from "./Picture.tsx";
import { TitleMenu } from "./TitleMenu.tsx";
import { savedCardIndex, savedFocusKey } from "./focus.ts";
import { endsAt } from "./useClock.ts";
import { rowShapes, useRowWindow, type RowShape } from "./rowWindow.ts";
import { dwellMilliseconds } from "./stage/strength.ts";
import { TitleColor } from "./useTitleColor.ts";
import { markableFilms, usePictureMarks } from "../data/pictureMarks.ts";

const markBlock = 50;

export interface PosterGridHandle {
  // Whether that letter's first title is in the list yet.
  jump: (letter: string, focusCard: boolean) => boolean;
  // Moves the grid to a letter while a finger is on the letter strip; nothing puts back the tab stop it had before.
  preview: (letter: string | undefined) => void;
}

type PosterKind = BrowseKind | "search";

const gridWords = {
  films: "heading.films",
  shows: "heading.shows",
  search: "nav.search",
} as const;

interface PosterGridProps {
  ref: Ref<PosterGridHandle>;
  titles: readonly DisplayTitle[];
  kind: PosterKind;
  emptyMessage: string;
  emptyBody?: string;
  onActiveLetter?: (letter: string) => void;
  // The time now while Finish by is set: each caption then says when its title ends.
  endsFrom?: number;
  // Told the last title mounted, so a list loaded in pages can load ahead.
  onRange?: (last: number) => void;
  // Each card's title menu, place line and time left: off, a card only opens its title's page.
  watchControls?: boolean;
  // The page takes the color of the title focus rests on, or with none the first.
  takesColor?: boolean;
  // The order the list is in: a new one starts the color again from the first title, even the same one.
  order?: string;
}

function isStarted(title: DisplayTitle, viewer: ViewerValue): boolean {
  return viewer.hasPlace(Boolean(title.place));
}

// A card draws its place line for a started title that has its title menu.
function showsPlace(title: DisplayTitle, viewer: ViewerValue): boolean {
  return !title.listOnly && Boolean(title.place) && isStarted(title, viewer);
}

function rowClass({ twoLines, place }: RowShape): string {
  let name = "browse__row";
  if (twoLines) name += " browse__row--two-lines";
  if (place) name += " browse__row--place";
  return name;
}

// While Finish by is set, the meta line may take two lines; Films keeps a third for a film's label.
function gridClass(kind: PosterKind, endsFrom: number | undefined): string {
  if (endsFrom === undefined) return "browse__grid";
  if (kind === "shows") return "browse__grid browse__grid--ends";
  return "browse__grid browse__grid--ends browse__grid--labels";
}

export function PosterGrid(props: PosterGridProps) {
  const { ref, titles, kind, emptyMessage, emptyBody, onActiveLetter, endsFrom, onRange, watchControls = true, takesColor = false, order } = props;
  const grid = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const viewer = useViewer();
  // The server's list grows in place, so its length says when the cards are new as well as the list itself.
  const cards = useMemo(
    () => titles.map((title) => ({ name: title.name, place: watchControls && showsPlace(title, viewer) })),
    [titles, titles.length, viewer, watchControls],
  );
  const ground = useGround(titles, order);
  // The tab stop before a letter strip preview, put back if the finger leaves without choosing.
  const previewFrom = useRef<number | undefined>(undefined);
  // The card the viewer was on, when this page opens: by its key if its title is in, and by its place in the list if the
  // titles are still coming, so the rows walk on to it as they arrive.
  const [chosen, setActive] = useState(() => {
    const key = savedFocusKey();
    const found = titles.findIndex((title) => `${kind}/${title.id}` === key);
    if (found !== -1) return found;
    return savedCardIndex() ?? 0;
  });
  const active = Math.max(0, Math.min(chosen, titles.length - 1));
  const restoreFocus = useRef(false);
  // Whether the grid held focus before this render's DOM changes: read then, since a change can unmount the card.
  const gridHadFocus = useRef(false);
  gridHadFocus.current = Boolean(grid.current?.contains(document.activeElement));

  // Capture focus before the windowing listener changes the rows for a new width. One resize can change the columns
  // more than once, as the layout around the grid follows, so focus is kept until the viewer next acts.
  useLayoutEffect(() => {
    const rememberFocus = () => {
      restoreFocus.current = Boolean(grid.current?.contains(document.activeElement));
    };
    const forget = () => {
      restoreFocus.current = false;
    };
    window.addEventListener("resize", rememberFocus);
    document.addEventListener("keydown", forget, { capture: true });
    document.addEventListener("pointerdown", forget, { capture: true });
    return () => {
      window.removeEventListener("resize", rememberFocus);
      document.removeEventListener("keydown", forget, { capture: true });
      document.removeEventListener("pointerdown", forget, { capture: true });
    };
  }, []);

  const { columns, segments, rowCount, lastMounted, layoutVersion } = useRowWindow(grid, ruler, cards, active);
  const lastIndex = Math.min(titles.length - 1, (lastMounted + 1) * columns - 1);
  useEffect(() => {
    onRange?.(lastIndex);
  }, [onRange, lastIndex]);

  // Marks are asked for a block of titles at a time, and only for blocks with a row drawn. With Finish by set the
  // captions have no year line to end.
  const drawn = segments.flatMap((segment) => (segment.kind === "gap" ? [] : [segment.row * columns, segment.row * columns + columns - 1]));
  const blocks = [...new Set(drawn.map((index) => Math.floor(index / markBlock)))];
  const near = endsFrom === undefined ? blocks.flatMap((block) => titles.slice(block * markBlock, (block + 1) * markBlock)) : [];
  const markOf = usePictureMarks(markableFilms(near));

  // A new width or a new text size changes the rows' places; the card the viewer was on is drawn again where it now
  // sits and brought back into view. One resize can change the layout more than once, as the page around the grid
  // follows, so focus is kept until the viewer next acts.
  const laidOut = useRef({ columns: 0, version: 0 });
  useLayoutEffect(() => {
    const changed = laidOut.current.columns !== columns || laidOut.current.version !== layoutVersion;
    laidOut.current = { columns, version: layoutVersion };
    if (!changed) return;
    if (!restoreFocus.current && !gridHadFocus.current) return;
    const focused = document.activeElement;
    const movedAway = focused !== null && focused !== document.body && !grid.current?.contains(focused);
    if (movedAway) {
      restoreFocus.current = false;
      return;
    }
    const card = grid.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, columns, layoutVersion]);

  // The card is mounted first, since it may be far outside the rows on screen.
  function mount(index: number): HTMLElement | null | undefined {
    flushSync(() => setActive(index));
    return grid.current?.querySelector<HTMLElement>(`[data-index="${index}"]`);
  }

  function focusAt(index: number) {
    const card = mount(Math.max(0, Math.min(index, titles.length - 1)));
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function jumpTo(letter: string, focusCard: boolean): boolean {
    const index = titles.findIndex((title) => letterOf(title) === letter);
    if (index < 0) return false;
    const card = mount(index);
    card?.scrollIntoView({ block: focusCard ? "center" : "start", inline: "nearest" });
    if (focusCard) card?.focus({ preventScroll: true });
    return true;
  }

  useImperativeHandle(ref, () => ({
    jump(letter, focusCard) {
      previewFrom.current = undefined;
      return jumpTo(letter, focusCard);
    },
    preview(letter) {
      if (letter !== undefined) {
        previewFrom.current ??= active;
        jumpTo(letter, false);
        return;
      }
      if (previewFrom.current !== undefined) setActive(previewFrom.current);
      previewFrom.current = undefined;
    },
  }));

  function onKeyDown(event: KeyboardEvent<HTMLAnchorElement>, index: number) {
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      ArrowDown: index + columns,
      ArrowUp: index - columns,
      Home: 0,
      End: titles.length - 1,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    focusAt(next);
  }

  function onFocus(event: FocusEvent<HTMLAnchorElement>, index: number) {
    setActive(index);
    const title = titles[index];
    if (title) onActiveLetter?.(letterOf(title));
    if (title) ground.follow(title.id);
    if (!event.currentTarget.matches(":focus-visible")) return;
    event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  if (titles.length === 0) {
    return (
      <EmptyState className="browse__state" heading={emptyMessage} line={emptyBody} id="browse-grid" tabIndex={-1} />
    );
  }

  return (
    <div
      className={gridClass(kind, endsFrom)}
      ref={grid}
      id="browse-grid"
      role="grid"
      tabIndex={-1}
      aria-label={words[gridWords[kind]]()}
      aria-rowcount={rowCount}
      aria-colcount={columns}
      onBlur={(event) => {
        // Leaving the grid leaves the color where it was, not on the card only passed on the way out.
        if (!event.currentTarget.contains(event.relatedTarget)) ground.cancel();
      }}
    >
      {takesColor && ground.title && <TitleColor key={ground.title.id} title={ground.title} />}
      <RowRuler ref={ruler} />
      {segments.map((segment) => {
        if (segment.kind === "gap") {
          return <div key={`gap-${segment.row}`} role="presentation" style={{ blockSize: segment.height }} />;
        }
        const first = segment.row * columns;
        return (
          <div className={rowClass(segment.shape)} role="row" aria-rowindex={segment.row + 1} key={segment.row}>
            {titles.slice(first, first + columns).map((title, column) => (
              <div className="browse__item" role="gridcell" aria-colindex={column + 1} key={title.id}>
                <PosterCell
                  title={title}
                  kind={kind}
                  index={first + column}
                  place={cards[first + column]?.place ?? false}
                  tabStop={active === first + column}
                  endsFrom={endsFrom}
                  watchControls={watchControls}
                  onFocus={onFocus}
                  onKeyDown={onKeyDown}
                  mark={endsFrom === undefined ? markOf(title.id) : undefined}
                />
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

// The title whose color the page takes: the first, until focus rests on a card for the dwell. Each move of focus
// cancels the change waiting for it; a card mounted without focus, as a letter strip's preview does, never takes it.
// A list redrawn in another order or from another first title starts again from its first.
function useGround(titles: readonly DisplayTitle[], order: string | undefined) {
  const [chosenId, setChosenId] = useState<string | undefined>(undefined);
  const waiting = useRef<number | undefined>(undefined);
  const firstId = titles[0]?.id;

  useEffect(() => {
    window.clearTimeout(waiting.current);
    setChosenId(undefined);
  }, [firstId, order]);

  useEffect(() => () => window.clearTimeout(waiting.current), []);

  function follow(id: string) {
    window.clearTimeout(waiting.current);
    waiting.current = window.setTimeout(() => setChosenId(id), dwellMilliseconds());
  }

  const cancel = () => window.clearTimeout(waiting.current);

  const chosen = chosenId === undefined ? undefined : titles.find((title) => title.id === chosenId);
  return { title: chosen ?? titles[0], follow, cancel };
}

// One row of each shape, each with one empty card, laid out by the grid's own styles and never seen: their heights
// stand in for the rows out of sight, and their title gives a title's room and font. It carries no card's own class,
// so what reads the grid's cards never counts it.
function RowRuler({ ref }: { ref: Ref<HTMLDivElement> }) {
  return (
    <div className="browse__ruler" ref={ref} aria-hidden="true" role="presentation">
      {rowShapes.map((shape) => (
        <div className={rowClass(shape)} key={rowClass(shape)}>
          <div className="browse__item">
            <span className="browse__ruler-card">
              <span className="browse__ruler-picture" />
              <span className="poster-card__caption">
                <span className="poster-card__title" data-ruler-title="" />
              </span>
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

interface PosterCellProps {
  title: DisplayTitle;
  kind: PosterKind;
  index: number;
  // The same value a row's shape is worked out from, so room kept and line drawn cannot drift.
  place: boolean;
  tabStop: boolean;
  endsFrom: number | undefined;
  watchControls: boolean;
  onFocus: (event: FocusEvent<HTMLAnchorElement>, index: number) => void;
  onKeyDown: (event: KeyboardEvent<HTMLAnchorElement>, index: number) => void;
  mark: string | undefined;
}

interface Caption {
  meta: string;
  // When the title ends, beside the time left on the place line.
  placeEnds?: string;
}

// Every poster is captioned with its year, after its kind where films and shows mix; while Finish by is set, the
// running time and when it ends, which the place line says for a started title.
function caption(title: DisplayTitle, kind: PosterKind, viewer: ViewerValue, started: boolean, endsFrom: number | undefined): Caption {
  const year = title.year ? String(title.year) : "";
  if (kind === "search") return { meta: [words[title.kind === "film" ? "kind.film" : "kind.show"](), year].filter(Boolean).join(" · ") };
  if (endsFrom === undefined) return { meta: year };
  const ends = endsAt(endsFrom, minutesToGo(title, viewer));
  if (started && title.place) return { meta: durationWord(title.place.durationMinutes), placeEnds: ends };
  return { meta: words["format.endsAt"]({ length: durationWord(minutesToGo(title, viewer)), time: ends }) };
}

function cardName(title: DisplayTitle, started: boolean, { meta, placeEnds }: Caption, mark: string | undefined): string {
  const parts = meta ? [title.name, meta] : [title.name];
  if (title.label) parts.push(title.label);
  if (mark) parts.push(mark);
  if (started && title.place) {
    const left = timeLeft(title.place);
    parts.push(placeEnds ? words["format.endsAt"]({ length: left, time: placeEnds }) : left);
  }
  return pictureName(title, "poster", parts.join(", "));
}

function PosterCell({ title, kind, index, place, tabStop, endsFrom, watchControls, onFocus, onKeyDown, mark }: PosterCellProps) {
  const viewer = useViewer();
  const started = watchControls && isStarted(title, viewer);
  const lines = caption(title, kind, viewer, started, endsFrom);
  const besideMeta = endsFrom === undefined ? title.label : undefined;
  const underMeta = endsFrom === undefined ? undefined : title.label;
  // A server's film can be marked from its poster; a whole show is marked on its page.
  const hasMenu = title.listOnly ? title.kind === "film" : watchControls;
  if (!hasMenu) {
    return (
      <Link
        className="poster-card"
        to={`/title/${title.id}`}
        onClick={() => noteCard(title)}
        data-ask-ahead={title.id}
        aria-label={cardName(title, started, lines, mark)}
        tabIndex={tabStop ? 0 : -1}
        data-index={index}
        data-focus-key={`${kind}/${title.id}`}
        data-title-focus=""
        onFocus={(event) => onFocus(event, index)}
        onKeyDown={(event) => onKeyDown(event, index)}
      >
        <Picture title={title} shape="poster" />
        <span className="poster-card__caption">
          <span className="poster-card__title" title={title.name}>{title.name}</span>{" "}
          <CardMeta className="poster-card__meta" facts={lines.meta} label={besideMeta} mark={mark} />
          {underMeta && <CardLabelLine label={underMeta} />}
        </span>
      </Link>
    );
  }
  return (
    <TitleMenu
      target={{ title, hasPlace: started, showDetails: true }}
    >
      <Link
        className="poster-card"
        to={`/title/${title.id}`}
        onClick={() => noteCard(title)}
        data-ask-ahead={title.id}
        aria-label={cardName(title, started, lines, mark)}
        tabIndex={tabStop ? 0 : -1}
        data-index={index}
        data-focus-key={`${kind}/${title.id}`}
        data-title-focus=""
        onFocus={(event) => onFocus(event, index)}
        onKeyDown={(event) => onKeyDown(event, index)}
      >
        <Picture title={title} shape="poster" />
        <span className="poster-card__caption">
          <span className="poster-card__title" title={title.name}>{title.name}</span>{" "}
          <CardMeta className="poster-card__meta" facts={lines.meta} label={besideMeta} mark={mark} />
          {underMeta && <CardLabelLine label={underMeta} />}{" "}
          {/* The card's name already says the time left. */}
          {place && title.place && (
            <span className="poster-card__place" aria-hidden="true">
              <PlaceLine title={title} place={title.place} endsAt={lines.placeEnds} />
            </span>
          )}
        </span>
      </Link>
    </TitleMenu>
  );
}
