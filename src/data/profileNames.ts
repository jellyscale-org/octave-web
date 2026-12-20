import { words } from "../words.ts";

// The sentence a refused name shows on its field, for adding a profile and renaming one alike; any other refusal or
// failure says the general sentence it is given.
export function nameProblem(reason: string | null, name: string, general: string): string {
  if (reason === "name-not-valid") return words["profile.nameNotValid"]();
  if (reason === "name-taken") return words["profile.nameTaken"]({ name: name.trim() });
  if (reason === "too-many-people") return words["profile.tooMany"]();
  return general;
}
