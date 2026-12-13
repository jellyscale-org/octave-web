export type IconName = "add" | "article" | "back" | "caret-left" | "caret-right" | "search" | "account" | "more" | "play" | "check" | "down" | "alert" | "hidden" | "start-over" | "mark-not-watched" | "subtitles-and-audio" | "sort" | "filter" | "close" | "chosen";

export function Icon({ name }: { name: IconName }) {
  return <span className={`icon icon--${name}`} aria-hidden="true" />;
}
