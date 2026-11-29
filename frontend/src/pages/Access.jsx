import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  Ban,
  CalendarClock,
  CircleCheck,
  CreditCard,
  Download,
  FileBarChart,
  KeyRound,
  Lightbulb,
  ListChecks,
  Loader2,
  Lock,
  Palette,
  Pencil,
  Play,
  Save,
  ScanLine,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Badge, Button, Callout, Card, Field, LineTabs, QueryState, Select, SourceBadge, StatTile, Toggle } from '../components/ui.jsx';
import { DataTable } from '../components/DataTable.jsx';
import { ConfirmModal, Modal } from '../components/Modal.jsx';
import { DateRangePicker, defaultRange, resolveRange } from '../components/DateRange.jsx';
import { axisProps, chartMargin, ChartTooltip, COLORS, Legend } from '../components/charts.jsx';
import { useToast } from '../components/Toast.jsx';
import { useApi, useDevices } from '../hooks/useApi.js';
import { useCommand } from '../hooks/useCommand.js';
import { api } from '../api/endpoints.js';
import {
  BUZZER_PATTERNS,
  DEFAULT_SIGNALS,
  evaluateAccess,
  fillTemplate,
  METHODS,
  normalizeUid,
  PIN_RE,
  RESULTS,
  ROLES,
  scheduleLabel,
  UID_RE,
  userStatus,
  WEEKDAYS,
  ZONES,
  zoneLabel,
} from '../lib/access.js';
import { devicesOfType } from '../lib/devices.js';
import { dayKey, fmtDate, fmtDateTime, fmtDayShort, fmtRelative, parseDayKey } from '../lib/format.js';
import { downloadCSV, stampedName } from '../lib/export.js';
import { fillDays } from '../lib/stats.js';

const DAY = 24 * 3600e3;

function sourceToast(toast, res, okTitle) {
  if (!res) return;
  if (res.source === 'backend') toast({ tone: 'success', title: okTitle });
  else {
    const why = {
      mode: 'Zmiana zapisana tylko w danych przykładowych.',
      missing: 'Backend nie obsługuje jeszcze tego endpointu – zapisano w danych demo.',
      offline: 'Backend jest niedostępny – zapisano tylko w danych demo.',
      error: 'Backend zwrócił błąd – zapisano tylko w danych demo.',
    };
    toast({ tone: 'warning', title: `${okTitle} (tryb demo)`, description: why[res.reason] ?? why.mode });
  }
}

// ========================= Formularz użytkownika =========================

const emptyForm = () => ({
  name: '',
  email: '',
  role: 'employee',
  card_uid: '',
  pin: '',
  zones: [...ROLES.employee.preset.zones],
  days: [...ROLES.employee.preset.schedule.days],
  from: ROLES.employee.preset.schedule.from,
  to: ROLES.employee.preset.schedule.to,
  valid_until: '',
  active: true,
});

// Odczyt karty z czytnika: backend zapisuje każdą przyłożoną kartę w dzienniku dostępu
// (nieznana karta → wynik unknown_card, UID w polu credential). Panel zapamiętuje ostatni wpis
// w chwili kliknięcia i co 1,5 s sprawdza, czy pojawił się nowy odczyt kartą (do 30 s).
const SCAN_MS = 30e3;
const SCAN_POLL_MS = 1500;
const CARD_METHODS = ['rfid', 'rfid_pin'];
const randomUid = () =>
  Array.from({ length: 4 }, () =>
    Math.floor(Math.random() * 256)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase(),
  ).join(':');

function useCardScan(onResult) {
  const [scan, setScan] = useState(null); // null | { left: sekundy do końca }
  const job = useRef(null);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  const stop = useCallback(() => {
    if (job.current) {
      clearTimeout(job.current.timer);
      clearInterval(job.current.clock);
    }
    job.current = null;
    setScan(null);
  }, []);

  useEffect(() => stop, [stop]);

  const start = useCallback(async () => {
    stop();
    const me = { timer: null, clock: null, deadline: Date.now() + SCAN_MS };
    job.current = me;
    const alive = () => job.current === me;
    const finish = (result) => {
      if (!alive()) return;
      stop();
      onResultRef.current(result);
    };
    setScan({ left: SCAN_MS / 1000 });
    me.clock = setInterval(() => setScan({ left: Math.max(0, Math.ceil((me.deadline - Date.now()) / 1000)) }), 250);

    let baseline;
    try {
      const res = await api.accessLogs({}, { limit: 20 });
      if (!alive()) return;
      if (res.source !== 'backend') {
        // tryb demo / brak backendu: symulowany odczyt po 2 s
        me.timer = setTimeout(() => finish({ uid: randomUid(), simulated: true, reason: res.reason }), 2000);
        return;
      }
      baseline = Math.max(0, ...res.data.map((l) => Number(l.log_id) || 0));
    } catch (error) {
      finish({ error });
      return;
    }

    const poll = async () => {
      if (!alive()) return;
      if (Date.now() >= me.deadline) return finish({ timeout: true });
      try {
        const res = await api.accessLogs({}, { limit: 10 });
        if (!alive()) return;
        const hit = res.source === 'backend' && res.data.filter((l) => Number(l.log_id) > baseline && CARD_METHODS.includes(l.method) && normalizeUid(l.credential)).sort((a, b) => b.log_id - a.log_id)[0];
        if (hit) return finish({ uid: hit.credential, log: hit });
      } catch {
        // chwilowy błąd sieci – próbujemy dalej do końca limitu czasu
      }
      if (alive()) me.timer = setTimeout(poll, SCAN_POLL_MS);
    };
    me.timer = setTimeout(poll, SCAN_POLL_MS);
  }, [stop]);

  return { scan, start, stop };
}

function UserModal({ open, user, users, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const onCard = ({ uid, log, simulated, reason, timeout, error }) => {
    if (error) {
      toast({ tone: 'danger', title: 'Nie udało się odczytać karty', description: `Błąd dziennika dostępu: ${error.message}` });
      return;
    }
    if (timeout) {
      toast({ tone: 'warning', title: 'Nie odczytano karty', description: 'Przez 30 s czytnik nie zgłosił żadnej karty. Sprawdź, czy moduł RFID jest połączony (Urządzenia, Dziennik dostępu).' });
      return;
    }
    const norm = normalizeUid(uid);
    const owner = users.find((u) => u.card_uid === norm && u.user_id !== user?.user_id);
    const ownerName = owner?.name ?? (log?.user_id && Number(log.user_id) !== Number(user?.user_id) ? log.user_name : null);
    if (ownerName) {
      setErrors((e) => ({ ...e, card_uid: `Karta ${norm} należy do: ${ownerName}.` }));
      toast({ tone: 'warning', title: 'Ta karta jest już przypisana', description: `${norm} należy do: ${ownerName}. Przyłóż inną kartę albo najpierw usuń ją z konta tej osoby.` });
      return;
    }
    set({ card_uid: norm });
    setErrors(({ card_uid, ...rest }) => rest);
    if (simulated) {
      toast({ tone: 'warning', title: 'Odczytano kartę (symulacja)', description: reason === 'mode' ? 'Tryb demo – wpisano przykładowy UID.' : 'Backend niedostępny – wpisano przykładowy UID.' });
    } else {
      toast({ tone: 'success', title: 'Odczytano kartę', description: `UID ${norm}${log?.point ? ` · ${log.point}` : ''}` });
    }
  };
  const cardScan = useCardScan(onCard);
  const { stop: stopScan } = cardScan;

  useEffect(() => {
    if (!open) stopScan();
  }, [open, stopScan]);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setForm(
      user
        ? {
            name: user.name ?? '',
            email: user.email ?? '',
            role: user.role ?? 'employee',
            card_uid: user.card_uid ?? '',
            pin: '',
            zones: [...(user.zones ?? [])],
            days: [...(user.schedule?.days ?? [])],
            from: user.schedule?.from ?? '07:00',
            to: user.schedule?.to ?? '18:00',
            valid_until: user.valid_until ?? '',
            active: user.active !== false,
          }
        : emptyForm(),
    );
  }, [open, user]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const toggleIn = (key, value) => setForm((f) => ({ ...f, [key]: f[key].includes(value) ? f[key].filter((v) => v !== value) : [...f[key], value] }));

  const applyRole = (role) => {
    const p = ROLES[role].preset;
    set({ role, zones: [...p.zones], days: [...p.schedule.days], from: p.schedule.from, to: p.schedule.to });
  };

  const validate = () => {
    const e = {};
    if (form.name.trim().length < 3) e.name = 'Podaj imię i nazwisko (min. 3 znaki).';
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) e.email = 'Niepoprawny adres e-mail.';
    if (form.card_uid && !UID_RE.test(form.card_uid.trim())) e.card_uid = 'UID karty w formacie HEX, np. 04:A3:2F:1B.';
    const uid = normalizeUid(form.card_uid);
    if (uid && users.some((u) => u.card_uid === uid && u.user_id !== user?.user_id)) e.card_uid = 'Ta karta jest już przypisana do innego użytkownika.';
    if (form.pin && !PIN_RE.test(form.pin)) e.pin = 'PIN: 4–8 cyfr.';
    if (!uid && !form.pin && !user?.has_pin) e.card_uid = 'Wymagany co najmniej jeden identyfikator: karta RFID lub PIN.';
    if (!form.zones.length) e.zones = 'Wybierz co najmniej jedną strefę.';
    if (!form.days.length) e.days = 'Wybierz dni dostępu.';
    if (form.from >= form.to) e.hours = 'Godzina „od” musi być wcześniejsza niż „do”.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = async () => {
    if (!validate()) return;
    const body = {
      name: form.name.trim(),
      email: form.email.trim() || null,
      role: form.role,
      card_uid: normalizeUid(form.card_uid),
      zones: form.zones,
      schedule: { days: [...form.days].sort(), from: form.from, to: form.to },
      valid_until: form.valid_until || null,
      active: form.active,
      ...(form.pin ? { pin: form.pin } : {}),
    };
    setSaving(true);
    try {
      const res = user ? await api.updateUser(user.user_id, body) : await api.createUser(body);
      sourceToast(toast, res, user ? 'Zapisano zmiany użytkownika' : 'Dodano użytkownika');
      onSaved();
      onClose();
    } catch (err) {
      toast({ tone: 'danger', title: 'Nie udało się zapisać', description: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={user ? `Edycja: ${user.name}` : 'Nowy użytkownik'}
      wide
      footer={
        <>
          <Button onClick={onClose}>Anuluj</Button>
          <Button variant="primary" icon={Save} loading={saving} onClick={save}>
            {user ? 'Zapisz zmiany' : 'Dodaj użytkownika'}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Imię i nazwisko *" error={errors.name} htmlFor="u-name">
          <input id="u-name" className={`input${errors.name ? ' invalid' : ''}`} value={form.name} onChange={(e) => set({ name: e.target.value })} autoFocus />
        </Field>
        <Field label="E-mail" error={errors.email} htmlFor="u-email">
          <input id="u-email" type="email" className={`input${errors.email ? ' invalid' : ''}`} value={form.email} onChange={(e) => set({ email: e.target.value })} />
        </Field>

        <Field label="Rola (poziom uprawnień)" hint={ROLES[form.role].description} className="full">
          <div className="checks">
            {Object.entries(ROLES).map(([key, r]) => (
              <label key={key} className={`check-chip${form.role === key ? ' active' : ''}`}>
                <input type="radio" name="role" checked={form.role === key} onChange={() => applyRole(key)} />
                {r.label}
              </label>
            ))}
          </div>
        </Field>

        <Field
          label="UID karty RFID"
          error={errors.card_uid}
          hint={
            cardScan.scan ? (
              <span role="status">
                <Loader2 size={12} className="spin" style={{ verticalAlign: -2, marginRight: 5 }} />
                Przyłóż kartę do czytnika… zostało {cardScan.scan.left} s
              </span>
            ) : (
              'Kliknij „Odczytaj” i przyłóż kartę do czytnika albo wpisz UID, np. 04:A3:2F:1B'
            )
          }
          htmlFor="u-uid"
        >
          <div className="row-nowrap">
            <input id="u-uid" className={`input mono${errors.card_uid ? ' invalid' : ''}`} value={form.card_uid} onChange={(e) => set({ card_uid: e.target.value })} placeholder="04:A3:2F:1B" disabled={Boolean(cardScan.scan)} />
            {cardScan.scan ? (
              <Button icon={X} onClick={cardScan.stop}>
                Anuluj
              </Button>
            ) : (
              <Button icon={ScanLine} onClick={cardScan.start} title="Panel odczyta UID z dziennika dostępu, gdy przyłożysz kartę do czytnika">
                Odczytaj
              </Button>
            )}
          </div>
        </Field>
        <Field label={user?.has_pin ? 'Nowy PIN (puste = bez zmian)' : 'Kod PIN'} error={errors.pin} hint="4–8 cyfr; backend powinien przechowywać tylko skrót (hash)" htmlFor="u-pin">
          <input id="u-pin" type="password" inputMode="numeric" autoComplete="new-password" className={`input${errors.pin ? ' invalid' : ''}`} value={form.pin} onChange={(e) => set({ pin: e.target.value.replace(/\D/g, '') })} maxLength={8} />
        </Field>

        <Field label="Strefy dostępu" error={errors.zones} className="full">
          <div className="checks">
            {ZONES.map((z) => (
              <label key={z.id} className={`check-chip${form.zones.includes(z.id) ? ' active' : ''}`}>
                <input type="checkbox" checked={form.zones.includes(z.id)} onChange={() => toggleIn('zones', z.id)} />
                {z.label}
              </label>
            ))}
          </div>
        </Field>

        <Field label="Dni tygodnia" error={errors.days} className="full">
          <div className="checks">
            {WEEKDAYS.map((d) => (
              <label key={d.id} className={`check-chip${form.days.includes(d.id) ? ' active' : ''}`}>
                <input type="checkbox" checked={form.days.includes(d.id)} onChange={() => toggleIn('days', d.id)} />
                {d.short}
              </label>
            ))}
          </div>
        </Field>

        <Field label="Godziny dostępu" error={errors.hours}>
          <div className="row-nowrap">
            <input type="time" className="input" value={form.from} onChange={(e) => set({ from: e.target.value })} aria-label="Od" />
            <span className="subtle">–</span>
            <input type="time" className="input" value={form.to} onChange={(e) => set({ to: e.target.value })} aria-label="Do" />
          </div>
        </Field>
        <Field label="Ważne do" hint="Puste = bezterminowo (np. gość: kilka dni)" htmlFor="u-valid">
          <input id="u-valid" type="date" className="input" value={form.valid_until} onChange={(e) => set({ valid_until: e.target.value })} />
        </Field>

        <div className="full">
          <Toggle checked={form.active} onChange={(v) => set({ active: v })} label={form.active ? 'Konto aktywne' : 'Konto zablokowane (np. zgubiona karta)'} />
        </div>
      </div>
    </Modal>
  );
}

// ========================= Zakładka: użytkownicy =========================

function UsersTab() {
  const toast = useToast();
  const usersQ = useApi(() => api.users(), []);
  const logsQ = useApi(() => api.accessLogs({ from: Date.now() - 30 * DAY }), []);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [editing, setEditing] = useState(null); // null | 'new' | user
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const users = usersQ.data ?? [];
  const lastEntry = useMemo(() => {
    const m = {};
    for (const l of logsQ.data ?? []) if (l.result === 'granted' && l.user_id) m[l.user_id] = Math.max(m[l.user_id] ?? 0, l.t);
    return m;
  }, [logsQ.data]);

  const filtered = users.filter((u) => (!role || u.role === role) && (!search || [u.name, u.email, u.card_uid].some((v) => v?.toLowerCase().includes(search.toLowerCase()))));
  const soon = Date.now() + 7 * DAY;

  const toggleActive = async (u) => {
    try {
      const res = await api.updateUser(u.user_id, { ...u, active: !u.active });
      sourceToast(toast, res, u.active ? `Zablokowano: ${u.name}` : `Odblokowano: ${u.name}`);
      usersQ.reload(true);
    } catch (err) {
      toast({ tone: 'danger', title: 'Nie udało się zmienić statusu', description: err.message });
    }
  };

  const confirmDelete = async () => {
    setBusy(true);
    try {
      const res = await api.deleteUser(deleting.user_id);
      sourceToast(toast, res, `Usunięto: ${deleting.name}`);
      setDeleting(null);
      usersQ.reload(true);
    } catch (err) {
      toast({ tone: 'danger', title: 'Nie udało się usunąć', description: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-lg">
      <div className="tiles-4">
        <StatTile label="Aktywni użytkownicy" icon={Users} tone="success" loading={usersQ.loading && !usersQ.data} value={users.filter((u) => userStatus(u).key === 'active').length} foot={`łącznie ${users.length}`} />
        <StatTile label="Zablokowani" icon={Lock} tone="neutral" loading={usersQ.loading && !usersQ.data} value={users.filter((u) => !u.active).length} foot="karty wyłączone z użycia" />
        <StatTile label="Administratorzy" icon={ShieldCheck} tone="violet" loading={usersQ.loading && !usersQ.data} value={users.filter((u) => u.role === 'admin').length} foot="pełne uprawnienia" />
        <StatTile label="Wygasające (7 dni)" icon={CalendarClock} tone="warning" loading={usersQ.loading && !usersQ.data} value={users.filter((u) => u.valid_until && new Date(u.valid_until).getTime() < soon).length} foot="dostępy tymczasowe" />
      </div>

      <Card
        title="Użytkownicy i uprawnienia"
        subtitle="Dodawanie, edycja i usuwanie użytkowników z różnymi prawami dostępu"
        actions={
          <>
            <SourceBadge source={usersQ.source} reason={usersQ.reason} />
            <Button variant="primary" icon={UserPlus} onClick={() => setEditing('new')}>
              Dodaj użytkownika
            </Button>
          </>
        }
        flush
      >
        <div className="filters" style={{ padding: '0 20px 14px' }}>
          <div className="row-nowrap" style={{ position: 'relative' }}>
            <Search size={15} className="subtle" style={{ position: 'absolute', left: 11 }} />
            <input className="input" style={{ paddingLeft: 32 }} placeholder="Szukaj: nazwisko, e-mail, UID" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Szukaj użytkownika" />
          </div>
          <Select value={role} onChange={setRole} options={[{ value: '', label: 'Wszystkie role' }, ...Object.entries(ROLES).map(([k, r]) => ({ value: k, label: r.label }))]} aria-label="Rola" />
        </div>
        <QueryState query={usersQ} endpoint="GET /api/users" owner="Osoba 2 / 4 / 6" emptyText="Brak użytkowników – dodaj pierwszego.">
          {() => (
            <DataTable
              rows={filtered}
              rowKey={(u) => u.user_id}
              pageSize={10}
              initialSort={{ key: 'name', dir: 'asc' }}
              columns={[
                {
                  key: 'name',
                  label: 'Użytkownik',
                  render: (u) => (
                    <>
                      <div className="cell-main">{u.name}</div>
                      <div className="cell-sub">{u.email ?? '—'}</div>
                    </>
                  ),
                },
                { key: 'role', label: 'Rola', render: (u) => <Badge tone={ROLES[u.role]?.tone}>{ROLES[u.role]?.label ?? u.role}</Badge> },
                {
                  key: 'card_uid',
                  label: 'Identyfikatory',
                  render: (u) => (
                    <div className="row" style={{ gap: 6 }}>
                      {u.card_uid && (
                        <Badge title="Karta RFID">
                          <CreditCard size={12} /> <span className="mono">{u.card_uid}</span>
                        </Badge>
                      )}
                      {u.has_pin && (
                        <Badge title="Kod PIN ustawiony">
                          <KeyRound size={12} /> PIN
                        </Badge>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'zones',
                  label: 'Uprawnienia',
                  sortable: false,
                  render: (u) => (
                    <div style={{ minWidth: 210, maxWidth: 280 }}>
                      <div style={{ fontSize: 12.5 }}>{scheduleLabel(u.schedule)}</div>
                      <div className="cell-sub" title={(u.zones ?? []).map(zoneLabel).join(', ')}>
                        {(u.zones ?? []).length === ZONES.length ? 'wszystkie strefy' : (u.zones ?? []).map(zoneLabel).join(', ')}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'active',
                  label: 'Status / ważność',
                  nowrap: true,
                  sortValue: (u) => userStatus(u).key,
                  render: (u) => (
                    <>
                      <Badge tone={userStatus(u).tone} dot>
                        {userStatus(u).label}
                      </Badge>
                      <div className="cell-sub" style={{ marginTop: 3 }}>
                        {u.valid_until ? `do ${fmtDate(parseDayKey(u.valid_until))}` : 'bezterminowo'}
                      </div>
                    </>
                  ),
                },
                { key: 'last', label: 'Ostatnie wejście', nowrap: true, sortValue: (u) => lastEntry[u.user_id] ?? 0, render: (u) => (lastEntry[u.user_id] ? fmtRelative(lastEntry[u.user_id]) : <span className="subtle">—</span>) },
                {
                  key: 'actions',
                  label: '',
                  sortable: false,
                  align: 'right',
                  render: (u) => (
                    <div className="row-nowrap" style={{ justifyContent: 'flex-end', gap: 2 }}>
                      <Link to={`/raporty?typ=access&user=${u.user_id}`} className="btn btn-ghost btn-sm btn-icon" title="Raport dostępu użytkownika" aria-label="Raport dostępu">
                        <FileBarChart size={14} />
                      </Link>
                      <Button variant="ghost" size="sm" iconOnly icon={Pencil} title="Edytuj" aria-label="Edytuj" onClick={() => setEditing(u)} />
                      <Button variant="ghost" size="sm" iconOnly icon={u.active ? Lock : Unlock} title={u.active ? 'Zablokuj' : 'Odblokuj'} aria-label={u.active ? 'Zablokuj' : 'Odblokuj'} onClick={() => toggleActive(u)} />
                      <Button variant="ghost" size="sm" iconOnly icon={Trash2} className="btn-danger-ghost" title="Usuń" aria-label="Usuń" onClick={() => setDeleting(u)} />
                    </div>
                  ),
                },
              ]}
            />
          )}
        </QueryState>
      </Card>

      <div className="grid-2">
        {Object.entries(ROLES).map(([key, r]) => (
          <div key={key} className="card tile" style={{ gap: 6 }}>
            <div className="row-nowrap">
              <Badge tone={r.tone}>{r.label}</Badge>
              <span className="spacer" />
              <span className="subtle" style={{ fontSize: 12.5 }}>
                {users.filter((u) => u.role === key).length} os.
              </span>
            </div>
            <div style={{ fontSize: 13 }}>{r.description}</div>
            <div className="subtle" style={{ fontSize: 12.5 }}>
              {r.preset.zones.map(zoneLabel).join(', ')} · {scheduleLabel(r.preset.schedule)}
            </div>
          </div>
        ))}
      </div>

      <UserModal open={editing !== null} user={editing === 'new' ? null : editing} users={users} onClose={() => setEditing(null)} onSaved={() => usersQ.reload(true)} />
      <ConfirmModal open={Boolean(deleting)} title="Usunąć użytkownika?" danger confirmLabel="Usuń" loading={busy} onClose={() => setDeleting(null)} onConfirm={confirmDelete}>
        <p>
          Użytkownik <strong>{deleting?.name}</strong> straci dostęp, a jego karta {deleting?.card_uid && <code className="inline-code">{deleting.card_uid}</code>} przestanie działać. Historia wejść
          pozostaje w dzienniku. Jeśli to tymczasowe – lepiej zablokować konto.
        </p>
      </ConfirmModal>
    </div>
  );
}

// ========================= Zakładka: dziennik =========================

const DENIED = ['denied', 'blocked', 'outside_hours', 'unknown_card'];

function LogTab() {
  const [range, setRange] = useState(() => defaultRange('7d'));
  const [result, setResult] = useState('');
  const [method, setMethod] = useState('');
  const [userId, setUserId] = useState('');
  const logsQ = useApi(() => api.accessLogs(resolveRange(range)), [range.preset, range.from, range.to], { poll: true });
  const all = logsQ.data ?? [];
  const logs = all.filter((l) => (!result || l.result === result) && (!method || l.method === method) && (!userId || String(l.user_id) === userId));
  const people = [...new Map(all.filter((l) => l.user_id).map((l) => [String(l.user_id), l.user_name])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'pl'));

  const perDay = useMemo(() => {
    const m = new Map();
    for (const l of logs) {
      const k = dayKey(l.t);
      if (!m.has(k)) m.set(k, { day: k, t: parseDayKey(k), granted: 0, denied: 0, unknown_card: 0, outside_hours: 0, blocked: 0 });
      m.get(k)[l.result] = (m.get(k)[l.result] ?? 0) + 1;
    }
    const { from, to } = resolveRange(range);
    return fillDays([...m.values()], from, to, { granted: 0, denied: 0, unknown_card: 0, outside_hours: 0, blocked: 0 });
  }, [logs, range]);

  const exportCsv = () =>
    downloadCSV(stampedName('dziennik_dostepu'), [...logs].sort((a, b) => b.t - a.t), [
      { key: 't', label: 'Data i czas', csv: (r) => fmtDateTime(r.t) },
      { key: 'user_name', label: 'Użytkownik', csv: (r) => r.user_name ?? 'nieznany' },
      { key: 'method', label: 'Metoda', csv: (r) => METHODS[r.method] ?? r.method },
      { key: 'credential', label: 'Identyfikator' },
      { key: 'point', label: 'Punkt dostępu' },
      { key: 'result', label: 'Wynik', csv: (r) => RESULTS[r.result]?.label ?? r.result },
      { key: 'message', label: 'Komunikat' },
    ]);

  const resultColors = { granted: COLORS.success, denied: COLORS.danger, unknown_card: COLORS.warning, outside_hours: COLORS.violet, blocked: COLORS.neutral };

  return (
    <div className="stack-lg">
      <div className="toolbar" style={{ marginBottom: 0 }}>
        <DateRangePicker value={range} onChange={setRange} />
        <div className="filters">
          <Select value={result} onChange={setResult} options={[{ value: '', label: 'Każdy wynik' }, ...Object.entries(RESULTS).map(([k, r]) => ({ value: k, label: r.label }))]} aria-label="Wynik" />
          <Select value={method} onChange={setMethod} options={[{ value: '', label: 'Każda metoda' }, ...Object.entries(METHODS).map(([k, v]) => ({ value: k, label: v }))]} aria-label="Metoda" />
          <Select value={userId} onChange={setUserId} options={[{ value: '', label: 'Wszyscy użytkownicy' }, ...people.map(([id, n]) => ({ value: id, label: n }))]} aria-label="Użytkownik" />
        </div>
        <span className="spacer" />
        <SourceBadge source={logsQ.source} reason={logsQ.reason} />
        <Button icon={Download} onClick={exportCsv} disabled={!logs.length}>
          Eksport CSV
        </Button>
      </div>

      <div className="tiles-4">
        <StatTile label="Próby dostępu" icon={ListChecks} tone="accent" loading={logsQ.loading && !logsQ.data} value={logs.length} foot="w wybranym okresie" />
        <StatTile label="Przyznane" icon={CircleCheck} tone="success" loading={logsQ.loading && !logsQ.data} value={logs.filter((l) => l.result === 'granted').length} foot={logs.length ? `${Math.round((logs.filter((l) => l.result === 'granted').length / logs.length) * 100)}% wszystkich prób` : '—'} />
        <StatTile label="Odmowy" icon={Ban} tone="danger" loading={logsQ.loading && !logsQ.data} value={logs.filter((l) => DENIED.includes(l.result) && l.result !== 'unknown_card').length} foot="błędny PIN, strefa, godziny, blokada" />
        <StatTile label="Nieznane karty" icon={ShieldAlert} tone="warning" loading={logsQ.loading && !logsQ.data} value={logs.filter((l) => l.result === 'unknown_card').length} foot="karty spoza systemu" />
      </div>

      <Card title="Próby dostępu dziennie" subtitle="Wyniki weryfikacji karty / kodu PIN">
        <QueryState query={logsQ} endpoint="GET /api/access-logs" owner="Osoba 4 / 6" skeletonHeight={240}>
          {() => (
            <>
              <div className="chart chart-sm">
                <ResponsiveContainer>
                  <BarChart data={perDay} margin={chartMargin}>
                    <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                    <XAxis dataKey="t" tickFormatter={fmtDayShort} {...axisProps} minTickGap={12} />
                    <YAxis {...axisProps} width={36} allowDecimals={false} />
                    <Tooltip cursor={{ fill: 'var(--surface-3)' }} content={<ChartTooltip labelFormat={fmtDayShort} series={Object.fromEntries(Object.entries(RESULTS).map(([k, r]) => [k, { label: r.label, digits: 0 }]))} />} />
                    {Object.keys(RESULTS).map((k) => (
                      <Bar key={k} dataKey={k} stackId="r" fill={resultColors[k]} maxBarSize={30} isAnimationActive={false} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div style={{ marginTop: 10 }}>
                <Legend items={Object.entries(RESULTS).map(([k, r]) => ({ label: r.label, color: resultColors[k] }))} />
              </div>
            </>
          )}
        </QueryState>
      </Card>

      <Card title="Dziennik dostępu" subtitle="GET /api/access-logs" flush>
        <QueryState query={logsQ} endpoint="GET /api/access-logs" owner="Osoba 4 / 6">
          {() => (
            <DataTable
              rows={logs}
              rowKey={(l) => l.log_id ?? `${l.t}-${l.credential}`}
              pageSize={15}
              initialSort={{ key: 't', dir: 'desc' }}
              columns={[
                { key: 't', label: 'Data i czas', nowrap: true, render: (l) => fmtDateTime(l.t) },
                { key: 'user_name', label: 'Użytkownik', render: (l) => l.user_name ?? <span className="subtle">nieznany</span> },
                { key: 'method', label: 'Metoda', render: (l) => METHODS[l.method] ?? l.method },
                { key: 'credential', label: 'Identyfikator', render: (l) => <span className="mono" style={{ fontSize: 12.5 }}>{l.credential}</span> },
                { key: 'point', label: 'Punkt' },
                { key: 'result', label: 'Wynik', render: (l) => <Badge tone={RESULTS[l.result]?.tone} dot>{RESULTS[l.result]?.label ?? l.result}</Badge> },
                { key: 'message', label: 'Komunikat', render: (l) => <span className="subtle">{l.message}</span> },
              ]}
            />
          )}
        </QueryState>
      </Card>
    </div>
  );
}

// ========================= Zakładka: sygnalizacja =========================

function SignalsTab() {
  const toast = useToast();
  const signalsQ = useApi(() => api.signals(), []);
  const usersQ = useApi(() => api.users(), []);
  const devicesQ = useDevices();
  const { send } = useCommand();
  const [draft, setDraft] = useState(null);
  const [preview, setPreview] = useState('granted');
  const [saving, setSaving] = useState(false);
  const [simUser, setSimUser] = useState('');
  const [simZone, setSimZone] = useState('main');

  useEffect(() => {
    if (signalsQ.data) setDraft({ ...DEFAULT_SIGNALS, ...signalsQ.data });
  }, [signalsQ.data]);

  const users = usersQ.data ?? [];
  const lamp = devicesOfType(devicesQ.data ?? [], 'light')[0];
  const sampleUser = users.find((u) => String(u.user_id) === simUser) ?? users[0];
  const sig = draft?.[preview] ?? DEFAULT_SIGNALS[preview];

  const update = (key, patch) => setDraft((d) => ({ ...d, [key]: { ...d[key], ...patch } }));

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.saveSignals(draft);
      sourceToast(toast, res, 'Zapisano konfigurację sygnalizacji');
    } catch (err) {
      toast({ tone: 'danger', title: 'Nie udało się zapisać', description: err.message });
    } finally {
      setSaving(false);
    }
  };

  const testOnLamp = (key) => {
    if (!lamp) {
      toast({ tone: 'warning', title: 'Brak żarówki RGB', description: 'Dodaj żarówkę, aby testować sygnalizację kolorem.' });
      return;
    }
    setPreview(key);
    send(lamp, { state: 'ON', brightness: 254, color: { hex: draft[key].color } }, 'access_signal_test', { label: `Test sygnału „${RESULTS[key].label}” na żarówce` });
  };

  const simulate = () => {
    const u = simUser === '__unknown' ? null : sampleUser;
    const res = evaluateAccess(u, { zone: simZone, at: new Date() });
    setPreview(res);
    toast({ tone: RESULTS[res].tone === 'success' ? 'success' : 'warning', title: `Decyzja: ${RESULTS[res].label}`, description: `${u?.name ?? 'Nieznana karta'} · ${zoneLabel(simZone)} · teraz` });
  };

  return (
    <div className="grid-main-side">
      <Card
        title="Sygnalizacja wyniku weryfikacji"
        icon={Palette}
        subtitle="Kolor diody, komunikat na wyświetlaczu i sygnał dźwiękowy czytnika"
        actions={
          <>
            <SourceBadge source={signalsQ.source} reason={signalsQ.reason} />
            <Button variant="primary" icon={Save} loading={saving} disabled={!draft} onClick={save}>
              Zapisz
            </Button>
          </>
        }
      >
        <QueryState query={signalsQ} endpoint="GET /api/access/signals" owner="Osoba 2 / 6" empty={() => !draft}>
          {() => (
            <div>
              {Object.entries(RESULTS).map(([key, r]) => (
                <div key={key} className="signal-row">
                  <div>
                    <Badge tone={r.tone} dot>
                      {r.label}
                    </Badge>
                  </div>
                  <input type="color" className="input" value={draft[key]?.color ?? '#000000'} onChange={(e) => update(key, { color: e.target.value })} aria-label={`Kolor – ${r.label}`} onFocus={() => setPreview(key)} />
                  <input className="input" value={draft[key]?.message ?? ''} onChange={(e) => update(key, { message: e.target.value })} aria-label={`Komunikat – ${r.label}`} onFocus={() => setPreview(key)} />
                  <Select
                    value={draft[key]?.duration_s ?? 3}
                    onChange={(v) => update(key, { duration_s: Number(v) })}
                    options={[2, 3, 4, 5, 8].map((s) => ({ value: s, label: `${s} s` }))}
                    aria-label={`Czas – ${r.label}`}
                  />
                  <Select value={draft[key]?.buzzer ?? 'short'} onChange={(v) => update(key, { buzzer: v })} options={Object.entries(BUZZER_PATTERNS).map(([k, l]) => ({ value: k, label: l }))} aria-label={`Dźwięk – ${r.label}`} />
                  <div className="row-nowrap" style={{ gap: 4 }}>
                    <Button size="sm" variant="ghost" iconOnly icon={Play} title="Podgląd" aria-label="Podgląd" onClick={() => setPreview(key)} />
                    <Button size="sm" variant="ghost" iconOnly icon={Lightbulb} title="Testuj kolor na żarówce RGB" aria-label="Testuj na żarówce" onClick={() => testOnLamp(key)} />
                  </div>
                </div>
              ))}
              <p className="subtle" style={{ fontSize: 12.5, marginTop: 12 }}>
                W komunikacie można użyć <code className="inline-code">{'{imie}'}</code>. Konfigurację backend przekazuje do modułu RFID/PIN (ESP32-C6, Osoba 6), a test kolorem wysyła
                prawdziwą komendę do żarówki przez <code className="inline-code">POST /api/command</code>.
              </p>
            </div>
          )}
        </QueryState>
      </Card>

      <div className="stack">
        <Card title="Podgląd czytnika" subtitle={RESULTS[preview]?.label}>
          <div className="row" style={{ justifyContent: 'center', padding: '8px 0' }}>
            <div className="reader" aria-label="Podgląd czytnika">
              <span className="reader-led" style={{ '--led': sig?.color }} />
              <div className="reader-lcd">{fillTemplate(sig?.message, preview === 'granted' ? sampleUser : null)}</div>
              <div className="reader-keys">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].map((k) => (
                  <span key={k}>{k}</span>
                ))}
              </div>
            </div>
          </div>
          <div className="subtle center" style={{ fontSize: 12.5, textAlign: 'center' }}>
            Dioda {sig?.duration_s} s · dźwięk: {BUZZER_PATTERNS[sig?.buzzer] ?? '—'}
          </div>
        </Card>

        <Card title="Symulator decyzji dostępu" subtitle="Ta sama reguła, którą powinien stosować backend / moduł RFID">
          <div className="stack" style={{ gap: 12 }}>
            <Field label="Karta / użytkownik">
              <Select value={simUser || String(users[0]?.user_id ?? '')} onChange={setSimUser} options={[...users.map((u) => ({ value: String(u.user_id), label: `${u.name} (${ROLES[u.role]?.label ?? u.role})` })), { value: '__unknown', label: 'Nieznana karta' }]} />
            </Field>
            <Field label="Strefa">
              <Select value={simZone} onChange={setSimZone} options={ZONES.map((z) => ({ value: z.id, label: z.label }))} />
            </Field>
            <Button icon={CreditCard} onClick={simulate} disabled={!users.length}>
              Przyłóż kartę (teraz)
            </Button>
            <ol className="subtle" style={{ fontSize: 12.5, margin: 0, paddingLeft: 18 }}>
              <li>nieznany identyfikator → nieznana karta</li>
              <li>konto zablokowane lub wygasłe → blokada</li>
              <li>strefa spoza uprawnień → odmowa</li>
              <li>dzień / godzina spoza harmonogramu → poza godzinami</li>
              <li>w przeciwnym razie → dostęp przyznany</li>
            </ol>
          </div>
        </Card>
      </div>
    </div>
  );
}

// ========================= Widok =========================

export default function Access() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'users';
  const setTab = (t) => setParams(t === 'users' ? {} : { tab: t }, { replace: true });

  return (
    <div>
      <LineTabs
        value={tab}
        onChange={setTab}
        options={[
          { value: 'users', label: 'Użytkownicy', icon: Users },
          { value: 'log', label: 'Dziennik dostępu', icon: ListChecks },
          { value: 'signals', label: 'Sygnalizacja', icon: Palette },
        ]}
      />
      {tab === 'users' && <UsersTab />}
      {tab === 'log' && <LogTab />}
      {tab === 'signals' && <SignalsTab />}
      {tab === 'users' && (
        <Callout tone="info" className="no-print" icon={KeyRound} title="Jak to działa" >
          <span>
            Moduł RFID/PIN (ESP32-C6, ZigBee) wysyła UID karty lub PIN, backend sprawdza uprawnienia użytkownika (rola, strefa, harmonogram, ważność) i odsyła wynik, który czytnik
            sygnalizuje kolorem i komunikatem. Raport dostępu wybranego użytkownika: ikona <FileBarChart size={13} style={{ verticalAlign: -2 }} /> w tabeli.
          </span>
        </Callout>
      )}
    </div>
  );
}
