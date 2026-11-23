import { useMemo } from 'react';
import { Segmented } from './ui.jsx';

const HOUR = 3600e3;
const DAY = 24 * HOUR;

export const RANGE_PRESETS = [
  { value: '24h', label: '24 h', ms: DAY },
  { value: '7d', label: '7 dni', ms: 7 * DAY },
  { value: '30d', label: '30 dni', ms: 30 * DAY },
  { value: 'custom', label: 'Własny' },
];

const toInput = (ts) => {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// Zamienia wartość pickera na { from, to } w ms.
export function resolveRange(value) {
  if (value.preset !== 'custom') {
    const preset = RANGE_PRESETS.find((p) => p.value === value.preset) ?? RANGE_PRESETS[1];
    const to = Date.now();
    return { from: to - preset.ms, to };
  }
  const from = value.from ? new Date(`${value.from}T00:00:00`).getTime() : Date.now() - 7 * DAY;
  const to = value.to ? new Date(`${value.to}T23:59:59`).getTime() : Date.now();
  return { from, to };
}

export function defaultRange(preset = '7d') {
  return { preset, from: toInput(Date.now() - 7 * DAY), to: toInput(Date.now()) };
}

export function DateRangePicker({ value, onChange, presets = ['24h', '7d', '30d', 'custom'] }) {
  const options = useMemo(() => RANGE_PRESETS.filter((p) => presets.includes(p.value)), [presets]);
  return (
    <div className="row">
      <Segmented value={value.preset} onChange={(preset) => onChange({ ...value, preset })} options={options} />
      {value.preset === 'custom' && (
        <div className="row-nowrap">
          <input type="date" className="input" style={{ width: 150 }} value={value.from} max={value.to} onChange={(e) => onChange({ ...value, from: e.target.value })} aria-label="Od" />
          <span className="subtle">–</span>
          <input type="date" className="input" style={{ width: 150 }} value={value.to} min={value.from} max={toInput(Date.now())} onChange={(e) => onChange({ ...value, to: e.target.value })} aria-label="Do" />
        </div>
      )}
    </div>
  );
}

// Stabilny zakres na czas życia komponentu (przeliczany dopiero przy zmianie wartości pickera).
export function useResolvedRange(value) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => resolveRange(value), [value.preset, value.from, value.to]);
}
