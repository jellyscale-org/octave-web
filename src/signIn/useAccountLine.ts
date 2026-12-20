import { accountLine } from "../data/accountLine.ts";
import { signedInAt, useSession } from "./session.ts";

// The line under the profile's name, in the account menu and on the person's page.
export function useAccountLine(): string {
  const { accountName } = useSession();
  return accountLine(accountName, window.location.host, signedInAt());
}
