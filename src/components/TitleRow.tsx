import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { Link, type To } from "react-router";
import type { DisplayTitle, HomeRow } from "../data/display.ts";
import { cardName, placeKey, placeWatched, posterMeta, resumes, titleMeta, watchPath } from "../data/display.ts";
import { onContinue } from "../data/home.ts";
import { noteCard } from "../data/serverLists.ts";
import { useViewer } from "../data/viewer.tsx";
import { goSideways } from "../player/sideways.ts";
import { words } from "../words.ts";
import { CardMeta } from "./CardMeta.tsx";
import { Icon } from "./Icons.tsx";
import { hasPicture, Picture, pictureName } from "./Picture.tsx";
import { PlaceBar } from "./PlaceLine.tsx";
import { TitleMenu } from "./TitleMenu.tsx";
import { moveFocusVertically } from "./focus.ts";
import { fitCards } from "./rowFit.ts";

interface TitleRowProps {
  row: HomeRow;
  // Why the row is there or its order, beside the heading.
  note?: string;
  // Where See all opens the row's collection; with it, the heading gives the count.
  seeAll?: To;
  // False while the row holds only the first of more titles than the server counts.
  countKnown?: boolean;
}

// A shelf: one line of cards that scrolls sideways, with no scrollbar.
export function TitleRow({ row, note, seeAll, countKnown = true }: TitleRowProps) {
  const viewer = useViewer();
  const track = useRef<HTMLUListElement>(null);
  const section = useRef<HTMLElement>(null);
  const cards = useRef<(HTMLAnchorElement | null)[]>([]);
  const [active, setActive] = useState(0);
  const [atEnds, setAtEnds] = useState({ back: true, forward: false });
  const heading = words[row.heading]();
  const headingId = `row-${row.id}`;
  const titles = row.titles;

  useEffect(() => {
    if (active >= titles.length) setActive(Math.max(0, titles.length - 1));
  }, [active, titles.length]);

  function updateEnds() {
    const element = track.current;
    if (!element) return;
    setAtEnds({
      back: element.scrollLeft <= 1,
      forward: element.scrollLeft + element.clientWidth >= element.scrollWidth - 1,
    });
  }

  // Before paint, and before Home restores a saved scroll position, which needs the final widths.
  useLayoutEffect(() => {
    const element = track.current;
    if (!element) return;
    const fit = () => {
      fitCards(element);
      updateEnds();
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element, { box: "border-box" });
    // A window that only grows or shrinks in height can still change the cards' size.
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [titles.length]);

  // Shift and the wheel scroll the row where the browser doesn't already; a plain wheel always scrolls the page.
  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.shiftKey || event.deltaX !== 0 || event.deltaY === 0) return;
      event.preventDefault();
      element.scrollBy({ left: event.deltaY });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  function page(direction: -1 | 1) {
    const element = track.current;
    const first = cards.current[0];
    if (!element || !first) return;
    const gap = Number.parseFloat(getComputedStyle(element).columnGap) || 0;
    const step = first.closest("li")?.getBoundingClientRect().width ?? 0;
    if (step <= 0) return;
    const visible = Math.max(1, Math.floor((element.clientWidth + gap) / (step + gap)));
    element.scrollBy({ left: direction * visible * (step + gap) });
  }

  function focusCard(index: number) {
    const count = titles.length;
    if (count === 0) return;
    const next = Math.max(0, Math.min(index, count - 1));
    setActive(next);
    cards.current[next]?.focus();
  }

  // The whole card, caption included, not just the link that has focus.
  function revealCard(link: HTMLElement) {
    (link.closest("li") ?? link).scrollIntoView({ inline: "nearest", block: "nearest" });
  }

  function onKeyDown(event: KeyboardEvent<HTMLAnchorElement>, index: number) {
    const keys: Record<string, () => void> = {
      ArrowRight: () => focusCard(index + 1),
      ArrowLeft: () => focusCard(index - 1),
      Home: () => focusCard(0),
      End: () => focusCard(titles.length - 1),
      ArrowDown: () => moveFocusVertically(event.currentTarget, 1),
      ArrowUp: () => moveFocusVertically(event.currentTarget, -1),
    };
    const action = keys[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }

  function onFocus(event: FocusEvent<HTMLAnchorElement>, index: number) {
    setActive(index);
    // Keyboard only: scrolling under a pressed pointer would lose its click.
    if (!event.currentTarget.matches(":focus-visible")) return;
    revealCard(event.currentTarget);
  }

  function bindCard(index: number, part: "picture" | "title" = "picture"): CardBinding {
    return {
      ref: part === "picture" ? (element: HTMLAnchorElement | null) => { cards.current[index] = element; } : () => {},
      tabIndex: active === index ? 0 : -1,
      "data-title-focus": "",
      // A title can be in several rows, so its address can't say which link had focus.
      "data-focus-key": `${row.id}/${titles[index] ? cardKey(titles[index]) : ""}/${part}`,
      onFocus: (event: FocusEvent<HTMLAnchorElement>) => onFocus(event, index),
      onKeyDown: (event: KeyboardEvent<HTMLAnchorElement>) => onKeyDown(event, index),
    };
  }

  const arrows = [
    { direction: -1 as const, name: words["action.scrollBack"]({ row: heading }), icon: "caret-left" as const, disabled: atEnds.back },
    { direction: 1 as const, name: words["action.scrollForward"]({ row: heading }), icon: "caret-right" as const, disabled: atEnds.forward },
  ];

  function afterRemove(index: number) {
    const remaining = Array.from(track.current?.querySelectorAll<HTMLElement>("[data-title-focus][data-focus-key$='/picture']") ?? []);
    const next = remaining[Math.min(index, remaining.length - 1)];
    if (next) {
      next.focus();
      return;
    }
    const rows = Array.from(document.querySelectorAll<HTMLElement>("[data-title-row]"));
    const position = section.current ? rows.indexOf(section.current) : -1;
    rows[position + 1]?.querySelector<HTMLElement>("[data-title-focus]")?.focus();
  }

  return (
    <section className={`shelf shelf--${row.layout}`} data-title-row aria-labelledby={headingId} ref={section}>
      <div className="shelf__head">
        <h2 className="shelf__heading" id={headingId} tabIndex={-1}>{heading}</h2>
        {note && <span className="shelf__note">{note}</span>}
        <div className="shelf__tools">
          {seeAll && countKnown && <span className="shelf__count">{words["filter.titleCount"]({ count: titles.length })}</span>}
          {seeAll && (
            <Link className="shelf__see-all" to={seeAll} data-focus-key={`${row.id}/see-all`}>
              {words["action.seeAll"]()}
              <span className="visually-hidden"> {heading}</span>
            </Link>
          )}
          {arrows.map((arrow) => (
            <button
              className="shelf__arrow"
              type="button"
              key={arrow.icon}
              aria-label={arrow.name}
              title={arrow.name}
              // Dimmed, not disabled: a disabled button would drop the focus of whoever paged to the end.
              aria-disabled={arrow.disabled}
              onClick={() => {
                if (!arrow.disabled) page(arrow.direction);
              }}
            >
              <Icon name={arrow.icon} />
            </button>
          ))}
        </div>
      </div>
      {/* Not a Tab stop itself: Firefox would otherwise add the scrolling list before its cards. */}
      <ul className="shelf__track" ref={track} onScroll={updateEnds} data-scroll-key={row.id} aria-labelledby={headingId} tabIndex={-1}>
        {titles.map((title, index) => {
          const card = row.layout === "wide"
            ? <WideCard title={title} bind={bindCard(index)} titleBind={bindCard(index, "title")} />
            : <PosterCard title={title} bind={bindCard(index)} />;
          return (
            <li className="shelf__item" key={cardKey(title)}>
              {/* shortcut: a server's title has no title menu, since the server keeps no marks or removals yet;
                  give it the menu once it does. */}
              {title.listOnly && card}
              {!title.listOnly && <TitleMenu
                target={{
                  title,
                  key: placeKey(title),
                  watched: placeWatched(title),
                  standsForEpisode: row.id === "continue-watching",
                  onContinue: onContinue(title.id, viewer.historyOf),
                  hasPlace: Boolean(title.place),
                  showDetails: true,
                  afterRemove: () => afterRemove(index),
                }}
              >
                {card}
              </TitleMenu>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// A show can be in Continue watching twice, at its next episode and at a special, so its card is keyed by what it plays.
function cardKey(title: DisplayTitle): string {
  return title.resume?.playId ?? title.id;
}

interface CardBinding {
  ref: (element: HTMLAnchorElement | null) => void;
  tabIndex: number;
  "data-title-focus": string;
  "data-focus-key": string;
  onFocus: (event: FocusEvent<HTMLAnchorElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLAnchorElement>) => void;
}

function PosterCard({ title, bind }: { title: DisplayTitle; bind: CardBinding }) {
  const viewer = useViewer();
  const hasPlace = viewer.hasPlace(placeKey(title), Boolean(title.place));
  return (
    <Link className="poster-card" to={`/title/${title.id}`} onClick={() => noteCard(title)} data-ask-ahead={title.id} aria-label={pictureName(title, "poster", cardName(title, hasPlace))} {...bind}>
      <Picture title={title} shape="poster" />
      <span className="poster-card__title" title={title.name}>{title.name}</span>{" "}
      <CardMeta className="poster-card__meta" facts={titleMeta(title, hasPlace)} label={title.label} />
    </Link>
  );
}

// Two targets: the picture resumes, and the title opens the title's page. The place line rides on the picture, at its
// foot; the caption is the title and the year, as any card's.
function WideCard({ title, bind, titleBind }: { title: DisplayTitle; bind: CardBinding; titleBind: CardBinding }) {
  const viewer = useViewer();
  const hasPlace = viewer.hasPlace(placeKey(title), Boolean(title.place));
  const play = resumes(title, hasPlace) ? words["action.resume"]() : words["action.play"]();
  const place = hasPlace ? title.place : undefined;
  // A picture's foot is shaded under the line; a type card's own hue holds it as it is.
  const shaded = hasPicture(title, "wide") ? " wide-card__place--shaded" : "";
  return (
    <div className="wide-card">
      <Link className="wide-card__picture" to={watchPath(title)} onClick={goSideways} aria-label={`${play} ${pictureName(title, "wide", cardName(title, hasPlace))}`} {...bind}>
        <Picture title={title} shape="wide" />
        <span className="wide-card__play" aria-hidden="true"><Icon name="play" /></span>
        {place && <span className={`wide-card__place${shaded}`}><PlaceBar title={title} place={place} /></span>}
      </Link>
      <div className="wide-card__title-room">
        <Link className="wide-card__title" to={`/title/${title.id}`} onClick={() => noteCard(title)} data-ask-ahead={title.id} title={title.name} {...titleBind}>
          <span className="wide-card__title-words">{title.name}</span>
        </Link>
      </div>
      <CardMeta className="wide-card__meta" facts={posterMeta(title)} label={title.label} />
    </div>
  );
}
