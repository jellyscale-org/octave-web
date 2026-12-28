import type { ReactNode, Ref } from "react";
import { Icon } from "../components/Icons.tsx";
import { words } from "../words.ts";
import type { Kind } from "./matchFacts.ts";
import type { Attempt } from "./useMatchChange.ts";

interface MatchMessageProps {
  lead: string;
  rest: string;
  messageRef?: Ref<HTMLParagraphElement>;
}

// What happened, in bold, then what it means. It is read out as it appears.
export function MatchMessage({ lead, rest, messageRef }: MatchMessageProps) {
  return (
    <p className="match-message" role="alert" tabIndex={-1} ref={messageRef}>
      <Icon name="alert" />
      <span><strong>{lead}</strong> {rest}</span>
    </p>
  );
}

// Told before a choice, not after a failure, so it is no alert.
export function MatchNote({ children }: { children: ReactNode }) {
  return (
    <p className="match-message">
      <Icon name="alert" />
      <span>{children}</span>
    </p>
  );
}

function why(reason: string | undefined, provider: string): string {
  if (reason === "metadata-provider-unavailable") return words["match.whyBusy"]({ provider });
  if (reason === "metadata-provider-not-configured") return words["match.whyNoKey"]({ address: window.location.host, provider });
  return words["match.whyLater"]();
}

// How a change went, by the button that asked for it.
export function AttemptMessage({ attempt, kind, provider }: { attempt: Attempt | undefined; kind: Kind; provider: string }) {
  if (!attempt || attempt.stage === "changing") return null;
  if (attempt.stage !== "failed") return <MatchMessage key={attempt.id} lead={words["match.unknown"]({ kind })} rest={words["match.unknownBody"]()} />;
  const reason = { why: why(attempt.reason, provider) };
  if (attempt.choice === null) return <MatchMessage key={attempt.id} lead={words["match.notAutomatic"]()} rest={words["match.notAutomaticBody"](reason)} />;
  return <MatchMessage key={attempt.id} lead={words["match.notChanged"]({ kind })} rest={words["match.notChangedBody"](reason)} />;
}

interface AttemptButtonProps {
  className: string;
  attempt: Attempt | undefined;
  // What it says before the first press, and after one that failed.
  first: string;
  again: string;
  onChange: () => void;
  onCheck: () => void;
}

// Asks for a change, and says how far it is. It keeps focus throughout, so it is never disabled, only not acted on.
export function AttemptButton({ className, attempt, first, again, onChange, onCheck }: AttemptButtonProps) {
  const says = {
    changing: words["match.changing"](),
    checking: words["match.checking"](),
    failed: again,
    unsure: words["match.checkAgain"](),
  };
  const waits = attempt?.stage === "changing" || attempt?.stage === "checking";
  return (
    <button className={`button ${className}`} type="button" aria-disabled={waits || undefined} onClick={attempt?.stage === "unsure" ? onCheck : onChange}>
      {attempt ? says[attempt.stage] : first}
    </button>
  );
}
