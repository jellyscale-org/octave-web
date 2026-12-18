# Subtitles in Firefox and Safari: placement and look

Branch `pr-assets/244`: evidence only, never merged. The code change is on branch `hankandre/oct244-web` (PR below).

## Versions

| | |
|---|---|
| Firefox | 159.0 (Playwright build `firefox-1572`, BuildID 20261030161113), headless |
| Chrome (comparison) | 158.0.8127.107, headless |
| OS | Arch Linux, kernel 7.3.6-arch1-2 |
| Driver | Playwright 1.65.1; viewport as stated, device scale factor 1, dark scheme |
| Safari | **Not run.** WebKit cannot launch on this host and no Mac or iPhone is available. |

## Method

The app was built with sample data and served by `vite preview`. The film (`#/watch/glasshouse`, 16:9) plays with
subtitles on (key `c`) and is paused inside a cue. Firefox draws captions inside the video, out of the page's reach, so
the drawn cue is found by diffing two screenshots of the same frame, one with the track `showing` and one `hidden`
(`probe/probe.mjs`, `probe/analyze.py`). The picture box is the video's content box (`object-fit: contain`).
"Bar shown" is the paused state; "bar hidden" is the playing state, set on `data-band` after pausing, because a paused
film always shows the bar. Cue extents are text pixels, so the foot of the last line reads about 1 to 1.5 px above its
line box: Chrome's 8% reads as 8.6 to 9.0% by this method, and Firefox is judged against that, not against 8.0.

## Result before the change (Firefox, no foot, no rise)

Firefox keeps the cue at the video element's foot: 5 px above it at 1280x720 (0.7% of the picture), under the bar's
scrim and over the control row when the bar shows; at 390x844 it is drawn at y 824 to 841, **below the picture** (picture
foot 531). Chrome: 8.6 to 9.0% above the picture's foot, and above the bar's top when the bar shows.
Files: `before-firefox/`, `before-firefox.txt`, `before-chrome.txt`.

## Result after the change (cue text pixels, y from the top of the window)

| Size | Bar | Chrome 158 | Firefox 159 |
|---|---|---|---|
| 1280x720 | hidden | 623 to 658 (8.6%) | 623 to 658 (8.6%) |
| 1280x720 | shown | 530 to 564 (panel top 569) | 530 to 564 |
| 844x390 | hidden | 338 to 356 (8.7%) | 337 to 356 (8.7%) |
| 844x390 | shown | 275 to 294 (panel top 296) | 274 to 294 |
| 390x844 | hidden | 493 to 512 (9.0%) | 492 to 512 (9.0%) |
| 390x844 | shown | 493 to 512 (panel top 637) | 492 to 512 |

Files: `after-firefox/`, `after-chrome/`, `after-firefox.txt`, `after-chrome.txt`. Firefox now matches Chrome to
within a pixel at all three sizes: the 8% foot at rest, above the bar while it shows, and at the picture's foot when
letterboxed upright.

Outline look (`looks/`): with no viewer caption style, Firefox draws the same text tone, weight, font and dark edge as
Chrome (`::cue` accepts `text-shadow`, `font-*`, `color` and `background`; MDN lists them under "Permitted
properties": https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Selectors/::cue ).

## The cause and the change

`--subtitle-foot` and the bar's rise are CSS on `::-webkit-media-text-track-container`, which only Chrome and Safari
have. Firefox only had a hold for an open menu. The change (`src/player/cuesAbove.ts`) makes the cues themselves end
where the same `--foot-lift` leaves room, for every cue that rests at the foot, in Firefox only. Cues the file puts at
the top are left alone. A menu now sets `--menu-lift` in every browser, so Firefox's separate menu hold is gone.

Firefox behavior relied on, read in the shipped `vtt.sys.mjs`
(https://searchfox.org/firefox-main/source/dom/media/webvtt/vtt.sys.mjs): the cue container is the video element's
box; with `snapToLines` false, `line` is a share of its height; `lineAlign` "center" ends the box on its line, "end"
centers it (as the code comment already said); colliding cues move down first, then up. MDN: `snapToLines` "a Boolean
indicating if the VTTCue.line property is an integer number of lines, or a percentage of the video size"
(https://developer.mozilla.org/en-US/docs/Web/API/VTTCue/snapToLines); `lineAlign` start, center, end
(https://developer.mozilla.org/en-US/docs/Web/API/VTTCue/lineAlign). MDN does not say where a percentage `line` is
measured from or that Firefox swaps "center" and "end"; those two come from the Firefox source and were confirmed by
the measurements above.

## Differences that remain

1. **The foot scrim dims Firefox's cue while the bar shows (open, needs a design call; predates the change).** The
   scrim is a page layer over the video, and Firefox's cue lives inside the video, so the scrim is drawn over it.
   Chrome's cue container is given a higher layer. Brightest cue pixels (average of the top 20), Firefox vs Chrome
   (236, 232, 225):

   | Size, bar shown | Firefox |
   |---|---|
   | 1280x720 | 32, 23, 14: the text is near invisible |
   | 844x390 | 236, 232, 225: no difference (short layout, thin fade) |
   | 390x844 | 181, 176, 168: the upright fade reaches the line |

   With the bar hidden all sizes are identical. Page styles cannot raise a cue above a sibling layer in Firefox.
   Options for the Product Designer: (a) in Firefox only, end the scrim at the bar's top with a short fade, as the short
   layout's scrim does, so the lifted line sits on clear picture; (b) draw Firefox's subtitles in the page from
   `VTTCue.getCueAsHTML()` above the scrim (larger change; Firefox has no viewer caption style to lose); (c) accept
   that subtitles are dim while the bar shows in Firefox.
2. **The rise is instant in Firefox**; Chrome eases it. The cue API has no easing. Acceptable: nothing is lost, and it
   follows reduced motion by construction.
3. **Cues showing together** all end on the same line; Firefox moves the later one down below it (between the 8% line
   and the picture's foot, and under the bar while it shows), Chrome stacks them upward (`overlap/`). Before the
   change the whole stack sat on the video's foot. Rare in subtitle files; recorded as a shortcut in the code.
4. **Lines a file puts at the top** are left where the file puts them in Firefox; Chrome keeps them clear of the top
   band (`topCues.ts`). Not measured.
5. **Picture in Picture.** Firefox draws cues itself in that window and reads `line` only to sort cues shown together
   (`getOrderedWebVTTCues` in `PictureInPictureChild.sys.mjs`, Firefox 159.0 `omni.ja`); it does not place by `line` or
   `snapToLines`, so the held line cannot land mid-picture there. Octave sets every held cue to the same line, so cues
   shown together keep file order instead of the reversed order used for `auto`; whether that reads differently is
   **unverified** (headless Firefox has no Picture in Picture window).

## Viewer caption style

Not testable in Firefox desktop: the shipped 159.0 preferences hold only `media.webvtt.debug.logging`
(`greprefs.js`) and `media.webvtt.testing.events` (in `libxul.so`), and no caption-style setting turned up in its
settings text. This is a search of one build, not a proof; a `::cue` rule in the viewer's own `userContent.css` is the
only route found and is **unverified**. Decision 126 (Octave's outline unless the viewer chose a style) therefore
always gives Octave's outline in Firefox desktop.

## Checked in Firefox

- Placement at 1280x720, 844x390, 390x844, bar shown and hidden (above).
- Next cue: 12 s of playback across cue boundaries, bar hidden, recorded and scanned frame by frame
  (`probe/flash.mjs`): no frame shows a cue at the default foot. The scan flagged frames 2 and 3 in the default-foot
  rows; both are from before the page loaded (frame 2 a blank page, frame 3 Firefox's "Looking up ..." status bar,
  `overlap/loading-status-frame.png`), not a cue.
- Cues added after captions are on (`probe/late.mjs`, converted-stream fixture, no forced bar state): the track appeared
  only after the caption key was pressed (0 tracks, then 1 track of 15 cues), then one seek. A per-frame loop in the
  page counted 511 frames with an active cue on the showing track and none with `snapToLines` still true.
  Limit: this fixture serves the whole subtitle file at once, so cues arriving piecemeal from a real segmented stream
  are not covered, and the loop reads cue state, not painted pixels.
- Existing and new Firefox specs: the five new tests pass; Chrome and Firefox runs of `player.spec.ts`,
  `player-short-panels.spec.ts` and the two subtitle server specs, filtered to caption, subtitle, menu and sheet
  tests: 122 passed, 22 skipped, 0 failed.

## Not verified

- Safari, entirely (see below). iOS Safari. Firefox on Android, Windows and macOS, and any Firefox other than 159.0.
- Viewer caption styles in any browser here.
- The new Firefox tests were not run against the old code to watch them fail; before the change the caption was
  `line: "auto"`, which the test helper reads as no caption, so they would fail.

## What a person with Safari must check

Safari (macOS and iOS) has `::-webkit-media-text-track-container`, so it is expected to take Chrome's CSS path, not the
new Firefox hold. Nothing here proves it.

1. In the page's console, `CSS.supports("selector(::-webkit-media-text-track-container)")`. `true` means the CSS path;
   `false` means Safari takes the Firefox hold and the Firefox rows above apply, with its drawing engine unmeasured.
2. Resting, bar hidden (play, then Escape or wait): the last line's foot sits 8% of the picture's height above the
   picture's foot. At a 16:9 window, a phone upright (390x844) and a phone on its side (844x390).
3. Bar shown (pause): the lines rise above the bar's top and are not covered by it or by its scrim, and come back down
   when the bar hides.
4. Subtitles and audio menu or sheet open: the lines sit above it.
5. Outline look with no caption style chosen: the text tone, the heavier weight and the thin dark edge, no box.
6. The same with a caption style chosen in the system (macOS: System Settings, Accessibility, Captions; iOS: Settings,
   Accessibility, Subtitles & Captioning): the viewer's style wins property by property, and a property left on default
   keeps Octave's value.
7. A cue the file puts at the top (for example `line:0`) stays on screen and clear of the top band while the bar shows.
8. On iPhone, whether playback uses the page's player or native full screen; page styles do not reach a native one.
9. Record the Safari and OS versions with the screenshots.

## Files

`before-firefox/`, `after-firefox/`, `after-chrome/`: one screenshot per size and bar state (cue showing).
`looks/`: Chrome (top) and Firefox (bottom) cue crops at 3x. `overlap/`: two simultaneous cues and a two-line cue.
`probe/`: the scripts (run from the repository root against a `vite preview` of a sample-data build; paths are relative).
