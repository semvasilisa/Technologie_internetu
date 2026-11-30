// Aktywność: zdarzenia z wejść binarnych i czujników oraz statystyki kontroli dostępu (RFID / PIN).
import { useMemo } from 'react';
import { Activity, DoorOpen, ShieldAlert, Cpu } from 'lucide-react';
import { Card, ProgressBar, QueryState, SourceBadge, StatTile } from '../../components/ui.jsx';
import { useApi } from '../../hooks/useApi.js';
import { api } from '../../api/endpoints.js';
import { RESULTS, zoneLabel } from '../../lib/access.js';
import { EVENT_TYPES } from '../../lib/events.js';
import { fmtInt, timeTickFormatter } from '../../lib/format.js';
import { countBy, dailyCounts, hourlyActivity, topCounts } from '../../lib/activity.js';
import { CountBars } from './parts.jsx';

const TYPE_COLORS = { button: 'var(--violet)', occupancy: 'var(--info)', vibration: 'var(--warning)', alarm: 'var(--danger)' };
const EVENT_KEYS = Object.keys(EVENT_TYPES).map((k) => ({ key: k, label: EVENT_TYPES[k].label, color: TYPE_COLORS[k] }));
const ACCESS_KEYS = [
  { key: 'granted', label: 'Przyznany', color: 'var(--success)' },
  { key: 'refused', label: 'Odmowa', color: 'var(--danger)' },
];

// Lista poziomych słupków: etykieta, pasek proporcjonalny do największej wartości, liczba.
function Ranking({ items, tone = 'accent', empty = 'Brak danych.' }) {
  if (!items.length) return <p className="subtle">{empty}</p>;
  const max = Math.max(...items.map((i) => i.value));
  return (
    <div className="stack" style={{ gap: 10 }}>
      {items.map((i) => (
        <div key={i.label}>
          <div className="row" style={{ justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.label}</span>
            <b>{fmtInt(i.value)}</b>
          </div>
          <ProgressBar value={(i.value / max) * 100} tone={i.tone ?? tone} />
        </div>
      ))}
    </div>
  );
}

export default function ActivityView({ range }) {
  const eventsQ = useApi(() => api.events(range), [range.from, range.to]);
  const logsQ = useApi(() => api.accessLogs(range), [range.from, range.to]);
  const events = eventsQ.data ?? [];
  const logs = logsQ.data ?? [];

  const eventsDaily = useMemo(() => dailyCounts(events, (e) => e.type, EVENT_KEYS, range), [events, range]);
  const accessDaily = useMemo(() => dailyCounts(logs, (l) => (l.result === 'granted' ? 'granted' : 'refused'), ACCESS_KEYS, range), [logs, range]);

  const hourly = useMemo(() => hourlyActivity(logs, events), [events, logs]);

  const refusedLogs = logs.filter((l) => l.result !== 'granted');
  const byDevice = useMemo(() => topCounts(countBy(events, (e) => e.device_name ?? `Urządzenie ${e.device_id}`)), [events]);
  const byZone = useMemo(() => topCounts(countBy(logs, (l) => zoneLabel(l.zone))), [logs]);
  const byReason = useMemo(() => topCounts(countBy(refusedLogs, (l) => RESULTS[l.result]?.label ?? l.result)).map((i) => ({ ...i, tone: 'danger' })), [refusedLogs]);
  const byUser = useMemo(() => topCounts(countBy(logs, (l) => (l.result === 'granted' ? l.user_name : null))), [logs]);

  const span = range.to - range.from;
  const tick = timeTickFormatter(Math.max(span, 48 * 3600e3));

  return (
    <div className="stack-lg">
      <div className="tiles-4">
        <StatTile label="Zdarzenia z czujników" icon={Activity} tone="info" loading={eventsQ.loading && eventsQ.data === undefined} value={fmtInt(events.length)} foot="przyciski, obecność, wibracje, alarmy" />
        <StatTile label="Aktywne urządzenia" icon={Cpu} tone="violet" loading={eventsQ.loading && eventsQ.data === undefined} value={fmtInt(new Set(events.map((e) => e.device_id)).size)} foot="z co najmniej jednym zdarzeniem" />
        <StatTile label="Wejścia (dostęp przyznany)" icon={DoorOpen} tone="success" loading={logsQ.loading && logsQ.data === undefined} value={fmtInt(logs.length - refusedLogs.length)} foot="karta lub PIN" />
        <StatTile label="Odmowy dostępu" icon={ShieldAlert} tone="danger" loading={logsQ.loading && logsQ.data === undefined} value={fmtInt(refusedLogs.length)} foot={logs.length ? `${fmtInt((refusedLogs.length / logs.length) * 100)}% wszystkich prób` : 'brak prób'} />
      </div>

      <div className="grid-main-side">
        <Card title="Zdarzenia na dobę" subtitle="Wg rodzaju" actions={<SourceBadge source={eventsQ.source} reason={eventsQ.reason} />}>
          <QueryState query={eventsQ} endpoint="GET /api/events" owner="Osoba 2 / 4" empty={() => false} skeletonHeight={210}>
            {() => <CountBars rows={eventsDaily} keys={EVENT_KEYS} tickFormatter={tick} />}
          </QueryState>
        </Card>
        <Card title="Najaktywniejsze urządzenia" subtitle="Liczba zdarzeń w okresie">
          <Ranking items={byDevice} empty="Brak zdarzeń w wybranym zakresie." />
        </Card>
      </div>

      <div className="grid-main-side">
        <Card title="Dostęp na dobę" subtitle="Próby wejścia: przyznane i odrzucone" actions={<SourceBadge source={logsQ.source} reason={logsQ.reason} />}>
          <QueryState query={logsQ} endpoint="GET /api/access-logs" owner="Osoba 4 / 6" empty={() => false} skeletonHeight={210}>
            {() => <CountBars rows={accessDaily} keys={ACCESS_KEYS} tickFormatter={tick} />}
          </QueryState>
        </Card>
        <Card title="Powody odmów" subtitle="Odrzucone próby wg wyniku">
          <Ranking items={byReason} empty="Brak odmów w wybranym zakresie." />
        </Card>
      </div>

      <div className="grid-3">
        <Card title="Rozkład godzinowy" subtitle="Wejścia, odmowy i wykrycia obecności wg godziny doby">
          <CountBars
            rows={hourly}
            xKey="hour"
            height={230}
            keys={[
              { key: 'granted', label: 'Wejścia', color: 'var(--success)' },
              { key: 'refused', label: 'Odmowy', color: 'var(--danger)' },
              { key: 'occupancy', label: 'Obecność', color: 'var(--info)' },
            ]}
            tickFormatter={(h) => `${h}:00`}
            labelFormat={(h) => `${h}:00–${h}:59`}
          />
        </Card>
        <Card title="Wg strefy" subtitle="Wszystkie próby wejścia">
          <Ranking items={byZone} empty="Brak prób w wybranym zakresie." />
        </Card>
        <Card title="Najczęstsze wejścia" subtitle="Dostęp przyznany wg osoby">
          <Ranking items={byUser} tone="success" empty="Brak wejść w wybranym zakresie." />
        </Card>
      </div>
    </div>
  );
}
