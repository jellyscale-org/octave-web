import { lazy, Suspense, useRef } from "react";
import { HashRouter, Navigate, Route, Routes, useMatch, useNavigationType, useParams } from "react-router";
import { ViewerProvider } from "./data/viewer.tsx";
import { returnedTo } from "./components/goBack.ts";
import { Shell } from "./components/Shell.tsx";
import { SignInGate } from "./components/SignIn.tsx";
import { WhoGate } from "./components/WhoGate.tsx";
import { approvalRoute } from "./signIn/arrival.ts";
import { WhosWatching } from "./components/WhosWatching.tsx";
import { ApproveTv } from "./pages/ApproveTv.tsx";
import { Home } from "./pages/Home.tsx";
import { Browse } from "./pages/Browse.tsx";
import { Search } from "./pages/Search.tsx";
import { Person } from "./pages/Person.tsx";
import { Settings } from "./pages/Settings.tsx";
import { TitlePage } from "./pages/TitlePage.tsx";

// Player code, hls.js included, loads only when a title is opened.
const PlayerPage = lazy(() => import("./player/PlayerPage.tsx"));

// Back and Forward never land in a film: a player left behind opens its title's page instead, ready to play.
function PlayerRoute() {
  const { titleId = "" } = useParams();
  const left = useNavigationType() === "POP" && returnedTo();
  if (left) return <Navigate to={`/title/${titleId}`} replace />;
  return <Suspense><PlayerPage /></Suspense>;
}

function Screens() {
  const main = useRef<HTMLElement>(null);
  return (
    <Shell mainRef={main}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/title/:titleId" element={<TitlePage />} />
        <Route path="/title/:titleId/season/:seasonId" element={<TitlePage />} />
        <Route path="/watch/:titleId" element={<PlayerRoute />} />
        <Route path="/films" element={<Browse key="films" kind="films" />} />
        <Route path="/shows" element={<Browse key="shows" kind="shows" />} />
        <Route path="/search" element={<Search />} />
        <Route path="/account" element={<Person />} />
        <Route path="/settings" element={<Settings />} />
        {/* Old grouped Settings links (…/settings/account and the like) land on Settings, not Home. */}
        <Route path="/settings/:group" element={<Navigate to="/settings" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}

// Approving a TV shows nothing of anyone's library, so it needs no choice of who's watching.
function Gates() {
  const approving = useMatch(approvalRoute) !== null;
  return (
    <SignInGate>
      {approving ? <ApproveTv /> : (
        <WhoGate question={<WhosWatching />}>
          <Screens />
        </WhoGate>
      )}
    </SignInGate>
  );
}

export function App() {
  return (
    <HashRouter>
      <ViewerProvider>
        <Gates />
      </ViewerProvider>
    </HashRouter>
  );
}
