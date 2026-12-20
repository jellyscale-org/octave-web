import { useEffect, useRef, useState, type RefObject } from "react";
import { Link } from "react-router";
import { Icon } from "./Icons.tsx";
import { Tip, useTip } from "./Tip.tsx";
import { useTabBar } from "./TabBar.tsx";
import { backWord, tabAddress, useGoBack } from "./goBack.ts";
import type { Tab } from "./openedFrom.ts";

// The bar can be solid once the title's big name has scrolled wholly under its edge, or its picture is gone while the name
// is still wholly below the edge: until then Back stands alone, and the bar never cuts through the name.
function useBarSolid(bar: RefObject<HTMLElement | null>, active: boolean): boolean {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!active) return;
    function check() {
      const picture = document.querySelector(".title-page .title-card__art, .title-page .title-card__poster");
      const name = document.querySelector(".title-page .title-card__name");
      if (!picture || !name || !bar.current) return;
      const edge = bar.current.getBoundingClientRect().bottom;
      const words = name.getBoundingClientRect();
      const nameUnder = words.bottom <= edge;
      const pictureGoneBeforeName = picture.getBoundingClientRect().bottom <= edge && words.top >= edge;
      setGone(nameUnder || pictureGoneBeforeName);
    }
    check();
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, [bar, active]);
  return active && gone;
}

interface TitleBackProps {
  parent: Tab;
  // The title the page shows: once its name has scrolled away, a solid bar with Back and this name fades in.
  name?: string;
}

// Under 600 px wide a title's page keeps Back at its top left, on the tone the foot bar uses, blurred so it reads over
// any picture. It goes where any Back goes, and is named for it, in a tooltip too: for the pointer, the keyboard and a
// long touch press.
export function TitleBack({ parent, name }: TitleBackProps) {
  const narrow = useTabBar();
  const goBack = useGoBack(tabAddress(parent));
  const { tip, shown, handlers } = useTip();
  const bar = useRef<HTMLDivElement>(null);
  const solid = useBarSolid(bar, narrow && name !== undefined);
  if (!narrow) return null;
  const back = backWord(parent);
  return (
    <>
      {/* The page's own heading already names the title; the bar repeats it for the eye only. */}
      {name !== undefined && (
        <div className="title-bar" ref={bar} data-shown={solid || undefined} aria-hidden="true">
          <bdi className="title-bar__name">{name}</bdi>
        </div>
      )}
      <Link
        className="icon-button title-page__back"
        to={tabAddress(parent)}
        aria-label={back}
        data-tip={shown || undefined}
        onClick={goBack}
        {...handlers}
      >
        <Icon name="back" />
        <Tip className="tip" label={back} tip={tip} />
      </Link>
    </>
  );
}
