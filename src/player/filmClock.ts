// Seconds from the film's start, whatever a browser counts <video>'s time from. For a file whose own clock starts
// after 0, Chromium counts on that clock and Firefox counts from 0; each reports its zero as the element's time once
// the first picture is in, before anything moves it.

type Timed = Pick<HTMLMediaElement, "currentTime"> & Partial<Pick<EventTarget, "dispatchEvent">>;

// Told on the element when a place is picked that it cannot show yet, so no event of its own would say so.
export const placePicked = "filmplacepicked";

interface Coming {
  readonly place: number;
  readonly picked: boolean;
}

const zeros = new WeakMap<Timed, number>();
// Where the film goes as its first picture comes in, which no time of the element's can say yet: where it starts, or
// the place the viewer picked meanwhile.
const coming = new WeakMap<Timed, Coming>();

function noteZero(video: Timed, zero: number, place: number | undefined): void {
  zeros.set(video, zero);
  coming.delete(video);
  if (place !== undefined) seekFilm(video, place);
}

// Called as a film starts to load, with where it is to start.
export function expectFilmAt(video: Timed, place: number): void {
  coming.set(video, { place, picked: false });
}

// Called as the first picture of a file comes in. A file opens at its start, so any other place is a seek away.
export function noteFilmStart(video: Timed): void {
  const place = coming.get(video)?.place ?? 0;
  noteZero(video, video.currentTime, place > 0 ? place : undefined);
}

// A converted stream counts from its own start, which is this many seconds into the film. It opens where the film is to
// start, so only a place picked since is a seek away.
export function noteStreamStart(video: Timed, filmSeconds: number): void {
  const next = coming.get(video);
  noteZero(video, -filmSeconds, next?.picked ? next.place : undefined);
}

export function knowsFilmStart(video: Timed): boolean {
  return zeros.has(video);
}

// Called before a film that stopped is emptied, so its place stays, and picks are kept, until the next one loads.
export function holdFilmPlace(video: Timed): void {
  if (!knowsFilmStart(video)) return;
  coming.set(video, { place: filmTime(video), picked: false });
  zeros.delete(video);
}

// Whether the film still loads, on its way to a place already known.
export function isFilmComing(video: Timed): boolean {
  return coming.has(video);
}

export function forgetFilmStart(video: Timed): void {
  zeros.delete(video);
  coming.delete(video);
}

function zeroOf(video: Timed): number {
  return zeros.get(video) ?? 0;
}

export function filmTime(video: Timed): number {
  const next = coming.get(video);
  if (next) return next.place;
  return Math.max(0, video.currentTime - zeroOf(video));
}

// The element's own time for a place in the film.
export function elementTime(video: Timed, seconds: number): number {
  return zeroOf(video) + seconds;
}

export function seekFilm(video: Timed, seconds: number): void {
  if (!knowsFilmStart(video)) {
    coming.set(video, { place: seconds, picked: true });
    video.dispatchEvent?.(new Event(placePicked));
    return;
  }
  // A place before a stream's start is its start.
  video.currentTime = Math.max(0, elementTime(video, seconds));
}

// Moves on or back from where the film is. Its length is 0 while unknown, and then holds nothing back.
export function skipFilm(video: Timed, seconds: number, length: number): void {
  const end = length > 0 ? length : Infinity;
  seekFilm(video, Math.min(end, Math.max(0, filmTime(video) + seconds)));
}
