# Octave Web

Octave is a client for [jellyscale](https://github.com/jellyscale-org/jellyscale). This repository holds the web app.

A single-page app: React, React Aria Components, Vite and TypeScript.

## Commands

You need mise 2026.12.7 or newer and installed Google Chrome and Playwright's Firefox (`pnpm exec playwright install firefox`; set `PLAYWRIGHT_SKIP_BROWSER_GC=1` to keep other projects' browsers). Install the tools with `MISE_LOCKED_SCOPES=project mise install --locked`: that reads the pins in `mise.toml` and the checksums in `mise.lock`, and the scope keeps tools from your global config out of the project's lockfile. Run the commands below in an activated shell or through `mise exec --`.

| Command | What it does |
|---|---|
| `pnpm install` | install what the lockfile pins |
| `pnpm dev` | development server; the policy is **not** applied |
| `pnpm check` | type check, lint, the link-guard cases, release build |
| `pnpm films` | make the player's test films (needs ffmpeg) |
| `pnpm e2e` | the app and the policy in Chrome and Firefox |
| `pnpm budgets` | first-load size; lab Core Web Vitals in Chrome |
| `pnpm build && pnpm preview` | the release build under the policy |

`pnpm e2e` and `pnpm budgets` serve on ports 4173–4177 of this machine; 4177 is `e2e/fake/server.ts`, a local fake of the contract's web sign-in that serves the release build. Set `OCTAVE_E2E_PORT_BASE` (default 4173) to shift all five ports together, so two checkouts can run at once. Most specs run as a browser that goes straight to its one sample person; the Who's watching? specs start from an empty, shared browser.

### Provider mode

`e2e/provider/` runs web sign-in, restore, sign-out with a fresh login, the plain-http refusal and one TV approval against a running jellyscale and its real identity provider. It starts no server, and `pnpm e2e` never collects it. Everything comes from the environment; never commit an account or password:

| Variable | What it is |
| --- | --- |
| `OCTAVE_E2E_BASE_URL` | the server's address, which serves Octave Web |
| `OIDC_PROVIDER` | a name for the rows; `keycloak`, `zitadel` and `fake` choose starting selectors |
| `OIDC_PROVIDER_URL` | the provider's address: any page under it is the provider's |
| `OIDC_USERNAME`, `OIDC_PASSWORD` | the test account at the provider |
| `OIDC_USERNAME_SELECTOR`, `OIDC_PASSWORD_SELECTOR`, `OIDC_SUBMIT_SELECTOR`, `OIDC_CONSENT_SELECTOR`, `OIDC_REAUTH_SELECTOR` | replace a preset's selector; the reauth selector is a control to press on an account picker or a fresh-login page |
| `OCTAVE_E2E_RESULTS_DIR` | where evidence goes; by default `e2e-evidence/<provider>-<time>/` |

Run `pnpm exec playwright test --config e2e/provider/playwright.config.ts --workers=1` with them set. Each requirement gets numbered screenshots in its own folder, with any TV code covered; `log.jsonl` has every answer with each parameter's value redacted; `results.json`, and the `EVIDENCE_ROW` lines printed, give one row per requirement: provider, scheme, passed, failed or not-run, notes and screenshots. A test fails if anything secret it learned reached the log. The TV's side is a test-only stand-in (`e2e/provider/tv.ts`) that calls the server's TV sign-in operations.

## Layout

- `src/`: the app. `e2e/` and `budgets/`: its browser tests and speed checks. `release/`: the release build and image.
- `design/`: the design tokens, words, brand and fonts. `tools/generate.mjs` turns them into `src/tokens.css`, `src/fonts.css`, `src/words.ts`, `src/breakpoints.generated.ts` and `public/`; `pnpm generate` writes them, and CI fails when one is stale. Never edit a generated file by hand.
- `spec/contract/`: the pinned jellyscale contract, from which `src/contract/models.ts` is generated ([how to pin a new one](spec/contract/README.md)).
- `spec/cases/`: the behavior rules the app implements, with their test cases ([rules](spec/cases/README.md)).
- `tools/`: the generator and the American English and spacing checks, run by `pnpm lint`; `node --test tools/*.test.mjs` tests them.

## The build

- `dist/` uses relative asset addresses, so one build serves `/` or a prefix; file names are hashed. There is no service worker.
- Relative addresses resolve only from the app's own folder. Routes use the URL hash, so one build serves `/` or a prefix without server routing, with one exception: a TV names `{the server's address}/tv` as the page to approve it, so whatever serves Octave Web must answer `/tv` (beside `index.html`) with `index.html` and the same headers. `pnpm preview` and the fake server do. The page opens at the `#/tv` route.
- The tests' probe page is built apart, into `dist-probe/`; a release holds no debug page.
- Sample titles and written art live in `src/data/sample.ts`. They ship only in the dev server or a build made with `VITE_SAMPLE_DATA=true`; `pnpm e2e` and `pnpm budgets` make such a build. A plain `pnpm build` removes the module, checked against `dist/` after building.
- No React Aria component that announces is used: its `innerHTML` assignment is refused by Trusted Types, and no default policy is created. Search uses a native combobox and a plain throttled status element.
- Recent searches last for this open app only, each person's apart. `src/data/preferences.ts` is the one storage boundary: it validates and persists only single-key shortcuts, autoplay, the skip step, the separate Films and Shows sorts, filters and Finish by, and for Who's watching? the account id this browser goes straight to and whether that person's history was last hidden. Nothing else of anyone's is stored but the place each tab was left in, kept apart for each profile by its id: its scroll and the key of the control that had focus, never a name or an address, and signing out clears every one. `/` focuses Search while single-key shortcuts are on.
- Who's watching? (`src/data/who.ts`) is shown only to someone signed in. A release build signs in only through the server's web sign-in (`src/signIn/`); without a server it shows the sign-in screen at every address, and pressing Sign in says the server couldn't do it. A sample build signs in one invented person without a server; `?people=3` before the # signs in three. Each history entry carries a random id for the choice it was made under (`src/data/entries.ts`): stamped as Octave writes it, or, for an address typed in the page, noted from the browser's Navigation API as it arrives. An entry with no id, or another choice's, draws Home; with nobody signed in, nothing is checked.

## A release

`release/build.sh TAG OUT_DIR` builds the tag's committed files, with no sample data, test films or probe page, into `octave-web-TAG.tar.gz` and its `.sha256`. Building the same tag again gives the same digest. The archive also holds `octave-web/browsers.json`: the floor query and the exact minimum Chrome, Firefox, Safari and Edge versions it resolved from that tag's date. A build fails when shipped code uses an API outside that floor.

Pushing a `web-v*` tag runs it in `.github/workflows/web-release.yml`, attaches both to the tag's release, and publishes `ghcr.io/jellyscale-org/octave-web:VERSION` for linux/amd64 and linux/arm64, built by `release/Dockerfile` from that same archive; `web-v0.1.0` gives `ghcr.io/jellyscale-org/octave-web:0.1.0`. There is no `latest`: name the version you deploy. A pull request that changes the release builds the archive and the image and publishes nothing. The archive holds `octave-web/site/`, the files to serve, and `octave-web/headers`, the `Name: value` headers to send with every reply outside `/api`.

To serve it on jellyscale's host name, as jellyscale's operating notes allow:

- Serve `site/` at every path outside `/api`, with every header in `headers`. Answer `/tv` and any other address that is not a file with `site/index.html`, with the same headers.
- Pass everything under `/api` to jellyscale unchanged: its path, query and headers, including `Cookie`, `Origin`, `Referer`, `Sec-Fetch-Site`, `Jellyscale-Page-Key`, `Range` and `If-Range`, and its replies' `Set-Cookie`. Don't cache `/api`, don't add `Access-Control-*` headers, and don't put Octave Web's headers on `/api` replies. The proxy may end HTTPS and rewrite `Host`.
- Serve nothing else on that host name.

`release/Dockerfile` is a pinned Caddy on a distroless base, with no shell, that serves `site/` this way on port 8080, as any non-root user, with a read-only root filesystem and no setting; `/api` answers 404. It compresses replies with zstd or gzip, and logs no requests: an error is logged without its address or headers. Put HTTPS and the `/api` routing in front of it, such as a Kubernetes ingress that sends `/api` to jellyscale. The image's timestamps come from the tag's commit, so rebuilding a tag gives the same image digest.

```sh
cp octave-web-TAG.tar.gz release/
docker build --build-arg ARCHIVE=octave-web-TAG.tar.gz -t octave-web release
docker run -p 8080:8080 --read-only --user 10001 octave-web
```

Without such a proxy, set `JELLYSCALE_ADDRESS` (a scheme, host and optional port, such as `http://jellyscale:8420`) and the image passes `/api` to it itself, streamed, with the client's own forwarding headers and none of its own. An address of any other form does not stop the container: each `/api` request answers 502 and logs an error naming the problem.

```sh
docker run -p 8080:8080 --read-only -e JELLYSCALE_ADDRESS=http://jellyscale:8420 octave-web
```

## Security rules

- `security-policy.ts` is the Content-Security-Policy. Whatever serves a release must send it as a header; `pnpm preview` does.
- Lint (`eslint.boundary.js`) forbids network calls, workers, storage, messages to other tabs and HTML injection in app code, and `eslint-disable` comments are ignored. The storage exceptions are bare `localStorage` in `src/data/preferences.ts`, in `src/data/keptColors.ts` and in `src/data/tabPlaces.ts`, and bare `localStorage` and `sessionStorage` in `src/signIn/pageKey.ts`, the only module that keeps the sign-in's page key; even there, member access such as `window.localStorage` stays refused. Only that module may name the `octave.web.sign-in` storage entries, and only the sign-in's client, arrival, session and TV approval modules may import it. The one tab-message exception is `BroadcastChannel` in `src/data/otherTabs.ts`, which sends only "hide" or "ask". It catches mistakes; the policy is what the browser enforces.
- `src/signIn/client.ts` is the one network client for the server: same origin only (`mode: "same-origin"`), `redirect: "error"`, a 3xx or status 0 read as no answer, the page key read from storage for each request and sent only as `Jellyscale-Page-Key`, and nothing logged. The player's media client (`src/player/mediaFetch.ts`) is the other exception and never sends the key or the cookie.
- Signing in follows jellyscale's twelve web steps: a new page key and state per sign-in in the tab's `sessionStorage`, a same-tab navigation to `/api/v1/sign-in/web`, the returned fragment read and removed by `src/signIn/arrival.ts` before anything else runs, the code sent once and only for this tab's own state, a two-tab mark, sign-out and an ended sign-in that clear everything and reload the page, and `me` before drawing a page restored from the back-forward cache. The page asked for is kept beside the pending sign-in, because the return address can't carry the app's hash route; the return address itself follows jellyscale's `validReturnAddress` rule (`src/signIn/returnAddress.ts`), leaving out a query it would refuse. A signed-out message never says why a sign-in ended. Lint also refuses `import()` of the page-key module and any `import()` whose module isn't a plain string.
- Approving a TV (`src/signIn/tvApproval.ts`, `src/pages/ApproveTv.tsx`): the code comes from `/tv#code=`, `/tv?code=` or typing. `src/signIn/arrival.ts` keeps it in the tab's `sessionStorage` for ten minutes at most and takes it out of the address before anything else runs; it is never logged. Approve is a trip to `/api/v1/sign-in/web?approve=CODE` whose challenge is the signed-in page key's, kept by state as a sign-in's is; the return's `#proof=` is read and removed the same way and sent once, in `approveTvSignIn`'s body, never stored. How the approval ended is kept in the tab, so a reload shows it again without sending anything. Decline sends nothing.
- `index.html` sets `no-referrer`; whatever serves a release must also send `Referrer-Policy: no-referrer`, as `pnpm preview` does. Server requests send only the origin as their referrer, so the server's origin check holds.

## The player

- `src/player/` loads only when a title is opened; hls.js is a further chunk, fetched only for a stream. `pnpm budgets` counts what `index.html` names as the first load and lists later chunks apart.
- `src/player/linkGuard.ts` follows `spec/cases/media-links.json`; `pnpm test` runs those cases.
- A release build plays a server's film or episode as it is (`src/player/playbackSession.ts`): Play with a statement of only what this browser says it decodes (`src/player/deviceStatement.ts`), `choosesAudio` false; reports at the interval Play gives in every state (sooner when the server's silence window needs it, and never leaving a gap past 45 s); Play again from the last position after any end; the end when the viewer leaves. A version the browser fails on while its link still answers is named in `cannotPlay`, kept for the open app only. The fake server in `e2e/fake/server.ts` serves the same operations and an MP4 test film.
- Test films come from `pnpm films` (ffmpeg, VP9 and Opus) into `e2e/films/out/`, which is not committed; a sample build copies them to `dist/films/`.

## Read next

- [PRODUCT.md](PRODUCT.md): what Octave is
- [DESIGN.md](DESIGN.md): the design philosophy every Octave app shares
- [ARCHITECTURE.md](ARCHITECTURE.md): how this app is built
- [AGENTS.md](AGENTS.md): how the work is done
- [SECURITY.md](SECURITY.md): reporting a vulnerability

## License

Octave is free software under the [GNU General Public License, version 3](LICENSE).
