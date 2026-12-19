# Design

Octave's design language is **Immersive**. Its root is `octave-docs: docs/design/`, which holds the foundations, the components, each platform's rules, the reference screens (viewable offline) and the decision log. This file adapts that root to the apps in this repository.

- **The sections "Immersive", "One family" and "Voice"** are shared. They are identical in every Octave repository and change only together with the root.
- **"This repository"** is this app's own adaptation. It may change on its own, as long as it stays within the shared rules. Record each such change in the root's decision log.

## Immersive: the picture is the room

Octave shows someone's own library of films and shows, mostly in the evening with the lights down. The artwork leads, and Octave's own interface steps back until it's needed.

- **The picture is the room.** A title's picture fills the screen behind its page and behind Home's lead. Around it, the ground takes a deep tone of that title's color. Words always sit on a scrim that keeps them readable.
- **Dark only.** There is no light appearance.
- **Fewer, larger things.** Big posters and stills, little chrome, and one obvious next step on every screen.
- **Every poster is captioned.** Its title and year sit beneath it.
- **Rose means here and now:** focus, your place in a title, the play disc, and the selected tab or filter. On the TV a chosen filter takes the text tone instead. Nothing decorative is rose.
- **Focus is a rose ring with a slight lift.** Pictures grow a little (1.08) and buttons less (1.04). Nothing else moves.
- **Type:** Geist for everything, and Geist Serif only for a title set large.
- **Icons:** Phosphor, the regular weight at rest, and the fill weight for what is current or selected and for Play and Pause. Every icon has a name.
- **Calm.** Nothing moves, plays or reorders unless the viewer asked. Honor reduced motion.

## One family, native on each device

You can tell the apps are related, but they aren't the same app.

- **Shared:** the look above, the Resume button ("Resume Storm Signal", then "Season 2, episode 4 · 38 min left, ends at 10:20 PM"), captioned posters, the single-choice watch filter (All, Not watched yet, In progress), icon-only players, the voice, and the same name and icon for each thing.
- **Each device follows its own conventions for how things work:**
  - **TV:** a slim icon rail at the left edge.
  - **Phones:** a bottom tab bar, with Filter and sort in thumb reach.
  - **Web:** a light top bar over the picture.
- **Follow the device's settings** for text size, contrast, motion and captions. Every screen works at the default text size; larger sizes are best effort.

## Voice

Like a friend who runs the film club: knows the films, speaks plainly, never fusses.

- Sentence case, no exclamation marks, no "sorry".
- Say what happened, then what happens next. Never blame the viewer.
- Buttons are verbs that keep their name.
- No machinery in the main sentence: no error codes, HTTP, tokens or codecs.
- Words that come from the server (titles, names, notes) are shown as plain text and never interpreted.
- American English.

## This repository: Octave for the web

- **Covers:** Octave Web in desktop and phone browsers, plus the server's administration pages.
- **Canonical sources:** the [PRD](https://linear.app/jellyscale/document/prd-octave-first-release-android-tv-and-web-f1d05c2951f1) decides what the first release holds, and `octave-docs: docs/design/` ([GitHub](https://github.com/jellyscale-org/octave-docs/tree/main/docs/design)) decides how it looks. Where this section and those differ, they win.
- **Navigation:** a light top bar over the picture, with a small wordmark, Home, Films and Shows, and the account. The first release has no Search. Its rules are in the root's `platforms/web.md`.
  - Under 600 px wide, the top bar gives way to the phone's floating tab bar (Home, Films and Shows), and list pages put their sort, or Filter and sort, in thumb reach.
- **Input:** mouse, keyboard and touch. Everything works by keyboard alone, nothing exists only on hover, and focus shows the rose ring.
  - On the web, focus doesn't lift.
- **Sizes:** targets are at least 24 px with a pointer and 44 px for touch. Body text is 16–17 px, with a 13 px floor.
- **Tokens:** this app keeps its own copy of the design values in `design/tokens/`, which follows the root's foundations.
- **Reference screens:** the web's screens are listed in the root's `screens.md`, with their pictures in `reference/`. A picture that shows Search, or the top bar under 600 px wide, is not current for the first release; the rules in the root's pages win.
