// First: the sign-in's return leaves the address before the router or anything else reads it.
import "./signIn/arrival.ts";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.tsx";
import { revealKeyboardFocus } from "./components/revealFocus.ts";
import "./tokens.css";
import "./fonts.css";
import "./app.css";
import "./cards.css";
import "./picture.css";
import "./home.css";
import "./playButton.css";
import "./lead.css";
import "./shelf.css";
import "./browse.css";
import "./states.css";
import "./letters.css";
import "./sheet.css";
import "./search.css";
import "./title.css";
import "./titleCard.css";
import "./color.css";
import "./menu.css";
import "./settings.css";
import "./who.css";
import "./signin.css";
import "./approve.css";
// Last: under 600 px it turns the top bar into the tab bar, over the rules above.
import "./tabBar.css";

revealKeyboardFocus();

function cameFromReload(): boolean {
  const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return navigation?.type === "reload";
}

// A page on its way somewhere else has its code loads stopped by the browser: loading it again would undo that going.
let leaving = false;
window.addEventListener("beforeunload", () => (leaving = true));
window.addEventListener("pageshow", () => (leaving = false));

// A page left open across a new release asks for code by names the server no longer has, and the browser keeps that
// failure until the page loads again: load it once more. A page that already came from a reload shows the failure, so
// code truly missing never loads the page forever.
// shortcut: a page the viewer reloaded before the release shows the failure too; keep a mark across the reload if
// that is seen.
window.addEventListener("vite:preloadError", () => {
  if (!leaving && !cameFromReload()) window.location.reload();
});

const container = document.getElementById("root");
if (!container) throw new Error("index.html has no #root element");

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
