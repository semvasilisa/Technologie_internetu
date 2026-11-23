import { useEffect, useState } from 'react';
import { CheckCircle2, CloudSun, Database, MonitorCog, Palette, PlugZap, RefreshCw, RotateCcw, Server, Tags, Timer } from 'lucide-react';
import { Badge, Button, Callout, Card, Field, Segmented, Select } from '../components/ui.jsx';
import { DataTable } from '../components/DataTable.jsx';
import { ConfirmModal } from '../components/Modal.jsx';
import { useToast } from '../components/Toast.jsx';
import { useSettings } from '../hooks/useSettings.js';
import { refreshAll, useDevices } from '../hooks/useApi.js';
import { checkConnection } from '../api/client.js';
import { ENDPOINTS, probeEndpoints } from '../api/endpoints.js';
import { resetDemo } from '../api/demo.js';
import { API_PRESETS, DATA_MODES, resetSettings, updateSettings, WEATHER_PRESETS } from '../lib/settings.js';
import { DEVICE_TYPES, devicesOfType, typeMeta } from '../lib/devices.js';

const PROBE = {
  ok: { tone: 'success', label: 'Dostępny' },
  missing: { tone: 'warning', label: 'Do wdrożenia' },
  error: { tone: 'danger', label: 'Błąd serwera' },
  offline: { tone: 'danger', label: 'Brak połączenia' },
  unauthorized: { tone: 'warning', label: 'Wymaga klucza API' },
  skipped: { tone: 'neutral', label: 'Istnieje w kodzie' },
};

export default function SettingsPage() {
  const settings = useSettings();
  const toast = useToast();
  const devicesQ = useDevices();
  const [url, setUrl] = useState(settings.apiUrl);
  const [apiKey, setApiKey] = useState(settings.apiKey ?? '');
  const [testing, setTesting] = useState(false);
  const [conn, setConn] = useState(null);
  const [probe, setProbe] = useState(null);
  const [probing, setProbing] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [lat, setLat] = useState(String(settings.weather.lat));
  const [lon, setLon] = useState(String(settings.weather.lon));

  useEffect(() => setUrl(settings.apiUrl), [settings.apiUrl]);
  useEffect(() => setApiKey(settings.apiKey ?? ''), [settings.apiKey]);

  const test = async (base = url.trim().replace(/\/+$/, '')) => {
    setTesting(true);
    const res = await checkConnection(base);
    setConn({ ...res, base });
    setTesting(false);
    return res;
  };

  const save = async () => {
    const base = url.trim().replace(/\/+$/, '');
    updateSettings({ apiUrl: base, apiKey: apiKey.trim() });
    const res = await test(base);
    toast({ tone: res.status === 'online' ? 'success' : 'warning', title: 'Zapisano adres backendu', description: res.status === 'online' ? `Połączono (${res.latency} ms)` : 'Backend pod tym adresem nie odpowiada poprawnie.' });
  };

  const runProbe = async () => {
    setProbing(true);
    const first = devicesQ.source === 'backend' ? devicesQ.data?.[0]?.id : undefined;
    setProbe(await probeEndpoints(first));
    setProbing(false);
  };

  const devices = devicesQ.data ?? [];
  const strips = devicesOfType(devices, 'strip');
  const probeRows = (probe ?? ENDPOINTS.map((e) => ({ ...e, status: null }))).map((e) => ({ ...e, id: e.key }));

  return (
    <div className="stack-lg">
      <div className="grid-2">
        <Card title="Połączenie z backendem" icon={Server} subtitle="Serwer Express (server.js) – domyślnie port 3000">
          <div className="stack">
            <Field label="Adres API" hint="Np. http://192.168.0.103:3000 (Raspberry Pi w laboratorium). Puste pole = ten sam adres co panel.">
              <input className="input mono" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://localhost:3000" />
            </Field>
            <Field label="Klucz API (opcjonalnie)" hint="Potrzebny tylko, gdy w pliku .env backendu ustawiono API_KEY. Zapisywany wyłącznie w tej przeglądarce." htmlFor="api-key">
              <input id="api-key" type="password" className="input mono" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" placeholder="brak" />
            </Field>
            <div className="row">
              {API_PRESETS.map((p) => (
                <Button key={p.url} size="sm" variant="ghost" onClick={() => setUrl(p.url)}>
                  {p.label}
                </Button>
              ))}
              <span className="spacer" />
              <Button icon={RefreshCw} loading={testing} onClick={() => test()}>
                Testuj
              </Button>
              <Button variant="primary" onClick={save}>
                Zapisz
              </Button>
            </div>
            {conn && (
              <Callout tone={conn.status === 'online' ? 'success' : conn.status === 'degraded' ? 'warning' : 'danger'} icon={conn.status === 'online' ? CheckCircle2 : PlugZap} title={conn.status === 'online' ? `Połączono z ${conn.base || 'bieżącym adresem'}` : conn.status === 'degraded' ? 'Backend odpowiada z błędem' : 'Brak połączenia'}>
                {conn.status === 'online'
                  ? `Czas odpowiedzi ${conn.latency} ms${conn.health ? ` · MQTT: ${conn.health.mqtt ?? '?'} · baza: ${conn.health.db ?? '?'}` : ' · /api/health jeszcze nie istnieje'}`
                  : `${conn.error?.message ?? ''}${conn.status === 'degraded' ? ' – najczęściej brak połączenia backendu z MySQL (sprawdź plik .env).' : ' – sprawdź, czy serwer działa i czy adres/port są poprawne.'}`}
              </Callout>
            )}
          </div>
        </Card>

        <Card title="Źródło danych" icon={Database} subtitle="Dla endpointów, których backend jeszcze nie udostępnia">
          <div className="radio-cards" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
            {Object.entries(DATA_MODES).map(([k, m]) => (
              <label key={k} className={`radio-card${settings.dataMode === k ? ' active' : ''}`}>
                <input type="radio" name="data-mode" checked={settings.dataMode === k} onChange={() => updateSettings({ dataMode: k })} />
                <div>
                  <strong>{m.label}</strong>
                  <span>{m.description}</span>
                </div>
              </label>
            ))}
          </div>
        </Card>
      </div>

      <Card
        title="Pokrycie API"
        icon={PlugZap}
        subtitle="Czy backend odpowiada na każdy endpoint panelu. „Błąd serwera” zwykle oznacza brak tabeli w bazie – komunikat w dymku, schemat w baza/schema.sql"
        actions={
          <Button icon={RefreshCw} loading={probing} onClick={runProbe}>
            Sprawdź endpointy
          </Button>
        }
        flush
      >
        <DataTable
          rows={probeRows}
          rowKey={(r) => r.key}
          pageSize={Infinity}
          columns={[
            { key: 'path', label: 'Endpoint', render: (r) => <code className="inline-code">{r.method} {r.path}</code> },
            { key: 'label', label: 'Zastosowanie w panelu' },
            { key: 'owner', label: 'Odpowiedzialni', nowrap: true },
            { key: 'exists', label: 'W server.js', render: (r) => (r.exists ? <Badge tone="success">tak</Badge> : <Badge>kontrakt</Badge>) },
            {
              key: 'status',
              label: 'Wynik testu',
              render: (r) =>
                r.status ? (
                  <Badge tone={PROBE[r.status].tone} dot title={r.message}>
                    {PROBE[r.status].label}
                    {r.ms ? ` · ${r.ms} ms` : ''}
                  </Badge>
                ) : (
                  <span className="subtle">—</span>
                ),
            },
          ]}
        />
      </Card>

      <div className="grid-2">
        <Card title="Odświeżanie i wygląd" icon={Palette}>
          <div className="stack">
            <Field label="Automatyczne odświeżanie danych">
              <Segmented value={settings.refreshSec} onChange={(v) => updateSettings({ refreshSec: v })} options={[5, 15, 30, 60].map((s) => ({ value: s, label: `${s} s`, icon: Timer }))} />
            </Field>
            <Field label="Motyw">
              <Segmented
                value={settings.theme}
                onChange={(v) => updateSettings({ theme: v })}
                options={[
                  { value: 'system', label: 'Systemowy', icon: MonitorCog },
                  { value: 'light', label: 'Jasny' },
                  { value: 'dark', label: 'Ciemny' },
                ]}
              />
            </Field>
          </div>
        </Card>

        <Card title="Temperatura zewnętrzna" icon={CloudSun} subtitle="Open-Meteo – do korelacji zużycia energii z pogodą">
          <div className="stack">
            <Field label="Lokalizacja">
              <Select
                value={WEATHER_PRESETS.find((p) => p.name === settings.weather.name) ? settings.weather.name : 'custom'}
                onChange={(name) => {
                  const p = WEATHER_PRESETS.find((w) => w.name === name);
                  if (p) {
                    updateSettings({ weather: p });
                    setLat(String(p.lat));
                    setLon(String(p.lon));
                  }
                }}
                options={[...WEATHER_PRESETS.map((p) => ({ value: p.name, label: p.name })), { value: 'custom', label: 'Własne współrzędne', disabled: true }]}
              />
            </Field>
            <div className="form-grid">
              <Field label="Szerokość geogr.">
                <input className="input num" value={lat} onChange={(e) => setLat(e.target.value)} />
              </Field>
              <Field label="Długość geogr.">
                <input className="input num" value={lon} onChange={(e) => setLon(e.target.value)} />
              </Field>
            </div>
            <Button
              style={{ alignSelf: 'flex-start' }}
              onClick={() => {
                const la = Number(lat.replace(',', '.'));
                const lo = Number(lon.replace(',', '.'));
                if (Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180) {
                  updateSettings({ weather: { name: 'Własna lokalizacja', lat: la, lon: lo } });
                  toast({ tone: 'success', title: 'Zapisano lokalizację' });
                } else toast({ tone: 'danger', title: 'Niepoprawne współrzędne' });
              }}
            >
              Zapisz współrzędne
            </Button>
          </div>
        </Card>
      </div>

      <Card title="Typy urządzeń" icon={Tags} subtitle="Panel rozpoznaje typ po modelu i nazwie z tabeli devices – tutaj można go poprawić" flush>
        <DataTable
          rows={devices}
          rowKey={(d) => d.id}
          pageSize={Infinity}
          emptyText="Brak urządzeń."
          columns={[
            { key: 'name', label: 'Urządzenie', render: (d) => (<><div className="cell-main">{d.name}</div><div className="cell-sub mono">{d.ieee}</div></>) },
            { key: 'model', label: 'Model' },
            { key: 'detectedType', label: 'Wykryty typ', render: (d) => typeMeta(d.detectedType).short },
            {
              key: 'type',
              label: 'Typ w panelu',
              sortable: false,
              render: (d) => (
                <Select
                  className="select-auto"
                  value={settings.deviceTypes[d.id] ?? ''}
                  onChange={(v) => updateSettings((s) => ({ deviceTypes: { ...s.deviceTypes, [d.id]: v || undefined } }))}
                  options={[{ value: '', label: `Automatycznie (${typeMeta(d.detectedType).short})` }, ...Object.entries(DEVICE_TYPES).map(([k, t]) => ({ value: k, label: t.label }))]}
                  style={{ height: 32 }}
                  aria-label={`Typ urządzenia ${d.name}`}
                />
              ),
            },
          ]}
        />
        {strips.length > 0 && (
          <div style={{ padding: 20, borderTop: '1px solid var(--border)' }}>
            <div className="section-title">Nazwy gniazd listwy</div>
            <div className="tiles-3">
              {[1, 2, 3].map((n) => (
                <Field key={n} label={`Gniazdo ${n}`}>
                  <input className="input" placeholder={`Gniazdo ${n}`} value={settings.socketNames[n] ?? ''} onChange={(e) => updateSettings((s) => ({ socketNames: { ...s.socketNames, [n]: e.target.value } }))} />
                </Field>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card title="Dane i ustawienia lokalne" icon={RotateCcw}>
        <div className="row">
          <Button
            icon={RotateCcw}
            onClick={() => {
              resetDemo();
              refreshAll();
              toast({ tone: 'success', title: 'Przywrócono dane demo', description: 'Użytkownicy i sygnalizacja wróciły do wartości początkowych.' });
            }}
          >
            Przywróć dane demo
          </Button>
          <Button variant="ghost" className="btn-danger-ghost" onClick={() => setConfirmReset(true)}>
            Przywróć ustawienia domyślne
          </Button>
          <span className="spacer" />
          <span className="subtle" style={{ fontSize: 12.5 }}>Ustawienia są zapisywane w tej przeglądarce (localStorage).</span>
        </div>
      </Card>

      <ConfirmModal
        open={confirmReset}
        title="Przywrócić ustawienia domyślne?"
        confirmLabel="Przywróć"
        onClose={() => setConfirmReset(false)}
        onConfirm={() => {
          resetSettings();
          setConfirmReset(false);
          toast({ tone: 'success', title: 'Przywrócono ustawienia domyślne' });
        }}
      >
        Adres API, tryb danych, motyw, lokalizacja pogody i ręczne typy urządzeń wrócą do wartości początkowych.
      </ConfirmModal>
    </div>
  );
}
