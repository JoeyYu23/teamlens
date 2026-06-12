import { BrowserRouter, Routes, Route, NavLink } from "react-router-dom";
import { NowView } from "./pages/NowView";
import { SessionView } from "./pages/SessionView";
import { History } from "./pages/History";

export default function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen bg-zinc-950">
        <nav className="border-b border-zinc-800 px-6 py-3 text-sm">
          {/* NavLink sets aria-current="page" on the active route. */}
          <NavLink to="/" end
            className={({ isActive }) => `mr-4 ${isActive ? "text-zinc-200" : "text-zinc-400"}`}>
            Now
          </NavLink>
          <NavLink to="/history"
            className={({ isActive }) => (isActive ? "text-zinc-200" : "text-zinc-400")}>
            History
          </NavLink>
        </nav>
        <Routes>
          <Route path="/" element={<NowView />} />
          <Route path="/sessions/:id" element={<SessionView />} />
          <Route path="/history" element={<History />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}
