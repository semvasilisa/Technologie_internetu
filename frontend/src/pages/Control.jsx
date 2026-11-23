import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Braces, History, Lightbulb, PlugZap, Send, Siren, ToggleRight } from 'lucide-react';
import { Badge, Button, Callout, Card, Field, QueryState, Select, Skeleton, SourceBadge } from '../components/ui.jsx';
import { DataTable } from '../components/DataTable.jsx';
import { LightControl, SirenControl, StripControl, SwitchControl } from '../components/controls.jsx';
import { axisProps, chartMargin, ChartTooltip, COLORS } from '../components/charts.jsx';
import { useApi, useDevices, useDeviceState } from '../hooks/useApi.js';
import { useCommand } from '../hooks/useCommand.js';
import { useSettings } from '../hooks/useSettings.js';
import { api } from '../api/endpoints.js';
import { devicesOfType, typeMeta } from '../lib/devices.js';
import { PAYLOAD_PRESETS } from '../lib/zigbee.js';
import { fmtDateTime, fmtDayShort, fmtNum, fmtRelative } from '../lib/format.js';
import { summarizeBy } from '../lib/stats.js';

const DAY = 24 * 3600e3;

function StripEnergy({ device }) {
  const q = useApi(() => api.powerDaily({ from: new Date().setHours(0, 0, 0, 0) - 13 * DAY }, device.id), [device.id]);
  const s = summarizeBy(q.data ?? [], 'energy_kwh');
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row">
        <span className="section-title" style={{ margin: 0 }}>
          Dzienne zużycie energii – 14 dni
        </span>
        <span className="spacer" />
        <SourceBadge source={q.source} reason={q.reason} />
      </div>
      <QueryState query={q} endpoint="GET /api/energy/daily" owner="Osoba 4 / 7" skeletonHeight={180}>
        {(data) => (
          <>
            <div className="chart chart-sm">
              <ResponsiveContainer>
                <BarChart data={data} margin={chartMargin}>
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="t" tickFormatter={fmtDayShort} {...axisProps} minTickGap={16} />
                  <YAxis {...axisProps} width={40} />
                  <Tooltip cursor={{ fill: 'var(--surface-3)' }} content={<ChartTooltip labelFormat={fmtDayShort} series={{ energy_kwh: { label: 'Energia', unit: 'kWh', digits: 2 } }} />} />
                  <Bar dataKey="energy_kwh" fill={COLORS.power} radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="subtle" style={{ fontSize: 12.5 }}>
              Suma: {fmtNum(s.sum, 2)} kWh · średnio {fmtNum(s.mean, 2)} kWh/dzień · szacowany koszt ≈ {fmtNum(s.sum * 1.1, 2)} zł (1,10 zł/kWh)
            </div>
          </>
        )}
      </QueryState>
    </div>
  );
}

function CustomCommand({ devices, send }) {
  const [deviceId, setDeviceId] = useState('');
  const [commandType, setCommandType] = useState('custom');
  const [text, setText] = useState('{\n  "state": "ON"\n}');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!deviceId && devices.length) setDeviceId(String(devices[0].id));
  }, [devices, deviceId]);

  const device = devices.find((d) => String(d.id) === deviceId);
  const presets = PAYLOAD_PRESETS[device?.type] ?? PAYLOAD_PRESETS.other;

  const submit = async () => {
    let payload;
    try {
      payload = JSON.parse(text);
      if (typeof payload !== 'object' || Array.isArray(payload) || payload === null) throw new Error('Payload musi być obiektem JSON, np. {"state": "ON"}');
    } catch (e) {
      setError(e.message.startsWith('Payload') ? e.message : `Niepoprawny JSON: ${e.message}`);
      return;
    }
    setError(null);
    setBusy(true);
    await send(device, payload, commandType || 'custom', { label: 'Własna komenda wysłana' });
    setBusy(false);
  };

  return (
    <div className="stack">
      <div className="form-grid single">
        <Field label="Urządzenie">
          <Select value={deviceId} onChange={setDeviceId} options={devices.map((d) => ({ value: String(d.id), label: `${d.name} (${typeMeta(d.type).short})` }))} />
        </Field>
        <Field label="Typ komendy (command_type)" hint="Zapisywany w command_queue jako ślad audytowy">
          <input className="input" value={commandType} onChange={(e) => setCommandType(e.target.value)} />
        </Field>
        <Field label="Payload (JSON)" className="full" error={error} hint={device ? `Temat: zigbee2mqtt/${device.ieee}/set` : undefined}>
          <textarea className={`textarea${error ? ' invalid' : ''}`} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} rows={6} />
        </Field>
      </div>
      <div className="row">
        <span className="subtle" style={{ fontSize: 12.5 }}>Szablony:</span>
        {presets.map((p) => (
          <Button key={p.label} size="sm" variant="ghost" onClick={() => setText(JSON.stringify(p.payload, null, 2))}>
            {p.label}
          </Button>
        ))}
        <span className="spacer" />
        <Button variant="primary" icon={Send} loading={busy} disabled={!device} onClick={submit}>
          Wyślij komendę
        </Button>
      </div>
    </div>
  );
}

export default function Control() {
  const devicesQ = useDevices();
  const stateQ = useDeviceState();
  const { send } = useCommand();
  const { socketNames } = useSettings();
  const commandsQ = useApi(() => api.commands(50), [], { poll: true });
  const devices = devicesQ.data ?? [];
  const state = stateQ.data ?? {};

  const lights = devicesOfType(devices, 'light');
  const strips = devicesOfType(devices, 'strip');
  const switches = devicesOfType(devices, 'switch');
  const sirens = devicesOfType(devices, 'vibration');
  const byId = useMemo(() => Object.fromEntries(devices.map((d) => [String(d.id), d])), [devices]);

  // Po wysłaniu komendy odświeżamy historię.
  const sendAndRefresh = async (...args) => {
    const res = await send(...args);
    commandsQ.reload(true);
    return res;
  };

  if (devicesQ.loading && !devicesQ.data) return <Skeleton height={420} />;

  return (
    <div className="stack-lg">
      {stateQ.error && (
        <Callout tone="info" title="Stan urządzeń nieznany">
          Backend nie udostępnia jeszcze <code>GET /api/state</code>, więc przełączniki pokazują ostatnią komendę wysłaną z panelu, a nie potwierdzony stan urządzenia.
        </Callout>
      )}
      {stateQ.source === 'backend' && Object.keys(state).length === 0 && (
        <Callout tone="info" title="Brak raportów stanu">
          Backend nie zwrócił jeszcze stanu urządzeń – przełączniki pokazują wartości wysłane z panelu.
        </Callout>
      )}

      {devicesQ.error && (
        <Card>
          <QueryState query={devicesQ} endpoint="GET /api/devices">
            {() => null}
          </QueryState>
        </Card>
      )}

      <div className="grid-main-side">
        <div className="stack">
          {lights.map((d) => (
            <Card key={d.id} title={d.name} icon={Lightbulb} subtitle={`${d.model ?? 'Żarówka RGB'} · 2700–6500 K · 16 mln kolorów`} actions={<SourceBadge source={stateQ.source} reason={stateQ.reason} />}>
              <LightControl device={d} state={state[d.id]} send={sendAndRefresh} applyLocal={stateQ.applyLocal} />
            </Card>
          ))}
          {strips.map((d) => (
            <Card key={d.id} title={d.name} icon={PlugZap} subtitle={`${d.model ?? 'Listwa'} · 3 gniazda, pomiar energii`} actions={<SourceBadge source={stateQ.source} reason={stateQ.reason} />}>
              <div className="stack-lg">
                <StripControl device={d} state={state[d.id]} send={sendAndRefresh} applyLocal={stateQ.applyLocal} names={socketNames} />
                <StripEnergy device={d} />
              </div>
            </Card>
          ))}
          {!lights.length && !strips.length && (
            <Card>
              <p className="subtle">Brak żarówek i listew. Sprawdź listę urządzeń lub przypisz typy w Ustawieniach.</p>
            </Card>
          )}
        </div>

        <div className="stack">
          {switches.map((d) => (
            <Card key={d.id} title={d.name} icon={ToggleRight} subtitle={d.model ?? 'Wyjście binarne'}>
              <SwitchControl device={d} state={state[d.id]} send={sendAndRefresh} applyLocal={stateQ.applyLocal} />
            </Card>
          ))}
          {sirens.map((d) => (
            <Card key={d.id} title={d.name} icon={Siren} subtitle={`${d.model ?? ''} · syrena 120 dB`}>
              <SirenControl device={d} state={state[d.id]} send={sendAndRefresh} />
            </Card>
          ))}
          <Card title="Własna komenda" icon={Braces} subtitle="Dowolny payload Zigbee2MQTT – do testów integracji">
            <CustomCommand devices={devices} send={sendAndRefresh} />
          </Card>
        </div>
      </div>

      <Card title="Historia komend" icon={History} subtitle="Ślad audytowy z tabeli command_queue" actions={<SourceBadge source={commandsQ.source} reason={commandsQ.reason} />} flush>
        <QueryState query={commandsQ} endpoint="GET /api/commands" owner="Osoba 2 / 4" emptyText="Nie wysłano jeszcze żadnej komendy.">
          {(rows) => (
            <DataTable
              rows={rows}
              rowKey={(r) => r.command_id ?? r.t}
              pageSize={10}
              columns={[
                { key: 't', label: 'Czas', nowrap: true, render: (r) => (
                  <>
                    <div>{fmtDateTime(r.t)}</div>
                    <div className="cell-sub">{fmtRelative(r.t)}</div>
                  </>
                ) },
                { key: 'device_id', label: 'Urządzenie', render: (r) => byId[String(r.device_id)]?.name ?? `ID ${r.device_id}` },
                { key: 'command_type', label: 'Typ', render: (r) => <Badge>{r.command_type}</Badge> },
                { key: 'payload', label: 'Payload', sortable: false, render: (r) => <code className="inline-code">{JSON.stringify(r.payload)}</code> },
                { key: 'status', label: 'Status', render: (r) => <Badge tone={r.status === 'SENT' ? 'success' : r.status === 'FAILED' ? 'danger' : 'neutral'} dot>{r.status}</Badge> },
              ]}
            />
          )}
        </QueryState>
      </Card>
    </div>
  );
}
