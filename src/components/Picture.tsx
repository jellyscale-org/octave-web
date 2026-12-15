import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { nameBin } from "../data/ambientHue.ts";
import { cardLetter, type DisplayTitle } from "../data/display.ts";
import { words } from "../words.ts";
import { notePosterColor } from "./pictureColor.ts";
import { usePictureSource } from "./usePictureSource.ts";

interface PictureProps {
  title: DisplayTitle;
  shape: "wide" | "poster";
  // The lead's picture is the first screen's largest: fetch it at once and first.
  priority?: boolean;
  // On a title's own page its heading already names it over the picture, so a type card there is the hue alone.
  wordless?: boolean;
}

// The sizes pictures are drawn at; a picture of another size is shown whole inside them, so nothing shifts as it loads.
const storedSize = { wide: { width: 1280, height: 720 }, poster: { width: 600, height: 900 } };

// Whether the slot shows a picture rather than a type card.
// shortcut: a server's link that turns out to have no picture still names the card as pictured; track it per title if viewers meet it.
export function hasPicture(title: DisplayTitle, shape: "wide" | "poster"): boolean {
  const art = title.art ?? {};
  if (shape === "poster") return Boolean(art.poster);
  return Boolean(art.wide ?? art.poster);
}

// A card whose slot shows a type card says so after its name.
export function pictureName(title: DisplayTitle, shape: "wide" | "poster", name: string): string {
  if (hasPicture(title, shape)) return name;
  return words["a11y.typeCard"]({ title: name });
}

// Whether the title overflows its card at the serif's minimum: a word wider than the card, or more lines than it keeps.
// Checked again as the card is resized and once the serif has loaded.
function useTitleCut(card: RefObject<HTMLSpanElement | null>): boolean {
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const words = card.current?.querySelector<HTMLElement>(".type-card__title");
    if (!card.current || !words) return undefined;
    let open = true;
    const check = () => {
      if (!open) return;
      // Glyphs reach a little past the tight lines; a line clamped away overflows by a whole one.
      const halfLine = Number.parseFloat(getComputedStyle(words).fontSize) / 2;
      setCut(words.scrollWidth > words.clientWidth + 1 || words.scrollHeight > words.clientHeight + halfLine);
    };
    check();
    void document.fonts.ready.then(check);
    const observer = new ResizeObserver(check);
    observer.observe(card.current);
    return () => {
      open = false;
      observer.disconnect();
    };
  }, [card]);
  return cut;
}

function TypeCard({ title, shape, wordless }: { title: DisplayTitle; shape: "wide" | "poster"; wordless: boolean }) {
  const card = useRef<HTMLSpanElement>(null);
  const cut = useTitleCut(card);
  // The center of the title's color bin, so its type card and its page agree.
  const hue = { "--type-card-hue": nameBin(title.name) * 15 + 7.5 } as CSSProperties;
  // The words are drawn, not text: the card's caption and its name already say them. The card shows its title, or,
  // where it can't fit, its initial alone (picture.css).
  if (wordless) return <span className={`picture picture--${shape} type-card`} style={hue} aria-hidden="true" />;
  return (
    <span className={`picture picture--${shape} type-card`} style={hue} aria-hidden="true" ref={card} data-cut={cut || undefined}>
      <span className="type-card__title" data-words={title.name} />
      <span className="type-card__initial" data-words={cardLetter(title.name)} />
    </span>
  );
}

// Artwork in its slot: the picture whole, a poster whole in a 16:9 slot, or a type card.
export function Picture({ title, shape, priority = false, wordless = false }: PictureProps) {
  const art = title.art ?? {};
  const wideSource = shape === "wide" ? art.wide : undefined;
  const given = wideSource ?? art.poster;
  // A poster in a 16:9 slot keeps its own shape, centered on the placeholder tone.
  const drawn = wideSource === undefined ? "poster" : shape;
  const { source, onError } = usePictureSource(title.id, given);

  if (source.status === "none") return <TypeCard title={title} shape={shape} wordless={wordless} />;
  const slot = `picture picture--${shape}${shape === "wide" && drawn === "poster" ? " picture--poster-in-wide" : ""}`;
  if (source.status === "waiting") return <span className={slot} />;
  return (
    <span className={slot}>
      <img
        key={`${source.address} ${source.attempt}`}
        className="picture__image"
        src={source.address}
        alt=""
        {...storedSize[drawn]}
        decoding="async"
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        onError={onError}
        onLoad={(event) => notePosterColor(source.address, event.currentTarget)}
      />
    </span>
  );
}
