import type { To } from "react-router";
import type { DisplayTitle, Episode, Season } from "../data/display.ts";
import { placeEpisode } from "../data/display.ts";
import { watchControlsOffered } from "../data/browse.ts";
import { serverCan } from "../data/home.ts";
import type { ViewerValue } from "../data/viewer.tsx";
import { words } from "../words.ts";

export interface MenuTarget {
  title: DisplayTitle;
  season?: Season;
  episode?: Episode;
  key: string;
  watched?: boolean;
  onContinue?: boolean;
  // A Continue watching card for a show acts on the episode it names.
  standsForEpisode?: boolean;
  hasPlace?: boolean;
  showDetails?: boolean;
  afterRemove?: () => void;
}

export type MenuAction = "remove" | "mark" | "details" | "openNewTab" | "resume" | "startOver" | "clear";

export interface MenuItem {
  action: MenuAction;
  label: string;
  to?: To;
  external?: boolean;
}

export function detailsPath(target: MenuTarget): To {
  const current = target.episode ? undefined : placeEpisode(target.title);
  const season = target.season ?? (target.episode ? undefined : current?.season);
  if (season && target.title.seasons && target.title.seasons.length > 1) {
    return { pathname: `/title/${target.title.id}`, search: `?season=${season.number ?? "specials"}` };
  }
  return `/title/${target.title.id}`;
}

export function watchPath(target: MenuTarget, fromStart = false): To {
  const season = target.season ?? (target.episode ? undefined : placeEpisode(target.title)?.season);
  const episode = target.episode ?? (season ? undefined : placeEpisode(target.title)?.episode);
  const search = new URLSearchParams();
  if (episode) {
    search.set("season", String(season?.number ?? "specials"));
    search.set("episode", String(episode.number));
  }
  if (fromStart) search.set("start", "beginning");
  return { pathname: `/watch/${target.title.id}`, search: search.size ? `?${search}` : "" };
}

// One order, everywhere: what does not apply is left out, and nothing shows disabled.
export function menuItems(target: MenuTarget, viewer: ViewerValue): MenuItem[] {
  const items: MenuItem[] = [];
  const watched = viewer.isWatched(target.key, target.watched);
  const hasPlace = viewer.hasPlace(target.key, target.hasPlace);
  const onContinue = viewer.isOnContinue(target.title.id, target.onContinue ?? false);
  // The first release hides every watched control: no place kept, nothing marked, nothing removed from Continue watching.
  if (watchControlsOffered && onContinue && serverCan.placeActions) {
    items.push({ action: "remove", label: words["action.removeFromContinue"]() });
  }
  const cardEpisode = target.standsForEpisode && onContinue && placeEpisode(target.title) !== undefined;
  const canBeMarked = target.title.kind === "film" || target.episode !== undefined || cardEpisode;
  if (watchControlsOffered && canBeMarked && serverCan.placeActions && (serverCan.keepPlaceWhenMarking || !hasPlace)) {
    items.push({ action: "mark", label: watched ? words["action.markNotWatched"]() : words["action.markWatched"]() });
  }
  if (target.showDetails) {
    items.push({ action: "details", label: words["action.details"](), to: detailsPath(target) });
    items.push({ action: "openNewTab", label: words["action.openInNewTab"](), to: detailsPath(target), external: true });
  }

  const current = target.episode && target.season
    ? { season: target.season, episode: target.episode }
    : placeEpisode(target.title);
  if (current) {
    const values = { season: current.season.number ?? "specials", episode: current.episode.number };
    items.push({
      action: "resume",
      label: hasPlace ? words["action.resumeEpisode"](values) : words["action.playEpisode"](values),
      to: watchPath(target),
    });
  } else {
    items.push({
      action: "resume",
      label: hasPlace ? words["action.resume"]() : words["action.play"](),
      to: watchPath(target),
    });
  }
  if (watchControlsOffered && hasPlace) {
    items.push({ action: "startOver", label: words["action.startOver"](), to: watchPath(target, true) });
  }
  if (watchControlsOffered && hasPlace && serverCan.placeActions) {
    items.push({ action: "clear", label: words["action.clearPlace"]() });
  }

  return items;
}
