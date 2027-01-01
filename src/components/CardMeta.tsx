import { PictureMark } from "./PictureMark.tsx";

// A card's meta line. A film's label ends it after a middle dot, or stands alone with no facts before it; only the
// label is cut, at its own end, and the whole label is the line's tooltip.
export function CardMeta({ className, facts, label, mark }: { className: string; facts: string; label?: string; mark?: string | undefined }) {
  if (!label) {
    return (
      <span className={className}>
        {facts}
        <PictureMark mark={mark} dot={Boolean(facts)} />
      </span>
    );
  }
  return (
    <span className={`${className} card-meta--labeled`} title={label}>
      {facts && <span className="card-meta__facts">{facts}</span>}
      <span className="card-meta__label">
        {facts && " · "}
        <bdi>{label}</bdi>
      </span>
      <PictureMark mark={mark} dot />
    </span>
  );
}

// Under Finish by the time may take two lines, so the label takes its own line beneath it, with no dot.
export function CardLabelLine({ label }: { label: string }) {
  return (
    <span className="card-label-line" title={label}>
      <bdi>{label}</bdi>
    </span>
  );
}
