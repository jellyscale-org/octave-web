export type IconName = "add" | "article" | "back" | "caret-left" | "caret-right" | "search" | "account" | "more" | "play" | "check" | "check-fill" | "down" | "alert" | "start-over" | "mark-not-watched" | "subtitles-and-audio" | "sort" | "filter" | "close" | "chosen" | "home" | "home-fill" | "film" | "film-fill" | "show" | "show-fill" | "search-fill" | "clock";

// An error screen's icons are drawn in the page, never fetched: it may show them first after the connection is gone.
// Their paths are those of design/brand/icons/alert.svg and back.svg.
const backPath = "M224,128a8,8,0,0,1-8,8H59.31l58.35,58.34a8,8,0,0,1-11.32,11.32l-72-72a8,8,0,0,1,0-11.32l72-72a8,8,0,0,1,11.32,11.32L59.31,120H216A8,8,0,0,1,224,128Z";
const alertPath = "M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm0,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,216Zm-8-80V80a8,8,0,0,1,16,0v56a8,8,0,0,1-16,0Zm20,36a12,12,0,1,1-12-12A12,12,0,0,1,140,172Z";

export function Icon({ name }: { name: IconName }) {
  if (name === "alert" || name === "back") {
    return (
      <svg className={`icon icon--${name} icon--drawn`} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false">
        <path d={name === "alert" ? alertPath : backPath} />
      </svg>
    );
  }
  return <span className={`icon icon--${name}`} aria-hidden="true" />;
}
