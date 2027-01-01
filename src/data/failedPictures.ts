// The links the server gave whose picture last failed, or is taking too long, so a slot drawn again starts from that
// and a page can take its title's own color.
const failed = new Set<string>();
const watchers = new Set<() => void>();

// How long a picture may take to answer before it counts as failed.
export const pictureAnswerTime = 10_000;

export function pictureFailed(given: string | undefined): boolean {
  return given !== undefined && failed.has(given);
}

export function notePicture(given: string | undefined, hasFailed: boolean): void {
  if (given === undefined || failed.has(given) === hasFailed) return;
  if (hasFailed) failed.add(given);
  else failed.delete(given);
  watchers.forEach((changed) => changed());
}

export function watchPictures(changed: () => void): () => void {
  watchers.add(changed);
  return () => watchers.delete(changed);
}
