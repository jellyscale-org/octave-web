import type { DisplayTitle } from "../data/display.ts";

// The title for the eye alone, over the words of a stage whose picture shows it: seen while that picture isn't there,
// and its place kept after. The heading beside it, unseen, names the title to a screen reader throughout.
export function PrintedTitle({ title }: { title: DisplayTitle }) {
  if (!title.art?.lettered) return null;
  return <p className="title-card__name title-card__printed" aria-hidden="true">{title.name}</p>;
}
