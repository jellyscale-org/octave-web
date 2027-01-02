import { words } from "../words.ts";
import { useSheet } from "./Popover.tsx";
import { technicalDetails, type DetailLine, type DetailRow, type TechnicalFacts } from "./technicalDetails.ts";

// A line that differs from the original's is SemiBold; one that matches is regular weight.
function Delivered({ lines }: { lines: readonly DetailLine[] }) {
  return lines.map((line) => (
    <span key={line.text} className="player-how__value">
      <span className={line.differs ? "player-how__value--differs" : undefined}>{line.text}</span>
      {line.note && ` · ${line.note}`}
    </span>
  ));
}

function Table({ rows }: { rows: readonly DetailRow[] }) {
  return (
    <table className="player-how__table">
      <thead>
        <tr>
          <td />
          <th scope="col">{words["info.original"]()}</th>
          <th scope="col">{words["info.delivered"]()}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.part}>
            <th scope="row">{row.part}</th>
            <td>{row.original.map((line) => <span key={line} className="player-how__value">{line}</span>)}</td>
            <td><Delivered lines={row.delivered} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// The original, under what arrives. Delivery has none to say: an original file is always a file.
function originalLine({ part, original }: DetailRow): string | undefined {
  if (part === words["info.delivery"]() || original.length === 0) return undefined;
  return words["info.originalValue"]({ value: original.join(" · ") });
}

// In the sheet each row stacks as How it plays's do: the part, what arrives, then the original.
function Stacked({ rows }: { rows: readonly DetailRow[] }) {
  return (
    <dl className="player-how__list">
      {rows.map((row) => (
        <div key={row.part} className="player-how__row">
          <dt>{row.part}</dt>
          <dd>
            <Delivered lines={row.delivered} />
            {originalLine(row) && <span className="player-how__film">{originalLine(row)}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

// The original's exact facts beside what arrives here. Read only: none takes focus.
export function TechnicalDetails({ facts }: { facts: TechnicalFacts }) {
  const sheet = useSheet();
  const rows = technicalDetails(facts);
  return sheet ? <Stacked rows={rows} /> : <Table rows={rows} />;
}
