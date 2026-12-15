import assert from "node:assert/strict";
import { test } from "node:test";
import { returnAddress } from "./returnAddress.ts";

// The cases follow jellyscale's validReturnAddress (internal/contract/web_checks.go).
test("a plain path and query come back as they are", () => {
  assert.equal(returnAddress("/", ""), "/");
  assert.equal(returnAddress("/some/prefix/", "?people=3&x=a%20b"), "/some/prefix/?people=3&x=a%20b");
});

test("a query the server would refuse is left out, keeping the path", () => {
  for (const search of ["?note=a|b", "?x=a^b", "?x={}", "?x=`", "?x=a\\b", "?x=%zz", "?x=%4"]) {
    assert.equal(returnAddress("/some/prefix/", search), "/some/prefix/", search);
  }
});

test("a path the server would refuse falls back to the root", () => {
  for (const path of ["//evil.example/", "/\\evil", "/a//b", "/a%2fb", "/a%5Cb", "/api", "/API/v1", "/x/../api/me", "/%61pi/", "/a|b"]) {
    assert.equal(returnAddress(path, ""), "/", path);
  }
});

test("an address over 1,024 bytes keeps only the path, or the root", () => {
  assert.equal(returnAddress("/", `?q=${"a".repeat(1100)}`), "/");
  assert.equal(returnAddress(`/${"a".repeat(1100)}`, ""), "/");
});
