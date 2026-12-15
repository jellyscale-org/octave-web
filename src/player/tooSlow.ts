// A film the server can't convert fast enough may play in another version. The versions tried in this play travel from
// Can't play to the title's page, and on with its next Play, so a second refused version never offers the first again.

interface Listed {
  readonly id: string;
}

let kept: { titleId: string; tried: readonly string[] } | undefined;

// Choose another version: the title's page opens with Version open, knowing what this play has tried.
export function keepVersionChoice(titleId: string, tried: readonly string[]): void {
  kept = { titleId, tried };
}

// Taken once, as a title's page arrives, and only by the one it was kept for; any title's page arriving drops it, so any
// other way there starts a fresh play.
export function takeVersionChoice(titleId: string): readonly string[] | undefined {
  const choice = kept;
  kept = undefined;
  return choice?.titleId === titleId ? choice.tried : undefined;
}

// The versions tried in this play: those tried before it, then the one asked for, or else the one the Play answer
// named, or else the one the title's page shows first, which stands for the server's own choice.
export function triedVersions(ready: readonly Listed[], asked: string | undefined, named: string | undefined, before: readonly string[]): string[] {
  const now = asked ?? named ?? ready[0]?.id;
  if (now === undefined || before.includes(now)) return [...before];
  return [...before, now];
}

// The first ready version this play hasn't tried, if any.
export function untriedVersion(ready: readonly Listed[], tried: readonly string[]): string | undefined {
  return ready.find((version) => !tried.includes(version.id))?.id;
}

// The signed-in server's address as Octave shows it elsewhere, or "The server" where it isn't known.
export function serverAddress(host: string): { address: string; addressKnown: string } {
  if (!host) return { address: "", addressKnown: "other" };
  return { address: host, addressKnown: "yes" };
}
