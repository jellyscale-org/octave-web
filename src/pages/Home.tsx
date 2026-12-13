import { Lead } from "../components/Lead.tsx";
import { TitleRow } from "../components/TitleRow.tsx";
import { useFocusOnNavigate } from "../components/focus.ts";
import type { HomeRow } from "../data/display.ts";
import { homeRows } from "../data/home.ts";
import { listsFromServer } from "../data/serverLists.ts";
import { useViewer } from "../data/viewer.tsx";
import { ServerHome } from "./ServerHome.tsx";
import { StraightLine } from "../components/StraightLine.tsx";
import { words } from "../words.ts";

// A Home row is its heading and its cards alone: no note, no count, no See all.
function Rows({ rows }: { rows: readonly HomeRow[] }) {
  return rows.map((row) => (row.titles.length === 0 ? null : <TitleRow key={row.id} row={row} />));
}

// A release build asks the server; a sample build keeps its invented Home.
export function Home() {
  if (listsFromServer) return <ServerHome />;
  return <SampleHome />;
}

function SampleHome() {
  const heading = useFocusOnNavigate();
  const viewer = useViewer();
  const rows = homeRows(viewer.historyOf);
  // The lead is the newest title, Recently added's first; its card leaves the row, so no picture repeats.
  const lead = rows.find((row) => row.id === "recently-added")?.titles[0];
  const shelves = rows.map((row) => (lead && row.id === "recently-added"
    ? { ...row, titles: row.titles.filter((title) => title.id !== lead.id) }
    : row));

  return (
    <div className="home">
      <h1 className="visually-hidden" tabIndex={-1} ref={heading}>{words["heading.home"]()}</h1>
      <StraightLine onClose={() => heading.current?.focus({ preventScroll: true })} />
      {lead && <Lead title={lead} />}
      <div className="home__rows">
        <Rows rows={shelves} />
      </div>
    </div>
  );
}
