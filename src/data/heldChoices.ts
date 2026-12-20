import type { BrowseChoices } from "./preferences.ts";

// The choices read for one profile, the one showing.
export interface HeldChoices {
  profile: string | null;
  choices: BrowseChoices;
}

// A choice made as one profile and remembered late, after another began showing, was kept for the profile that made it
// and never joins the showing one's.
export function withChoice<Key extends keyof BrowseChoices>(held: HeldChoices, profile: string | null, key: Key, value: BrowseChoices[Key]): HeldChoices {
  if (held.profile !== profile) return held;
  return { ...held, choices: { ...held.choices, [key]: value } };
}
