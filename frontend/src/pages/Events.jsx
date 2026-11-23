import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, BellRing, CircleDot, Download, Gamepad2, Radar, Siren } from 'lucide-react';
import { Badge, Button, Card, QueryState, Select, SourceBadge, StatTile } from '../components/ui.jsx';
import { DateRangePicker, defaultRange, resolveRange } from '../components/DateRange.jsx';
import { axisProps, chartMargin, ChartTooltip, COLORS, Legend } from '../components/charts.jsx';
import { useApi, useDevices } from '../hooks/useApi.js';
import { api } from '../api/endpoints.js';
import { dayKey, fmtDateTime, fmtDayShort, fmtTimeSec, fmtWeekday, parseDayKey } from '../lib/format.js';
import { EVENT_TYPES, eventText, SCENE_RE } from '../lib/events.js';
import { downloadCSV, stampedName } from '../lib/export.js';
import { fillDays } from '../lib/stats.js';

const TYPE_ICON = { button: CircleDot, occupancy: Radar, vibration: Activity, alarm: Siren };
const TYPE_COLOR = { button: COLORS.violet, occupancy: COLORS.hum, vibration: COLORS.warning, alarm: COLORS.danger };

export default function Events() {
  const devicesQ = useDevices();
  const devices = devicesQ.data ?? [];
  const [range, setRange] = useState(() => defaultRange('7d'));
  const [type, setType] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [limit, setLimit] = useState(60);

  const eventsQ = useApi(() => api.events(resolveRange(range)), [range.preset, range.from, range.to], { poll: true });
  const all = eventsQ.data ?? [];
  const nameOf = (e) => e.device_name ?? devices.find((d) => String(d.id) === String(e.device_id))?.name ?? `Urządzenie ${e.device_id}`;
  const events = all.filter((e) => (!type || e.type === type) && (!deviceId || String(e.device_id) === deviceId));

  const perDay = useMemo(() => {
    const map = new Map();
    for (const e of events) {
      const k = dayKey(e.t);
      if (!map.has(k)) map.set(k, { day: k, t: parseDayKey(k), button: 0, occupancy: 0, vibration: 0, alarm: 0 });
      const row = map.get(k);
      if (e.type === 'occupancy' && e.action !== 'occupied') continue;
      row[e.type] = (row[e.type] ?? 0) + 1;
    }
    const { from, to } = resolveRange(range);
    return fillDays([...map.values()], from, to, { button: 0, occupancy: 0, vibration: 0, alarm: 0 });
  }, [events, range]);

  const scenes = useMemo(() => {
    const m = {};
    for (const e of all) {
      const r = SCENE_RE.exec(e.action ?? '');
      if (r) m[e.action] = (m[e.action] ?? 0) + 1;
    }
    return m;
  }, [all]);
  const maxScene = Math.max(1, ...Object.values(scenes));
  const topScene = Object.entries(scenes).sort((a, b) => b[1] - a[1])[0];

  const hourly = useMemo(() => {
    const hours = Array.from({ length: 24 }, (_, h) => ({ h, count: 0 }));
    for (const e of all) if (e.type === 'occupancy' && e.action === 'occupied') hours[new Date(e.t).getHours()].count += 1;
    return hours;
  }, [all]);

  const grouped = useMemo(() => {
    const sorted = [...events].sort((a, b) => b.t - a.t).slice(0, limit);
    const groups = [];
    for (const e of sorted) {
      const k = dayKey(e.t);
      if (!groups.length || groups[groups.length - 1].day !== k) groups.push({ day: k, items: [] });
      groups[groups.length - 1].items.push(e);
    }
    return groups;
  }, [events, limit]);

  const count = (pred) => all.filter(pred).length;
  const deviceOptions = [...new Map(all.map((e) => [String(e.device_id), nameOf(e)])).entries()];

  const exportCsv = () =>
    downloadCSV(stampedName('zdarzenia'), [...events].sort((a, b) => b.t - a.t), [
      { key: 't', label: 'Data i czas', csv: (r) => fmtDateTime(r.t) },
      { key: 'device', label: 'Urządzenie', csv: nameOf },
      { key: 'type', label: 'Typ', csv: (r) => EVENT_TYPES[r.type]?.label ?? r.type },
      { key: 'action', label: 'Akcja (MQTT)' },
      { key: 'desc', label: 'Opis', csv: eventText },
    ]);

  return (
    <div className="stack-lg">
      <div className="toolbar" style={{ marginBottom: 0 }}>
        <DateRangePicker value={range} onChange={setRange} />
        <div className="filters">
          <Select value={type} onChange={setType} options={[{ value: '', label: 'Wszystkie typy' }, ...Object.entries(EVENT_TYPES).map(([k, v]) => ({ value: k, label: v.label }))]} aria-label="Typ zdarzenia" />
          <Select value={deviceId} onChange={setDeviceId} options={[{ value: '', label: 'Wszystkie urządzenia' }, ...deviceOptions.map(([id, name]) => ({ value: id, label: name }))]} aria-label="Urządzenie" />
        </div>
        <span className="spacer" />
        <SourceBadge source={eventsQ.source} reason={eventsQ.reason} />
        <Button icon={Download} onClick={exportCsv} disabled={!events.length}>
          Eksport CSV
        </Button>
      </div>

      <div className="tiles-4">
        <StatTile label="Naciśnięcia przycisków" icon={Gamepad2} tone="violet" loading={eventsQ.loading && !eventsQ.data} value={count((e) => e.type === 'button')} foot="pilot TS0044 i przycisk SNZB-01P" />
        <StatTile label="Wykrycia obecności" icon={Radar} tone="info" loading={eventsQ.loading && !eventsQ.data} value={count((e) => e.type === 'occupancy' && e.action === 'occupied')} foot="czujnik radarowy SNZB-06P" />
        <StatTile label="Alarmy wibracji" icon={BellRing} tone="danger" loading={eventsQ.loading && !eventsQ.data} value={count((e) => e.type === 'vibration')} foot={`syrena uruchomiona: ${count((e) => e.type === 'alarm')}×`} />
        <StatTile label="Najczęstsza scena" icon={CircleDot} tone="accent" loading={eventsQ.loading && !eventsQ.data} value={topScene ? eventText({ action: topScene[0] }).replace('Przycisk ', 'P') : '–'} foot={topScene ? `${topScene[1]} użyć w okresie` : 'brak użyć pilota'} />
      </div>

      <div className="grid-main-side">
        <Card title="Zdarzenia dzienne" subtitle="Liczba zdarzeń według typu (obecność = wejścia do pomieszczenia)">
          <QueryState query={eventsQ} endpoint="GET /api/events" owner="Osoba 2 / 4" skeletonHeight={260}>
            {() => (
              <>
                <div className="chart">
                  <ResponsiveContainer>
                    <BarChart data={perDay} margin={chartMargin}>
                      <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                      <XAxis dataKey="t" tickFormatter={fmtDayShort} {...axisProps} minTickGap={12} />
                      <YAxis {...axisProps} width={36} allowDecimals={false} />
                      <Tooltip
                        cursor={{ fill: 'var(--surface-3)' }}
                        content={<ChartTooltip labelFormat={fmtDayShort} series={Object.fromEntries(Object.entries(EVENT_TYPES).map(([k, v]) => [k, { label: v.label, digits: 0 }]))} />}
                      />
                      {Object.keys(EVENT_TYPES).map((k, i, arr) => (
                        <Bar key={k} dataKey={k} stackId="a" fill={TYPE_COLOR[k]} maxBarSize={30} radius={i === arr.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div style={{ marginTop: 10 }}>
                  <Legend items={Object.entries(EVENT_TYPES).map(([k, v]) => ({ label: v.label, color: TYPE_COLOR[k] }))} />
                </div>
              </>
            )}
          </QueryState>
        </Card>

        <Card title="Pilot scen TS0044" subtitle="4 przyciski × 3 gesty = 12 scenariuszy">
          <div className="scene-grid">
            <span />
            {['Pojedyncze', 'Podwójne', 'Przytrzymanie'].map((l) => (
              <span key={l} className="subtle center" style={{ fontSize: 11.5, textAlign: 'center' }}>
                {l}
              </span>
            ))}
            {[1, 2, 3, 4].map((b) => (
              <div key={b} style={{ display: 'contents' }}>
                <span className="subtle" style={{ fontSize: 12 }}>
                  P{b}
                </span>
                {['single', 'double', 'hold'].map((k) => {
                  const n = scenes[`${b}_${k}`] ?? 0;
                  return (
                    <div key={k} className="scene-cell" style={{ '--v': n / maxScene, color: n / maxScene > 0.55 ? '#fff' : undefined }} title={`${b}_${k}: ${n}`}>
                      <span>{n}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="divider" />
          <div className="section-title">Profil obecności – wejścia wg godziny</div>
          <div className="chart" style={{ height: 120 }}>
            <ResponsiveContainer>
              <BarChart data={hourly} margin={{ top: 4, right: 0, bottom: 0, left: -28 }}>
                <XAxis dataKey="h" {...axisProps} interval={3} tickFormatter={(h) => `${h}:00`} />
                <YAxis {...axisProps} allowDecimals={false} width={36} />
                <Tooltip cursor={{ fill: 'var(--surface-3)' }} content={<ChartTooltip labelFormat={(h) => `${h}:00–${h}:59`} series={{ count: { label: 'Wejścia', digits: 0 } }} />} />
                <Bar dataKey="count" fill={COLORS.hum} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card title="Oś czasu" subtitle={`${events.length} zdarzeń w wybranym okresie`}>
        <QueryState query={eventsQ} endpoint="GET /api/events" owner="Osoba 2 / 4" emptyText="Brak zdarzeń w wybranym okresie.">
          {() =>
            events.length === 0 ? (
              <p className="subtle">Brak zdarzeń dla wybranych filtrów.</p>
            ) : (
              <>
                <div className="list">
                  {grouped.map((g) => (
                    <div key={g.day}>
                      <div className="day-label">{fmtWeekday(parseDayKey(g.day))}</div>
                      {g.items.map((e) => {
                        const Icon = TYPE_ICON[e.type] ?? Activity;
                        return (
                          <div key={e.event_id ?? `${e.t}-${e.action}`} className="list-item">
                            <span className={`icon-box tone-${EVENT_TYPES[e.type]?.tone ?? 'neutral'}`}>
                              <Icon size={15} />
                            </span>
                            <div className="list-main">
                              <div className="list-title">{eventText(e)}</div>
                              <div className="list-sub">
                                {nameOf(e)} · <code className="inline-code">action: {String(e.action)}</code>
                              </div>
                            </div>
                            <Badge tone={EVENT_TYPES[e.type]?.tone}>{EVENT_TYPES[e.type]?.label ?? e.type}</Badge>
                            <div className="list-meta" style={{ minWidth: 64 }}>
                              {fmtTimeSec(e.t)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
                {events.length > limit && (
                  <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
                    <Button onClick={() => setLimit((l) => l + 100)}>Pokaż więcej ({events.length - limit})</Button>
                  </div>
                )}
              </>
            )
          }
        </QueryState>
      </Card>
    </div>
  );
}
