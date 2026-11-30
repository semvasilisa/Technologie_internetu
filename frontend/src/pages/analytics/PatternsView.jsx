// Wzorce: średnia wielkość wg dnia tygodnia i godziny (mapa cieplna) oraz profil dobowy dni roboczych i weekendu.
import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarClock, Info } from 'lucide-react';
import { Callout, Card, QueryState, Select, SourceBadge } from '../../components/ui.jsx';
import { axisProps, chartMargin, ChartTooltip, gridProps, Legend } from '../../components/charts.jsx';
import { useProfile } from '../../hooks/useAnalytics.js';
import { hourProfile, matrixInsights, matrixRange, metricMeta, profileMatrix, SERIES_SOURCES, sourceOfDevice, WEEKDAY_SHORT } from '../../lib/analytics.js';
import { fmtNum } from '../../lib/format.js';
import { HeatGrid } from './parts.jsx';

const WEEK = 7 * 24 * 3600e3;

function Insights({ matrix, meta }) {
  const info = matrixInsights(matrix);
  if (!info) return null;
  const { peak, low, weekday: wd, weekend: we } = info;
  const at = (c) => `${WEEKDAY_SHORT[c.d]} ${String(c.h).padStart(2, '0')}:00`;
  return (
    <ul className="stack" style={{ gap: 8, margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.6 }}>
      <li>
        Najwyższa średnia: <b>{fmtNum(peak.v, meta.digits)} {meta.unit}</b> ({at(peak)}).
      </li>
      <li>
        Najniższa średnia: <b>{fmtNum(low.v, meta.digits)} {meta.unit}</b> ({at(low)}).
      </li>
      {wd !== null && we !== null && (
        <li>
          Dni robocze: <b>{fmtNum(wd, meta.digits)} {meta.unit}</b>, weekend: <b>{fmtNum(we, meta.digits)} {meta.unit}</b> (różnica {fmtNum(wd - we, meta.digits)} {meta.unit}).
        </li>
      )}
    </ul>
  );
}

export default function PatternsView({ devices, range }) {
  const bySource = useMemo(() => {
    const out = { env: [], power: [], heat: [] };
    for (const d of devices) {
      const s = sourceOfDevice(d);
      if (s) out[s].push(d);
    }
    return out;
  }, [devices]);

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
  const [deviceId, setDeviceId] = useState('all');
  const chosen = options.find((o) => o.value === pick)?.value ?? options[0]?.value ?? '';
  const [source, metric] = chosen.split(':');
  const sourceDevices = source ? bySource[source] : [];
  const device = sourceDevices.some((d) => String(d.id) === deviceId) ? deviceId : 'all';
  const meta = source ? metricMeta(source, metric) : null;

  const q = useProfile(source ?? 'env', range, sourceDevices.map((d) => Number(d.id)), { enabled: Boolean(source) });
  const matrix = useMemo(() => (q.data ? profileMatrix(q.data.rows, metric, device === 'all' ? null : Number(device)) : null), [q.data, metric, device]);
  const hours = useMemo(() => (matrix ? hourProfile(matrix) : []), [matrix]);
  const rng = useMemo(() => (matrix ? matrixRange(matrix) : { min: 0, max: 1 }), [matrix]);
  const short = range.to - range.from < WEEK;

  return (
    <div className="stack-lg">
      <div className="toolbar" style={{ marginBottom: 0 }}>
        <Select className="select-auto" value={chosen} onChange={setPick} options={options.length ? options : [{ value: '', label: 'Brak wielkości' }]} aria-label="Wielkość" />
        <Select
          className="select-auto"
          value={device}
          onChange={setDeviceId}
          options={[{ value: 'all', label: sourceDevices.length > 1 ? 'Wszystkie urządzenia (średnia)' : 'Wszystkie urządzenia' }, ...sourceDevices.map((d) => ({ value: String(d.id), label: d.name }))]}
          aria-label="Urządzenie"
        />
        <span className="spacer" />
        <SourceBadge source={q.source} reason={q.reason} />
      </div>

      {short && (
        <Callout tone="info" icon={Info} title="Za krótki zakres na wzorzec tygodniowy">
          Mapa dzień × godzina ma sens od około 7 dni danych. Wybierz zakres „7 dni” lub „30 dni”.
        </Callout>
      )}

      <div className="grid-main-side">
        <Card title="Mapa cieplna: dzień tygodnia × godzina" icon={CalendarClock} subtitle={meta ? `${meta.label} [${meta.unit}] – średnia z całego zakresu` : undefined}>
          <QueryState query={q} endpoint="GET /api/analytics/profile" owner="Osoba 2 / 4" empty={(d) => !d?.rows?.length} skeletonHeight={220}>
            {() => matrix && <HeatGrid matrix={matrix} range={rng} color={meta.color} unit={meta.unit} digits={meta.digits} />}
          </QueryState>
        </Card>

        <Card title="Wnioski">
          {matrix ? <Insights matrix={matrix} meta={meta} /> : <p className="subtle">Brak danych.</p>}
        </Card>
      </div>

      <Card title="Profil dobowy" subtitle="Średnia godzinowa osobno dla dni roboczych (pn–pt) i weekendu">
        <QueryState query={q} endpoint="GET /api/analytics/profile" owner="Osoba 2 / 4" empty={(d) => !d?.rows?.length} skeletonHeight={260}>
          {() => (
            <>
              <Legend
                items={[
                  { label: 'Dni robocze', color: 'var(--accent)', line: true },
                  { label: 'Weekend', color: 'var(--chart-neutral)', line: true },
                ]}
              />
              <div className="chart">
                <ResponsiveContainer>
                  <LineChart data={hours} margin={chartMargin}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="hour" {...axisProps} tickFormatter={(h) => `${h}:00`} interval={2} />
                    <YAxis {...axisProps} width={46} domain={['auto', 'auto']} tickFormatter={(v) => fmtNum(v, meta?.digits > 1 ? 1 : (meta?.digits ?? 1))} />
                    <Tooltip content={<ChartTooltip series={{ weekday: { label: 'Dni robocze', unit: meta?.unit, digits: meta?.digits }, weekend: { label: 'Weekend', unit: meta?.unit, digits: meta?.digits } }} labelFormat={(h) => `${h}:00`} />} />
                    <Line type="monotone" dataKey="weekday" stroke="var(--accent)" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
                    <Line type="monotone" dataKey="weekend" stroke="var(--chart-neutral)" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </QueryState>
      </Card>
    </div>
  );
}
