import { Route, Routes } from 'react-router-dom';
import PublicLayout from './components/Layout';
import { StudioSettingsProvider } from './context/StudioSettingsContext';
import AdminPage from './pages/admin/AdminPage';
import Booking from './pages/Booking';
import Home from './pages/Home';
import NotFound from './pages/NotFound';
import WhatsAppRedirect from './pages/WhatsAppRedirect';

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
      <Route path="admin" element={<AdminPage />} />
    </Routes>
  );
}
