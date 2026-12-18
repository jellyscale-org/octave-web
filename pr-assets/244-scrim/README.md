# Foot scrim in Firefox: evidence for the follow-up change

Evidence only; this branch is never merged. Firefox 159.0 (Playwright build, headless) beside Chrome 158.0.8127.107,
Arch Linux, kernel 7.3.6. The page is the sample-data build, the film fixture paused at 5 s, bar shown, subtitle track on.

Files: `<size>-chrome-firefox-before-after.png` (bottom of the player: Chrome, Firefox before the change, Firefox after),
and the three full frames per size. `probe/probe.mjs` makes the frames, `probe/brightness2.py` measures them (the cue
pixels are the difference between a frame with the track showing and one with it hidden).

## The change

Firefox draws captions inside the video, so the page's foot scrim, a layer over the video, is drawn over them. The
scrim now ends where the bar starts and fades over 4 px, only where the page cannot lift captions
(`@supports not selector(::-webkit-media-text-track-container)`, the test `cuesAbove.ts` already makes; Chrome and
Safari are not matched). The bar itself is untouched: no pixel of the panel region differs from before at 844x390, and
the differences at the other two sizes are a few control icons (rows 642-651 and 714-723), not the scrim.

## Cue brightness, brightest pixel of each row (Chrome 231 is full)

| Size, bar shown | Firefox before | Firefox after |
|---|---|---|
| 1280x720 (rows 530 to 564) | the whole line near 32 | 224, then 231 on every row to the last |
| 844x390 (rows 274 to 294) | 161, 231, 231, 223, 197, 172, 146, 120, 94, 67 | 161, 231 on every row, 198 on the last row |
| 390x844 (rows 492 to 512) | 181 | 157 on the first row, 231 on the middle rows, 156 on the last, as in Chrome (123, 231, 102) |

The brightest 20 cue pixels alone hid the 844x390 dimming before (they read 236, 232, 225, as in Chrome); the lower half
of that line was dimmed by the short layout's 16 px fade. So the short layout, the reference, needed the same change;
the rule applies to every layout. The fade is 4 px, not 16: the caption's last line ends 2 px (844x390) to 5 px
(1280x720) above the bar, and a longer fade would reach it.

## What a viewer sees, for the Product Designer

- Firefox has a hard edge at the bar's top, where Chrome fades over a taller strip (16 px short, 180 px tall). The
  picture above the bar is no longer darkened: at 1280x720 the colors reach the bar at full strength. Captions have
  their outline; the title and controls sit on the solid panel as before.
- At 390x844 the picture ends 313 px above the foot, above the bar. The first version of the change left that black
  strip black with a step to the bar's brown (third panel of `390x844-chrome-firefox-before-after.png`). The scrim now
  starts at whichever is higher, the bar's top or the picture's foot (`--picture-margin`), so the strip is brown as in
  Chrome (fourth panel, `390x844-firefox-final.png`); the fade is the picture's last 4 px, and the caption, 17 px above
  the picture's foot, is clear of it. Cue rows at 390x844 are unchanged by this (157, 231 on the middle rows, 156).
- Until the video's size is known, `--picture-margin` is half the window's height by design, so the scrim is about
  half the height for the first frames (364 px at 1280x720, against 331 px for Chrome's tall scrim; 2 frames on this
  host, `probe/early.mjs`), longer on a slow load.

## Checks

- Firefox, `--workers=1`: `player.spec.ts`, `player-short.spec.ts`, `player-upright.spec.ts`: 83 passed, 32 skipped; after the
  letterbox change `player-short.spec.ts` and `player-upright.spec.ts` again: 16 passed, 18 skipped.
- Not tested: Safari (the rule is expected not to match there, since it has the cue-container pseudo-element; unverified),
  other Firefox versions or platforms, a viewer caption style, forced colors and more-contrast in Firefox (the
  more-contrast rule is written, not run).
