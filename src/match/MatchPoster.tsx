import { useEffect, useState } from "react";
import { Placeholder } from "../components/States.tsx";
import { askMatchPoster } from "../signIn/client.ts";

// A poster beside its facts; a plain block while there is none to show, or where it can't be drawn. The words beside
// it say what it is of, so it has no name of its own.
export function MatchPoster({ address }: { address: string | undefined }) {
  const [broken, setBroken] = useState<string>();
  if (address === undefined || address === broken) return <Placeholder className="match-poster" />;
  return <img className="match-poster" src={address} alt="" onError={() => setBroken(address)} />;
}

// A suggestion's picture, which only the signed-in app may ask for: drawn from a copy held here, and let go when
// another takes its place or the row goes.
export function SuggestionPoster({ path, onExpired }: { path: string | undefined; onExpired: () => void }) {
  const [copy, setCopy] = useState<string>();
  // Once here, a picture is not asked for again under a newer address.
  const wanted = copy === undefined ? path : undefined;

  useEffect(() => {
    if (wanted === undefined) return;
    const asking = new AbortController();
    void askMatchPoster(wanted, asking.signal).then((answer) => {
      if (asking.signal.aborted) return;
      if (answer.kind === "ok" && answer.body instanceof Blob) setCopy(URL.createObjectURL(answer.body));
      if (answer.kind === "refused" && answer.refusal.reason === "picture-not-found") onExpired();
    });
    return () => asking.abort();
  }, [wanted]);

  useEffect(() => {
    if (copy === undefined) return;
    return () => URL.revokeObjectURL(copy);
  }, [copy]);

  return <MatchPoster address={copy} />;
}
