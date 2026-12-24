import { lazy, useState, type ComponentType } from "react";
import { claim, forgetReload, reloadedHere, reloadIfServerAnswers } from "./reload.ts";

// A screen whose code loads apart from the first load's, and shows its own failure when the code doesn't arrive.
export function laterScreen(load: () => Promise<ComponentType>, Failure: ComponentType) {
  let loaded: ComponentType | undefined;
  const fetchCode = async () => (loaded = await load());

  // The page loads again by itself once, as after a new release; otherwise the screen says it couldn't load.
  async function failureOf(error: unknown, address: string, mayReload: boolean): Promise<ComponentType> {
    claim(error);
    // The page is on its way: keep waiting, so no failure shows in between.
    if (mayReload && (await reloadIfServerAnswers(address)) === "reloading") return new Promise<never>(() => {});
    return Failure;
  }

  const Later = lazy(async () => {
    // Both read as the load starts: the viewer may have moved on by the time it fails.
    const address = window.location.href;
    const mayReload = !reloadedHere();
    const arrived = (screen: ComponentType) => {
      forgetReload();
      return screen;
    };
    return { default: await fetchCode().then(arrived, (error: unknown) => failureOf(error, address, mayReload)) };
  });

  // Code already here is drawn straight away: a lazy screen shows a fallback first even then.
  function Screen() {
    const [Drawn] = useState(() => loaded ?? Later);
    return <Drawn />;
  }

  // Fetches ahead of need. A failure stays silent: opening the screen asks again.
  const preload = () => void fetchCode().catch(claim);

  return { Screen, preload };
}
