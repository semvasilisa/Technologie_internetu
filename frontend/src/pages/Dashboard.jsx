import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ComposedChart, Area, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, ArrowRight, Cpu, DoorOpen, Droplets, Flame, Gauge, KeyRound, PlugZap, Radio, Server, Thermometer, Database, Network } from 'lucide-react';
import { Badge, Card, QueryState, SourceBadge, StatTile, Skeleton } from '../components/ui.jsx';
import { axisProps, chartMargin, ChartTooltip, COLORS, GradientDef, Legend, Sparkline } from '../components/charts.jsx';
import { LightControl, StripControl, SwitchControl } from '../components/controls.jsx';
import { useApi, useDevices, useDeviceState } from '../hooks/useApi.js';
import { useCommand } from '../hooks/useCommand.js';
import { useSettings } from '../hooks/useSettings.js';
import { api } from '../api/endpoints.js';
import { devicesOfType, onlineStatus } from '../lib/devices.js';
import { dayKey, fmtDayShort, fmtNum, fmtRelative, fmtTime, fmtWeekdayShort, plural } from '../lib/format.js';
import { summarizeBy } from '../lib/stats.js';
import { RESULTS } from '../lib/access.js';
import { DATA_MODES } from '../lib/settings.js';
import { eventText } from '../lib/events.js';

const HOUR = 3600e3;
const startOfToday = () => new Date().setHours(0, 0, 0, 0);

function humidityLabel(h) {
  if (h === null || h === undefined) return 'brak danych';
  if (h < 40) return 'za sucho (< 40%)';
  if (h > 60) return 'za wilgotno (> 60%)';
  return 'w normie (40–60%)';
}

export default function Dashboard() {
  const settings = useSettings();
  const devicesQ = useDevices({ poll: true });
  const stateQ = useDeviceState();
  const { send } = useCommand();
  const devices = devicesQ.data ?? [];
  const env = devicesOfType(devices, 'env')[0];

  const readingsQ = useApi(() => api.readings(env.id, { from: Date.now() - 24 * HOUR }), [env?.id], { poll: true, enabled: Boolean(env) });
  const heatQ = useApi(() => api.heatDaily({ from: startOfToday() - 6 * 24 * HOUR }), [], { poll: true });
  const logsQ = useApi(() => api.accessLogs({ from: startOfToday() - 6 * 24 * HOUR }), [], { poll: true });
  const eventsQ = useApi(() => api.events({ from: Date.now() - 7 * 24 * HOUR }), [], { poll: true });
  const healthQ = useApi(() => api.health(), [], { poll: true });

  const readings = readingsQ.data ?? [];
  const latest = readings[readings.length - 1];
  const tStats = summarizeBy(readings, 'temperature');
  const state = stateQ.data ?? {};

  const strip = devicesOfType(devices, 'strip')[0];
  const lamp = devicesOfType(devices, 'light')[0];
  const relayDev = devicesOfType(devices, 'switch')[0];
  const stripState = strip ? state[strip.id] : null;

  const heatToday = heatQ.data?.find((d) => d.day === dayKey(Date.now()));
  const heatYesterday = heatQ.data?.find((d) => d.day === dayKey(Date.now() - 24 * HOUR));
  const logs = logsQ.data ?? [];
  const todayLogs = logs.filter((l) => l.t >= startOfToday());
  const granted = todayLogs.filter((l) => l.result === 'granted').length;
  const denied = todayLogs.length - granted;

  const online = devices.filter((d) => onlineStatus(state[d.id]?.last_seen ?? d.lastSeen, d.type) === 'online').length;

  const feed = useMemo(() => {
    const ev = (eventsQ.data ?? []).map((e) => ({
      key: `e${e.event_id ?? e.t}`,
      t: e.t,
      title: eventText(e),
      sub: e.device_name ?? devices.find((d) => d.id === e.device_id)?.name ?? `Urządzenie ${e.device_id}`,
      tone: e.type === 'vibration' || e.type === 'alarm' ? 'danger' : e.type === 'occupancy' ? 'info' : 'violet',
      icon: e.type === 'occupancy' ? Radio : e.type === 'button' ? Activity : Flame,
    }));
    const lg = logs.map((l) => ({
      key: `l${l.log_id ?? l.t}`,
      t: l.t,
      title: `${RESULTS[l.result]?.label ?? l.result}: ${l.user_name ?? l.credential ?? 'nieznany'}`,
      sub: `${l.point ?? 'Drzwi'} · ${l.method === 'pin' ? 'PIN' : 'RFID'}`,
      tone: RESULTS[l.result]?.tone ?? 'neutral',
      icon: DoorOpen,
    }));
    return [...ev, ...lg].sort((a, b) => b.t - a.t).slice(0, 8);
  }, [eventsQ.data, logs, devices]);

  // Stan usług pokazujemy tylko z prawdziwego /api/health (albo w jawnym trybie demo).
  const demoMode = settings.dataMode === 'demo';
  const health = healthQ.source === 'backend' || demoMode ? healthQ.data : null;
  const apiRow = demoMode
    ? { tone: 'warning', text: 'Tryb demo' }
    : healthQ.source === 'backend' || healthQ.reason === 'missing'
      ? { tone: 'success', text: healthQ.reason === 'missing' ? 'Działa (bez /api/health)' : 'Działa' }
      : healthQ.reason === 'error' || healthQ.error?.status
        ? { tone: 'danger', text: 'Błąd serwera' }
        : { tone: 'danger', text: 'Niedostępny' };
  const svc = (ok, okText, badText) => (ok === undefined ? { tone: 'neutral', text: 'Brak danych' } : ok ? { tone: 'success', text: okText } : { tone: 'danger', text: badText });
  const systemRows = [
    { label: 'Backend API', icon: Server, ...apiRow },
    { label: 'Broker MQTT', icon: Network, ...svc(health?.mqtt === undefined ? undefined : health.mqtt === 'connected', 'Połączony', 'Rozłączony') },
    { label: 'Baza danych', icon: Database, ...svc(health?.db === undefined ? undefined : health.db === 'ok', 'Działa', 'Błąd') },
    { label: 'Urządzenia online', icon: Cpu, tone: online > 0 ? 'success' : 'neutral', text: devices.length ? `${online} z ${devices.length}` : 'Brak urządzeń' },
  ];

  return (
    <div className="stack-lg">
      <div className="tiles-6">
        <StatTile label="Temperatura" icon={Thermometer} tone="warning" loading={readingsQ.loading && !latest} value={fmtNum(latest?.temperature, 1)} unit="°C" foot={env ? `${env.location ?? env.name} · 24 h: ${fmtNum(tStats.min, 1)}–${fmtNum(tStats.max, 1)} °C` : 'brak czujnika'}>
          {readings.length > 1 && <Sparkline data={readings} dataKey="temperature" color={COLORS.temp} id="dash-t" />}
        </StatTile>
        <StatTile label="Wilgotność" icon={Droplets} tone="info" loading={readingsQ.loading && !latest} value={fmtNum(latest?.humidity, 0)} unit="%" foot={humidityLabel(latest?.humidity)}>
          {readings.length > 1 && <Sparkline data={readings} dataKey="humidity" color={COLORS.hum} id="dash-h" />}
        </StatTile>
        <StatTile label="Energia cieplna dziś" icon={Gauge} tone="danger" loading={heatQ.loading && !heatQ.data} value={fmtNum(heatToday?.energy_kwh, 1)} unit="kWh" foot={heatYesterday ? `wczoraj ${fmtNum(heatYesterday.energy_kwh, 1)} kWh` : 'ciepłomierz'} />
        <StatTile label="Moc listwy" icon={PlugZap} tone="success" value={fmtNum(stripState?.power, 0)} unit="W" foot={stripState ? `${[1, 2, 3].filter((n) => stripState[`state_l${n}`] === 'ON').length} z 3 gniazd włączone` : 'brak danych o stanie'} />
        <StatTile label="Wejścia dziś" icon={KeyRound} tone="accent" loading={logsQ.loading && !logsQ.data} value={granted} foot={denied ? <Badge tone="danger">{denied} {plural(denied, 'odmowa', 'odmowy', 'odmów')}</Badge> : 'bez odmów'} />
        <StatTile label="Urządzenia" icon={Cpu} tone="violet" loading={devicesQ.loading && !devicesQ.data} value={`${online}/${devices.length}`} foot="online w ciągu 2 h" />
      </div>

      <div className="grid-main-side">
        <Card
          title="Temperatura i wilgotność – ostatnie 24 h"
          subtitle={env ? `${env.name} · GET /api/readings/${env.id}` : 'Brak czujnika środowiskowego'}
          actions={
            <>
              <SourceBadge source={readingsQ.source} reason={readingsQ.reason} />
              <Link to="/srodowisko" className="btn btn-sm btn-ghost">
                Szczegóły <ArrowRight size={14} />
              </Link>
            </>
          }
        >
          {env ? (
            <QueryState query={readingsQ} endpoint="GET /api/readings/:deviceId" emptyText="Czujnik nie przesłał jeszcze pomiarów.">
              {(data) => (
                <>
                  <div className="chart">
                    <ResponsiveContainer>
                      <ComposedChart data={data} margin={chartMargin}>
                        <defs>
                          <GradientDef id="g-temp" color={COLORS.temp} />
                        </defs>
                        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                        <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={fmtTime} {...axisProps} minTickGap={40} />
                        <YAxis yAxisId="t" {...axisProps} domain={['dataMin - 1', 'dataMax + 1']} tickFormatter={(v) => `${fmtNum(v, 0)}°`} width={44} />
                        <YAxis yAxisId="h" orientation="right" {...axisProps} domain={[20, 80]} tickFormatter={(v) => `${v}%`} width={40} />
                        <Tooltip content={<ChartTooltip series={{ temperature: { label: 'Temperatura', unit: '°C' }, humidity: { label: 'Wilgotność', unit: '%', digits: 0 } }} />} />
                        <Area yAxisId="t" type="monotone" dataKey="temperature" stroke={COLORS.temp} strokeWidth={2} fill="url(#g-temp)" dot={false} isAnimationActive={false} />
                        <Line yAxisId="h" type="monotone" dataKey="humidity" stroke={COLORS.hum} strokeWidth={2} dot={false} isAnimationActive={false} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                  <div style={{ marginTop: 10 }}>
                    <Legend items={[{ label: 'Temperatura [°C]', color: COLORS.temp }, { label: 'Wilgotność [%]', color: COLORS.hum, line: true }]} />
                  </div>
                </>
              )}
            </QueryState>
          ) : devicesQ.loading ? (
            <Skeleton height={280} />
          ) : devicesQ.error ? (
            <QueryState query={devicesQ} endpoint="GET /api/devices" owner="Osoba 2">
              {() => null}
            </QueryState>
          ) : (
            <p className="subtle">Dodaj czujnik NOUS E5 w Zigbee2MQTT lub przypisz typ w Ustawieniach.</p>
          )}
        </Card>

        <Card title="Szybkie sterowanie" subtitle="POST /api/command" actions={<SourceBadge source={stateQ.source} reason={stateQ.reason} />}>
          <div className="stack" style={{ gap: 18 }}>
            {lamp && <LightControl compact device={lamp} state={state[lamp.id]} send={send} applyLocal={stateQ.applyLocal} />}
            {strip && (
              <>
                <div className="divider" style={{ margin: 0 }} />
                <StripControl compact device={strip} state={state[strip.id]} send={send} applyLocal={stateQ.applyLocal} names={settings.socketNames} />
              </>
            )}
            {relayDev && (
              <>
                <div className="divider" style={{ margin: 0 }} />
                <SwitchControl compact device={relayDev} state={state[relayDev.id]} send={send} applyLocal={stateQ.applyLocal} />
              </>
            )}
            {!lamp && !strip && !relayDev && <p className="subtle">Brak urządzeń wykonawczych.</p>}
            <Link to="/sterowanie" className="btn btn-sm" style={{ alignSelf: 'flex-start' }}>
              Wszystkie urządzenia <ArrowRight size={14} />
            </Link>
          </div>
        </Card>
      </div>

      <div className="grid-3">
        <Card title="Energia cieplna – 7 dni" subtitle="Dzienne zużycie z ciepłomierza" actions={<SourceBadge source={heatQ.source} reason={heatQ.reason} />}>
          <QueryState query={heatQ} endpoint="GET /api/heatmeter/daily" owner="Osoba 4 / 7" skeletonHeight={210}>
            {(data) => (
              <div className="chart chart-sm">
                <ResponsiveContainer>
                  <BarChart data={data} margin={chartMargin}>
                    <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                    <XAxis dataKey="t" tickFormatter={(t) => fmtWeekdayShort(t)} {...axisProps} />
                    <YAxis {...axisProps} width={40} />
                    <Tooltip cursor={{ fill: 'var(--surface-3)' }} content={<ChartTooltip labelFormat={fmtDayShort} series={{ energy_kwh: { label: 'Energia', unit: 'kWh' } }} />} />
                    <Bar dataKey="energy_kwh" fill={COLORS.energy} radius={[5, 5, 0, 0]} maxBarSize={34} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </QueryState>
        </Card>

        <Card title="Ostatnie zdarzenia" subtitle="Wejścia, przyciski, czujniki" actions={<Link to="/zdarzenia" className="btn btn-sm btn-ghost">Wszystkie <ArrowRight size={14} /></Link>}>
          {eventsQ.loading && !eventsQ.data ? (
            <Skeleton height={210} />
          ) : feed.length ? (
            <div className="list">
              {feed.map((f) => (
                <div key={f.key} className="list-item">
                  <span className={`icon-box tone-${f.tone}`}>
                    <f.icon size={15} />
                  </span>
                  <div className="list-main">
                    <div className="list-title">{f.title}</div>
                    <div className="list-sub">{f.sub}</div>
                  </div>
                  <div className="list-meta">{fmtRelative(f.t)}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="subtle">Brak zdarzeń w ostatnich 7 dniach.</p>
          )}
        </Card>

        <Card title="Stan systemu" subtitle={`Źródło danych: ${DATA_MODES[settings.dataMode].label}`} actions={<SourceBadge source={healthQ.source} reason={healthQ.reason} />}>
          <div className="list">
            {systemRows.map((r) => (
              <div key={r.label} className="list-item">
                <span className={`icon-box tone-${r.tone}`}>
                  <r.icon size={15} />
                </span>
                <div className="list-main">
                  <div className="list-title">{r.label}</div>
                </div>
                <Badge tone={r.tone} dot>
                  {r.text}
                </Badge>
              </div>
            ))}
          </div>
          <div className="row" style={{ marginTop: 14 }}>
            <Link to="/ustawienia" className="btn btn-sm">
              Połączenie i pokrycie API
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}

