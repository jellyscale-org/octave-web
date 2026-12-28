import type { ReactNode } from "react";
import { Icon } from "../components/Icons.tsx";
import { Placeholder } from "../components/States.tsx";
import { words } from "../words.ts";

// What stands in the window where there is nothing to choose from.

export function RowPlaceholders() {
  return (
    <div className="match__rows" aria-hidden="true">
      {[1, 2, 3].map((row) => (
        <div className="suggestion__row" key={row}>
          <span className="match-entry">
            <Placeholder className="match-poster" />
            <span className="match-entry__facts">
              <Placeholder className="placeholder--title" />
              <Placeholder className="placeholder--year" />
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}

export function PlainState({ heading, line, children }: { heading: string; line: string; children?: ReactNode }) {
  return (
    <div className="match__state">
      <h3 className="match__heading">{heading}</h3>
      <p className="match__quiet">{line}</p>
      {children}
    </div>
  );
}

interface FailedStateProps {
  heading: string;
  line: string;
  // A new value reads the same words out again.
  saying: string | number;
  // Try again is pressed and its answer hasn't come: the button waits, and keeps focus.
  asking: boolean;
  onRetry: () => void;
}

export function FailedState({ heading, line, saying, asking, onRetry }: FailedStateProps) {
  return (
    <div className="match__state">
      <p className="match__heading" role="alert" key={saying}>
        <Icon name="alert" />
        <span>{heading}</span>
      </p>
      <p className="match__quiet">{line}</p>
      <button className="button button--secondary" type="button" aria-disabled={asking || undefined} onClick={() => { if (!asking) onRetry(); }}>
        {words["action.tryAgain"]()}
      </button>
    </div>
  );
}
