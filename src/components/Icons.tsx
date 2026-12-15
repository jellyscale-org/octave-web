export type IconName = "add" | "article" | "back" | "caret-left" | "caret-right" | "search" | "account" | "more" | "play" | "check" | "down" | "alert" | "hidden" | "start-over" | "mark-not-watched" | "subtitles-and-audio" | "sort" | "filter" | "close" | "chosen" | "home" | "home-fill" | "film" | "film-fill" | "show" | "show-fill" | "search-fill";

// The alert icon is drawn in the page, never fetched: an error screen may show it first after the connection is gone.
// Its path is design/brand/icons/alert.svg's.
const alertPath = "M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm0,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,216Zm-8-80V80a8,8,0,0,1,16,0v56a8,8,0,0,1-16,0Zm20,36a12,12,0,1,1-12-12A12,12,0,0,1,140,172Z";

export function Icon({ name }: { name: IconName }) {
  if (name === "alert") {
    return (
      <svg className="icon icon--alert" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false">
        <path d={alertPath} />
      </svg>
    );
  }
  return <span className={`icon icon--${name}`} aria-hidden="true" />;
}
