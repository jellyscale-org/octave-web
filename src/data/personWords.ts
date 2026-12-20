import { words } from "../words.ts";
import type { Profile } from "./people.ts";

// What Octave says about a profile. One the server gives no name is spoken of by the account's own name, or with none
// as "this account", and invents nobody.
export interface PersonWords {
  name: string;
  // The initial shown on a tile or the account button; none for an unnamed account.
  initial: string | null;
}

// A name of nothing but spaces is no name.
function nameOf(person: Profile | null): string | null {
  return person?.name?.trim() || null;
}

export function personWords(person: Profile, accountName: string | null = null): PersonWords {
  const plain = nameOf(person);
  if (plain === null) return { name: accountName ?? words["who.thisAccount"](), initial: null };
  return { name: plain, initial: Array.from(plain)[0] ?? "" };
}

// The person's tab under 600 px is named for them, or for the account; with neither named it is the Account tab.
export function tabName(person: Profile | null, accountName: string | null = null): string {
  return nameOf(person) ?? accountName ?? words["nav.account"]();
}
