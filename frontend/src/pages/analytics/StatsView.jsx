// Statystyki: min / średnia / max z porównaniem do poprzedniego okresu, wykres okresowy, zużycie energii.
import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, Flame, Minus, PlugZap, Snowflake, Sun } from 'lucide-react';
import { Card, QueryState, Segmented, Select, SourceBadge, StatTile } from '../../components/ui.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { axisProps, chartMargin, ChartTooltip, gridProps } from '../../components/charts.jsx';
import { useApi } from '../../hooks/useApi.js';
import { useSeries } from '../../hooks/useAnalytics.js';
import { api } from '../../api/endpoints.js';
import { bucketForBars, buildStatsTable, changeKind, changeOf, metricMeta, pickExtremes, pivotSeries, previousRange, seriesDefs, SERIES_SOURCES, sourceOfDevice, statRows } from '../../lib/analytics.js';
import { fmtDateTime, fmtNum, fmtPct, timeTickFormatter } from '../../lib/format.js';
import { summarizeBy } from '../../lib/stats.js';
import { SeriesChart } from './parts.jsx';

const STATS = [
  { value: 'avg', label: 'Średnia' },
  { value: 'min', label: 'Minimum' },
  { value: 'max', label: 'Maksimum' },
];
const GRANULARITY = [
  { value: 'auto', label: 'Automatycznie' },
  { value: '3600', label: 'Godzina' },
  { value: '86400', label: 'Doba' },
];

function Change({ change, unit, digits }) {
  const kind = changeKind(change, digits);
  if (kind === 'none') return <span className="subtle">–</span>;
  if (kind === 'flat')
    return (
      <span className="row-nowrap subtle" style={{ gap: 4 }}>
        <Minus size={14} />
        bez zmian
      </span>
    );
  const Icon = kind === 'up' ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="row-nowrap" style={{ gap: 4 }}>
      <Icon size={14} />
      {change.abs > 0 ? '+' : ''}
      {fmtNum(change.abs, digits)} {unit}
      {change.pct !== null && <span className="subtle">({change.pct > 0 ? '+' : ''}{fmtPct(change.pct, 0)})</span>}
    </span>
  );
}

function DailyBars({ rows, dataKey, color, label }) {
  const span = rows.length ? rows[rows.length - 1].t - rows[0].t : 0;
  return (
    <div className="chart chart-sm">
      <ResponsiveContainer>
        <BarChart data={rows} margin={chartMargin}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="t" tickFormatter={timeTickFormatter(Math.max(span, 48 * 3600e3))} {...axisProps} minTickGap={24} />
          <YAxis {...axisProps} width={44} tickFormatter={(v) => fmtNum(v, v >= 10 || Number.isInteger(v) ? 0 : 1)} />
          <Tooltip content={<ChartTooltip series={{ [dataKey]: { label, unit: 'kWh', digits: 2 } }} labelFormat={fmtDateTime} />} cursor={{ fill: 'var(--surface-3)' }} />
          <Bar dataKey={dataKey} fill={color} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function StatsView({ devices, range }) {
  const prev = useMemo(() => previousRange(range), [range]);
  const bySource = useMemo(() => {
    const out = { env: [], power: [], heat: [] };
    for (const d of devices) {
      const s = sourceOfDevice(d);
      if (s) out[s].push(d);
    }
    return out;
  }, [devices]);
  const ids = (s) => bySource[s].map((d) => Number(d.id));

  const cur = {
    env: useSeries('env', range, ids('env')),
    power: useSeries('power', range, ids('power')),
    heat: useSeries('heat', range, ids('heat')),
  };
  const old = {
    env: useSeries('env', prev, ids('env')),
    power: useSeries('power', prev, ids('power')),
    heat: useSeries('heat', prev, ids('heat')),
  };

  const powerNow = useApi(() => api.powerDaily(range), [range.from, range.to], { enabled: bySource.power.length > 0 });
  const powerOld = useApi(() => api.powerDaily(prev), [prev.from, prev.to], { enabled: bySource.power.length > 0 });
  const heatNow = useApi(() => api.heatDaily(range), [range.from, range.to], { enabled: bySource.heat.length > 0 });
  const heatOld = useApi(() => api.heatDaily(prev), [prev.from, prev.to], { enabled: bySource.heat.length > 0 });

  // Tabela: jedno urządzenie × jedna wielkość (bez liczników narastających).
  const table = useMemo(
    () =>
      buildStatsTable(
        { env: cur.env.data?.rows, power: cur.power.data?.rows, heat: cur.heat.data?.rows },
        { env: old.env.data?.rows, power: old.power.data?.rows, heat: old.heat.data?.rows },
        bySource,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cur.env.data, cur.power.data, cur.heat.data, old.env.data, old.power.data, old.heat.data, bySource],
  );

  const { warmest, coldest } = pickExtremes(table);
  const sum = (q) => (q.data ? summarizeBy(q.data, 'energy_kwh').sum : null);
  const powerKwh = sum(powerNow);
  const heatKwh = sum(heatNow);

  // Wykres okresowy: wybór wielkości, statystyki i przedziału.
  const options = useMemo(() => {
    const out = [];
    for (const source of Object.keys(SERIES_SOURCES)) {
      if (!bySource[source].length) continue;
      for (const [key, meta] of Object.entries(SERIES_SOURCES[source].metrics)) {
        if (!meta.counter) out.push({ value: `${source}:${key}`, label: `${meta.label} (${SERIES_SOURCES[source].label.toLowerCase()})` });
      }
    }
    return out;
  }, [bySource]);
  const [pick, setPick] = useState('');
  const chosen = options.find((o) => o.value === pick)?.value ?? options[0]?.value ?? '';
  const [stat, setStat] = useState('avg');
  const [gran, setGran] = useState('auto');
  const [kind, setKind] = useState('bars');
  const [source, metric] = chosen.split(':');
  // Słupki przy bucket=auto dostają grubszy przedział (≤ 100 słupków na urządzenie), linia – gęstszy.
  const bucketArg = gran !== 'auto' ? Number(gran) : kind === 'bars' ? bucketForBars(range.to - range.from) : 'auto';
  const chartQ = useSeries(source ?? 'env', range, source ? ids(source) : [], { bucket: bucketArg, enabled: Boolean(source) });
  const defs = useMemo(() => (source ? seriesDefs({ source, metrics: [metric] }, bySource[source]) : []), [source, metric, bySource]);
  const rows = useMemo(() => (chartQ.data ? pivotSeries(chartQ.data.rows, defs, 0) : []), [chartQ.data, defs]);
  const chartRows = useMemo(() => statRows(rows, defs, stat), [rows, defs, stat]);
  const meta = source ? metricMeta(source, metric) : null;

  const noDevices = !bySource.env.length && !bySource.power.length && !bySource.heat.length;

  return (
    <div className="stack-lg">
      {noDevices && <p className="subtle">Wybierz co najmniej jedno urządzenie z danymi historycznymi.</p>}

      <div className="tiles-4">
        <StatTile label="Najcieplejsze pomieszczenie" icon={Sun} tone="warning" value={warmest ? fmtNum(warmest.mean, 1) : '–'} unit="°C" foot={warmest ? `${warmest.location ?? warmest.device} · średnia z okresu` : 'brak danych'} />
        <StatTile label="Najchłodniejsze pomieszczenie" icon={Snowflake} tone="info" value={coldest ? fmtNum(coldest.mean, 1) : '–'} unit="°C" foot={coldest ? `${coldest.location ?? coldest.device} · średnia z okresu` : 'brak danych'} />
        <StatTile
          label="Energia elektryczna (listwy)"
          icon={PlugZap}
          tone="success"
          loading={powerNow.loading && powerNow.data === undefined}
          value={powerKwh === null ? '–' : fmtNum(powerKwh, 1)}
          unit="kWh"
          foot={powerKwh !== null && sum(powerOld) ? <Change change={changeOf(powerKwh, sum(powerOld))} unit="kWh" digits={1} /> : 'w wybranym okresie'}
        />
        <StatTile
          label="Energia cieplna"
          icon={Flame}
          tone="danger"
          loading={heatNow.loading && heatNow.data === undefined}
          value={heatKwh === null ? '–' : fmtNum(heatKwh, 0)}
          unit="kWh"
          foot={heatKwh !== null && sum(heatOld) ? <Change change={changeOf(heatKwh, sum(heatOld))} unit="kWh" digits={0} /> : 'w wybranym okresie'}
        />
      </div>

      <Card title="Wielkości w wybranym okresie" subtitle="Średnia jest ważona liczbą pomiarów. Zmiana dotyczy średniej względem poprzedniego okresu o tej samej długości." actions={<SourceBadge source={cur.env.source ?? cur.power.source ?? cur.heat.source} reason={cur.env.reason ?? cur.power.reason ?? cur.heat.reason} />}>
        <DataTable
          rows={table}
          rowKey={(r) => r.id}
          pageSize={Infinity}
          emptyText="Brak pomiarów w wybranym zakresie."
          columns={[
            { key: 'device', label: 'Urządzenie', render: (r) => <><div>{r.device}</div>{r.location && <div className="subtle" style={{ fontSize: 12 }}>{r.location}</div>}</> },
            { key: 'metric', label: 'Wielkość' },
            { key: 'min', label: 'Min', num: true, render: (r) => `${fmtNum(r.min, r.digits)} ${r.unit}` },
            { key: 'mean', label: 'Średnia', num: true, render: (r) => <b>{fmtNum(r.mean, r.digits)} {r.unit}</b> },
            { key: 'max', label: 'Maks', num: true, render: (r) => `${fmtNum(r.max, r.digits)} ${r.unit}` },
            { key: 'n', label: 'Pomiarów', num: true, render: (r) => fmtNum(r.n, 0) },
            { key: 'prevMean', label: 'Poprzedni okres', num: true, render: (r) => (r.prevMean === null ? '–' : `${fmtNum(r.prevMean, r.digits)} ${r.unit}`) },
            { key: 'change', label: 'Zmiana', sortValue: (r) => r.change?.abs ?? null, render: (r) => <Change change={r.change} unit={r.unit} digits={r.digits} /> },
          ]}
        />
      </Card>

      <Card
        title="Wykres okresowy"
        subtitle="Jak w „statystykach” Home Assistanta: wybierz wielkość, rodzaj statystyki i przedział"
        actions={
          <div className="row">
            <Select className="select-auto" value={chosen} onChange={setPick} options={options.length ? options : [{ value: '', label: 'Brak wielkości' }]} aria-label="Wielkość" />
            <Segmented size="sm" value={stat} onChange={setStat} options={STATS} />
            <Select className="select-auto" value={gran} onChange={setGran} options={GRANULARITY} aria-label="Przedział" />
            <Segmented size="sm" value={kind} onChange={setKind} options={[{ value: 'bars', label: 'Słupki' }, { value: 'line', label: 'Linia' }]} />
          </div>
        }
      >
        <QueryState query={chartQ} endpoint="GET /api/analytics/series" owner="Osoba 2 / 4" empty={(d) => !d?.rows?.length} skeletonHeight={280}>
          {() =>
            kind === 'line' ? (
              <SeriesChart data={statRows(pivotSeries(chartQ.data.rows, defs, chartQ.data.bucketMs), defs, stat)} defs={defs} showBand={false} height={280} />
            ) : (
              <div className="chart">
                <ResponsiveContainer>
                  <BarChart data={chartRows} margin={chartMargin}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="t" tickFormatter={timeTickFormatter(chartRows.length ? chartRows[chartRows.length - 1].t - chartRows[0].t : 0)} {...axisProps} minTickGap={28} />
                    <YAxis {...axisProps} width={46} tickFormatter={(v) => fmtNum(v, meta?.digits > 1 ? 1 : (meta?.digits ?? 1))} />
                    <Tooltip content={<ChartTooltip series={Object.fromEntries(defs.map((d) => [d.id, { label: d.label, unit: d.unit, digits: d.digits }]))} labelFormat={fmtDateTime} />} cursor={{ fill: 'var(--surface-3)' }} />
                    {defs.map((d) => (
                      <Bar key={d.id} dataKey={d.id} fill={d.color} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )
          }
        </QueryState>
      </Card>

      {(bySource.power.length > 0 || bySource.heat.length > 0) && (
        <Card title="Zużycie energii na dobę" subtitle="Z przyrostów liczników (a gdy licznika brak, z całkowania mocy)">
          <div className="stack-lg">
            {bySource.power.length > 0 && (
              <QueryState query={powerNow} endpoint="GET /api/energy/daily" owner="Osoba 4 / 7" skeletonHeight={210}>
                {(rows2) => (
                  <>
                    <div className="subtle" style={{ fontSize: 12.5, marginBottom: 6 }}>Energia elektryczna: listwy zasilające</div>
                    <DailyBars rows={rows2} dataKey="energy_kwh" color="var(--chart-power)" label="Energia elektryczna" />
                  </>
                )}
              </QueryState>
            )}
            {bySource.heat.length > 0 && (
              <QueryState query={heatNow} endpoint="GET /api/heatmeter/daily" owner="Osoba 4 / 7" skeletonHeight={210}>
                {(rows2) => (
                  <>
                    <div className="subtle" style={{ fontSize: 12.5, marginBottom: 6 }}>Energia cieplna: ciepłomierz</div>
                    <DailyBars rows={rows2} dataKey="energy_kwh" color="var(--chart-energy)" label="Energia cieplna" />
                  </>
                )}
              </QueryState>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
