// Zakładka „Analiza danych”: wspólny pasek (zakres dat, wybór urządzeń) i widoki analityczne.
// Widok „Przegląd” to dotychczasowa analiza (wzorzec obecności, wyuczony harmonogram, energia a pogoda).
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Activity, BarChart3, CalendarClock, ClipboardCheck, History, LayoutGrid } from 'lucide-react';
import { Card, Segmented } from '../../components/ui.jsx';
import { DateRangePicker, defaultRange, useResolvedRange } from '../../components/DateRange.jsx';
import { useDevices } from '../../hooks/useApi.js';
import { devicesOfType } from '../../lib/devices.js';
import { DeviceChips } from './parts.jsx';
import HistoryView from './HistoryView.jsx';
import StatsView from './StatsView.jsx';
import PatternsView from './PatternsView.jsx';
import ActivityView from './ActivityView.jsx';
import QualityView from './QualityView.jsx';

const VIEWS = [
  { value: 'overview', label: 'Przegląd', icon: LayoutGrid },
  { value: 'history', label: 'Historia', icon: History },
  { value: 'stats', label: 'Statystyki', icon: BarChart3 },
  { value: 'patterns', label: 'Wzorce', icon: CalendarClock },
  { value: 'activity', label: 'Aktywność', icon: Activity },
  { value: 'quality', label: 'Jakość danych', icon: ClipboardCheck },
];

// Widoki, w których wybór urządzeń ma znaczenie (Aktywność używa wszystkich zdarzeń i prób dostępu).
const USES_DEVICES = new Set(['history', 'stats', 'patterns', 'quality']);

export default function AnalysisHub({ overview }) {
  const [params, setParams] = useSearchParams();
  const requested = params.get('view');
  const view = VIEWS.some((v) => v.value === requested) ? requested : 'overview';
  const setView = (v) => {
    const next = new URLSearchParams(params);
    if (v === 'overview') next.delete('view');
    else next.set('view', v);
    setParams(next, { replace: true });
  };

  const devicesQ = useDevices();
  const seriesDevices = useMemo(() => devicesOfType(devicesQ.data ?? [], 'env', 'strip', 'heatmeter'), [devicesQ.data]);
  const [rangeValue, setRangeValue] = useState(() => defaultRange('7d'));
  const range = useResolvedRange(rangeValue);
  const [hidden, setHidden] = useState(() => new Set());
  const selected = useMemo(() => seriesDevices.filter((d) => !hidden.has(d.id)), [seriesDevices, hidden]);
  const toggleDevice = (id) =>
    setHidden((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="stack-lg">
      <div className="toolbar" style={{ marginBottom: 0 }}>
        <Segmented value={view} onChange={setView} options={VIEWS} />
      </div>

      {view === 'overview' ? (
        overview
      ) : (
        <>
          <Card>
            <div className="analytics-bar">
              <DateRangePicker value={rangeValue} onChange={setRangeValue} />
              {USES_DEVICES.has(view) && <DeviceChips devices={seriesDevices} hidden={hidden} onToggle={toggleDevice} />}
            </div>
          </Card>
          {view === 'history' && <HistoryView devices={selected} range={range} />}
          {view === 'stats' && <StatsView devices={selected} range={range} />}
          {view === 'patterns' && <PatternsView devices={selected} range={range} />}
          {view === 'activity' && <ActivityView range={range} />}
          {view === 'quality' && <QualityView devices={selected} range={range} />}
        </>
      )}
    </div>
  );
}
