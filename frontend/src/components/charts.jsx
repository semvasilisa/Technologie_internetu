// Wspólna stylistyka wykresów Recharts (kolory z tokenów CSS, polskie formaty).
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { fmtDateTime, fmtNum } from '../lib/format.js';

export const COLORS = {
  temp: 'var(--chart-temp)',
  hum: 'var(--chart-hum)',
  energy: 'var(--chart-energy)',
  power: 'var(--chart-power)',
  supply: 'var(--chart-supply)',
  return: 'var(--chart-return)',
  outdoor: 'var(--chart-outdoor)',
  accent: 'var(--accent)',
  success: 'var(--success)',
  danger: 'var(--danger)',
  warning: 'var(--warning)',
  violet: 'var(--violet)',
  neutral: 'var(--chart-neutral)',
};

export const axisProps = {
  stroke: 'var(--border-strong)',
  tick: { fill: 'var(--text-subtle)', fontSize: 11.5 },
  tickLine: false,
  axisLine: false,
};

export const gridProps = {
  stroke: 'var(--chart-grid)',
  strokeDasharray: '0',
  vertical: false,
};

export const chartMargin = { top: 8, right: 8, bottom: 0, left: -8 };

// series: { [dataKey]: { label, unit, digits } }
export function ChartTooltip({ active, payload, label, series = {}, labelFormat = fmtDateTime }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">{labelFormat(label ?? payload[0]?.payload?.t)}</div>
      {payload.map((p) => {
        const s = series[p.dataKey] ?? {};
        if (s.hidden) return null;
        return (
          <div key={p.dataKey} className="chart-tooltip-row">
            <span className="swatch-dot" style={{ background: p.color ?? p.stroke ?? p.fill }} />
            <span>{s.label ?? p.name}</span>
            <span className="v">
              {typeof p.value === 'number' ? fmtNum(p.value, s.digits ?? 1) : p.value ?? '–'}
              {s.unit ? ` ${s.unit}` : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function Legend({ items }) {
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.label} className="legend-item">
          <span className="legend-swatch" style={{ background: i.color, borderRadius: i.line ? 2 : 3, height: i.line ? 3 : 10 }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

export function Sparkline({ data, dataKey, color = COLORS.accent, id }) {
  const gid = `spark-${id ?? dataKey}`;
  return (
    <div className="tile-spark">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.28} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area type="monotone" dataKey={dataKey} stroke={color} strokeWidth={1.75} fill={`url(#${gid})`} dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function GradientDef({ id, color, opacity = 0.22 }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor={color} stopOpacity={opacity} />
      <stop offset="100%" stopColor={color} stopOpacity={0} />
    </linearGradient>
  );
}
