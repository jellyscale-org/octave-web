import { useEffect, useState } from "react";
import { patienceMs } from "../data/patience.ts";

// One wait for each request, named by `request`: true once that request has waited a moment, and false again as soon
// as it ends or another starts, so no request inherits the time another already waited. False means nothing is
// waited for; with no name, the wait is the component's own, from when it mounts.
export function usePatience(request: string | false = "mounted"): boolean {
  const [waited, setWaited] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (request === false) return;
    const timer = window.setTimeout(() => setWaited(request), patienceMs);
    return () => {
      window.clearTimeout(timer);
      setWaited(undefined);
    };
  }, [request]);

  return request !== false && waited === request;
}
