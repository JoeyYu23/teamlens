import { BrowserRouter, Routes, Route, Link } from "react-router-dom";
import { NowView } from "./pages/NowView";
import { SessionView } from "./pages/SessionView";
import { History } from "./pages/History";

export default function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen bg-zinc-950">
        <nav className="border-b border-zinc-800 px-6 py-3 text-sm">
          <Link to="/" className="mr-4 text-zinc-200">Now</Link>
          <Link to="/history" className="text-zinc-400">History</Link>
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
