// Wspólne elementy widoków analizy: wykres szeregu czasowego, mapa cieplna, oś zdarzeń, wybór urządzeń.
import { useMemo } from 'react';
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { axisProps, chartMargin, ChartTooltip, gridProps, Legend } from '../../components/charts.jsx';
import { DEVICE_TYPES } from '../../lib/devices.js';
import { fmtDateTime, fmtDayShort, fmtNum, fmtTime, timeTickFormatter } from '../../lib/format.js';
import { eventText } from '../../lib/events.js';
import { occupancySegments } from '../../lib/activity.js';
import { dayTicks, WEEKDAY_SHORT } from '../../lib/analytics.js';
import { cx } from '../../components/ui.jsx';

// ---------- wykres szeregu czasowego (linia + pasmo min–max, jak „statistics graph” w Home Assistant) ----------

function SeriesTooltip({ active, payload, defs }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const shown = defs.filter((d) => typeof row[d.id] === 'number');
  if (!shown.length) return null;
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">{fmtDateTime(row.t)}</div>
      {shown.map((d) => {
        const lo = row[`${d.id}_min`];
        const hi = row[`${d.id}_max`];
        return (
          <div key={d.id} className="chart-tooltip-row">
            <span className="swatch-dot" style={{ background: d.color }} />
            <span>{d.label}</span>
            <span className="v">
              {fmtNum(row[d.id], d.digits)} {d.unit}
            </span>
            {typeof lo === 'number' && typeof hi === 'number' && lo !== hi && (
              <span className="subtle" style={{ fontSize: 11.5 }}>
                ({fmtNum(lo, d.digits)} – {fmtNum(hi, d.digits)})
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function SeriesChart({ data, defs, showBand = true, height = 260 }) {
  const span = data.length ? data[data.length - 1].t - data[0].t : 0;
  const withBand = showBand && defs.length === 1;
  const sparse = data.length < 40;
  const digits = defs[0]?.digits ?? 1;
  const ticks = span > 36 * 3600e3 ? dayTicks(data[0].t, data[data.length - 1].t) : undefined;
  return (
    <div className="chart" style={{ height }}>
      <ResponsiveContainer>
        <ComposedChart data={data} margin={chartMargin}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} ticks={ticks} tickFormatter={timeTickFormatter(span)} {...axisProps} minTickGap={56} />
          <YAxis {...axisProps} width={46} domain={['auto', 'auto']} tickFormatter={(v) => fmtNum(v, digits > 1 ? 1 : digits)} />
          <Tooltip content={<SeriesTooltip defs={defs} />} />
          {withBand &&
            defs.map((d) => <Area key={`${d.id}_band`} type="monotone" dataKey={`${d.id}_band`} stroke="none" fill={d.color} fillOpacity={0.15} isAnimationActive={false} activeDot={false} />)}
          {defs.map((d) => (
            <Line key={d.id} type="monotone" dataKey={d.id} stroke={d.color} strokeWidth={2} dot={sparse ? { r: 2.5 } : false} isAnimationActive={false} connectNulls={false} />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------- słupki liczności (zdarzenia, próby dostępu, liczba pomiarów) ----------

// keys: [{ key, label, color }]; stacked = słupki piętrowe, inaczej obok siebie.
export function CountBars({ rows, keys, xKey = 't', tickFormatter, labelFormat = fmtDateTime, height, stacked = true }) {
  return (
    <>
      <Legend items={keys.map((k) => ({ label: k.label, color: k.color }))} />
      <div className="chart chart-sm" style={height ? { height } : undefined}>
        <ResponsiveContainer>
          <BarChart data={rows} margin={chartMargin}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey={xKey} tickFormatter={tickFormatter} {...axisProps} minTickGap={22} />
            <YAxis {...axisProps} width={40} allowDecimals={false} />
            <Tooltip content={<ChartTooltip series={Object.fromEntries(keys.map((k) => [k.key, { label: k.label, digits: 0 }]))} labelFormat={labelFormat} />} cursor={{ fill: 'var(--surface-3)' }} />
            {keys.map((k) => (
              <Bar key={k.key} dataKey={k.key} stackId={stacked ? 'a' : undefined} fill={k.color} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

// ---------- mapa cieplna 7 × 24 ----------

export function HeatGrid({ matrix, range, color = 'var(--accent)', unit = '', digits = 1 }) {
  const { min, max } = range;
  const level = (v) => (v === null ? 0 : max === min ? 0.6 : 0.14 + 0.86 * ((v - min) / (max - min)));
  return (
    <>
      <div className="heatmap heatmap-colored" style={{ '--c': color }} role="img" aria-label="Mapa: dni tygodnia × godziny">
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="heat-hour">
            {h % 3 === 0 ? h : ''}
          </span>
        ))}
        {matrix.map((row, d) => (
          <div key={d} style={{ display: 'contents' }}>
            <span>{WEEKDAY_SHORT[d]}</span>
            {row.map((c, h) => (
              <span
                key={h}
                className={cx('heat-cell', c.v === null && 'heat-empty')}
                style={{ '--v': level(c.v) }}
                title={c.v === null ? `${WEEKDAY_SHORT[d]} ${h}:00 – brak danych` : `${WEEKDAY_SHORT[d]} ${h}:00 – ${fmtNum(c.v, digits)} ${unit} (${c.n} pomiarów)`}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="row subtle" style={{ fontSize: 12, marginTop: 10 }}>
        {fmtNum(min, digits)} {unit}
        <span className="heatmap-colored" style={{ '--c': color, display: 'inline-flex', gap: 3 }}>
          {[0.14, 0.4, 0.7, 1].map((v) => (
            <span key={v} className="heat-cell" style={{ width: 14, '--v': v }} />
          ))}
        </span>
        {fmtNum(max, digits)} {unit}
      </div>
    </>
  );
}

// ---------- oś zdarzeń (jak „timeline” w historii Home Assistant) ----------

const TICK_COLORS = { button: 'var(--violet)', vibration: 'var(--warning)', alarm: 'var(--danger)', occupancy: 'var(--info)' };

export function EventTimeline({ events, from, to }) {
  const span = Math.max(1, to - from);
  const pos = (t) => `${Math.min(100, Math.max(0, ((t - from) / span) * 100))}%`;
  const rows = useMemo(() => {
    const byDevice = new Map();
    for (const e of events) {
      if (!byDevice.has(e.device_id)) byDevice.set(e.device_id, { id: e.device_id, name: e.device_name ?? `Urządzenie ${e.device_id}`, items: [] });
      byDevice.get(e.device_id).items.push(e);
    }
    return [...byDevice.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  }, [events]);
  const fmtTick = span <= 36 * 3600e3 ? fmtTime : fmtDayShort;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => from + span * f);
  if (!rows.length) return <p className="subtle">Brak zdarzeń w wybranym zakresie.</p>;
  return (
    <div className="timeline">
      {rows.map((r) => {
        const occupancy = r.items.some((i) => i.type === 'occupancy');
        const segments = occupancy ? occupancySegments(r.items.filter((i) => i.type === 'occupancy'), Math.min(to, Date.now())) : [];
        const ticksOnly = r.items.filter((i) => i.type !== 'occupancy');
        return (
          <div key={r.id} className="timeline-row">
            <div className="timeline-label" title={r.name}>
              {r.name}
            </div>
            <div className="timeline-track">
              {segments.map((s) => (
                <span key={s.start} className="timeline-seg" style={{ left: pos(s.start), width: `calc(${pos(s.end)} - ${pos(s.start)})` }} title={`Obecność: ${fmtDateTime(s.start)} – ${fmtDateTime(s.end)}`} />
              ))}
              {ticksOnly.map((e, i) => (
                <span key={`${e.t}-${i}`} className="timeline-tick" style={{ left: pos(e.t), background: TICK_COLORS[e.type] ?? 'var(--accent)' }} title={`${eventText(e)} – ${fmtDateTime(e.t)}`} />
              ))}
            </div>
          </div>
        );
      })}
      <div className="timeline-row">
        <div className="timeline-label" />
        <div className="timeline-axis">
          {ticks.map((t) => (
            <span key={t}>{fmtTick(t)}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------- wybór urządzeń (chipy jak w „target pickerze” Home Assistant) ----------

export function DeviceChips({ devices, hidden, onToggle }) {
  if (!devices.length) return <span className="subtle">Brak urządzeń z danymi historycznymi.</span>;
  return (
    <div className="chips" role="group" aria-label="Urządzenia">
      {devices.map((d) => {
        const Icon = DEVICE_TYPES[d.type]?.icon;
        const on = !hidden.has(d.id);
        return (
          <button key={d.id} type="button" className={cx('chip', on && 'active')} aria-pressed={on} onClick={() => onToggle(d.id)} title={d.location ?? d.name}>
            {Icon && <Icon size={14} />}
            {d.name}
          </button>
        );
      })}
    </div>
  );
}

export function GroupChips({ items, active, onToggle }) {
  return (
    <div className="chips" role="group" aria-label="Wykresy">
      {items.map((g) => (
        <button key={g.id} type="button" className={cx('chip', 'chip-sm', active.has(g.id) && 'active')} aria-pressed={active.has(g.id)} onClick={() => onToggle(g.id)}>
          {g.label ?? g.title}
        </button>
      ))}
    </div>
  );
}
