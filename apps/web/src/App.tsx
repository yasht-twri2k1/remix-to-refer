import { Route, Routes } from 'react-router-dom';
import { Footer, TopBar } from './components/TopBar';
import { GrowthPage } from './pages/GrowthPage';
import { HomePage } from './pages/HomePage';
import { RemixPage } from './pages/RemixPage';
import { SignupPage } from './pages/SignupPage';
import { StudioPage } from './pages/StudioPage';

export default function App() {
  return (
    <div className="flex min-h-screen flex-col">
      <TopBar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/remix/:id" element={<RemixPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/studio" element={<StudioPage />} />
          <Route path="/growth" element={<GrowthPage />} />
          <Route path="*" element={<p className="text-slate-400">Page not found.</p>} />
        </Routes>
      </main>
      <Footer />
    </div>
  );
}
