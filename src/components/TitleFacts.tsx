import { useId } from "react";
import { initials, type TitleFacts } from "../data/titleFacts.ts";
import { isolate } from "../data/untrusted.ts";
import { words } from "../words.ts";
import { useTabBar } from "./TabBar.tsx";

// What a server's enrichment adds to a title's page, all read-only text: no focus stops and no links.

// The genres beneath the title, as quiet chips.
export function GenreChips({ genres }: { genres: readonly string[] }) {
  if (genres.length === 0) return null;
  return (
    <ul className="genre-chips" aria-label={words["details.genres"]()}>
      {genres.map((genre, index) => <li className="genre-chips__chip" key={index}>{isolate(genre)}</li>)}
    </ul>
  );
}

// One person as a quiet pill: their initials on a disc, their name, and the role of a director or creator.
function PersonPill({ name, role }: { name: string; role?: string }) {
  const letters = initials(name);
  return (
    <li className="person-pill">
      {letters && <span className="person-pill__disc" aria-hidden="true">{letters}</span>}
      <span className="person-pill__name">{isolate(name)}</span>
      {/* Heard apart from the name; a flex item's space takes no room. */}
      {role && <> <span className="person-pill__role">{role}</span></>}
    </li>
  );
}

// The server names no portraits, so the cast and the director, or a show's creator, are initials and names, never empty
// pictures: pills, and under 600 px one row of discs swiped sideways, which the keyboard scrolls once it has focus.
function CastAndCrew({ director, creator, cast }: Pick<TitleFacts, "director" | "creator" | "cast">) {
  const headingId = useId();
  const narrow = useTabBar();
  const crewed = Boolean(director || creator);
  if (!crewed && cast.length === 0) return null;
  return (
    <section className="title-people" aria-labelledby={headingId}>
      <h2 className="title-facts__heading" id={headingId}>{crewed ? words["heading.castAndCrew"]() : words["heading.cast"]()}</h2>
      <ul className="title-people__list" tabIndex={narrow ? 0 : undefined} aria-labelledby={narrow ? headingId : undefined}>
        {director && <PersonPill name={director} role={words["details.director"]()} />}
        {creator && <PersonPill name={creator} role={words["details.creator"]()} />}
        {cast.map((name, index) => <PersonPill name={name} key={index} />)}
      </ul>
    </section>
  );
}

// The facts the rest of the page doesn't say, side by side: who directed or created it and its studio. Under 600 px they
// are rows under their own heading.
function DetailsStrip({ director, creator, studio }: Pick<TitleFacts, "director" | "creator" | "studio">) {
  const headingId = useId();
  const narrow = useTabBar();
  const columns = [
    { label: words["details.directedBy"](), value: director && isolate(director) },
    { label: words["details.createdBy"](), value: creator && isolate(creator) },
    { label: words["details.studio"](), value: studio && isolate(studio) },
  ].filter((column) => column.value);
  if (columns.length === 0) return null;
  const list = (
    <dl className="title-details">
      {columns.map((column) => (
        <div className="title-details__column" key={column.label}>
          <dt>{column.label}</dt>
          <dd>{column.value}</dd>
        </div>
      ))}
    </dl>
  );
  if (!narrow) return list;
  return (
    <section className="title-details-section" aria-labelledby={headingId}>
      <h2 className="title-facts__heading" id={headingId}>{words["action.details"]()}</h2>
      {list}
    </section>
  );
}

interface TitleCreditsProps {
  facts: TitleFacts;
  // Something on the page came from the server's enrichment, so the page says where its facts and pictures come from.
  sourced: boolean;
  // The stage already shows the whole description, so a phone doesn't say it again here.
  saidOnStage?: boolean;
}

// Under 600 px the stage keeps two lines of the description, so the whole of it is the first thing below the stage; the
// stage's copy is for the eye only, so a screen reader hears it once, here.
function WholeDescription({ description }: { description: string }) {
  return <p className="title-facts__description">{isolate(description)}</p>;
}

// Below the title's stage: under 600 px the whole description first, then Cast & Crew, the details strip, and once,
// where the facts and pictures come from.
export function TitleCredits({ facts, sourced, saidOnStage = false }: TitleCreditsProps) {
  const narrow = useTabBar();
  const { director, creator, cast, studio } = facts;
  const description = narrow && !saidOnStage ? facts.description : undefined;
  const credited = Boolean(director || creator || studio || description) || cast.length > 0;
  if (!credited && !sourced) return null;
  return (
    <div className="title-facts">
      {description && <WholeDescription description={description} />}
      <CastAndCrew director={director} creator={creator} cast={cast} />
      <DetailsStrip director={director} creator={creator} studio={studio} />
      {sourced && <p className="title-facts__source">{words["details.sourcesNote"]({ address: window.location.host })}</p>}
    </div>
  );
}
