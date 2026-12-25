import { words } from "../words.ts";

export const dayFormat = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" });

// The line under the profile's name: the account's own name and the address, or with no name the address and the day
// this browser signed in. A profile with no name already shows the account's above it, so the line is the address
// alone. It names no server.
export function accountLine(accountName: string | null, address: string, signedInAt: number | null, profileNamed = true): string {
  if (accountName && !profileNamed) return address;
  if (accountName) return words["profile.accountNamed"]({ accountName, address });
  if (signedInAt === null) return address;
  return words["profile.accountDated"]({ address, date: dayFormat.format(signedInAt) });
}
