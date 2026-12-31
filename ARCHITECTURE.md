# Architecture

## Layout

- `src/`: the app. `e2e/` and `budgets/`: its browser tests and speed checks. `release/`: the release build and image.
- `design/`: design tokens, words, brand and fonts, the source of the generated files in `src/` and `public/`.
- `spec/contract/`: the pinned server contract. `spec/cases/`: written rules with test cases.
- `tools/`: the generator and the repository's checks.
- Keep the commands and test setup in `README.md`.

## Domains

- Contract: the pinned server contract and how to read it.
- Session (core): the server, who is signed in, the credential, and the signed-in network path.
- Playback (core): one viewing, from Play to stop, and its reports to the server.
- Player (core): the platform's video engine; it shows the picture and reports what happened.
- Catalog: what the viewer browses, and their place in it as the server gives it.
- Design language: tokens, words and component rules.
- App shell: the app's screens, navigation and input.
- Distribution: builds, signing and releases.

## Dependency rules

- Depend only this way: App shell to Catalog, Playback and Session; Catalog and Playback to Session; Playback to Player through its interface.
- Session, Playback and Catalog may read Contract; App shell may construct Player and show its picture.
- Keep Contract free of requests, platform APIs and credentials.
- Let only Session hold the account credential; give other domains no way to read it.
- Fetch public pictures through Session's client, without the credential.
- Treat a temporary picture link like a media link.
- Give Player a media link, track choices and a start position; let it know nothing of accounts or titles, and call no API.
- Let the server decide every rule that must give the same answer in each app: what plays and what it falls back to, what continues and what is next, what is watched, what a list or Home holds and in what order, and what a viewer may see. Show its answer; don't work it out again.
- Keep in the app only what needs the device, must answer at once, must work without the server, or guards against a wrong answer from it; and drawing, input, wording and translation.
- When the server doesn't answer such a rule yet, ask for it before writing it here. If the app can't wait, mark the code as temporary and say which answer replaces it.
- Construct clients, stores and engines only where the app starts.

## Sharing

- Share no code with the other Octave apps; share only `DESIGN.md`.
- Generate contract models, design tokens and words from `spec/contract/` and `design/`; check generated files in, fail CI when one is stale, and never edit one by hand.
- Implement every rule in `spec/cases/` and run its cases.
