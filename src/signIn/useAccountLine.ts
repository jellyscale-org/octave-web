import { accountLine } from "../data/accountLine.ts";
import type { Profile } from "../data/people.ts";
import { signedInAt, useSession } from "./session.ts";

// The line under the profile's name, in the account menu and on the person's page.
export function useAccountLine(person: Profile | null): string {
  const { accountName } = useSession();
  const profileNamed = Boolean(person?.name?.trim());
  return accountLine(accountName, window.location.host, signedInAt(), profileNamed);
}
