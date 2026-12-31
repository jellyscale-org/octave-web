// Changes to what is watched reach the server one at a time, in the order the viewer made them, so that an episode's
// mark and its season's never finish the other way round. A second press for a title still on its way is dropped.

// shortcut: a change still waiting its turn is lost if the tab closes first; keep it past the page if that matters.
const changing = new Set<string>();
let last: Promise<unknown> = Promise.resolve();

// `acting` names the profile acted as: a change whose turn comes after that has changed is never sent.
export function inTurn<Sent>(titleId: string, acting: () => string | undefined, send: () => Promise<Sent>): Promise<Sent | "stale"> {
  if (changing.has(titleId)) return Promise.resolve("stale");
  const asker = acting();
  changing.add(titleId);
  const turn = last.then(async () => (acting() === asker ? send() : ("stale" as const))).finally(() => changing.delete(titleId));
  last = turn.catch(() => undefined);
  return turn;
}
