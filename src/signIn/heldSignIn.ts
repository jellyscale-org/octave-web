import type { SessionStatus } from "./session.ts";

// Whether a sign-in that couldn't start may put back the sign-in it began from. It may only while this browser still
// holds it: the trip waits on the server, and any of its answers can end that sign-in meanwhile.
export function stillHoldsSignIn(beganSignedIn: boolean, status: SessionStatus, key: string | null): boolean {
  if (!beganSignedIn) return false;
  return status === "signed-in" && key !== null;
}
