import { lazy, Suspense, useRef } from "react";
import { HashRouter, Navigate, Route, Routes, useMatch, useNavigationType, useParams } from "react-router";
import { ViewerProvider } from "./data/viewer.tsx";
import { returnedTo } from "./components/goBack.ts";
import { Shell } from "./components/Shell.tsx";
import { SignInGate } from "./components/SignIn.tsx";
import { approvalRoute } from "./signIn/arrival.ts";
import { ApproveTv } from "./pages/ApproveTv.tsx";
import { Home } from "./pages/Home.tsx";
import { Browse } from "./pages/Browse.tsx";
import { Search } from "./pages/Search.tsx";
import { Person } from "./pages/Person.tsx";
import { Settings } from "./pages/Settings.tsx";
import { WhosWatching } from "./pages/WhosWatching.tsx";
import { useProfiles } from "./signIn/profiles.ts";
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
        <Route path="/profiles" element={<WhosWatching />} />
        <Route path="/settings" element={<Settings />} />
        {/* Old grouped Settings links (…/settings/account and the like) land on Settings, not Home. */}
        <Route path="/settings/:group" element={<Navigate to="/settings" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}

// Approving a TV shows nothing of anyone's library: it has its own page, outside the screens.
// A new sign-in to an account with two or more profiles asks who's watching before anything else shows.
function Chosen({ askWho }: { askWho: boolean }) {
  if (!askWho) return <Screens />;
  return (
    <main className="who-page" id="content" tabIndex={-1}>
      <WhosWatching afterSignIn />
    </main>
  );
}

function Gates() {
  const approving = useMatch(approvalRoute) !== null;
  const { askWho } = useProfiles();
  return (
    <SignInGate>
      {approving ? <ApproveTv /> : <Chosen askWho={askWho} />}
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
