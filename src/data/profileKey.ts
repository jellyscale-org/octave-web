// How a profile is named in this browser's storage, for what is kept apart for each profile.

// A profile's own id, as the server gives it: never a name or free text.
const profilePattern = /^[A-Za-z0-9_-]{1,64}$/;
// What is kept with no profile showing is nobody's, and no id can be this, so it is never a profile's own.
const shared = "*";
// What is kept apart for this many profiles at most, the least recently used going first.
export const profilesKeptAtMost = 8;

// Whether a stored key is one this app makes: a profile's id, or the shared one.
export function isProfileKey(key: string): boolean {
  return key === shared || profilePattern.test(key);
}

export function profileKey(profile: string | null): string {
  return profile !== null && profilePattern.test(profile) ? profile : shared;
}
