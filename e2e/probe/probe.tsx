// A test-only page, built apart from the app, so a release holds no debug page.
import { createRoot } from "react-dom/client";
import { Button, Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from "react-aria-components";
import { HashRouter, Link, Route, Routes } from "react-router";
import { ViewerProvider } from "../../src/data/viewer.tsx";
import { Player } from "../../src/player/Player.tsx";
import { words } from "../../src/words.ts";

const rootSource = {
  link: new URL("film.webm", document.baseURI).href,
  kind: "file" as const,
  asItIs: true,
  subtitles: [],
};

function Probe() {
  return (
    <main>
      <Select>
        <Label>Language</Label>
        <Button>
          <SelectValue />
        </Button>
        <Popover>
          <ListBox>
            <ListBoxItem>English</ListBoxItem>
            <ListBoxItem>French</ListBoxItem>
          </ListBox>
        </Popover>
      </Select>
    </main>
  );
}

function RootLinkTitle() {
  return (
    <main>
      <h1>Glasshouse</h1>
      <Link to="/watch">Watch</Link>
    </main>
  );
}

function RootLinkPlayer() {
  return (
    <Player
      id="glasshouse"
      title="Glasshouse"
      episode={undefined}
      kind="film"
      back={{ to: "/title", word: words["action.backToDetails"]() }}
      source={rootSource}
    />
  );
}

const container = document.getElementById("root");
if (!container) throw new Error("The probe page has no #root element");
createRoot(container).render(
  <HashRouter>
    <ViewerProvider>
      <Routes>
        <Route path="/" element={<Probe />} />
        <Route path="/title" element={<RootLinkTitle />} />
        <Route path="/watch" element={<RootLinkPlayer />} />
      </Routes>
    </ViewerProvider>
  </HashRouter>,
);
