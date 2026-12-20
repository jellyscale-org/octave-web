import { useSyncExternalStore } from "react";
import { sampleHistoryOwner } from "./sample.ts";
import { sessionState, subscribeSession } from "../signIn/session.ts";
import { profileState, subscribeProfiles } from "../signIn/profiles.ts";

// Vite replaces this at build time, so a release build drops the sample module entirely.
const useSample = import.meta.env.DEV || import.meta.env.VITE_SAMPLE_DATA === "true";

export interface Profile {
  id: string;
  // Empty or null when the server gives the profile no name.
  name: string | null;
}

// A sign-in whose server lists no profile at all: it stays unnamed, with a fixed id.
export const signedInPerson: Profile = { id: "web", name: null };

const samplePerson: Profile = { id: sampleHistoryOwner, name: "Robin" };

// Whose library shows: the profile this browser acts as, or a sample build's invented person; nobody when signed out.
export function currentPerson(): Profile | null {
  if (useSample) return samplePerson;
  if (sessionState().status !== "signed-in") return null;
  return profileState().current ?? signedInPerson;
}

function subscribe(listener: () => void): () => void {
  const fromSession = subscribeSession(listener);
  const fromProfiles = subscribeProfiles(listener);
  return () => {
    fromSession();
    fromProfiles();
  };
}

export function useCurrentPerson(): Profile | null {
  return useSyncExternalStore(subscribe, currentPerson);
}
