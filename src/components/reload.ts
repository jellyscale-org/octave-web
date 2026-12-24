// Failures of code fetched ahead of need, which stay silent: the page-wide handler leaves them alone.
const claimed = new WeakSet<object>();

export function claim(error: unknown): void {
  if (error instanceof Error) claimed.add(error);
}

export function isClaimed(error: Error): boolean {
  return claimed.has(error);
}
