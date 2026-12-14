import { Link } from "react-router";
import { Icon } from "./Icons.tsx";
import { Tip, useTip } from "./Tip.tsx";
import { useTabBar } from "./TabBar.tsx";
import { backWord, tabAddress, useGoBack } from "./goBack.ts";
import type { Tab } from "./openedFrom.ts";

// Under 600 px wide a title's page keeps Back at its top left, on the tone the foot bar uses, blurred so it reads over
// any picture. It goes where any Back goes, and is named for it, in a tooltip too: for the pointer, the keyboard and a
// long touch press.
export function TitleBack({ parent }: { parent: Tab }) {
  const narrow = useTabBar();
  const goBack = useGoBack(tabAddress(parent));
  const { tip, shown, handlers } = useTip();
  if (!narrow) return null;
  const name = backWord(parent);
  return (
    <Link
      className="icon-button title-page__back"
      to={tabAddress(parent)}
      aria-label={name}
      data-tip={shown || undefined}
      onClick={goBack}
      {...handlers}
    >
      <Icon name="back" />
      <Tip className="tip" label={name} tip={tip} />
    </Link>
  );
}
