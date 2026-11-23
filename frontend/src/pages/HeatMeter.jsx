import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { BatteryCharging, CloudSun, Download, Flame, Gauge, Moon, Sigma, Thermometer, Waves, Zap } from 'lucide-react';
import { Badge, Button, Callout, Card, KeyValue, ProgressBar, QueryState, SourceBadge, StatTile } from '../components/ui.jsx';
import { DataTable } from '../components/DataTable.jsx';
import { DateRangePicker, defaultRange, resolveRange } from '../components/DateRange.jsx';
import { axisProps, chartMargin, ChartTooltip, COLORS, GradientDef, Legend } from '../components/charts.jsx';
import { useApi } from '../hooks/useApi.js';
import { useOutdoor } from '../hooks/useOutdoor.js';
import { api } from '../api/endpoints.js';
import { dayKey, fmtDate, fmtDateTime, fmtDayShort, fmtNum, fmtRelative, timeTickFormatter } from '../lib/format.js';
import { describeCorrelation, downsample, linearRegression, pearson, summarizeBy } from '../lib/stats.js';
import { downloadCSV, stampedName } from '../lib/export.js';

const DAY = 24 * 3600e3;
const HDD_BASE = 18; // baza stopniodni grzania

const SLEEP_MODES = { deep_sleep: 'Deep sleep między pomiarami', light_sleep: 'Light sleep', always_on: 'Zawsze aktywny' };

function ScatterTip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">{fmtDate(p.t)}</div>
      <div className="chart-tooltip-row">
        <span className="swatch-dot" style={{ background: COLORS.outdoor }} />
        Temp. zewnętrzna <span className="v">{fmtNum(p.outdoor, 1)} °C</span>
      </div>
      <div className="chart-tooltip-row">
        <span className="swatch-dot" style={{ background: COLORS.energy }} />
        Energia <span className="v">{fmtNum(p.energy, 1)} kWh</span>
      </div>
    </div>
  );
}

export default function HeatMeter() {
  const [range, setRange] = useState(() => defaultRange('24h'));
  const readingsQ = useApi(() => api.heatReadings(resolveRange(range)), [range.preset, range.from, range.to], { poll: true });
  const dailyQ = useApi(() => api.heatDaily({ from: new Date().setHours(0, 0, 0, 0) - 29 * DAY }), [], { poll: true });
  const statusQ = useApi(() => api.heatStatus(), [], { poll: true });
  const outdoor = useOutdoor(dailyQ.source);

  const readings = readingsQ.data ?? [];
  const chartData = useMemo(() => downsample(readings, ['supply', 'return', 'power', 'flow'], 400), [readings]);
  const last = readings[readings.length - 1];
  const span = readings.length ? readings[readings.length - 1].t - readings[0].t : 0;

  const daily = useMemo(
    () =>
      (dailyQ.data ?? []).map((d) => {
        const out = outdoor.daily?.get(d.day) ?? d.outdoor_temp_c ?? null;
        return { ...d, outdoor: out, hdd: out === null ? null : Math.max(0, HDD_BASE - out) };
      }),
    [dailyQ.data, outdoor.daily],
  );
  const full = daily.filter((d) => d.day !== dayKey(Date.now())); // bez bieżącego, niepełnego dnia
  const r = pearson(full.map((d) => d.outdoor), full.map((d) => d.energy_kwh));
  const reg = linearRegression(full.map((d) => d.outdoor), full.map((d) => d.energy_kwh));
  const scatter = full.filter((d) => d.outdoor !== null).map((d) => ({ t: d.t, outdoor: d.outdoor, energy: d.energy_kwh }));
  const xs = scatter.map((p) => p.outdoor);
  const regLine = reg && xs.length ? [{ x: Math.min(...xs), y: reg.predict(Math.min(...xs)) }, { x: Math.max(...xs), y: reg.predict(Math.max(...xs)) }] : null;
  const energyStats = summarizeBy(full, 'energy_kwh');
  const hddSum = full.reduce((a, d) => a + (d.hdd ?? 0), 0);
  const today = daily.find((d) => d.day === dayKey(Date.now()));
  const forecast = reg && outdoor.current !== null ? Math.max(0, reg.predict(outdoor.current)) : null;

  const st = statusQ.data;
  const batteryTone = st?.battery_pct < 20 ? 'danger' : st?.battery_pct < 45 ? 'warning' : 'success';

  const exportCsv = () =>
    downloadCSV(stampedName('cieplomierz_dzienne'), daily, [
      { key: 'day', label: 'Dzień' },
      { key: 'energy_kwh', label: 'Energia [kWh]' },
      { key: 'avg_power_kw', label: 'Średnia moc [kW]' },
      { key: 'avg_supply_c', label: 'Śr. T zasilania [°C]' },
      { key: 'avg_return_c', label: 'Śr. T powrotu [°C]' },
      { key: 'outdoor', label: 'T zewnętrzna [°C]' },
      { key: 'hdd', label: `Stopniodni (baza ${HDD_BASE} °C)` },
    ]);

  return (
    <div className="stack-lg">
      <div className="tiles-6">
        <StatTile label="Temp. zasilania" icon={Thermometer} tone="danger" loading={readingsQ.loading && !last} value={fmtNum(last?.supply, 1)} unit="°C" foot="czujnik DS18B20 (zasilanie)" />
        <StatTile label="Temp. powrotu" icon={Thermometer} tone="info" loading={readingsQ.loading && !last} value={fmtNum(last?.return, 1)} unit="°C" foot={last ? `ΔT = ${fmtNum(last.supply - last.return, 1)} K` : 'DS18B20 (powrót)'} />
        <StatTile label="Przepływ" icon={Waves} tone="info" loading={readingsQ.loading && !last} value={fmtNum(last?.flow, 3)} unit="m³/h" foot={last ? `${fmtNum(last.flow * 1000, 0)} l/h` : '—'} />
        <StatTile label="Moc cieplna" icon={Zap} tone="warning" loading={readingsQ.loading && !last} value={fmtNum(last?.power, 2)} unit="kW" foot={last ? `pomiar ${fmtRelative(last.t)}` : '—'} />
        <StatTile label="Energia dziś" icon={Flame} tone="violet" loading={dailyQ.loading && !dailyQ.data} value={fmtNum(today?.energy_kwh, 1)} unit="kWh" foot={`średnio ${fmtNum(energyStats.mean, 1)} kWh/dobę`} />
        <StatTile label="Licznik energii" icon={Gauge} tone="accent" loading={readingsQ.loading && !last} value={fmtNum(last?.energy, 1)} unit="kWh" foot={last ? `${fmtNum(last.energy * 0.0036, 2)} GJ` : '—'} />
      </div>

      <div className="toolbar" style={{ marginBottom: 0 }}>
        <DateRangePicker value={range} onChange={setRange} />
        <span className="spacer" />
        <SourceBadge source={readingsQ.source} reason={readingsQ.reason} />
      </div>

      <div className="grid-2">
        <Card title="Temperatury zasilania i powrotu" subtitle="Różnica temperatur ΔT wpływa na obliczaną moc">
          <QueryState query={readingsQ} endpoint="GET /api/heatmeter/readings" owner="Osoba 4 / 5" skeletonHeight={280}>
            {() => (
              <>
                <div className="chart">
                  <ResponsiveContainer>
                    <LineChart data={chartData} margin={chartMargin}>
                      <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                      <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={timeTickFormatter(span)} {...axisProps} minTickGap={48} />
                      <YAxis {...axisProps} width={44} domain={['dataMin - 3', 'dataMax + 3']} tickFormatter={(v) => `${fmtNum(v, 0)}°`} />
                      <Tooltip content={<ChartTooltip series={{ supply: { label: 'Zasilanie', unit: '°C' }, return: { label: 'Powrót', unit: '°C' } }} />} />
                      <Line type="monotone" dataKey="supply" stroke={COLORS.supply} strokeWidth={2} dot={false} isAnimationActive={false} />
                      <Line type="monotone" dataKey="return" stroke={COLORS.return} strokeWidth={2} dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <div style={{ marginTop: 10 }}>
                  <Legend items={[{ label: 'Zasilanie', color: COLORS.supply, line: true }, { label: 'Powrót', color: COLORS.return, line: true }]} />
                </div>
              </>
            )}
          </QueryState>
        </Card>
        <Card title="Moc cieplna" subtitle="Q = 1,163 · qv · ΔT  [kW]">
          <QueryState query={readingsQ} endpoint="GET /api/heatmeter/readings" owner="Osoba 4 / 5" skeletonHeight={280}>
            {() => (
              <div className="chart">
                <ResponsiveContainer>
                  <AreaChart data={chartData} margin={chartMargin}>
                    <defs>
                      <GradientDef id="g-power" color={COLORS.power} opacity={0.3} />
                    </defs>
                    <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                    <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={timeTickFormatter(span)} {...axisProps} minTickGap={48} />
                    <YAxis {...axisProps} width={44} tickFormatter={(v) => fmtNum(v, 1)} />
                    <Tooltip content={<ChartTooltip series={{ power: { label: 'Moc', unit: 'kW', digits: 2 } }} />} />
                    <Area type="monotone" dataKey="power" stroke={COLORS.power} strokeWidth={2} fill="url(#g-power)" dot={false} isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </QueryState>
        </Card>
      </div>

      <Card
        title="Dzienne zużycie energii cieplnej – 30 dni"
        subtitle={`Słupki: energia [kWh] · linia: średnia temperatura zewnętrzna${outdoor.source === 'open-meteo' ? ` (${outdoor.place}, Open-Meteo)` : outdoor.source === 'demo' ? ' (dane demo)' : ''}`}
        actions={
          <>
            <SourceBadge source={dailyQ.source} reason={dailyQ.reason} />
            <Button icon={Download} onClick={exportCsv} disabled={!daily.length}>
              CSV
            </Button>
          </>
        }
      >
        <QueryState query={dailyQ} endpoint="GET /api/heatmeter/daily" owner="Osoba 4 / 7" skeletonHeight={300}>
          {() => (
            <>
              <div className="chart chart-lg">
                <ResponsiveContainer>
                  <ComposedChart data={daily} margin={{ ...chartMargin, right: 0 }}>
                    <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                    <XAxis dataKey="t" tickFormatter={fmtDayShort} {...axisProps} minTickGap={14} />
                    <YAxis yAxisId="e" {...axisProps} width={44} />
                    <YAxis yAxisId="o" orientation="right" {...axisProps} width={40} tickFormatter={(v) => `${fmtNum(v, 0)}°`} />
                    <Tooltip
                      cursor={{ fill: 'var(--surface-3)' }}
                      content={<ChartTooltip labelFormat={fmtDate} series={{ energy_kwh: { label: 'Energia', unit: 'kWh' }, outdoor: { label: 'Temp. zewn.', unit: '°C' } }} />}
                    />
                    <Bar yAxisId="e" dataKey="energy_kwh" fill={COLORS.energy} radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
                    <Line yAxisId="o" type="monotone" dataKey="outdoor" stroke={COLORS.outdoor} strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} connectNulls />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <Legend items={[{ label: 'Energia [kWh/dobę]', color: COLORS.energy }, { label: 'Temperatura zewnętrzna [°C]', color: COLORS.outdoor, line: true }]} />
                <span className="spacer" />
                <span className="subtle" style={{ fontSize: 12.5 }}>
                  Suma 30 dni: <strong>{fmtNum(energyStats.sum + (today?.energy_kwh ?? 0), 0)} kWh</strong>
                </span>
              </div>
            </>
          )}
        </QueryState>
      </Card>

      <div className="grid-main-side">
        <Card title="Korelacja z temperaturą zewnętrzną" icon={CloudSun} subtitle="Każdy punkt to jeden pełny dzień; linia – regresja liniowa">
          {outdoor.error && (
            <Callout tone="warning" title="Brak danych pogodowych">
              Nie udało się pobrać temperatury z Open-Meteo ({outdoor.error.message}). Sprawdź dostęp do internetu lub dodaj pole <code>outdoor_temp_c</code> w <code>/api/heatmeter/daily</code>.
            </Callout>
          )}
          {scatter.length >= 3 ? (
            <div className="grid-2" style={{ alignItems: 'center' }}>
              <div className="chart">
                <ResponsiveContainer>
                  <ScatterChart margin={{ top: 8, right: 12, bottom: 18, left: -4 }}>
                    <CartesianGrid stroke="var(--chart-grid)" />
                    <XAxis type="number" dataKey="outdoor" name="Temp. zewn." {...axisProps} tickFormatter={(v) => `${fmtNum(v, 0)}°`} domain={['dataMin - 1', 'dataMax + 1']} label={{ value: 'temperatura zewnętrzna [°C]', position: 'insideBottom', offset: -10, fill: 'var(--text-subtle)', fontSize: 11.5 }} />
                    <YAxis type="number" dataKey="energy" name="Energia" {...axisProps} width={44} domain={['dataMin - 5', 'dataMax + 5']} tickFormatter={(v) => fmtNum(v, 0)} />
                    <ZAxis range={[60, 60]} />
                    <Tooltip content={<ScatterTip />} />
                    {regLine && <ReferenceLine segment={regLine} stroke={COLORS.accent} strokeWidth={2} strokeDasharray="5 4" ifOverflow="extendDomain" />}
                    <Scatter data={scatter} fill={COLORS.energy} fillOpacity={0.8} isAnimationActive={false} />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
              <div className="stack" style={{ gap: 10 }}>
                <div className="metrics" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                  <div className="metric">
                    <div className="metric-label">Współczynnik Pearsona r</div>
                    <div className="metric-value">{fmtNum(r, 2)}</div>
                  </div>
                  <div className="metric">
                    <div className="metric-label">R² (dopasowanie)</div>
                    <div className="metric-value">{fmtNum(reg?.r2, 2)}</div>
                  </div>
                </div>
                <div className="insight">
                  <Sigma size={18} className="subtle" />
                  <div>
                    <div className="insight-title">{describeCorrelation(r)[0].toUpperCase() + describeCorrelation(r).slice(1)}</div>
                    {reg && (
                      <div className="subtle">
                        Spadek temperatury zewnętrznej o 1 °C zwiększa zużycie średnio o <strong>{fmtNum(-reg.slope, 2)} kWh/dobę</strong>.
                      </div>
                    )}
                  </div>
                </div>
                {forecast !== null && (
                  <div className="insight">
                    <CloudSun size={18} className="subtle" />
                    <div>
                      <div className="insight-title">Prognoza na dziś: ≈ {fmtNum(forecast, 1)} kWh</div>
                      <div className="subtle">
                        przy obecnej temperaturze zewnętrznej {fmtNum(outdoor.current, 1)} °C{outdoor.place && outdoor.source === 'open-meteo' ? ` (${outdoor.place})` : ''}
                      </div>
                    </div>
                  </div>
                )}
                <div className="insight">
                  <Thermometer size={18} className="subtle" />
                  <div>
                    <div className="insight-title">{hddSum > 0 ? `${fmtNum(energyStats.sum / hddSum, 2)} kWh na stopniodzień` : '—'}</div>
                    <div className="subtle">
                      wskaźnik niezależny od pogody (baza {HDD_BASE} °C, {fmtNum(hddSum, 0)} stopniodni w okresie) – pozwala porównywać miesiące
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <p className="subtle">{outdoor.loading ? 'Pobieranie temperatury zewnętrznej…' : 'Za mało pełnych dni z danymi, aby policzyć korelację.'}</p>
          )}
        </Card>

        <div className="stack">
          <Card title="Bateria i oszczędzanie energii" icon={BatteryCharging} subtitle="Ciepłomierz pracuje na zasilaniu bateryjnym" actions={<SourceBadge source={statusQ.source} reason={statusQ.reason} />}>
            <QueryState query={statusQ} endpoint="GET /api/heatmeter/status" owner="Osoba 5" empty={(d) => !d} skeletonHeight={200}>
              {(s) => (
                <div className="stack" style={{ gap: 14 }}>
                  <div>
                    <div className="row-nowrap" style={{ marginBottom: 6 }}>
                      <span className="tile-value" style={{ fontSize: 24 }}>
                        {fmtNum(s.battery_pct, 0)}
                        <span className="tile-unit">%</span>
                      </span>
                      <span className="spacer" />
                      <Badge tone={batteryTone}>{fmtNum(s.battery_v, 2)} V</Badge>
                    </div>
                    <ProgressBar value={s.battery_pct} tone={batteryTone} />
                  </div>
                  <KeyValue
                    items={[
                      ['Tryb pracy', SLEEP_MODES[s.sleep_mode] ?? s.sleep_mode],
                      ['Rola ZigBee', s.zigbee_role],
                      ['Interwał raportowania', s.report_interval_s ? `${fmtNum(s.report_interval_s / 60, 0)} min` : '—'],
                      ['Ostatni raport', fmtDateTime(s.last_report)],
                      ['Następny raport', fmtDateTime(s.next_report)],
                      ['Średni pobór prądu', s.avg_current_ua ? `${fmtNum(s.avg_current_ua, 0)} µA` : '—'],
                      ['Przewidywana praca', s.est_battery_days ? `${fmtNum(s.est_battery_days, 0)} dni (do ${fmtDate(Date.now() + s.est_battery_days * DAY)})` : '—'],
                    ]}
                  />
                </div>
              )}
            </QueryState>
          </Card>
          <Card title="Jak liczona jest energia" icon={Moon}>
            <div className="stack" style={{ gap: 10, fontSize: 13 }}>
              <div className="formula">Q [kW] = qv [m³/h] · ρ · cp · ΔT ≈ 1,163 · qv · (T_zas − T_pow)</div>
              <div className="formula">E [kWh] = Σ Q · Δt</div>
              <ul className="subtle" style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
                <li>ESP32-C6 budzi się co {fmtNum((st?.report_interval_s ?? 900) / 60, 0)} min, mierzy DS18B20 i przepływ, wysyła raport i wraca do deep sleep.</li>
                <li>Jako Sleepy End Device nie retransmituje ramek ZigBee – radio jest wyłączone przez większość czasu.</li>
                <li>Przy stabilnym ΔT interwał można wydłużyć, a przy dużych zmianach – skrócić (raportowanie adaptacyjne).</li>
              </ul>
            </div>
          </Card>
        </div>
      </div>

      <Card title="Zestawienie dzienne" flush>
        <DataTable
          rows={[...daily].reverse()}
          rowKey={(d) => d.day}
          pageSize={10}
          columns={[
            { key: 't', label: 'Dzień', nowrap: true, render: (d) => fmtDate(d.t) },
            { key: 'energy_kwh', label: 'Energia [kWh]', num: true, render: (d) => <strong>{fmtNum(d.energy_kwh, 1)}</strong> },
            { key: 'avg_power_kw', label: 'Śr. moc [kW]', num: true, render: (d) => fmtNum(d.avg_power_kw, 2) },
            { key: 'avg_supply_c', label: 'T zas. [°C]', num: true, render: (d) => fmtNum(d.avg_supply_c, 1) },
            { key: 'avg_return_c', label: 'T pow. [°C]', num: true, render: (d) => fmtNum(d.avg_return_c, 1) },
            { key: 'outdoor', label: 'T zewn. [°C]', num: true, render: (d) => fmtNum(d.outdoor, 1) },
            { key: 'hdd', label: 'Stopniodni', num: true, render: (d) => fmtNum(d.hdd, 1) },
          ]}
        />
      </Card>
    </div>
  );
}
