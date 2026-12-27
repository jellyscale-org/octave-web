import { useLayoutEffect, useRef, useState, type CSSProperties, type Ref, type RefObject } from "react";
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
  // The drawn picture, while there is one.
  ref?: Ref<HTMLImageElement>;
}

// The sizes pictures are drawn at; a picture of another size is shown whole inside them, so nothing shifts as it loads.
const storedSize = { wide: { width: 1280, height: 720 }, poster: { width: 600, height: 900 } };

// The one rule for whether a slot has a picture: a picture of its own shape, so a wide slot never takes a poster.
const pictureFor = (title: DisplayTitle, shape: "wide" | "poster") => title.art?.[shape];

// A card whose slot shows a type card says so after its name.
// shortcut: a server's link that turns out to have no picture still names the card as pictured; track it per title if viewers meet it.
export function pictureName(title: DisplayTitle, shape: "wide" | "poster", name: string): string {
  if (pictureFor(title, shape)) return name;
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

// Artwork in its slot: the picture whole, or a type card.
export function Picture({ title, shape, priority = false, wordless = false, ref }: PictureProps) {
  // A stage, the wordless slot, shows the title's poster whole once its wide link is stale; a card never does.
  const replacement = wordless ? "poster" : shape;
  const own = pictureFor(title, shape) ?? (wordless ? title.art?.lettered?.address : undefined);
  const { source, onError } = usePictureSource(title.id, own, replacement);

  if (source.status === "none") return <TypeCard title={title} shape={shape} wordless={wordless} />;
  const slot = `picture picture--${shape}`;
  if (source.status === "waiting") return <span className={slot} />;
  return (
    <span className={slot}>
      <img
        key={`${source.address} ${source.attempt}`}
        ref={ref}
        className="picture__image"
        src={source.address}
        alt=""
        {...storedSize[shape]}
        decoding="async"
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        onError={onError}
        onLoad={(event) => notePosterColor(source.address, event.currentTarget)}
      />
    </span>
  );
}
