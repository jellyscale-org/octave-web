import { titleHue } from "./ambientHue.ts";

// A profile's color, from its id, as the TV draws a sign-in's from its address: a hue from 60° to 269°, never red or
// rose, the same for the same id on every client.
const leastHue = 60;
const hueSpan = 210;

export function profileHue(id: string): number {
  return leastHue + (titleHue(id) % hueSpan);
}
