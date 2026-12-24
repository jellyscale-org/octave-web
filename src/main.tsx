// First: the sign-in's return leaves the address before the router or anything else reads it.
import "./signIn/arrival.ts";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.tsx";
import { revealKeyboardFocus } from "./components/revealFocus.ts";
import { isClaimed } from "./components/reload.ts";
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
import "./tip.css";
import "./search.css";
import "./title.css";
import "./titleCard.css";
import "./titleFacts.css";
import "./titlePhone.css";
import "./sideways.css";
import "./color.css";
import "./menu.css";
import "./settings.css";
import "./languages.css";
import "./who.css";
import "./person.css";
import "./profiles.css";
import "./signin.css";
import "./approve.css";
// Last: under 600 px it turns the top bar into the tab bar, over the rules above.
import "./tabBar.css";

revealKeyboardFocus();

// A page that came from a reload this recently fails the same way again: it shows the failure, so code truly missing
// never loads the page forever.
const settleMs = 10_000;

function justReloaded(): boolean {
  const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return navigation?.type === "reload" && performance.now() < settleMs;
}

// A page on its way somewhere else has its code loads stopped by the browser: loading it again would undo that going.
let leaving = false;
window.addEventListener("beforeunload", () => (leaving = true));
window.addEventListener("pageshow", () => (leaving = false));

// A page left open across a new release asks for code by names the release no longer has, and asks for them again each
// time: only the page loaded again learns the new names. Without a connection, loading it again would lose the app
// itself, so the failure shows with its Try again. Code fetched ahead of need claims its failure just after this event,
// and loads nothing again.
window.addEventListener("vite:preloadError", (event) => {
  const reloaded = justReloaded();
  setTimeout(() => {
    if (isClaimed(event.payload) || leaving || !navigator.onLine || reloaded) return;
    window.location.reload();
  });
});

const container = document.getElementById("root");
if (!container) throw new Error("index.html has no #root element");

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
