// Jakość danych: liczba pomiarów na dobę, luki i ciągłość raportowania urządzeń.
import { useMemo } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Badge, Callout, Card, QueryState, SourceBadge } from '../../components/ui.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { useDeviceState } from '../../hooks/useApi.js';
import { useSeries } from '../../hooks/useAnalytics.js';
import { daysIn, qualityStats, SERIES_SOURCES, sourceOfDevice } from '../../lib/analytics.js';
import { onlineStatus } from '../../lib/devices.js';
import { fmtDayShort, fmtInt, fmtNum, fmtRelative } from '../../lib/format.js';
import { CountBars } from './parts.jsx';

const DAY = 24 * 3600e3;
const MAX_DAYS = 120;
// Powyżej tylu zapisów na godzinę czujnik T/H lub ciepłomierz zapisuje najpewniej każdą wiadomość MQTT.
const BUSY_PER_HOUR = { env: 40, heat: 20 };
const PALETTE = ['var(--chart-temp)', 'var(--chart-hum)', 'var(--chart-energy)', 'var(--chart-outdoor)', 'var(--chart-supply)', 'var(--chart-power)', 'var(--chart-return)', 'var(--violet)'];

function SourceQuality({ source, devices, range, lastSeenOf }) {
  const q = useSeries(source, range, devices.map((d) => Number(d.id)), { bucket: 86400 });
  const days = useMemo(() => daysIn(range, MAX_DAYS), [range]);
  const hours = Math.max(1, (range.to - range.from) / 3600e3);

  const stats = useMemo(() => {
    if (!q.data) return [];
    return devices.map((device, i) => ({ device, color: PALETTE[i % PALETTE.length], ...qualityStats({ rows: q.data.rows, deviceId: Number(device.id), days, hours }) }));
  }, [q.data, devices, days, hours]);

  const chartRows = useMemo(
    () => days.map((d) => ({ day: d, t: new Date(`${d}T12:00:00`).getTime(), ...Object.fromEntries(stats.map((s) => [`d${s.device.id}`, s.perDay.get(d) ?? 0])) })),
    [days, stats],
  );
  const keys = stats.map((s) => ({ key: `d${s.device.id}`, label: s.device.name, color: s.color }));
  const busy = stats.filter((s) => BUSY_PER_HOUR[source] && s.perHour > BUSY_PER_HOUR[source]);

  return (
    <Card title={SERIES_SOURCES[source].label} subtitle="Liczba zapisanych pomiarów na dobę" actions={<SourceBadge source={q.source} reason={q.reason} />}>
      <QueryState query={q} endpoint="GET /api/analytics/series" owner="Osoba 2 / 4" empty={() => false} skeletonHeight={260}>
        {() => (
          <div className="stack-lg">
            {busy.length > 0 && (
              <Callout tone="warning" icon={TriangleAlert} title="Bardzo dużo zapisów na godzinę">
                {busy.map((s) => `${s.device.name}: średnio ${fmtNum(s.perHour, 0)} zapisów/godz.`).join('; ')}. Zigbee2MQTT domyślnie publikuje cały stan przy każdym raporcie, a backend zapisuje
                każdą wiadomość z temperaturą i wilgotnością (albo parametrami ciepłomierza), więc część wierszy może być duplikatami. Porównaj z interwałem raportowania urządzenia.
              </Callout>
            )}
            <CountBars rows={chartRows} keys={keys} stacked={false} tickFormatter={(t) => fmtDayShort(t)} labelFormat={(t) => fmtDayShort(t)} />
            <DataTable
              rows={stats}
              rowKey={(s) => s.device.id}
              pageSize={Infinity}
              columns={[
                { key: 'name', label: 'Urządzenie', sortValue: (s) => s.device.name, render: (s) => <><div>{s.device.name}</div>{s.device.location && <div className="subtle" style={{ fontSize: 12 }}>{s.device.location}</div>}</> },
                { key: 'total', label: 'Pomiarów', num: true, render: (s) => fmtInt(s.total) },
                { key: 'perHour', label: 'Średnio / godz.', num: true, render: (s) => fmtNum(s.perHour, 1) },
                { key: 'missing', label: 'Dni bez danych', num: true, render: (s) => `${s.missing} z ${days.length}` },
                { key: 'longest', label: 'Najdłuższa przerwa', num: true, render: (s) => (s.longest ? `${s.longest} dn.` : '–') },
                { key: 'seen', label: 'Ostatni kontakt', sortValue: (s) => (lastSeenOf(s.device) ? new Date(lastSeenOf(s.device)).getTime() : 0), render: (s) => fmtRelative(lastSeenOf(s.device)) },
                {
                  key: 'status',
                  label: 'Stan',
                  sortValue: (s) => onlineStatus(lastSeenOf(s.device), s.device.type),
                  render: (s) => {
                    const st = onlineStatus(lastSeenOf(s.device), s.device.type);
                    return <Badge tone={st === 'online' ? 'success' : st === 'offline' ? 'danger' : 'neutral'}>{st === 'online' ? 'online' : st === 'offline' ? 'offline' : 'brak danych'}</Badge>;
                  },
                },
              ]}
            />
          </div>
        )}
      </QueryState>
    </Card>
  );
}

export default function QualityView({ devices, range }) {
  // Ostatni kontakt: kolumna devices.last_seen, a gdy jej brak – czas ostatniej wiadomości ze stanu urządzeń.
  const stateQ = useDeviceState({ poll: false });
  const lastSeenOf = (d) => d.lastSeen ?? stateQ.data?.[d.id]?.last_seen ?? null;
  const bySource = useMemo(() => {
    const out = { env: [], power: [], heat: [] };
    for (const d of devices) {
      const s = sourceOfDevice(d);
      if (s) out[s].push(d);
    }
    return out;
  }, [devices]);
  const sources = Object.keys(bySource).filter((s) => bySource[s].length);
  const tooLong = range.to - range.from > MAX_DAYS * DAY;

  return (
    <div className="stack-lg">
      {tooLong && (
        <Callout tone="info" title="Długi zakres">
          Wykresy i luki pokazują ostatnie {MAX_DAYS} dni zakresu.
        </Callout>
      )}
      {!sources.length && <p className="subtle">Wybierz co najmniej jedno urządzenie z danymi historycznymi.</p>}
      {sources.map((s) => (
        <SourceQuality key={s} source={s} devices={bySource[s]} range={range} lastSeenOf={lastSeenOf} />
      ))}
    </div>
  );
}
