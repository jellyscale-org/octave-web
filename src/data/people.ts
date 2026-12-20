import { useSyncExternalStore } from "react";
import { sampleHistoryOwner } from "./sample.ts";
import { sessionState, subscribeSession } from "../signIn/session.ts";

// Vite replaces this at build time, so a release build drops the sample module entirely.
const useSample = import.meta.env.DEV || import.meta.env.VITE_SAMPLE_DATA === "true";

export interface Profile {
  id: string;
  // Null when the server gives none, as for a web sign-in today.
  name: string | null;
}

// The one sign-in a browser holds. The server gives no account name or id yet: it stays unnamed, with a fixed id.
export const signedInPerson: Profile = { id: "web", name: null };

const samplePerson: Profile = { id: sampleHistoryOwner, name: "Robin" };

// Whose library shows: the sign-in this browser holds, or a sample build's invented person; nobody when signed out.
export function currentPerson(): Profile | null {
  if (useSample) return samplePerson;
  return sessionState().status === "signed-in" ? signedInPerson : null;
}

export function useCurrentPerson(): Profile | null {
  return useSyncExternalStore(subscribeSession, currentPerson);
}
