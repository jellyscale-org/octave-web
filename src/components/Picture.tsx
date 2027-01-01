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
  // The drawn picture, while there is one.
  ref?: RefObject<HTMLImageElement | null>;
}

// The sizes pictures are drawn at; a picture of another size is shown whole inside them, so nothing shifts as it loads.
const storedSize = { wide: { width: 1280, height: 720 }, poster: { width: 600, height: 900 } };

// The one rule for whether a slot has a picture: a picture of its own shape, so a wide slot never takes a poster.
const pictureFor = (title: DisplayTitle, shape: "wide" | "poster") => title.art?.[shape];

// A card whose slot shows a type card says so after its name.
// It goes by the pictures the server lists, so what a screen reader hears never changes as one loads or fails.
export function pictureName(title: DisplayTitle, shape: "wide" | "poster", name: string): string {
  if (pictureFor(title, shape)) return name;
  return words["a11y.typeCard"]({ title: name });
}

// Whether the title overflows its card at the serif's minimum: a word wider than the card, or more lines than it keeps.
// Checked again as the card is resized and once the serif has loaded. `worded` is whether the slot has the title's words.
function useTitleCut(card: RefObject<HTMLSpanElement | null>, worded: boolean): boolean {
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const words = card.current?.querySelector<HTMLElement>(".type-card__title");
    if (!worded || !card.current || !words) return undefined;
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
  }, [card, worded]);
  return cut;
}

// Artwork in its slot: the picture whole, or, for a title without one and for one that failed or hasn't come, its type
// card. Behind a title the poster stands in for a wide picture first. The picture is tried again behind what stands in.
export function Picture({ title, shape, priority = false, wordless = false, ref }: PictureProps) {
  const ownImage = useRef<HTMLImageElement>(null);
  const image = ref ?? ownImage;
  const slot = useRef<HTMLSpanElement>(null);
  const given = pictureFor(title, shape) ?? (wordless && shape === "wide" ? title.art?.lettered?.address : undefined);
  const { source, standIn, onError, onLoad } = usePictureSource(title.id, given, shape, image);
  const posterInstead = wordless && shape === "wide" && title.art?.poster !== undefined;
  const typeCard = standIn !== undefined && !posterInstead;
  const worded = typeCard && !wordless;
  const cut = useTitleCut(slot, worded);
  // The center of the title's color bin, so its type card and its page agree.
  const hue = { "--type-card-hue": nameBin(title.name) * 15 + 7.5 } as CSSProperties;

  return (
    <span
      className={`picture picture--${shape}${typeCard ? " type-card" : ""}`}
      style={hue}
      aria-hidden="true"
      ref={slot}
      data-stand-in={standIn}
      data-cut={cut || undefined}
    >
      {source.status === "showing" && (
        <img
          key={`${source.address} ${source.attempt}`}
          ref={image}
          className="picture__image"
          src={source.address}
          alt=""
          {...storedSize[shape]}
          decoding="async"
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          onError={onError}
          onLoad={(event) => {
            notePosterColor(source.address, event.currentTarget);
            onLoad();
          }}
        />
      )}
      {/* The words are drawn, not text: the card's caption and its name already say them. The card shows its title, or,
          where it can't fit, its initial alone (picture.css). */}
      {worded && <span className="type-card__title" data-words={title.name} />}
      {worded && <span className="type-card__initial" data-words={cardLetter(title.name)} />}
      {standIn && posterInstead && <Picture title={title} shape="poster" priority={priority} wordless />}
    </span>
  );
}
