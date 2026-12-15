import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isInScope, mediaScope } from "./linkGuard.ts";

interface Cases {
  links: { link: string; accepted: boolean }[];
  addresses: { link: string; cases: { address: string; allowed: boolean; why: string }[] }[];
}

const cases: Cases = JSON.parse(readFileSync(new URL("../../spec/cases/media-links.json", import.meta.url), "utf8"));

test("a media link is accepted only by the shared rules", () => {
  for (const { link, accepted } of cases.links) {
    assert.equal(mediaScope(link) !== undefined, accepted, link);
  }
});

test("an address is loaded only inside its media link", () => {
  for (const group of cases.addresses) {
    const scope = mediaScope(group.link);
    assert.ok(scope, group.link);
    for (const { address, allowed, why } of group.cases) {
      assert.equal(isInScope(scope, address), allowed, `${address}: ${why}`);
    }
  }
});
