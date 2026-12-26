import { useEffect, useState } from "react";

// How far the on-screen keyboard reaches over the window's foot while `watching`, in CSS px; 0 with no keyboard. What
// is fixed there sits in the layout viewport, and the keyboard shrinks only the visual one, so it would sit under the
// keyboard if nothing lifted it. Zooming in by pinch shrinks and moves the visual viewport too, with no keyboard, so
// that is taken back out.
export function useKeyboardReach(watching: boolean): number {
  const [reach, setReach] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!watching || !view) return;
    const measure = () => {
      const above = view.scale === 1 ? view.offsetTop : 0;
      setReach(Math.max(0, Math.round(document.documentElement.clientHeight - above - view.height * view.scale)));
    };
    measure();
    view.addEventListener("resize", measure);
    view.addEventListener("scroll", measure);
    return () => {
      view.removeEventListener("resize", measure);
      view.removeEventListener("scroll", measure);
    };
  }, [watching]);
  return watching ? reach : 0;
}
