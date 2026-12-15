import { expect } from "@playwright/test";
import { recordRequests } from "../signIn.ts";
import { throughProvider } from "./provider.ts";
import { settings } from "./settings.ts";
import { collectTv, startTv } from "./tv.ts";
import { apiPath, signIn, test } from "./test.ts";

// A TV signed in from a browser signed in here: the TV's side is the test-only stand-in in tv.ts, through the server's
// own code operations; the browser's side is Octave's approval page and a fresh login at the provider.
test("a browser signed in here approves a TV's code after a fresh login, and the TV collects its sign-in", {
  annotation: { type: "requirement", description: "tv-approval" },
}, async ({ page, request, evidence }) => {
  await signIn(page, evidence);
  const tvName = "Octave test TV";
  const tv = await startTv(request, tvName);
  evidence.secret(tv.code);
  evidence.secret(tv.code.replace("-", ""));
  expect(new URL(tv.approveAt).origin, "the TV is sent to this server's own address").toBe(new URL(settings.baseUrl).origin);

  const sent = recordRequests(page);
  await page.goto(`${tv.approveAt}#code=${tv.code}`);
  const question = page.getByRole("heading", { level: 1, name: "Approve this device?" });
  const trip = await throughProvider(page, evidence, "approve", question);
  evidence.note("provider-pages", trip.pages);
  evidence.note("password-asked", trip.passwordAsked);
  // A provider with a password field asked for it again, though the browser was signed in.
  if (settings.selectors.password) expect(trip.passwordAsked).toBe(true);
  await expect(question).toBeVisible();
  await evidence.shot(page, "approve-question");

  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: /is signed in$/ })).toBeVisible();
  await evidence.shot(page, "approved");

  // One approval, with a proof that went only in its body.
  const approvals = sent.filter((each) => each.method === "POST" && new URL(each.url).pathname.includes(apiPath("tv-approvals/")));
  expect(approvals).toHaveLength(1);
  const proof: string = JSON.parse(approvals[0]?.body ?? "{}").proof ?? "";
  evidence.secret(proof);
  expect(proof).not.toBe("");
  expect(sent.some((each) => each.url.includes(proof))).toBe(false);

  const device = await collectTv(request, tv);
  expect(device).toEqual({ app: "android-tv", name: tvName, credentialSent: true });
  evidence.note("tv-collected", true);
});
