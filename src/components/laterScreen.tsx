import { lazy, useState, type ComponentType } from "react";
import { claim } from "./reload.ts";

// A screen whose code loads apart from the first load's.
export function laterScreen(load: () => Promise<ComponentType>) {
  let loaded: ComponentType | undefined;
  const fetchCode = async () => (loaded = await load());
  const Later = lazy(async () => ({ default: await fetchCode() }));

  // Code already here is drawn straight away: a lazy screen shows a fallback first even then.
  function Screen() {
    const [Drawn] = useState(() => loaded ?? Later);
    return <Drawn />;
  }

  // Fetches ahead of need. A failure stays silent: opening the screen asks again.
  const preload = () => void fetchCode().catch(claim);

  return { Screen, preload };
}
