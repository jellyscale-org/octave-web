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

const container = document.getElementById("root");
if (!container) throw new Error("index.html has no #root element");

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
