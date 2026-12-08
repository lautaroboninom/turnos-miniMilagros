import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import PublicLayout from './components/Layout';
import { StudioSettingsProvider } from './context/StudioSettingsContext';
import Booking from './pages/Booking';
import Home from './pages/Home';
import NotFound from './pages/NotFound';
import WhatsAppRedirect from './pages/WhatsAppRedirect';

// El panel (con login y subida de imágenes) se descarga solo al entrar a /admin.
const AdminPage = lazy(() => import('./pages/admin/AdminPage'));

function AdminLoading() {
  return (
    <div role="status" className="flex min-h-dvh items-center justify-center bg-background text-sm text-on-surface-variant">
      Cargando el panel…
    </div>
  );
}

function PublicShell() {
  return (
    <StudioSettingsProvider>
      <PublicLayout />
    </StudioSettingsProvider>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<PublicShell />}>
        <Route index element={<Home />} />
        <Route path="reservar/:serviceId" element={<Booking />} />
        <Route path="redirigir-whatsapp" element={<WhatsAppRedirect />} />
        <Route path="*" element={<NotFound />} />
      </Route>
      <Route
        path="admin"
        element={(
          <Suspense fallback={<AdminLoading />}>
            <AdminPage />
          </Suspense>
        )}
      />
    </Routes>
  );
}
