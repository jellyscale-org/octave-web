// How long the next episode is offered before it starts by itself.
export const countdownSeconds = 10;
// The offer opens this long before the end: jellyscale marks no credits for the web yet, so the end stands in for them.
export const opensBeforeEndSeconds = 20;

// The episode's own seconds left, counted from 10: zero is the episode's end, so the last 10 seconds play and a pause
// stops the count with the picture. Nothing before the offer opens.
export function countdownLeft(time: number, duration: number): number | undefined {
  const remaining = duration - time;
  if (remaining > opensBeforeEndSeconds) return undefined;
  return Math.min(countdownSeconds, Math.max(0, Math.ceil(remaining)));
}
