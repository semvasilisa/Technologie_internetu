import { useEffect, useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, Droplets, Leaf, Thermometer, TrendingDown, TrendingUp, TriangleAlert } from 'lucide-react';
import { Badge, Button, Callout, Card, QueryState, Select, Skeleton, SourceBadge, StatTile } from '../components/ui.jsx';
import { DataTable } from '../components/DataTable.jsx';
import { DateRangePicker, defaultRange, resolveRange } from '../components/DateRange.jsx';
import { axisProps, chartMargin, ChartTooltip, COLORS, GradientDef } from '../components/charts.jsx';
import { useApi, useDevices, useDeviceState } from '../hooks/useApi.js';
import { api } from '../api/endpoints.js';
import { devicesOfType } from '../lib/devices.js';
import { fmtDate, fmtDateTime, fmtNum, fmtPct, fmtRelative, timeTickFormatter } from '../lib/format.js';
import { anomalies, dailyRange, downsample, shareInRange, summarizeBy, trendPerDay } from '../lib/stats.js';
import { downloadCSV, stampedName } from '../lib/export.js';

const COMFORT_T = [20, 24];
const COMFORT_H = [40, 60];

function MeasureChart({ data, dataKey, color, unit, comfort, label, digits = 1, gid }) {
  const span = data.length ? data[data.length - 1].t - data[0].t : 0;
  return (
    <div className="chart">
      <ResponsiveContainer>
        <AreaChart data={data} margin={chartMargin}>
          <defs>
            <GradientDef id={gid} color={color} />
          </defs>
          <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
          <ReferenceArea y1={comfort[0]} y2={comfort[1]} fill="var(--success)" fillOpacity={0.07} ifOverflow="extendDomain" />
          <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={timeTickFormatter(span)} {...axisProps} minTickGap={48} />
          <YAxis {...axisProps} width={44} domain={['dataMin - 1', 'dataMax + 1']} tickFormatter={(v) => `${fmtNum(v, 0)}${unit === '%' ? '%' : '°'}`} />
          <Tooltip content={<ChartTooltip series={{ [dataKey]: { label, unit, digits } }} />} />
          <Area type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2} fill={`url(#${gid})`} dot={false} isAnimationActive={false} connectNulls />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function Environment() {
  const devicesQ = useDevices();
  const stateQ = useDeviceState();
  const sensors = devicesOfType(devicesQ.data ?? [], 'env');
  const [deviceId, setDeviceId] = useState('');
  const [range, setRange] = useState(() => defaultRange('7d'));

  useEffect(() => {
    if (!deviceId && sensors.length) setDeviceId(String(sensors[0].id));
  }, [sensors, deviceId]);

  const device = sensors.find((s) => String(s.id) === deviceId);
  const readingsQ = useApi(() => api.readings(device.id, resolveRange(range)), [device?.id, range.preset, range.from, range.to], {
    poll: true,
    enabled: Boolean(device),
  });

  const data = readingsQ.data ?? [];
  const chartData = useMemo(() => downsample(data, ['temperature', 'humidity'], 420), [data]);
  const t = summarizeBy(data, 'temperature');
  const h = summarizeBy(data, 'humidity');
  const latest = data[data.length - 1];
  const trend = trendPerDay(data, 'temperature');
  const comfort = useMemo(() => {
    const vals = data.filter((p) => p.temperature !== null && p.humidity !== null);
    if (!vals.length) return null;
    return vals.filter((p) => p.temperature >= COMFORT_T[0] && p.temperature <= COMFORT_T[1] && p.humidity >= COMFORT_H[0] && p.humidity <= COMFORT_H[1]).length / vals.length;
  }, [data]);
  const outliers = useMemo(() => anomalies(data, 'temperature', 3), [data]);
  const daily = useMemo(() => {
    const tt = dailyRange(data, 'temperature');
    const hh = new Map(dailyRange(data, 'humidity').map((d) => [d.day, d]));
    return tt.map((d) => ({ day: d.day, t: d.t, tMin: d.min, tMean: d.mean, tMax: d.max, hMin: hh.get(d.day)?.min, hMean: hh.get(d.day)?.mean, hMax: hh.get(d.day)?.max, count: d.count })).reverse();
  }, [data]);

  const limited = readingsQ.source === 'backend' && data.length === 50;

  const exportCsv = () =>
    downloadCSV(stampedName(`pomiary_${device?.name ?? 'czujnik'}`.replace(/\s+/g, '_')), data, [
      { key: 't', label: 'Data i czas', csv: (r) => fmtDateTime(r.t) },
      { key: 'temperature', label: 'Temperatura [°C]' },
      { key: 'humidity', label: 'Wilgotność [%]' },
    ]);

  const state = stateQ.data ?? {};

  return (
    <div className="stack-lg">
      <div className="toolbar" style={{ marginBottom: 0 }}>
        <Select
          className="select-auto"
          value={deviceId}
          onChange={setDeviceId}
          options={sensors.length ? sensors.map((s) => ({ value: String(s.id), label: s.name })) : [{ value: '', label: 'Brak czujników' }]}
          aria-label="Czujnik"
        />
        <DateRangePicker value={range} onChange={setRange} />
        <span className="spacer" />
        <SourceBadge source={readingsQ.source} reason={readingsQ.reason} />
        <Button icon={Download} onClick={exportCsv} disabled={!data.length}>
          Eksport CSV
        </Button>
      </div>

      {limited && (
        <Callout tone="warning" icon={TriangleAlert} title="Backend zwraca tylko 50 ostatnich pomiarów">
          Endpoint <code>GET /api/readings/:deviceId</code> ma w zapytaniu <code>LIMIT 50</code> i nie filtruje po dacie, więc zakres historyczny jest ograniczony. Panel wysyła już
          parametry <code>?from=&amp;to=</code> – wystarczy je obsłużyć w backendzie (API_KONTRAKT.md, Osoba 2 / 4).
        </Callout>
      )}

      {sensors.length > 1 && (
        <div className="tiles-4">
          {sensors.map((s) => (
            <button key={s.id} type="button" className="card tile" style={{ textAlign: 'left', cursor: 'pointer', borderColor: String(s.id) === deviceId ? 'var(--accent)' : undefined }} onClick={() => setDeviceId(String(s.id))}>
              <div className="tile-head">
                <span className="tile-icon tone-warning">
                  <Thermometer size={16} />
                </span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.location ?? s.name}</span>
              </div>
              <div className="tile-value">
                {fmtNum(state[s.id]?.temperature, 1)}
                <span className="tile-unit">°C</span>
                <span className="tile-unit" style={{ marginLeft: 10 }}>
                  {fmtNum(state[s.id]?.humidity, 0)}%
                </span>
              </div>
              <div className="tile-foot">
                {state[s.id]?.battery !== undefined && <Badge tone={state[s.id].battery < 25 ? 'danger' : 'neutral'}>bateria {state[s.id].battery}%</Badge>}
                {fmtRelative(state[s.id]?.last_seen)}
              </div>
            </button>
          ))}
        </div>
      )}

      <div className="tiles-4">
        <StatTile label="Temperatura teraz" icon={Thermometer} tone="warning" loading={readingsQ.loading && !latest} value={fmtNum(latest?.temperature, 1)} unit="°C"
          foot={trend !== null ? (
            <span className="row-nowrap" style={{ gap: 4 }}>
              {trend >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
              trend {trend >= 0 ? '+' : ''}{fmtNum(trend, 2)} °C/dobę
            </span>
          ) : 'brak trendu'}
        />
        <StatTile label="Temperatura w okresie" icon={Thermometer} tone="warning" loading={readingsQ.loading && !data.length} value={fmtNum(t.mean, 1)} unit="°C śr." foot={`min ${fmtNum(t.min, 1)} · max ${fmtNum(t.max, 1)} · σ ${fmtNum(t.std, 2)}`} />
        <StatTile label="Wilgotność" icon={Droplets} tone="info" loading={readingsQ.loading && !data.length} value={fmtNum(latest?.humidity, 0)} unit="%" foot={`średnio ${fmtNum(h.mean, 0)}% · zakres ${fmtNum(h.min, 0)}–${fmtNum(h.max, 0)}%`} />
        <StatTile label="Czas w strefie komfortu" icon={Leaf} tone="success" loading={readingsQ.loading && !data.length} value={comfort === null ? '–' : fmtPct(comfort)} foot={`20–24 °C i 40–60% · udział w temp.: ${fmtPct(shareInRange(data, 'temperature', ...COMFORT_T) ?? 0)}`} />
      </div>

      {outliers.length > 0 && (
        <Callout tone="warning" icon={TriangleAlert} title={`Wykryto ${outliers.length} odczytów odstających (z-score ≥ 3)`}>
          Np. {fmtDateTime(outliers[0].t)} – {fmtNum(outliers[0].temperature, 1)} °C przy średniej {fmtNum(t.mean, 1)} °C. Nagły spadek temperatury zwykle oznacza otwarte okno lub
          drzwi.
        </Callout>
      )}

      <div className="grid-2">
        <Card title="Temperatura" subtitle="Zielone pole – strefa komfortu 20–24 °C" actions={<Badge>{data.length} pomiarów</Badge>}>
          {device ? (
            <QueryState query={readingsQ} endpoint="GET /api/readings/:deviceId" skeletonHeight={280}>
              {() => <MeasureChart data={chartData} dataKey="temperature" color={COLORS.temp} unit="°C" comfort={COMFORT_T} label="Temperatura" gid="env-t" />}
            </QueryState>
          ) : (
            <Skeleton height={280} />
          )}
        </Card>
        <Card title="Wilgotność względna" subtitle="Zielone pole – zalecany zakres 40–60%">
          {device ? (
            <QueryState query={readingsQ} endpoint="GET /api/readings/:deviceId" skeletonHeight={280}>
              {() => <MeasureChart data={chartData} dataKey="humidity" color={COLORS.hum} unit="%" comfort={COMFORT_H} label="Wilgotność" digits={0} gid="env-h" />}
            </QueryState>
          ) : (
            <Skeleton height={280} />
          )}
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Statystyki dobowe" subtitle="Minimum, średnia i maksimum dla każdego dnia" flush>
          <DataTable
            rows={daily}
            rowKey={(r) => r.day}
            pageSize={10}
            columns={[
              { key: 't', label: 'Dzień', render: (r) => fmtDate(r.t), nowrap: true },
              { key: 'tMin', label: 'T min', num: true, render: (r) => fmtNum(r.tMin, 1) },
              { key: 'tMean', label: 'T śr.', num: true, render: (r) => <strong>{fmtNum(r.tMean, 1)}</strong> },
              { key: 'tMax', label: 'T max', num: true, render: (r) => fmtNum(r.tMax, 1) },
              { key: 'hMean', label: 'RH śr.', num: true, render: (r) => `${fmtNum(r.hMean, 0)}%` },
              { key: 'count', label: 'Pomiary', num: true },
            ]}
          />
        </Card>
        <Card title="Tabela pomiarów" subtitle={device ? `${device.name} · ${device.ieee}` : ''} flush>
          <DataTable
            rows={data}
            rowKey={(r) => r.t}
            pageSize={10}
            initialSort={{ key: 't', dir: 'desc' }}
            columns={[
              { key: 't', label: 'Data i czas', render: (r) => fmtDateTime(r.t), nowrap: true },
              { key: 'temperature', label: 'Temperatura [°C]', num: true, render: (r) => fmtNum(r.temperature, 1) },
              { key: 'humidity', label: 'Wilgotność [%]', num: true, render: (r) => fmtNum(r.humidity, 1) },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}
