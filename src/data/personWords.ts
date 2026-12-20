import { words } from "../words.ts";
import type { Profile } from "./people.ts";

// What Octave says about a person. A web sign-in has no name from the server, so its words speak of
// "this account" and invent nobody.
export interface PersonWords {
  name: string;
  // The initial shown on a tile or the account button; none for an unnamed account.
  initial: string | null;
}

// A name of nothing but spaces is no name.
function nameOf(person: Profile | null): string | null {
  return person?.name?.trim() || null;
}

export function personWords(person: Profile): PersonWords {
  const plain = nameOf(person);
  if (plain === null) return { name: words["who.thisAccount"](), initial: null };
  return { name: plain, initial: Array.from(plain)[0] ?? "" };
}

// The person's tab under 600 px is named for them; a sign-in with no name is the Account tab.
export function tabName(person: Profile | null): string {
  return nameOf(person) ?? words["nav.account"]();
}
