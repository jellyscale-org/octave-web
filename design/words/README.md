# Words

`vocabulary.en.json` and `reasons.en.json` are the source. `tools/generate.mjs` writes `src/words.ts` from them: one typed function per key, with the plural, select and number forms resolved in the browser.

`time-left.en.json` and `episode-labels.en.json` hold the expected words for those formats. `server-name-vectors.json` holds the server-name cases.

Server reason and action keys match the pinned contract. Server entries marked `workingName` remain for approved design states whose contract names are not known. An entry with `use` reuses another entry's approved words, with any field it sets itself; `octave.unknown-reason` is the general message for an unknown reason. `generate.mjs --check` fails when a contract reason or action has no words. Apostrophes in the source are typographic: ICU reserves `'` for quoting. Adding an ASCII one fails generation.
