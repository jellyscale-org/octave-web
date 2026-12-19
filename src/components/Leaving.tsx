import { useState, type ReactNode } from "react";
import { useWho } from "../data/who.ts";
import { signOut, signOutForAnotherServer, useSession } from "../signIn/session.ts";
import type { SignOutProblem } from "../signIn/signOutOutcome.ts";
import { SignOutConfirm } from "./SignOutConfirm.tsx";

export interface Leaving {
  changeServer: () => void;
  confirmSignOut: () => void;
  layer: ReactNode;
}

// Sign out, and Use another address, wherever they are offered: the account menu, or under 600 px the person's page.
// Focus goes back by returnFocus when either closes without leaving.
export function useLeaving(returnFocus: () => void): Leaving {
  const who = useWho();
  const sample = useSession().status === "sample";
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [failedChangeServer, setFailedChangeServer] = useState<SignOutProblem | null>(null);

  // Use another address signs out first. Only a 204 or a 401 moves on; a failure stays signed in, keeps the page key,
  // and opens the same dialog with the approved sentence and Try again.
  async function changeServer() {
    if (sample) {
      returnFocus();
      return;
    }
    const outcome = await signOutForAnotherServer();
    if (outcome.kind === "failed") setFailedChangeServer(outcome.problem);
  }

  const layer = (
    <>
      {confirmingSignOut && (
        <SignOutConfirm
          shared={!who.straight}
          attempt={sample ? () => Promise.resolve({ kind: "signed-out" as const }) : signOut}
          onClose={() => {
            setConfirmingSignOut(false);
            returnFocus();
          }}
        />
      )}
      {failedChangeServer && (
        <SignOutConfirm
          shared={!who.straight}
          attempt={signOutForAnotherServer}
          initialProblem={failedChangeServer}
          onClose={() => {
            setFailedChangeServer(null);
            returnFocus();
          }}
        />
      )}
    </>
  );

  return { changeServer: () => void changeServer(), confirmSignOut: () => setConfirmingSignOut(true), layer };
}
