// Pages that start by themselves, one after another, with nothing pressed: after this many in a row the player asks
// before the next one starts.
const watchedWithoutAPress = 3;

let streak = 0;
let lastStartedByItself = "";

// Something was pressed in the player, so the run of untouched pages ends.
export function pressed(): void {
  streak = 0;
}

// A page the viewer opened themselves starts the run again; one the countdown started carries it on. Says which it
// was, so the page the countdown took can say so and take the keyboard.
export function opened(id: string): boolean {
  if (id !== lastStartedByItself) streak = 0;
  return id === lastStartedByItself;
}

export function startedByItself(id: string): void {
  streak += 1;
  lastStartedByItself = id;
}

// The viewer took the next episode themselves, by its button or Play now: the new page says so and takes the
// keyboard, as one the countdown started does, without carrying the run of untouched pages on.
export function tookNextEpisode(id: string): void {
  lastStartedByItself = id;
}

// Whether the next page may start without asking first.
export function startsByItself(): boolean {
  return streak < watchedWithoutAPress;
}
