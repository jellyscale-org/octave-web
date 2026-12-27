// Whether anything is buffered for the element to play from where it is. A stalled element stops a little short of where
// its buffer ends, and may stand just before where it begins.
export function leftToPlay({ buffered, currentTime }: HTMLVideoElement): boolean {
  return Array.from({ length: buffered.length }, (_, range) => range)
    .some((range) => buffered.start(range) - 0.1 <= currentTime && currentTime < buffered.end(range) - 0.5);
}
