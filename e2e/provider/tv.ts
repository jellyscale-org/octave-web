import { expect, type APIRequestContext } from "@playwright/test";
import { createHash, randomBytes } from "node:crypto";
import { settings } from "./settings.ts";

// A stand-in for a TV, test-only: the contract's startTvSignIn and finishTvSignIn, as the Android TV app calls them.
export interface WaitingTv {
  code: string;
  approveAt: string;
  verifier: string;
}

const operation = (path: string) => new URL(`api/v1/${path}`, settings.baseUrl).href;
// The server may hold finishTvSignIn for 20 seconds before it answers that the TV still waits.
const answerTimeout = 35_000;

export async function startTv(request: APIRequestContext, name: string): Promise<WaitingTv> {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const answer = await request.post(operation("tv-sign-ins"), { data: { app: "android-tv", challenge, name }, timeout: answerTimeout });
  expect(answer.status(), "startTvSignIn answers 201").toBe(201);
  const { code, approveAt } = await answer.json();
  return { code, approveAt, verifier };
}

// Asks as the TV does until the person's approval lands; gives back only what the device became, never the credential.
export async function collectTv(request: APIRequestContext, tv: WaitingTv): Promise<{ app: string; name: string | null; credentialSent: boolean }> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const answer = await request.post(operation("tv-sign-ins/finish"), { data: { code: tv.code, verifier: tv.verifier }, timeout: answerTimeout });
    if (answer.status() === 201) {
      const { credential, device } = await answer.json();
      return { app: device.app, name: device.name, credentialSent: typeof credential === "string" && credential.length > 0 };
    }
    expect(answer.status(), "finishTvSignIn waits with 202 until approved").toBe(202);
    const { pollAfter } = await answer.json();
    await new Promise((resolve) => setTimeout(resolve, Math.max(1, Number(pollAfter) || 5) * 1000));
  }
  throw new Error("The TV's sign-in was not collected within a minute of Approve.");
}
