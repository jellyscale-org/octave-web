import type { FilmDetails } from "../contract/answers.ts";
import type { DisplayTitle } from "../data/display.ts";
import { durationWord, factLine, phoneFactLine } from "../data/display.ts";
import { displayed } from "../data/serverLists.ts";
import { showsFacts, titleFacts } from "../data/titleFacts.ts";
import { untrusted } from "../data/untrusted.ts";
import { useTabBar } from "../components/TabBar.tsx";
import { TitleCard } from "../components/TitleCard.tsx";
import { TitleCredits } from "../components/TitleFacts.tsx";
import { useFocusOnNavigate } from "../components/focus.ts";
import { useOnePlay } from "./useOnePlay.tsx";

interface FilmPageProps {
  details: FilmDetails;
  // A sample build's own extras: its pictures and its place. Its facts come in its details, as a server's do.
  sample?: DisplayTitle;
  // The film's entry in Continue watching, with the profile's place in it.
  entry?: DisplayTitle;
  // Drawn after the page waited for its details: its words stay where they were, and so does the viewer's focus.
  waited?: boolean;
  // Opened by Choose another version: the versions this play has tried, which go on with its next Play.
  tried?: readonly string[];
}

export function FilmPage({ details, sample, entry, waited = false, tried }: FilmPageProps) {
  // Under 600 px the meta line leaves the running time out.
  const saysLength = useTabBar();
  const { actions, minutes, opensVersions } = useOnePlay({
    kind: "film", id: details.id, name: details.name, keptId: details.id, versions: details.versions,
    watched: details.watched === true, sample: sample !== undefined, entry, tried, saysLength,
  });
  const heading = useFocusOnNavigate(waited, opensVersions);
  const facts = factLine({ kind: "film", year: details.year, extent: minutes === undefined ? undefined : durationWord(minutes) });
  const enriched = titleFacts(details);
  const phoneFacts = phoneFactLine({ genres: enriched.genres, year: details.year });

  return (
    <article className="title-page title-page--card">
      <TitleCard
        name={details.name}
        headingRef={heading}
        title={sample ?? displayed(details, "film")}
        label={untrusted(details.label)}
        facts={facts}
        phoneFacts={phoneFacts}
        enriched={enriched}
        actions={actions}
        hold={waited ? "keep" : undefined}
      />
      <TitleCredits facts={enriched} sourced={showsFacts(enriched)} />
    </article>
  );
}
