# The pinned server contract

`contract.json` is the document jellyscale serves for `v1`: OpenAPI 3.1 with its operations, example answers, refusal reasons and next actions. It is byte-for-byte the server's joined document at the commit in `source.json`, not a hand-written copy.

jellyscale keeps the fragments named in `source.json` under `internal/contract/v1/` and joins them at start.

To pin a new commit, change `source.json` or pass the commit to `node tools/update-contract.mjs <commit>`. The script fetches the fragments, joins them as jellyscale does and rewrites `contract.json`. `pnpm generate` then regenerates the checked-in models; CI fails when one is stale.

`fixtures/subtitles/` holds the server-free answers jellyscale publishes for picture subtitles, copied from the same commit: playback answers, an identity that lists them, refusals and the cases that pair them. Replace them with the pin.

The generator supports objects with properties or a map of values, arrays, strings, booleans, whole numbers, numbers, references to another model, a string that may be null, a whole number that may be null, a number that may be null, a list that may be null a reference that may be null, an object's `oneOf` of required fields, and a conditional `oneOf` that pins a field to a constant in each branch and forbids every companion field of the other branch in a branch, whose fields stay optional; a string's pattern, format, enum or length, a whole number's minimum or format and a number's minimum or maximum are not enforced. It stops on any other schema construct, so a new pin that needs one needs generator support first.

The sets of reasons, actions, operations and fields are open. Generated models keep their wire names as strings; the app must treat a value they do not know as the contract says, never as an error. The generated lists of actions and reasons name the values in this pin only; they do not close the sets, so an unknown reason stays a string and an unknown action takes the contract's fallback. Because those sets are open, `reason` and `action` never keep a single value as a constant. A name that means one thing in every model keeps its value as a constant; a name that means something else in another model, such as a title's kind, has no single value and is left out.
