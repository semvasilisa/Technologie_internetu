import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AnalysisHub from './analytics/AnalysisHub.jsx';
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  Activity,
  BrainCircuit,
  CalendarClock,
  CloudSun,
  Download,
  FileBarChart,
  Flame,
  KeyRound,
  Leaf,
  Lightbulb,
  PiggyBank,
  PlugZap,
  Printer,
  Thermometer,
  TriangleAlert,
  TrendingUp,
} from 'lucide-react';
import { Badge, Button, Card, Field, LineTabs, QueryState, Select, Skeleton, SourceBadge, StatTile } from '../components/ui.jsx';
import { DataTable } from '../components/DataTable.jsx';
import { DateRangePicker, defaultRange, resolveRange } from '../components/DateRange.jsx';
import { axisProps, chartMargin, ChartTooltip, COLORS, Legend } from '../components/charts.jsx';
import { useApi, useDevices } from '../hooks/useApi.js';
import { useOutdoor } from '../hooks/useOutdoor.js';
import { useSettings } from '../hooks/useSettings.js';
import { api } from '../api/endpoints.js';
import { devicesOfType } from '../lib/devices.js';
import { METHODS, RESULTS, ROLES, scheduleLabel, zoneLabel } from '../lib/access.js';
import { EVENT_TYPES, eventText } from '../lib/events.js';
import { dayKey, fmtDate, fmtDateTime, fmtDayShort, fmtMinutesOfDay, fmtNum, fmtPct, parseDayKey } from '../lib/format.js';
import { anomalies, dailyRange, describeCorrelation, learnSchedule, linearRegression, pearson, percentile, shareInRange, summarize, summarizeBy, trendPerDay, weekHourMatrix } from '../lib/stats.js';
import { downloadCSV, printPage, stampedName } from '../lib/export.js';
import { DATA_MODES } from '../lib/settings.js';

const DAY = 24 * 3600e3;

const REPORT_TYPES = {
  env: { label: 'Warunki środowiskowe', icon: Thermometer, description: 'Temperatura i wilgotność wybranego czujnika' },
  heat: { label: 'Ciepłomierz – zużycie energii', icon: Flame, description: 'Dzienne zużycie energii cieplnej i korelacja z pogodą' },
  power: { label: 'Listwa – zużycie energii', icon: PlugZap, description: 'Dzienne zużycie energii elektrycznej' },
  access: { label: 'Dostęp użytkownika', icon: KeyRound, description: 'Historia wejść i odmów wybranej osoby' },
  events: { label: 'Zdarzenia z wejść binarnych', icon: Activity, description: 'Przyciski, obecność i alarmy' },
};

function Insight({ icon: Icon, tone = 'accent', title, children }) {
  return (
    <div className="insight">
      <span className={`icon-box tone-${tone}`}>
        <Icon size={16} />
      </span>
      <div>
        <div className="insight-title">{title}</div>
        <div className="subtle">{children}</div>
      </div>
    </div>
  );
}

function ReportDoc({ title, subtitle, range, source, reason, onCsv, children }) {
  const { dataMode } = useSettings();
  return (
    <Card>
      <div className="report-header">
        <div>
          <div className="subtle" style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>
            Raport · ZigBee Hub – system IoT biura
          </div>
          <h2 style={{ marginTop: 4 }}>{title}</h2>
          {subtitle && <div className="muted" style={{ marginTop: 2 }}>{subtitle}</div>}
        </div>
        <div className="stack" style={{ gap: 8, alignItems: 'flex-end' }}>
          <div className="report-meta">
            <div>
              Okres: <strong>{fmtDate(range.from)} – {fmtDate(range.to)}</strong>
            </div>
            <div>Wygenerowano: {fmtDateTime(Date.now())}</div>
            <div>Źródło: {source === 'backend' ? 'backend (dane rzeczywiste)' : `dane demo (${DATA_MODES[dataMode].label.toLowerCase()})`}</div>
          </div>
          <div className="row no-print">
            <SourceBadge source={source} reason={reason} />
            {onCsv && (
              <Button size="sm" icon={Download} onClick={onCsv}>
                CSV
              </Button>
            )}
            <Button size="sm" icon={Printer} onClick={printPage}>
              Drukuj / PDF
            </Button>
          </div>
        </div>
      </div>
      <div className="stack-lg">{children}</div>
    </Card>
  );
}

// ---------------- Raport: środowisko ----------------
function EnvReport({ device, range }) {
  const q = useApi(() => api.readings(device.id, range), [device.id, range.from, range.to]);
  const data = q.data ?? [];
  const t = summarizeBy(data, 'temperature');
  const h = summarizeBy(data, 'humidity');
  const daily = useMemo(() => {
    const tt = dailyRange(data, 'temperature');
    const hh = new Map(dailyRange(data, 'humidity').map((d) => [d.day, d]));
    return tt.map((d) => ({ day: d.day, t: d.t, tMin: d.min, tMean: d.mean, tMax: d.max, hMean: hh.get(d.day)?.mean, count: d.count }));
  }, [data]);
  const out = anomalies(data, 'temperature', 3);
  const trend = trendPerDay(data, 'temperature');
  const csv = () =>
    downloadCSV(stampedName('raport_srodowisko'), daily, [
      { key: 'day', label: 'Dzień' },
      { key: 'tMin', label: 'T min [°C]' },
      { key: 'tMean', label: 'T średnia [°C]', csv: (r) => Math.round(r.tMean * 100) / 100 },
      { key: 'tMax', label: 'T max [°C]' },
      { key: 'hMean', label: 'RH średnia [%]', csv: (r) => Math.round(r.hMean * 10) / 10 },
      { key: 'count', label: 'Liczba pomiarów' },
    ]);

  return (
    <ReportDoc title={`Warunki środowiskowe – ${device.name}`} subtitle={`${device.model ?? ''} · ${device.location ?? ''} · IEEE ${device.ieee}`} range={range} source={q.source} reason={q.reason} onCsv={csv}>
      <QueryState query={q} endpoint="GET /api/readings/:deviceId">
        {() => (
          <>
            <div className="tiles-4">
              <StatTile label="Średnia temperatura" icon={Thermometer} tone="warning" value={fmtNum(t.mean, 1)} unit="°C" foot={`min ${fmtNum(t.min, 1)} · max ${fmtNum(t.max, 1)}`} />
              <StatTile label="Średnia wilgotność" icon={Thermometer} tone="info" value={fmtNum(h.mean, 0)} unit="%" foot={`min ${fmtNum(h.min, 0)} · max ${fmtNum(h.max, 0)}%`} />
              <StatTile label="Komfort cieplny" icon={Leaf} tone="success" value={fmtPct(shareInRange(data, 'temperature', 20, 24) ?? 0)} foot="czasu w zakresie 20–24 °C" />
              <StatTile label="Liczba pomiarów" icon={FileBarChart} tone="neutral" value={data.length} foot={`${daily.length} dni`} />
            </div>
            <div className="chart">
              <ResponsiveContainer>
                <LineChart data={daily} margin={chartMargin}>
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="t" tickFormatter={fmtDayShort} {...axisProps} minTickGap={14} />
                  <YAxis {...axisProps} width={44} domain={['dataMin - 1', 'dataMax + 1']} tickFormatter={(v) => `${fmtNum(v, 0)}°`} />
                  <Tooltip content={<ChartTooltip labelFormat={fmtDate} series={{ tMin: { label: 'T min', unit: '°C' }, tMean: { label: 'T średnia', unit: '°C' }, tMax: { label: 'T max', unit: '°C' } }} />} />
                  <Line dataKey="tMax" stroke={COLORS.supply} strokeWidth={1.5} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
                  <Line dataKey="tMean" stroke={COLORS.temp} strokeWidth={2.5} dot={{ r: 2.5 }} isAnimationActive={false} />
                  <Line dataKey="tMin" stroke={COLORS.return} strokeWidth={1.5} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <Legend items={[{ label: 'T max', color: COLORS.supply, line: true }, { label: 'T średnia dobowa', color: COLORS.temp, line: true }, { label: 'T min', color: COLORS.return, line: true }]} />
            <div className="insights">
              <Insight icon={TrendingUp} title={trend === null ? 'Trend: brak danych' : `Trend temperatury: ${trend >= 0 ? '+' : ''}${fmtNum(trend, 2)} °C na dobę`}>
                {Math.abs(trend ?? 0) < 0.05 ? 'Temperatura stabilna w analizowanym okresie.' : trend > 0 ? 'Temperatura rośnie – sprawdź nastawy ogrzewania.' : 'Temperatura spada – możliwy wpływ pogody lub obniżenie nastaw.'}
              </Insight>
              <Insight icon={TriangleAlert} tone={out.length ? 'warning' : 'success'} title={out.length ? `${out.length} odczytów odstających` : 'Brak odczytów odstających'}>
                {out.length ? `Pierwszy: ${fmtDateTime(out[0].t)} (${fmtNum(out[0].temperature, 1)} °C). Krótkie spadki temperatury wskazują na wietrzenie pomieszczenia.` : 'Wszystkie odczyty mieszczą się w 3 odchyleniach standardowych od średniej.'}
              </Insight>
            </div>
            <div className="table-scroll">
              <DataTable
                rows={daily}
                rowKey={(r) => r.day}
                pageSize={Infinity}
                columns={[
                  { key: 't', label: 'Dzień', render: (r) => fmtDate(r.t) },
                  { key: 'tMin', label: 'T min [°C]', num: true, render: (r) => fmtNum(r.tMin, 1) },
                  { key: 'tMean', label: 'T śr. [°C]', num: true, render: (r) => fmtNum(r.tMean, 1) },
                  { key: 'tMax', label: 'T max [°C]', num: true, render: (r) => fmtNum(r.tMax, 1) },
                  { key: 'hMean', label: 'RH śr. [%]', num: true, render: (r) => fmtNum(r.hMean, 0) },
                  { key: 'count', label: 'Pomiary', num: true },
                ]}
              />
            </div>
          </>
        )}
      </QueryState>
    </ReportDoc>
  );
}

// ---------------- Raport: ciepłomierz ----------------
function HeatReport({ range }) {
  const q = useApi(() => api.heatDaily(range), [range.from, range.to]);
  const outdoor = useOutdoor(q.source);
  const rows = (q.data ?? []).map((d) => ({ ...d, outdoor: outdoor.daily?.get(d.day) ?? d.outdoor_temp_c ?? null }));
  const full = rows.filter((d) => d.day !== dayKey(Date.now()));
  const s = summarizeBy(full, 'energy_kwh');
  const max = full.reduce((a, d) => (d.energy_kwh > (a?.energy_kwh ?? -1) ? d : a), null);
  const r = pearson(full.map((d) => d.outdoor), full.map((d) => d.energy_kwh));
  const reg = linearRegression(full.map((d) => d.outdoor), full.map((d) => d.energy_kwh));
  const csv = () =>
    downloadCSV(stampedName('raport_cieplomierz'), rows, [
      { key: 'day', label: 'Dzień' },
      { key: 'energy_kwh', label: 'Energia [kWh]' },
      { key: 'avg_power_kw', label: 'Średnia moc [kW]' },
      { key: 'avg_supply_c', label: 'T zasilania [°C]' },
      { key: 'avg_return_c', label: 'T powrotu [°C]' },
      { key: 'outdoor', label: 'T zewnętrzna [°C]' },
    ]);

  return (
    <ReportDoc title="Zużycie energii cieplnej" subtitle="Ciepłomierz – moduł własny ESP32-C6 + 2× DS18B20" range={range} source={q.source} reason={q.reason} onCsv={csv}>
      <QueryState query={q} endpoint="GET /api/heatmeter/daily" owner="Osoba 4 / 7">
        {() => (
          <>
            <div className="tiles-4">
              <StatTile label="Zużycie w okresie" icon={Flame} tone="violet" value={fmtNum(s.sum, 0)} unit="kWh" foot={`${fmtNum(s.sum * 0.0036, 2)} GJ`} />
              <StatTile label="Średnio na dobę" icon={Flame} tone="violet" value={fmtNum(s.mean, 1)} unit="kWh" foot={`σ ${fmtNum(s.std, 1)} kWh`} />
              <StatTile label="Dzień maksymalny" icon={TrendingUp} tone="danger" value={fmtNum(max?.energy_kwh, 1)} unit="kWh" foot={max ? fmtDate(max.t) : '—'} />
              <StatTile label="Korelacja z pogodą" icon={CloudSun} tone="success" value={fmtNum(r, 2)} foot={describeCorrelation(r)} />
            </div>
            <div className="chart">
              <ResponsiveContainer>
                <ComposedChart data={rows} margin={chartMargin}>
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="t" tickFormatter={fmtDayShort} {...axisProps} minTickGap={14} />
                  <YAxis yAxisId="e" {...axisProps} width={44} />
                  <YAxis yAxisId="o" orientation="right" {...axisProps} width={36} tickFormatter={(v) => `${fmtNum(v, 0)}°`} />
                  <Tooltip cursor={{ fill: 'var(--surface-3)' }} content={<ChartTooltip labelFormat={fmtDate} series={{ energy_kwh: { label: 'Energia', unit: 'kWh' }, outdoor: { label: 'Temp. zewn.', unit: '°C' } }} />} />
                  <Bar yAxisId="e" dataKey="energy_kwh" fill={COLORS.energy} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                  <Line yAxisId="o" dataKey="outdoor" stroke={COLORS.outdoor} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <div className="insights">
              <Insight icon={CloudSun} tone="success" title={describeCorrelation(r)[0].toUpperCase() + describeCorrelation(r).slice(1)}>
                {reg ? `Model liniowy: E = ${fmtNum(reg.intercept, 1)} ${reg.slope < 0 ? '−' : '+'} ${fmtNum(Math.abs(reg.slope), 2)} · T_zewn [kWh/dobę], R² = ${fmtNum(reg.r2, 2)}.` : 'Za mało danych do wyznaczenia modelu.'}
              </Insight>
            </div>
            <div className="table-scroll">
              <DataTable
                rows={rows}
                rowKey={(r2) => r2.day}
                pageSize={Infinity}
                columns={[
                  { key: 't', label: 'Dzień', render: (d) => fmtDate(d.t) },
                  { key: 'energy_kwh', label: 'Energia [kWh]', num: true, render: (d) => fmtNum(d.energy_kwh, 1) },
                  { key: 'avg_power_kw', label: 'Śr. moc [kW]', num: true, render: (d) => fmtNum(d.avg_power_kw, 2) },
                  { key: 'avg_supply_c', label: 'T zas. [°C]', num: true, render: (d) => fmtNum(d.avg_supply_c, 1) },
                  { key: 'avg_return_c', label: 'T pow. [°C]', num: true, render: (d) => fmtNum(d.avg_return_c, 1) },
                  { key: 'outdoor', label: 'T zewn. [°C]', num: true, render: (d) => fmtNum(d.outdoor, 1) },
                ]}
              />
            </div>
          </>
        )}
      </QueryState>
    </ReportDoc>
  );
}

// ---------------- Raport: listwa ----------------
function PowerReport({ device, range }) {
  const q = useApi(() => api.powerDaily(range, device?.id), [device?.id, range.from, range.to]);
  const rows = q.data ?? [];
  const s = summarizeBy(rows, 'energy_kwh');
  const work = summarize(rows.filter((d) => [1, 2, 3, 4, 5].includes(new Date(d.t).getDay())).map((d) => d.energy_kwh));
  const weekend = summarize(rows.filter((d) => [0, 6].includes(new Date(d.t).getDay())).map((d) => d.energy_kwh));
  const csv = () => downloadCSV(stampedName('raport_listwa'), rows, [{ key: 'day', label: 'Dzień' }, { key: 'energy_kwh', label: 'Energia [kWh]' }]);
  return (
    <ReportDoc title={`Zużycie energii elektrycznej – ${device?.name ?? 'listwa'}`} subtitle="NOUS A11Z – pomiar energii na listwie" range={range} source={q.source} reason={q.reason} onCsv={csv}>
      <QueryState query={q} endpoint="GET /api/energy/daily" owner="Osoba 4 / 7">
        {() => (
          <>
            <div className="tiles-4">
              <StatTile label="Zużycie w okresie" icon={PlugZap} tone="success" value={fmtNum(s.sum, 2)} unit="kWh" foot={`≈ ${fmtNum(s.sum * 1.1, 2)} zł (1,10 zł/kWh)`} />
              <StatTile label="Średnio na dobę" icon={PlugZap} tone="success" value={fmtNum(s.mean, 2)} unit="kWh" />
              <StatTile label="Dzień roboczy" icon={CalendarClock} tone="accent" value={fmtNum(work.mean, 2)} unit="kWh" foot="średnio pn–pt" />
              <StatTile label="Weekend" icon={CalendarClock} tone="neutral" value={fmtNum(weekend.mean, 2)} unit="kWh" foot={work.mean ? `${fmtPct((weekend.mean ?? 0) / work.mean)} dnia roboczego` : '—'} />
            </div>
            <div className="chart chart-sm">
              <ResponsiveContainer>
                <BarChart data={rows} margin={chartMargin}>
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="t" tickFormatter={fmtDayShort} {...axisProps} minTickGap={14} />
                  <YAxis {...axisProps} width={40} />
                  <Tooltip cursor={{ fill: 'var(--surface-3)' }} content={<ChartTooltip labelFormat={fmtDate} series={{ energy_kwh: { label: 'Energia', unit: 'kWh', digits: 2 } }} />} />
                  <Bar dataKey="energy_kwh" fill={COLORS.power} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="insights">
              <Insight icon={PiggyBank} tone="success" title="Zużycie poza godzinami pracy">
                W weekendy listwa zużywa średnio {fmtNum(weekend.mean, 2)} kWh/dobę (urządzenia w trybie czuwania). Automatyczne wyłączanie gniazd po wyjściu ostatniej osoby mogłoby to ograniczyć.
              </Insight>
            </div>
            <div className="table-scroll">
              <DataTable rows={rows} rowKey={(d) => d.day} pageSize={Infinity} columns={[{ key: 't', label: 'Dzień', render: (d) => fmtDate(d.t) }, { key: 'energy_kwh', label: 'Energia [kWh]', num: true, render: (d) => fmtNum(d.energy_kwh, 2) }]} />
            </div>
          </>
        )}
      </QueryState>
    </ReportDoc>
  );
}

// ---------------- Raport: dostęp użytkownika ----------------
function AccessReport({ user, range }) {
  const q = useApi(() => api.accessLogs(range, { user_id: user.user_id }), [user.user_id, range.from, range.to]);
  const logs = q.data ?? [];
  const granted = logs.filter((l) => l.result === 'granted');
  const days = new Map();
  for (const l of granted) {
    const k = dayKey(l.t);
    const m = new Date(l.t).getHours() * 60 + new Date(l.t).getMinutes();
    days.set(k, Math.min(days.get(k) ?? 1e9, m));
  }
  const firstEntries = [...days.values()];
  const perDay = useMemo(() => {
    const m = new Map();
    for (const l of logs) {
      const k = dayKey(l.t);
      if (!m.has(k)) m.set(k, { t: parseDayKey(k), granted: 0, refused: 0 });
      if (l.result === 'granted') m.get(k).granted += 1;
      else m.get(k).refused += 1;
    }
    return [...m.values()].sort((a, b) => a.t - b.t);
  }, [logs]);
  const points = [...new Set(logs.map((l) => l.point))];
  const csv = () =>
    downloadCSV(stampedName(`raport_dostepu_${user.name.replace(/\s+/g, '_')}`), [...logs].sort((a, b) => a.t - b.t), [
      { key: 't', label: 'Data i czas', csv: (r) => fmtDateTime(r.t) },
      { key: 'method', label: 'Metoda', csv: (r) => METHODS[r.method] ?? r.method },
      { key: 'credential', label: 'Identyfikator' },
      { key: 'point', label: 'Punkt dostępu' },
      { key: 'result', label: 'Wynik', csv: (r) => RESULTS[r.result]?.label ?? r.result },
      { key: 'message', label: 'Komunikat' },
    ]);

  return (
    <ReportDoc
      title={`Raport dostępu – ${user.name}`}
      subtitle={`${ROLES[user.role]?.label ?? user.role} · ${user.card_uid ? `karta ${user.card_uid}` : 'bez karty'}${user.has_pin ? ' · PIN' : ''} · strefy: ${(user.zones ?? []).map(zoneLabel).join(', ')} · ${scheduleLabel(user.schedule)}`}
      range={range}
      source={q.source}
      reason={q.reason}
      onCsv={csv}
    >
      <QueryState query={q} endpoint="GET /api/access-logs" owner="Osoba 4 / 6" emptyText="Brak prób dostępu tego użytkownika w wybranym okresie.">
        {() => (
          <>
            <div className="tiles-4">
              <StatTile label="Wejścia przyznane" icon={KeyRound} tone="success" value={granted.length} foot={`${points.length} punkt(y) dostępu`} />
              <StatTile label="Odmowy" icon={TriangleAlert} tone="danger" value={logs.length - granted.length} foot={logs.length - granted.length ? Object.entries(RESULTS).filter(([k]) => k !== 'granted').map(([k, r]) => [r.label, logs.filter((l) => l.result === k).length]).filter(([, n]) => n).map(([l, n]) => `${l}: ${n}`).join(', ') : 'brak'} />
              <StatTile label="Dni obecności" icon={CalendarClock} tone="accent" value={days.size} foot={`z ${Math.max(1, Math.round((range.to - range.from) / DAY))} dni w okresie`} />
              <StatTile label="Typowe przyjście" icon={CalendarClock} tone="violet" value={fmtMinutesOfDay(percentile(firstEntries, 0.5))} foot={firstEntries.length ? `najwcześniej ${fmtMinutesOfDay(Math.min(...firstEntries))}, najpóźniej ${fmtMinutesOfDay(Math.max(...firstEntries))}` : '—'} />
            </div>
            <div className="chart chart-sm">
              <ResponsiveContainer>
                <BarChart data={perDay} margin={chartMargin}>
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="t" tickFormatter={fmtDayShort} {...axisProps} minTickGap={14} />
                  <YAxis {...axisProps} width={32} allowDecimals={false} />
                  <Tooltip cursor={{ fill: 'var(--surface-3)' }} content={<ChartTooltip labelFormat={fmtDate} series={{ granted: { label: 'Przyznane', digits: 0 }, refused: { label: 'Odmowy', digits: 0 } }} />} />
                  <Bar dataKey="granted" stackId="a" fill={COLORS.success} maxBarSize={24} isAnimationActive={false} />
                  <Bar dataKey="refused" stackId="a" fill={COLORS.danger} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <Legend items={[{ label: 'Wejścia przyznane', color: COLORS.success }, { label: 'Odmowy / blokady', color: COLORS.danger }]} />
            <div className="table-scroll">
              <DataTable
                rows={logs}
                rowKey={(l) => l.log_id ?? l.t}
                pageSize={Infinity}
                initialSort={{ key: 't', dir: 'desc' }}
                columns={[
                  { key: 't', label: 'Data i czas', nowrap: true, render: (l) => fmtDateTime(l.t) },
                  { key: 'method', label: 'Metoda', render: (l) => METHODS[l.method] ?? l.method },
                  { key: 'point', label: 'Punkt' },
                  { key: 'result', label: 'Wynik', render: (l) => <Badge tone={RESULTS[l.result]?.tone} dot>{RESULTS[l.result]?.label ?? l.result}</Badge> },
                  { key: 'message', label: 'Komunikat', render: (l) => <span className="subtle">{l.message}</span> },
                ]}
              />
            </div>
          </>
        )}
      </QueryState>
    </ReportDoc>
  );
}

// ---------------- Raport: zdarzenia ----------------
function EventsReport({ range, devices }) {
  const q = useApi(() => api.events(range), [range.from, range.to]);
  const ev = q.data ?? [];
  const byType = Object.keys(EVENT_TYPES).map((k) => [k, ev.filter((e) => e.type === k && (k !== 'occupancy' || e.action === 'occupied')).length]);
  const nameOf = (e) => e.device_name ?? devices.find((d) => String(d.id) === String(e.device_id))?.name ?? `ID ${e.device_id}`;
  const csv = () =>
    downloadCSV(stampedName('raport_zdarzenia'), ev, [
      { key: 't', label: 'Data i czas', csv: (r) => fmtDateTime(r.t) },
      { key: 'device', label: 'Urządzenie', csv: nameOf },
      { key: 'type', label: 'Typ', csv: (r) => EVENT_TYPES[r.type]?.label ?? r.type },
      { key: 'action', label: 'Akcja' },
      { key: 'desc', label: 'Opis', csv: eventText },
    ]);
  return (
    <ReportDoc title="Zdarzenia z wejść binarnych i czujników" subtitle="TS0044, SNZB-01P, SNZB-06P, NOUS E14" range={range} source={q.source} reason={q.reason} onCsv={csv}>
      <QueryState query={q} endpoint="GET /api/events" owner="Osoba 2 / 4">
        {() => (
          <>
            <div className="tiles-4">
              {byType.map(([k, n]) => (
                <StatTile key={k} label={EVENT_TYPES[k].label} icon={Activity} tone={EVENT_TYPES[k].tone} value={n} foot={k === 'occupancy' ? 'wejścia do pomieszczenia' : 'zdarzeń w okresie'} />
              ))}
            </div>
            <div className="table-scroll">
              <DataTable
                rows={ev}
                rowKey={(e) => e.event_id ?? `${e.t}-${e.action}`}
                pageSize={Infinity}
                initialSort={{ key: 't', dir: 'desc' }}
                columns={[
                  { key: 't', label: 'Data i czas', nowrap: true, render: (e) => fmtDateTime(e.t) },
                  { key: 'device', label: 'Urządzenie', sortValue: nameOf, render: nameOf },
                  { key: 'type', label: 'Typ', render: (e) => <Badge tone={EVENT_TYPES[e.type]?.tone}>{EVENT_TYPES[e.type]?.label ?? e.type}</Badge> },
                  { key: 'desc', label: 'Opis', sortValue: eventText, render: eventText },
                ]}
              />
            </div>
          </>
        )}
      </QueryState>
    </ReportDoc>
  );
}

// ---------------- Kreator raportów ----------------
function ReportBuilder() {
  const [params, setParams] = useSearchParams();
  const devicesQ = useDevices();
  const usersQ = useApi(() => api.users(), []);
  const envDevices = devicesOfType(devicesQ.data ?? [], 'env');
  const strips = devicesOfType(devicesQ.data ?? [], 'strip');
  const users = usersQ.data ?? [];

  const type = params.get('typ') ?? 'env';
  const [rangeValue, setRangeValue] = useState(() => defaultRange(type === 'heat' || type === 'power' || type === 'access' ? '30d' : '7d'));
  const [deviceId, setDeviceId] = useState(params.get('device') ?? '');
  const [userId, setUserId] = useState(params.get('user') ?? '');
  const range = useMemo(() => resolveRange(rangeValue), [rangeValue]);

  const setType = (t) => setParams({ typ: t, ...(userId && t === 'access' ? { user: userId } : {}) }, { replace: true });

  useEffect(() => {
    if (!deviceId && envDevices.length && type === 'env') setDeviceId(String(envDevices[0].id));
  }, [envDevices, deviceId, type]);
  useEffect(() => {
    if (!userId && users.length) setUserId(String(users[0].user_id));
  }, [users, userId]);

  const device = envDevices.find((d) => String(d.id) === deviceId) ?? envDevices[0];
  const strip = strips.find((d) => String(d.id) === deviceId) ?? strips[0];
  const user = users.find((u) => String(u.user_id) === userId);

  return (
    <div className="stack-lg">
      <Card className="no-print" title="Kreator raportu" subtitle="Wybierz rodzaj raportu, zakres dat i obiekt – raport można wyeksportować do CSV lub zapisać jako PDF">
        <div className="stack">
          <div className="radio-cards">
            {Object.entries(REPORT_TYPES).map(([k, r]) => (
              <label key={k} className={`radio-card${type === k ? ' active' : ''}`}>
                <input type="radio" name="report-type" checked={type === k} onChange={() => setType(k)} />
                <div>
                  <strong className="row-nowrap" style={{ gap: 6 }}>
                    <r.icon size={15} /> {r.label}
                  </strong>
                  <span>{r.description}</span>
                </div>
              </label>
            ))}
          </div>
          <div className="row" style={{ alignItems: 'flex-end', gap: 16 }}>
            <Field label="Zakres dat">
              <DateRangePicker value={rangeValue} onChange={setRangeValue} />
            </Field>
            {type === 'env' && (
              <Field label="Czujnik">
                <Select className="select-auto" value={String(device?.id ?? '')} onChange={setDeviceId} options={envDevices.map((d) => ({ value: String(d.id), label: d.name }))} />
              </Field>
            )}
            {type === 'power' && strips.length > 1 && (
              <Field label="Listwa">
                <Select className="select-auto" value={String(strip?.id ?? '')} onChange={setDeviceId} options={strips.map((d) => ({ value: String(d.id), label: d.name }))} />
              </Field>
            )}
            {type === 'access' && (
              <Field label="Użytkownik">
                <Select className="select-auto" value={userId} onChange={(v) => { setUserId(v); setParams({ typ: 'access', user: v }, { replace: true }); }} options={users.map((u) => ({ value: String(u.user_id), label: `${u.name} (${ROLES[u.role]?.label ?? u.role})` }))} />
              </Field>
            )}
          </div>
        </div>
      </Card>

      {type === 'env' && (device ? <EnvReport device={device} range={range} /> : devicesQ.loading ? <Skeleton height={400} /> : <Card><p className="subtle">Brak czujników środowiskowych.</p></Card>)}
      {type === 'heat' && <HeatReport range={range} />}
      {type === 'power' && <PowerReport device={strip} range={range} />}
      {type === 'access' && (user ? <AccessReport user={user} range={range} /> : usersQ.loading ? <Skeleton height={400} /> : <Card><p className="subtle">Brak użytkowników – dodaj ich w widoku Kontrola dostępu.</p></Card>)}
      {type === 'events' && <EventsReport range={range} devices={devicesQ.data ?? []} />}
    </div>
  );
}

// ---------------- Analiza danych (uczenie harmonogramu) ----------------
const WD_LABELS = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];
const DAY_NAMES = { 1: 'pn', 2: 'wt', 3: 'śr', 4: 'cz', 5: 'pt', 6: 'sob', 0: 'nd' };

function Analysis() {
  const from = useMemo(() => new Date().setHours(0, 0, 0, 0) - 27 * DAY, []);
  const logsQ = useApi(() => api.accessLogs({ from }), [from]);
  const eventsQ = useApi(() => api.events({ from }, { type: 'occupancy' }), [from]);
  const heatQ = useApi(() => api.heatDaily({ from }), [from]);
  const outdoor = useOutdoor(heatQ.source);

  const presence = useMemo(() => {
    const g = (logsQ.data ?? []).filter((l) => l.result === 'granted').map((l) => ({ t: l.t, present: true }));
    const o = (eventsQ.data ?? []).filter((e) => e.type === 'occupancy').map((e) => ({ t: e.t, present: e.action === 'occupied' }));
    return [...g, ...o];
  }, [logsQ.data, eventsQ.data]);

  const matrix = useMemo(() => weekHourMatrix(presence.filter((p) => p.present).map((p) => p.t)), [presence]);
  const maxCell = Math.max(1, ...matrix.flat());
  const schedule = useMemo(() => learnSchedule(presence), [presence]);

  const heat = (heatQ.data ?? []).filter((d) => d.day !== dayKey(Date.now())).map((d) => ({ ...d, outdoor: outdoor.daily?.get(d.day) ?? d.outdoor_temp_c ?? null }));
  const heatSum = summarizeBy(heat, 'energy_kwh').sum;
  const r = pearson(heat.map((d) => d.outdoor), heat.map((d) => d.energy_kwh));

  // Szacunek oszczędności: obniżenie o 3 °C poza godzinami obecności (≈ 6% energii na każdy 1 °C).
  const occupiedHoursPerWeek = schedule ? (schedule.days.length * Math.max(0, schedule.departure - schedule.arrival + 30)) / 60 : null;
  const offShare = occupiedHoursPerWeek === null ? null : Math.max(0, 1 - occupiedHoursPerWeek / 168);
  const saving = offShare === null ? null : heatSum * 0.06 * 3 * offShare;

  const loading = (logsQ.loading && !logsQ.data) || (eventsQ.loading && !eventsQ.data);

  return (
    <div className="stack-lg">
      <div className="grid-main-side">
        <Card title="Wzorzec obecności w biurze" icon={CalendarClock} subtitle="Wejścia (RFID/PIN) i wykrycia obecności z ostatnich 4 tygodni wg dnia i godziny" actions={<SourceBadge source={logsQ.source} reason={logsQ.reason} />}>
          {loading ? (
            <Skeleton height={220} />
          ) : (
            <>
              <div className="heatmap" role="img" aria-label="Mapa obecności: dni tygodnia × godziny">
                <span />
                {Array.from({ length: 24 }, (_, h) => (
                  <span key={h} className="heat-hour">
                    {h % 3 === 0 ? h : ''}
                  </span>
                ))}
                {matrix.map((row, wd) => (
                  <div key={wd} style={{ display: 'contents' }}>
                    <span>{WD_LABELS[wd]}</span>
                    {row.map((v, h) => (
                      <span key={h} className="heat-cell" style={{ '--v': v ? 0.15 + 0.85 * (v / maxCell) : 0 }} title={`${WD_LABELS[wd]} ${h}:00 – ${v} zdarzeń`} />
                    ))}
                  </div>
                ))}
              </div>
              <div className="row subtle" style={{ fontSize: 12, marginTop: 10 }}>
                mniej <span className="heat-cell" style={{ width: 12, '--v': 0.15 }} /> <span className="heat-cell" style={{ width: 12, '--v': 0.5 }} /> <span className="heat-cell" style={{ width: 12, '--v': 1 }} /> więcej
              </div>
            </>
          )}
        </Card>

        <Card title="Wyuczony harmonogram" icon={BrainCircuit} subtitle="Propozycja automatycznej konfiguracji na podstawie historii">
          {schedule ? (
            <div className="stack" style={{ gap: 12 }}>
              <div className="metrics" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                <div className="metric">
                  <div className="metric-label">Typowe przyjście (mediana)</div>
                  <div className="metric-value">{fmtMinutesOfDay(schedule.arrivalMedian)}</div>
                </div>
                <div className="metric">
                  <div className="metric-label">Typowe wyjście (mediana)</div>
                  <div className="metric-value">{fmtMinutesOfDay(schedule.departureMedian)}</div>
                </div>
              </div>
              <Insight icon={Flame} tone="danger" title={`Ogrzewanie: komfort ${schedule.days.map((d) => DAY_NAMES[d]).join(', ')} ${fmtMinutesOfDay(Math.max(0, schedule.arrival - 30))}–${fmtMinutesOfDay(schedule.departure)}`}>
                Start 30 min przed najwcześniejszymi przyjściami (10. percentyl), koniec po 90% wyjść. Poza tym obniżenie do 18 °C.
              </Insight>
              <Insight icon={Lightbulb} tone="accent" title={`Oświetlenie i listwa: auto-wyłączanie po ${fmtMinutesOfDay(schedule.departure)}`}>
                Gdy czujnik SNZB-06P nie wykrywa obecności, panel może wyłączyć żarówkę i gniazda listwy.
              </Insight>
              {saving !== null && heatSum > 0 && (
                <Insight icon={PiggyBank} tone="success" title={`Szacowana oszczędność: ≈ ${fmtNum(saving, 0)} kWh / 4 tyg.`}>
                  {fmtPct(saving / heatSum)} energii cieplnej przy obniżeniu o 3 °C przez {fmtPct(offShare)} czasu (reguła ≈ 6% na 1 °C).
                </Insight>
              )}
              <div className="subtle" style={{ fontSize: 12 }}>Na podstawie {schedule.sampleDays} dni z obecnością. Algorytm: percentyle czasów wejść i wyjść + częstość dni tygodnia.</div>
            </div>
          ) : loading ? (
            <Skeleton height={220} />
          ) : (
            <p className="subtle">Za mało danych o obecności, aby wyznaczyć harmonogram.</p>
          )}
        </Card>
      </div>

      <div className="grid-3">
        <Card title="Energia a pogoda" icon={CloudSun}>
          <div className="stack" style={{ gap: 10 }}>
            <div className="tile-value">{fmtNum(r, 2)}</div>
            <div className="subtle">
              Współczynnik korelacji Pearsona dziennego zużycia energii cieplnej z temperaturą zewnętrzną ({outdoor.source === 'open-meteo' ? `Open-Meteo, ${outdoor.place}` : 'dane demo'}): {describeCorrelation(r)}.
            </div>
            <Link to="/cieplomierz" className="btn btn-sm" style={{ alignSelf: 'flex-start' }}>
              Wykres korelacji
            </Link>
          </div>
        </Card>
        <Card title="Bezpieczeństwo" icon={KeyRound}>
          <div className="stack" style={{ gap: 10 }}>
            <div className="tile-value">{(logsQ.data ?? []).filter((l) => l.result !== 'granted').length}</div>
            <div className="subtle">
              odmów w 4 tygodnie, w tym {(logsQ.data ?? []).filter((l) => l.result === 'unknown_card').length} prób nieznaną kartą i {(logsQ.data ?? []).filter((l) => l.result === 'blocked').length} prób z zablokowanego konta.
            </div>
            <Link to="/dostep?tab=log" className="btn btn-sm" style={{ alignSelf: 'flex-start' }}>
              Dziennik dostępu
            </Link>
          </div>
        </Card>
        <Card title="Metody analizy" icon={BrainCircuit}>
          <ul className="subtle" style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
            <li>statystyki opisowe, agregacja dobowa</li>
            <li>regresja liniowa i korelacja Pearsona</li>
            <li>wykrywanie anomalii (z-score)</li>
            <li>stopniodni grzania (baza 18 °C)</li>
            <li>uczenie harmonogramu z percentyli</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}

export default function Reports() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'analiza' ? 'analysis' : 'builder';
  return (
    <div>
      <div className="no-print">
        <LineTabs
          value={tab}
          onChange={(t) => setParams(t === 'analysis' ? { tab: 'analiza' } : {}, { replace: true })}
          options={[
            { value: 'builder', label: 'Kreator raportów', icon: FileBarChart },
            { value: 'analysis', label: 'Analiza danych', icon: BrainCircuit },
          ]}
        />
      </div>
      {tab === 'builder' ? <ReportBuilder /> : <AnalysisHub overview={<Analysis />} />}
    </div>
  );
}
