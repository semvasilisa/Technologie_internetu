import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Activity,
  FileBarChart,
  Gauge,
  KeyRound,
  LayoutDashboard,
  Menu,
  Monitor,
  Moon,
  Network,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Sun,
  Thermometer,
  Cpu,
  Workflow,
} from 'lucide-react';
import { Button, cx } from './ui.jsx';
import { useSettings } from '../hooks/useSettings.js';
import { refreshAll } from '../hooks/useApi.js';
import { applyTheme, DATA_MODES, updateSettings } from '../lib/settings.js';
import { checkConnection } from '../api/client.js';

export const NAV = [
  {
    group: 'Przegląd',
    items: [
      { to: '/', label: 'Pulpit', icon: LayoutDashboard, title: 'Pulpit', subtitle: 'Bieżący stan biura i najważniejsze wskaźniki' },
      { to: '/urzadzenia', label: 'Urządzenia', icon: Cpu, title: 'Urządzenia', subtitle: 'Urządzenia ZigBee zarejestrowane w systemie' },
    ],
  },
  {
    group: 'Monitoring',
    items: [
      { to: '/srodowisko', label: 'Środowisko', icon: Thermometer, title: 'Warunki środowiskowe', subtitle: 'Temperatura i wilgotność w pomieszczeniach' },
      { to: '/cieplomierz', label: 'Ciepłomierz', icon: Gauge, title: 'Ciepłomierz', subtitle: 'Energia cieplna, przepływ i praca na baterii' },
      { to: '/zdarzenia', label: 'Zdarzenia', icon: Activity, title: 'Zdarzenia', subtitle: 'Przyciski, czujnik obecności i alarmy wibracji' },
    ],
  },
  {
    group: 'Zarządzanie',
    items: [
      { to: '/sterowanie', label: 'Sterowanie', icon: SlidersHorizontal, title: 'Sterowanie urządzeniami', subtitle: 'Oświetlenie RGB, listwa zasilająca i wyjścia binarne' },
      { to: '/automatyzacje', label: 'Automatyzacje', icon: Workflow, title: 'Automatyzacje', subtitle: 'Zależności między urządzeniami: reguły „Jeżeli → To” wykonywane przez backend' },
      { to: '/dostep', label: 'Kontrola dostępu', icon: KeyRound, title: 'Kontrola dostępu', subtitle: 'Użytkownicy, uprawnienia, dziennik wejść i sygnalizacja' },
      { to: '/raporty', label: 'Raporty i analizy', icon: FileBarChart, title: 'Raporty i analizy', subtitle: 'Raporty okresowe, eksport danych i wnioski z analizy' },
    ],
  },
];

const SETTINGS_ITEM = { to: '/ustawienia', label: 'Ustawienia', icon: Settings, title: 'Ustawienia', subtitle: 'Połączenie z backendem, źródło danych i wygląd' };
const ALL = [...NAV.flatMap((g) => g.items), SETTINGS_ITEM];

const STATUS = {
  online: { tone: 'success', label: 'Backend połączony' },
  degraded: { tone: 'warning', label: 'Backend z błędami' },
  offline: { tone: 'danger', label: 'Backend niedostępny' },
  checking: { tone: 'neutral', label: 'Sprawdzanie…' },
  demo: { tone: 'warning', label: 'Tryb demo' },
};

function ConnectionPill() {
  const { apiUrl, dataMode, refreshSec } = useSettings();
  const [conn, setConn] = useState({ status: 'checking' });

  useEffect(() => {
    let alive = true;
    const run = async () => {
      const res = await checkConnection();
      if (alive) setConn(res);
    };
    run();
    const timer = setInterval(run, Math.max(10, refreshSec) * 1000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [apiUrl, refreshSec]);

  const key = dataMode === 'demo' ? 'demo' : conn.status;
  const s = STATUS[key];
  const title =
    dataMode === 'demo'
      ? 'Wszystkie dane są przykładowe – zmiana w Ustawieniach'
      : `${apiUrl || '(ten sam adres)'}${conn.latency ? ` · ${conn.latency} ms` : ''}${conn.error ? ` · ${conn.error.message}` : ''}`;
  return (
    <NavLink to="/ustawienia" className={`status-pill tone-${s.tone}`} title={title} style={{ textDecoration: 'none' }}>
      <span className={cx('status-dot', key === 'online' && 'pulse')} />
      <span className="hide-sm">{s.label}</span>
      {dataMode === 'auto' && conn.status !== 'online' && conn.status !== 'checking' && <span className="hide-sm subtle">· demo</span>}
    </NavLink>
  );
}

function ThemeButton() {
  const { theme } = useSettings();
  const order = ['system', 'light', 'dark'];
  const icons = { system: Monitor, light: Sun, dark: Moon };
  const labels = { system: 'Motyw: systemowy', light: 'Motyw: jasny', dark: 'Motyw: ciemny' };
  const next = order[(order.indexOf(theme) + 1) % order.length];
  return <Button variant="ghost" iconOnly icon={icons[theme] ?? Monitor} title={`${labels[theme]} (kliknij, aby zmienić)`} aria-label={labels[theme]} onClick={() => updateSettings({ theme: next })} />;
}

export function Layout() {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const { theme, dataMode } = useSettings();

  useEffect(() => applyTheme(theme), [theme]);
  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);

  const current = ALL.find((i) => (i.to === '/' ? location.pathname === '/' : location.pathname.startsWith(i.to))) ?? ALL[0];

  useEffect(() => {
    document.title = `${current.title} · ZigBee Hub`;
  }, [current]);

  const onRefresh = () => {
    refreshAll();
    setSpinning(true);
    setTimeout(() => setSpinning(false), 700);
  };

  const link = (item) => (
    <NavLink key={item.to} to={item.to} end={item.to === '/'} className={({ isActive }) => cx('nav-link', isActive && 'active')}>
      <item.icon size={18} />
      {item.label}
    </NavLink>
  );

  return (
    <div className="app">
      <aside className={cx('sidebar', open && 'open')} aria-label="Nawigacja">
        <div className="sidebar-brand">
          <span className="brand-logo">
            <Network size={18} />
          </span>
          <div>
            <div className="brand-name">ZigBee Hub</div>
            <div className="brand-sub">System IoT · automatyka biura</div>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((g) => (
            <div key={g.group} className="nav-group">
              <div className="nav-group-label">{g.group}</div>
              {g.items.map(link)}
            </div>
          ))}
          <div className="nav-group">
            <div className="nav-group-label">System</div>
            {link(SETTINGS_ITEM)}
          </div>
        </nav>
        <div className="sidebar-footer">
          <div>
            Źródło danych: <strong style={{ color: 'var(--text-muted)' }}>{DATA_MODES[dataMode]?.label}</strong>
          </div>
          <div>Raspberry Pi · Zigbee2MQTT · NOUS E16</div>
        </div>
      </aside>
      <div className={cx('scrim', open && 'open')} onClick={() => setOpen(false)} />

      <div className="main">
        <header className="topbar">
          <Button variant="ghost" iconOnly icon={Menu} className="menu-btn" onClick={() => setOpen(true)} aria-label="Otwórz menu" />
          <div className="topbar-title">
            <h1>{current.title}</h1>
            <p>{current.subtitle}</p>
          </div>
          <div className="topbar-actions">
            <ConnectionPill />
            <Button variant="ghost" iconOnly icon={RefreshCw} className={spinning ? 'is-spinning' : ''} onClick={onRefresh} title="Odśwież dane" aria-label="Odśwież dane" />
            <ThemeButton />
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
