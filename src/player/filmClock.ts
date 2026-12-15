// Seconds from the film's start, whatever a browser counts <video>'s time from. For a file whose own clock starts
// after 0, Chromium counts on that clock and Firefox counts from 0; each reports its zero as the element's time once
// the first picture is in, before anything moves it.

type Timed = Pick<HTMLMediaElement, "currentTime">;

const zeros = new WeakMap<Timed, number>();

// Called as the first picture comes in, before the player moves to where it starts.
export function noteFilmStart(video: Timed): void {
  zeros.set(video, video.currentTime);
}

// A converted stream counts from its own start, which is this many seconds into the film.
export function noteStreamStart(video: Timed, filmSeconds: number): void {
  zeros.set(video, -filmSeconds);
}

export function knowsFilmStart(video: Timed): boolean {
  return zeros.has(video);
}

export function forgetFilmStart(video: Timed): void {
  zeros.delete(video);
}

function zeroOf(video: Timed): number {
  return zeros.get(video) ?? 0;
}

export function filmTime(video: Timed): number {
  return Math.max(0, video.currentTime - zeroOf(video));
}

// The element's own time for a place in the film.
export function elementTime(video: Timed, seconds: number): number {
  return zeroOf(video) + seconds;
}

export function seekFilm(video: Timed, seconds: number): void {
  // A place before a stream's start is its start.
  video.currentTime = Math.max(0, elementTime(video, seconds));
}
