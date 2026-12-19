import type { DisplayTitle, Place } from "../data/display.ts";
import { timeLeft } from "../data/display.ts";
import { words } from "../words.ts";

interface PlaceLineProps {
  title: DisplayTitle;
  place: Place;
  // When it ends, as a clock time, where the screen says so.
  endsAt?: string;
}

// The bar alone, rose to the viewer's place, named by the title and the time left.
export function PlaceBar({ title, place }: { title: DisplayTitle; place: Place }) {
  const remaining = timeLeft(place);
  return (
    <progress
      className="place__bar"
      max={place.played === undefined ? place.durationMinutes : 1}
      value={place.played ?? place.durationMinutes - place.leftMinutes}
      aria-label={words["a11y.progress"]({ title: title.name, timeLeft: remaining })}
      aria-valuetext={remaining}
    />
  );
}

export function PlaceLine({ title, place, endsAt }: PlaceLineProps) {
  const remaining = timeLeft(place);
  const time = endsAt ? words["format.endsAt"]({ length: remaining, time: endsAt }) : remaining;
  return (
    <div className="place">
      <PlaceBar title={title} place={place} />
      <span className="place__time">{time}</span>
    </div>
  );
}
