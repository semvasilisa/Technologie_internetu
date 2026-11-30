// Historia: wykresy wielkości z czujników i liczników (linia = średnia, pasmo = min–max) + oś zdarzeń.
import { useMemo, useState } from 'react';
import { Activity } from 'lucide-react';
import { Card, QueryState, Select, SourceBadge, Toggle } from '../../components/ui.jsx';
import { Legend } from '../../components/charts.jsx';
import { useApi } from '../../hooks/useApi.js';
import { useSeries } from '../../hooks/useAnalytics.js';
import { api } from '../../api/endpoints.js';
import { bucketLabel, CHART_GROUPS, pivotSeries, seriesDefs, sourceOfDevice, statsFor } from '../../lib/analytics.js';
import { fmtNum } from '../../lib/format.js';
import { EventTimeline, GroupChips, SeriesChart } from './parts.jsx';

const BUCKET_OPTIONS = [
  { value: 'auto', label: 'Przedział: automatyczny' },
  { value: '60', label: 'Przedział: 1 min' },
  { value: '300', label: 'Przedział: 5 min' },
  { value: '900', label: 'Przedział: 15 min' },
  { value: '3600', label: 'Przedział: 1 godzina' },
  { value: '86400', label: 'Przedział: 1 doba' },
];

function GroupCard({ group, devices, query, showBand }) {
  const defs = useMemo(() => seriesDefs(group, devices), [group, devices]);
  const data = useMemo(() => (query.data ? pivotSeries(query.data.rows, defs, query.data.bucketMs) : []), [query.data, defs]);
  const summary = useMemo(() => (query.data ? defs.map((d) => ({ ...d, ...statsFor(query.data.rows, d.deviceId, d.metric) })) : []), [query.data, defs]);
  const unit = defs[0]?.unit;
  return (
    <Card
      title={group.title}
      subtitle={query.data ? `${unit} · przedział ${bucketLabel(query.data.bucketS)}` : unit}
      actions={<SourceBadge source={query.source} reason={query.reason} />}
    >
      <QueryState query={query} endpoint="GET /api/analytics/series" owner="Osoba 2 / 4" empty={(d) => !d?.rows?.length} skeletonHeight={260}>
        {() => (
          <>
            {defs.length > 1 && <Legend items={defs.map((d) => ({ label: d.label, color: d.color, line: true }))} />}
            <SeriesChart data={data} defs={defs} showBand={showBand} />
            <div className="series-summary">
              {summary.map((s) => (
                <span key={s.id}>
                  <span className="swatch-dot" style={{ background: s.color, display: 'inline-block', marginRight: 6 }} />
                  {defs.length > 1 && <>{s.label}: </>}
                  śr. <b>{fmtNum(s.mean, s.digits)}</b> · min <b>{fmtNum(s.min, s.digits)}</b> · maks <b>{fmtNum(s.max, s.digits)}</b> {s.unit}
                </span>
              ))}
            </div>
          </>
        )}
      </QueryState>
    </Card>
  );
}

export default function HistoryView({ devices, range }) {
  const [active, setActive] = useState(() => new Set(CHART_GROUPS.filter((g) => g.on).map((g) => g.id)));
  const [band, setBand] = useState(true);
  const [bucket, setBucket] = useState('auto');

  const bySource = useMemo(() => {
    const out = { env: [], power: [], heat: [] };
    for (const d of devices) {
      const s = sourceOfDevice(d);
      if (s) out[s].push(d);
    }
    return out;
  }, [devices]);

  const bucketArg = bucket === 'auto' ? 'auto' : Number(bucket);
  const queries = {
    env: useSeries('env', range, bySource.env.map((d) => Number(d.id)), { bucket: bucketArg }),
    power: useSeries('power', range, bySource.power.map((d) => Number(d.id)), { bucket: bucketArg }),
    heat: useSeries('heat', range, bySource.heat.map((d) => Number(d.id)), { bucket: bucketArg }),
  };
  const eventsQ = useApi(() => api.events(range), [range.from, range.to]);

  const available = CHART_GROUPS.filter((g) => bySource[g.source].length);
  const toggle = (id) =>
    setActive((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="stack-lg">
      <div className="toolbar" style={{ marginBottom: 0 }}>
        <GroupChips items={available} active={active} onToggle={toggle} />
        <span className="spacer" />
        <Select className="select-auto" value={bucket} onChange={setBucket} options={BUCKET_OPTIONS} aria-label="Przedział czasu agregacji" />
        <Toggle checked={band} onChange={setBand} label="Pasmo min–max" />
      </div>

      {!available.length && <p className="subtle">Wybierz co najmniej jedno urządzenie z danymi historycznymi (czujnik T/H, listwa, ciepłomierz).</p>}

      {available
        .filter((g) => active.has(g.id))
        .map((g) => (
          <GroupCard key={g.id} group={g} devices={bySource[g.source]} query={queries[g.source]} showBand={band} />
        ))}

      <Card title="Zdarzenia" icon={Activity} subtitle="Obecność (przedziały), przyciski, wibracje i alarmy w tym samym zakresie czasu" actions={<SourceBadge source={eventsQ.source} reason={eventsQ.reason} />}>
        <QueryState query={eventsQ} endpoint="GET /api/events" owner="Osoba 2 / 4" empty={() => false} skeletonHeight={120}>
          {(events) => <EventTimeline events={events} from={range.from} to={range.to} />}
        </QueryState>
      </Card>
    </div>
  );
}
