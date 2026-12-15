import type { Answer } from "./client.ts";

export type SignOutProblem = "no-answer" | "busy" | "offline" | "failed";

export type SignOutOutcome =
  | { kind: "signed-out" }
  | { kind: "ended" }
  | { kind: "failed"; problem: SignOutProblem };

// Only a 204 ends the sign-in here. A 401 means the server had already ended it, so Octave goes on as after a 204.
// Any other answer leaves the sign-in held and says as truthfully as Octave can why it is still there.
export function signOutOutcome(answer: Answer, online: boolean): SignOutOutcome {
  if (answer.kind === "ok" && answer.status === 204) return { kind: "signed-out" };
  if (answer.kind !== "no-answer" && answer.status === 401) return { kind: "ended" };
  if (answer.kind === "no-answer") return { kind: "failed", problem: online ? "no-answer" : "offline" };
  if (answer.status === 503) return { kind: "failed", problem: "busy" };
  return { kind: "failed", problem: "failed" };
}
