import { Route, Routes } from 'react-router-dom';
import { Footer, Sidebar, TopBar } from './components/TopBar';
import { AuthPage } from './pages/AuthPage';
import { MetricsPage } from './pages/MetricsPage';
import { HomePage } from './pages/HomePage';
import { ProfilePage } from './pages/ProfilePage';
import { RemixPage } from './pages/RemixPage';
import { StudioPage } from './pages/StudioPage';

export default function App() {
  return (
    <div className="flex min-h-screen flex-col">
      <TopBar />
      <div className="flex flex-1">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <main className="w-full flex-1 px-4 py-5 lg:px-6">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/remix/:id" element={<RemixPage />} />
              <Route path="/signup" element={<AuthPage mode="signup" />} />
              <Route path="/signin" element={<AuthPage mode="signin" />} />
              <Route path="/studio" element={<StudioPage />} />
              <Route path="/growth" element={<MetricsPage />} />
              <Route path="/u/:handle" element={<ProfilePage />} />
              <Route path="*" element={<p className="text-muted">Page not found.</p>} />
            </Routes>
          </main>
          <Footer />
        </div>
      </div>
    </div>
  );
}
