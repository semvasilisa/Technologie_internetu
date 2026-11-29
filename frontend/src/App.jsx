import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout.jsx';
import { ToastProvider } from './components/Toast.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Devices from './pages/Devices.jsx';
import Environment from './pages/Environment.jsx';
import HeatMeter from './pages/HeatMeter.jsx';
import Events from './pages/Events.jsx';
import Control from './pages/Control.jsx';
import Access from './pages/Access.jsx';
import Automations from './pages/Automations.jsx';
import Reports from './pages/Reports.jsx';
import SettingsPage from './pages/Settings.jsx';

// HashRouter – panel działa z dowolnego serwera plików statycznych (np. express.static na Raspberry Pi).
export default function App() {
  return (
    <ToastProvider>
      <HashRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Dashboard />} />
            <Route path="urzadzenia" element={<Devices />} />
            <Route path="srodowisko" element={<Environment />} />
            <Route path="cieplomierz" element={<HeatMeter />} />
            <Route path="zdarzenia" element={<Events />} />
            <Route path="sterowanie" element={<Control />} />
            <Route path="automatyzacje" element={<Automations />} />
            <Route path="dostep" element={<Access />} />
            <Route path="raporty" element={<Reports />} />
            <Route path="ustawienia" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    </ToastProvider>
  );
}
