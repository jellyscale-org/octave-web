import { words } from "../words.ts";
import type { Profile } from "./people.ts";
import { isolate } from "./untrusted.ts";

// What Octave says about a person. A web sign-in has no name from the server, so its words speak of
// "this account" and invent nobody.
export interface PersonWords {
  name: string;
  // The initial shown on a tile or the account button; none for an unnamed account.
  initial: string | null;
  options: string;
  account: string;
  accountWithOthers: string;
  withOthersHelp: string;
  withOthersHere: string;
  withOthersLine: string;
  stopWithOthersHelp: string;
  goStraight: string;
  goStraightHelp: string;
  goStraightTitle: string;
  goStraightBody: string;
  straightLine: string;
  toastGoingStraight: string;
  whosWatchingHelp: string;
  onlyMeHelp: string;
}

function unnamedWords(): PersonWords {
  return {
    name: words["who.thisAccount"](),
    initial: null,
    options: words["who.optionsThisAccount"](),
    account: words["nav.account"](),
    accountWithOthers: words["who.accountWithOthersThisAccount"](),
    withOthersHelp: words["who.withOthersHelpThisAccount"](),
    withOthersHere: words["who.withOthersHereThisAccount"](),
    withOthersLine: words["who.withOthersLineThisAccount"](),
    stopWithOthersHelp: words["who.stopWithOthersHelpThisAccount"](),
    goStraight: words["who.goStraightThisAccount"](),
    goStraightHelp: words["who.goStraightHelpThisAccount"](),
    goStraightTitle: words["who.goStraightTitleThisAccount"](),
    goStraightBody: words["who.goStraightBodyThisAccount"](),
    straightLine: words["who.straightLineThisAccount"](),
    toastGoingStraight: words["toast.goingStraightThisAccount"](),
    whosWatchingHelp: words["settings.whosWatchingHelpThisAccount"](),
    onlyMeHelp: words["device.onlyMeHelpThisAccount"](),
  };
}

// A name of nothing but spaces is no name.
function nameOf(person: Profile | null): string | null {
  return person?.name?.trim() || null;
}

export function personWords(person: Profile): PersonWords {
  const plain = nameOf(person);
  if (plain === null) return unnamedWords();
  const name = isolate(plain);
  return {
    name: plain,
    initial: Array.from(plain)[0] ?? "",
    options: words["who.options"]({ name: plain }),
    account: words["who.account"]({ name: plain }),
    accountWithOthers: words["who.accountWithOthers"]({ name: plain }),
    withOthersHelp: words["who.withOthersHelp"]({ name }),
    withOthersHere: words["who.withOthersHere"]({ name }),
    withOthersLine: words["who.withOthersLine"]({ name }),
    stopWithOthersHelp: words["who.stopWithOthersHelp"]({ name }),
    goStraight: words["who.goStraight"]({ name }),
    goStraightHelp: words["who.goStraightHelp"]({ name }),
    goStraightTitle: words["who.goStraightTitle"]({ name }),
    goStraightBody: words["who.goStraightBody"]({ name }),
    straightLine: words["who.straightLine"]({ name }),
    toastGoingStraight: words["toast.goingStraight"]({ name }),
    whosWatchingHelp: words["settings.whosWatchingHelp"]({ name }),
    onlyMeHelp: words["device.onlyMeHelp"]({ name }),
  };
}

// The person's tab under 600 px is named for them; a sign-in with no name is the Account tab.
export function tabName(person: Profile | null): string {
  return nameOf(person) ?? words["nav.account"]();
}
