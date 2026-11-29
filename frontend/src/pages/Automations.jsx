// Automatyzacje „Jeżeli → To” – zależności między urządzeniami: pilot → lampka, czujnik → akcja,
// harmonogram, kontrola dostępu. Reguły zapisuje i wykonuje backend (tabela automations).
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Clock3, Gamepad2, History, Info, KeyRound, Pencil, Play, Plus, Radar, Save, Siren, Sparkles, Thermometer, Trash2, Workflow, Zap } from 'lucide-react';
import { Badge, Button, Callout, Card, EmptyState, Field, QueryState, Segmented, Select, Slider, SourceBadge, StatTile, Toggle } from '../components/ui.jsx';
import { ConfirmModal, Modal } from '../components/Modal.jsx';
import { useToast } from '../components/Toast.jsx';
import { useApi, useDevices } from '../hooks/useApi.js';
import { api } from '../api/endpoints.js';
import { WEEKDAYS } from '../lib/access.js';
import { devicesOfType } from '../lib/devices.js';
import { fmtDateTime, fmtRelative } from '../lib/format.js';
import { COLOR_PRESETS, KELVIN_MAX, KELVIN_MIN, kelvinToHex, LIGHT_EFFECTS, LIGHT_SCENES, PAYLOAD_PRESETS } from '../lib/zigbee.js';
import {
  ACCESS_RESULTS,
  ACTION_DEVICE_TYPES,
  ACTION_KINDS,
  actionKindsFor,
  automationIdOf,
  autoName,
  buildPayload,
  buttonActions,
  clampKelvin,
  COLOR_EFFECTS,
  DAY_PRESETS,
  defaultActionParams,
  describeAction,
  describePayload,
  describeTrigger,
  fmtMetric,
  METRIC_RE,
  metricMeta,
  metricOptions,
  OPERATORS,
  paramsFromPayload,
  REMOTE_GESTURES,
  ruleBody,
  TRIGGER_DEVICE_TYPES,
  TRIGGERS,
} from '../lib/automations.js';

const DAY = 24 * 3600e3;

function sourceToast(toast, res, okTitle, okDescription) {
  if (!res) return;
  if (res.source === 'backend') toast({ tone: 'success', title: okTitle, description: okDescription });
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

// Gotowe przykłady – otwierają formularz z wypełnionymi polami (urządzenia: pierwsze pasujące).
const TEMPLATES = [
  {
    id: 'remote',
    icon: Gamepad2,
    title: 'Pilot przełącza lampkę',
    hint: 'Przycisk 1 – pojedyncze → przełącz światło',
    trigger_type: 'BUTTON_ACTION',
    source: ['remote', 'button'],
    target: ['light', 'switch', 'strip'],
    form: (src) => ({ action_name: src?.type === 'button' ? 'single' : '1_single', kind: 'toggle' }),
  },
  {
    id: 'motion',
    icon: Radar,
    title: 'Ruch zapala światło',
    hint: 'Wykryto obecność → jasność 100%',
    trigger_type: 'SENSOR_THRESHOLD',
    source: ['occupancy'],
    target: ['light', 'switch'],
    form: () => ({ metric: 'occupancy', metric_bool: true, operator: '=', bool_value: true, kind: 'brightness', brightness: 100 }),
  },
  {
    id: 'cold',
    icon: Thermometer,
    title: 'Za zimno – pomarańczowe światło',
    hint: 'Temperatura < 19 °C → kolor pomarańczowy',
    trigger_type: 'SENSOR_THRESHOLD',
    source: ['env'],
    target: ['light'],
    form: () => ({ metric: 'temperature', metric_bool: false, operator: '<', value: '19', kind: 'color', color: '#ff7a1a', colorEffect: '' }),
  },
  {
    id: 'vibration',
    icon: Siren,
    title: 'Wibracje – alarm świetlny',
    hint: 'Wykryto wibracje → scena „Alarm”',
    trigger_type: 'SENSOR_THRESHOLD',
    source: ['vibration'],
    target: ['light'],
    form: () => ({ metric: 'vibration', metric_bool: true, operator: '=', bool_value: true, kind: 'scene', scene: 'alarm' }),
  },
  {
    id: 'access',
    icon: KeyRound,
    title: 'Karta przyłożona – zielone mignięcie',
    hint: 'Dostęp przyznany → kolor zielony z mignięciem',
    trigger_type: 'ACCESS_EVENT',
    source: null,
    target: ['light'],
    form: () => ({ result: 'granted', reader_id: '', kind: 'color', color: '#22c55e', colorEffect: 'blink' }),
  },
  {
    id: 'evening',
    icon: Clock3,
    title: 'Wieczorem wyłącz zasilanie',
    hint: 'Pn–Pt o 18:30 → wszystkie gniazda listwy wył.',
    trigger_type: 'TIME_SCHEDULE',
    source: null,
    target: ['strip', 'switch', 'light'],
    form: () => ({ time: '18:30', days: [1, 2, 3, 4, 5], kind: 'off', socket: 'all' }),
  },
];

const COMMAND_STATUS = {
  SENT: { tone: 'success', label: 'wysłana' },
  PENDING: { tone: 'warning', label: 'oczekuje' },
  FAILED: { tone: 'danger', label: 'błąd' },
};

// ========================= Stan formularza =========================

const emptyForm = () => ({
  name: '',
  is_enabled: true,
  trigger_type: 'BUTTON_ACTION',
  source_id: '',
  action_name: '1_single',
  custom_action: false,
  metric: 'temperature',
  metric_bool: false,
  custom_metric: false,
  operator: '<',
  value: '19',
  bool_value: true,
  time: '07:30',
  days: [1, 2, 3, 4, 5],
  result: 'granted',
  reader_id: '',
  target_id: '',
  ...defaultActionParams(),
});

const idStr = (v) => (v === null || v === undefined || v === '' ? '' : String(v));
// Urządzenia w kolejności typów z listy (np. dla czujników najpierw temperatura, potem obecność…).
const byTypeOrder = (devices, types) => types.flatMap((t) => devicesOfType(devices, t));
const firstId = (devices, types) => idStr(byTypeOrder(devices, types)[0]?.id);

function changeMetric(f, metric, sample) {
  const meta = metricMeta(metric, sample);
  return { ...f, metric, metric_bool: Boolean(meta.boolean), operator: meta.boolean ? '=' : meta.op ?? '>', value: meta.boolean ? '' : String(meta.def ?? 0), bool_value: true };
}

function changeSource(f, id, ctx) {
  const next = { ...f, source_id: idStr(id) };
  const type = ctx.typeOf(id);
  if (next.trigger_type === 'BUTTON_ACTION') {
    const presets = buttonActions(type);
    if (presets.some((o) => o.value === next.action_name)) next.custom_action = false;
    else if (presets.length) Object.assign(next, { action_name: presets[0].value, custom_action: false });
    else next.custom_action = true;
  }
  if (next.trigger_type === 'SENSOR_THRESHOLD') {
    const state = ctx.states[id];
    const opts = metricOptions(type, state);
    if (opts.some((o) => o.value === next.metric)) return { ...next, custom_metric: false };
    return opts.length ? changeMetric({ ...next, custom_metric: false }, opts[0].value, state?.[opts[0].value]) : { ...next, custom_metric: true };
  }
  return next;
}

function changeTrigger(f, type, ctx) {
  const next = { ...f, trigger_type: type };
  const types = TRIGGER_DEVICE_TYPES[type];
  if (!types || type === 'ACCESS_EVENT') return next;
  return changeSource(next, types.includes(ctx.typeOf(next.source_id)) ? next.source_id : firstId(ctx.devices, types), ctx);
}

function changeTarget(f, id, ctx) {
  const kinds = actionKindsFor(ctx.typeOf(id));
  return { ...f, target_id: idStr(id), kind: kinds.includes(f.kind) ? f.kind : kinds[0] };
}

function changeKind(f, kind, type) {
  if (kind === 'custom' && f.kind !== 'custom') {
    const built = buildPayload(type, f);
    return { ...f, kind, custom: built.payload ? JSON.stringify(built.payload, null, 2) : f.custom };
  }
  return { ...f, kind };
}

function newForm(ctx) {
  const f = changeTrigger(emptyForm(), 'BUTTON_ACTION', ctx);
  return changeTarget(f, firstId(ctx.devices, ['light', 'switch', 'strip']), ctx);
}

function templateForm(tpl, ctx) {
  const src = tpl.source ? byTypeOrder(ctx.devices, tpl.source)[0] : null;
  const target = byTypeOrder(ctx.devices, tpl.target)[0];
  const f = { ...emptyForm(), trigger_type: tpl.trigger_type, source_id: idStr(src?.id), target_id: idStr(target?.id), ...tpl.form(src) };
  if (tpl.trigger_type === 'BUTTON_ACTION') f.custom_action = !buttonActions(src?.type).some((o) => o.value === f.action_name);
  const kinds = actionKindsFor(target?.type);
  if (!kinds.includes(f.kind)) f.kind = kinds.includes('on') ? 'on' : kinds[0];
  return f;
}

function ruleToForm(rule, ctx) {
  const t = rule.trigger_config ?? {};
  const a = rule.action_config ?? {};
  // nazwa utworzona automatycznie zostaje pusta – podpowiedź nadąża wtedy za zmianami w regule
  const name = rule.name && rule.name !== autoName(rule, ctx.nameOf) ? rule.name : '';
  const f = { ...emptyForm(), name, is_enabled: rule.is_enabled !== false, trigger_type: TRIGGERS[rule.trigger_type] ? rule.trigger_type : 'BUTTON_ACTION' };
  if (rule.trigger_type === 'BUTTON_ACTION') {
    f.source_id = idStr(t.device_id);
    f.action_name = t.action ?? '';
    f.custom_action = !buttonActions(ctx.typeOf(t.device_id)).some((o) => o.value === t.action);
  } else if (rule.trigger_type === 'SENSOR_THRESHOLD') {
    const isBool = typeof t.value === 'boolean';
    Object.assign(f, {
      source_id: idStr(t.device_id),
      metric: t.metric ?? '',
      metric_bool: isBool,
      operator: isBool ? '=' : t.operator ?? '<',
      bool_value: isBool ? (t.operator === '!=' ? !t.value : t.value) : true,
      value: isBool ? '' : idStr(t.value),
    });
  } else if (rule.trigger_type === 'TIME_SCHEDULE') {
    f.time = t.time ?? '07:30';
    f.days = Array.isArray(t.days) ? t.days.map(Number) : [];
  } else if (rule.trigger_type === 'ACCESS_EVENT') {
    f.result = ACCESS_RESULTS[t.result] ? t.result : 'granted';
    f.reader_id = idStr(t.device_id);
  }
  f.target_id = idStr(a.device_id);
  return { ...f, ...paramsFromPayload(ctx.typeOf(a.device_id), a.payload) };
}

// Formularz → treść żądania POST/PUT /api/automations (+ błędy pól). Walidacja jak w backendzie.
function formToRule(f, ctx) {
  const errors = {};
  const num = (v) => (v ? Number(v) : null);
  let trigger_config;
  if (f.trigger_type === 'BUTTON_ACTION') {
    const action = f.action_name.trim();
    if (!f.source_id) errors.source = 'Wybierz przycisk lub pilota.';
    if (!/^[\w-]{1,32}$/.test(action)) errors.trigger = 'Podaj akcję przycisku (pole „action” z Zigbee2MQTT), np. 1_single.';
    trigger_config = { device_id: num(f.source_id), action };
  } else if (f.trigger_type === 'SENSOR_THRESHOLD') {
    const metric = f.metric.trim();
    if (!f.source_id) errors.source = 'Wybierz czujnik.';
    if (!METRIC_RE.test(metric)) errors.metric = 'Nazwa pola z raportu czujnika: małe litery, cyfry i _, np. temperature.';
    if (f.metric_bool) {
      trigger_config = { device_id: num(f.source_id), metric, operator: '=', value: Boolean(f.bool_value) };
    } else {
      const raw = String(f.value).trim().replace(',', '.');
      if (!raw || !Number.isFinite(Number(raw))) errors.value = 'Podaj liczbę.';
      trigger_config = { device_id: num(f.source_id), metric, operator: f.operator, value: Number(raw) };
    }
  } else if (f.trigger_type === 'TIME_SCHEDULE') {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(f.time)) errors.time = 'Podaj godzinę (GG:MM).';
    if (!f.days.length) errors.days = 'Wybierz co najmniej jeden dzień.';
    trigger_config = { time: f.time, days: [...f.days].sort((a, b) => a - b) };
  } else {
    trigger_config = { result: f.result, device_id: num(f.reader_id) };
  }

  if (!f.target_id) errors.target = 'Wybierz urządzenie, które ma wykonać akcję.';
  const built = buildPayload(ctx.typeOf(f.target_id), f);
  if (built.error) errors.payload = built.error;
  else if (JSON.stringify(built.payload).length > 2000) errors.payload = 'Komenda jest za długa (maks. 2000 znaków).';
  const payload = built.payload ?? null;
  const label = payload ? describePayload(payload).join(', ').slice(0, 100) || null : null;

  const rule = { trigger_type: f.trigger_type, trigger_config, action_config: { device_id: num(f.target_id), payload, label } };
  const name = f.name.trim() || autoName(rule, ctx.nameOf);
  if (name.length > 100) errors.name = 'Nazwa może mieć najwyżej 100 znaków.';
  return { errors, body: { name, is_enabled: f.is_enabled, ...rule } };
}

// Lista urządzeń do wyboru; urządzenie już wybrane w regule zostaje na liście (nawet nieaktywne).
function deviceOptions(devices, types, selectedId, { any } = {}) {
  const list = byTypeOrder(devices, types);
  const selected = devices.find((d) => String(d.id) === String(selectedId));
  if (selected && !list.includes(selected)) list.push(selected);
  const opts = list.map((d) => ({ value: String(d.id), label: `${d.name}${d.location ? ` · ${d.location}` : ''}${d.stale ? ' (nieaktywne)' : ''}` }));
  if (selectedId && !selected) opts.push({ value: String(selectedId), label: `Urządzenie #${selectedId} (brak na liście)` });
  if (any) return [{ value: '', label: any }, ...opts];
  if (!opts.length) return [{ value: '', label: 'Brak urządzeń tego typu', disabled: true }];
  return selectedId ? opts : [{ value: '', label: 'Wybierz urządzenie…', disabled: true }, ...opts];
}

function Chip({ name, active, onChange, children, mono }) {
  return (
    <label className={`check-chip${active ? ' active' : ''}${mono ? ' mono' : ''}`}>
      <input type="radio" name={name} checked={active} onChange={onChange} />
      {children}
    </label>
  );
}

function Sentence({ rule, nameOf }) {
  const t = describeTrigger(rule, nameOf);
  const a = describeAction(rule, nameOf);
  return (
    <div className="rule-flow">
      <span className="rule-kw">Jeżeli</span>
      <span>
        {t.subject && <strong>{t.subject}: </strong>}
        {t.text}
      </span>
      <span className="rule-kw then">To</span>
      <span>
        <strong>{a.subject}: </strong>
        {a.color && <span className="rule-swatch" style={{ background: a.color }} />}
        {a.text}
      </span>
    </div>
  );
}

// ========================= Formularz „Jeżeli → To” =========================

function TriggerFields({ form, patch, update, errors, ctx }) {
  const srcType = ctx.typeOf(form.source_id);
  const state = ctx.states[form.source_id];

  if (form.trigger_type === 'BUTTON_ACTION') {
    const presets = buttonActions(srcType);
    const last = state?.action;
    return (
      <>
        <Field label="Przycisk / pilot" error={errors.source} htmlFor="a-src">
          <Select id="a-src" value={form.source_id} onChange={(v) => update((f) => changeSource(f, v, ctx))} options={deviceOptions(ctx.devices, TRIGGER_DEVICE_TYPES.BUTTON_ACTION, form.source_id)} />
        </Field>
        <Field label="Ostatnie naciśnięcie">
          <div className="input row-nowrap" style={{ background: 'var(--surface-2)' }}>
            {last ? (
              <>
                <span className="mono">{last}</span>
                <span className="subtle">· {state?.last_seen ? fmtRelative(state.last_seen) : 'brak czasu'}</span>
                {presets.some((o) => o.value === last) && last !== form.action_name && (
                  <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }} onClick={() => patch({ action_name: last, custom_action: false })}>
                    Użyj
                  </button>
                )}
              </>
            ) : (
              <span className="subtle">brak danych z urządzenia</span>
            )}
          </div>
        </Field>
        <Field label="Akcja przycisku" error={errors.trigger} hint="Nazwa akcji jak w polu „action” wiadomości Zigbee2MQTT" className="full">
          <div className="stack" style={{ gap: 10 }}>
            {!form.custom_action && srcType === 'remote' && (
              <div className="button-grid">
                <span />
                {REMOTE_GESTURES.map((g) => (
                  <span key={g.id} className="button-grid-head">
                    {g.label}
                  </span>
                ))}
                {[1, 2, 3, 4].map((n) => (
                  <Fragment key={n}>
                    <span className="subtle" style={{ fontSize: 12.5 }}>
                      Przycisk {n}
                    </span>
                    {REMOTE_GESTURES.map((g) => {
                      const v = `${n}_${g.id}`;
                      return (
                        <Chip key={v} name="btn-action" mono active={form.action_name === v} onChange={() => patch({ action_name: v })}>
                          {v}
                        </Chip>
                      );
                    })}
                  </Fragment>
                ))}
              </div>
            )}
            {!form.custom_action && srcType !== 'remote' && presets.length > 0 && (
              <div className="checks">
                {presets.map((o) => (
                  <Chip key={o.value} name="btn-action" active={form.action_name === o.value} onChange={() => patch({ action_name: o.value })}>
                    {o.label} <span className="mono subtle">{o.value}</span>
                  </Chip>
                ))}
              </div>
            )}
            {form.custom_action && (
              <input className={`input mono${errors.trigger ? ' invalid' : ''}`} value={form.action_name} onChange={(e) => patch({ action_name: e.target.value })} placeholder="np. 1_single" aria-label="Akcja przycisku" />
            )}
            {presets.length > 0 && (
              <div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => (form.custom_action ? update((f) => changeSource({ ...f, action_name: '' }, f.source_id, ctx)) : patch({ custom_action: true }))}>
                  {form.custom_action ? '← Wybierz z listy akcji' : 'Inna akcja (wpisz ręcznie)…'}
                </button>
              </div>
            )}
          </div>
        </Field>
      </>
    );
  }

  if (form.trigger_type === 'SENSOR_THRESHOLD') {
    const opts = metricOptions(srcType, state);
    if (form.metric && !opts.some((o) => o.value === form.metric)) opts.push({ value: form.metric, ...metricMeta(form.metric) });
    const meta = metricMeta(form.metric, state?.[form.metric]);
    const current = state?.[form.metric];
    return (
      <>
        <Field label="Czujnik" error={errors.source} htmlFor="a-src">
          <Select id="a-src" value={form.source_id} onChange={(v) => update((f) => changeSource(f, v, ctx))} options={deviceOptions(ctx.devices, TRIGGER_DEVICE_TYPES.SENSOR_THRESHOLD, form.source_id)} />
        </Field>
        <Field label="Wielkość z raportu" error={errors.metric} htmlFor="a-metric">
          {form.custom_metric ? (
            <div className="row-nowrap">
              <input id="a-metric" className={`input mono${errors.metric ? ' invalid' : ''}`} value={form.metric} onChange={(e) => patch({ metric: e.target.value.trim() })} placeholder="np. illuminance" />
              {opts.length > 0 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => update((f) => changeMetric({ ...f, custom_metric: false }, opts[0].value, state?.[opts[0].value]))}>
                  Lista
                </button>
              )}
            </div>
          ) : (
            <Select
              id="a-metric"
              value={form.metric}
              onChange={(v) => (v === '__custom' ? patch({ custom_metric: true, metric: '', metric_bool: false, operator: '>', value: '0' }) : update((f) => changeMetric(f, v, state?.[v])))}
              options={[...opts.map((o) => ({ value: o.value, label: `${o.label}${o.unit ? ` (${o.unit})` : ''}` })), { value: '__custom', label: 'Inna wielkość (wpisz nazwę pola)…' }]}
            />
          )}
        </Field>
        {form.custom_metric && (
          <Field label="Typ wartości" className="full">
            <Segmented
              size="sm"
              value={form.metric_bool ? 'bool' : 'num'}
              onChange={(v) => patch(v === 'bool' ? { metric_bool: true, operator: '=', bool_value: true } : { metric_bool: false, operator: '>', value: '0' })}
              options={[
                { value: 'num', label: 'Liczba (próg)' },
                { value: 'bool', label: 'Tak / nie' },
              ]}
            />
          </Field>
        )}
        {form.metric_bool ? (
          <Field label="Warunek" className="full">
            <Segmented
              value={form.bool_value ? 'yes' : 'no'}
              onChange={(v) => patch({ bool_value: v === 'yes' })}
              options={[
                { value: 'yes', label: meta.yes ? meta.yes.charAt(0).toUpperCase() + meta.yes.slice(1) : 'Tak (true)' },
                { value: 'no', label: meta.no ? meta.no.charAt(0).toUpperCase() + meta.no.slice(1) : 'Nie (false)' },
              ]}
            />
          </Field>
        ) : (
          <>
            <Field label="Warunek" htmlFor="a-op">
              <Select id="a-op" value={form.operator} onChange={(v) => patch({ operator: v })} options={OPERATORS} />
            </Field>
            <Field label={`Próg${meta.unit ? ` (${meta.unit})` : ''}`} error={errors.value} htmlFor="a-value">
              <input id="a-value" type="number" step={meta.step ?? 'any'} className={`input${errors.value ? ' invalid' : ''}`} value={form.value} onChange={(e) => patch({ value: e.target.value })} />
            </Field>
          </>
        )}
        <div className="full subtle" style={{ fontSize: 12.5 }}>
          Ostatni odczyt:{' '}
          {current === undefined || current === null ? (
            'brak danych'
          ) : (
            <strong style={{ color: 'var(--text)' }}>{typeof current === 'boolean' ? (current ? meta.yes ?? 'tak' : meta.no ?? 'nie') : typeof current === 'number' ? fmtMetric(current, meta) : String(current)}</strong>
          )}
          {state?.last_seen && ` · ${fmtRelative(state.last_seen)}`}. Akcja wykona się raz – w chwili, gdy warunek zacznie być spełniony (nie przy każdym pomiarze).
        </div>
      </>
    );
  }

  if (form.trigger_type === 'TIME_SCHEDULE') {
    return (
      <>
        <Field label="Godzina" error={errors.time} hint="Według zegara serwera backendu (Raspberry Pi)" htmlFor="a-time">
          <input id="a-time" type="time" className={`input${errors.time ? ' invalid' : ''}`} value={form.time} onChange={(e) => patch({ time: e.target.value })} />
        </Field>
        <Field label="Szybki wybór dni">
          <div className="row">
            {DAY_PRESETS.map((p) => (
              <Button key={p.label} size="sm" onClick={() => patch({ days: [...p.days] })}>
                {p.label}
              </Button>
            ))}
          </div>
        </Field>
        <Field label="Dni tygodnia" error={errors.days} className="full">
          <div className="checks">
            {WEEKDAYS.map((d) => (
              <label key={d.id} className={`check-chip${form.days.includes(d.id) ? ' active' : ''}`}>
                <input type="checkbox" checked={form.days.includes(d.id)} onChange={() => update((f) => ({ ...f, days: f.days.includes(d.id) ? f.days.filter((x) => x !== d.id) : [...f.days, d.id] }))} />
                {d.short}
              </label>
            ))}
          </div>
        </Field>
      </>
    );
  }

  return (
    <>
      <Field label="Wynik weryfikacji" hint={ACCESS_RESULTS[form.result]?.hint} className="full">
        <div className="checks">
          {Object.entries(ACCESS_RESULTS).map(([key, r]) => (
            <Chip key={key} name="access-result" active={form.result === key} onChange={() => patch({ result: key })}>
              {r.label}
            </Chip>
          ))}
        </div>
      </Field>
      <Field label="Czytnik" htmlFor="a-reader">
        <Select id="a-reader" value={form.reader_id} onChange={(v) => patch({ reader_id: v })} options={deviceOptions(ctx.devices, TRIGGER_DEVICE_TYPES.ACCESS_EVENT, form.reader_id, { any: 'Dowolny czytnik' })} />
      </Field>
    </>
  );
}

function ActionFields({ form, patch, update, errors, ctx }) {
  const type = ctx.typeOf(form.target_id);
  const kinds = actionKindsFor(type);
  const sockets = type === 'strip' && ['toggle', 'on', 'off'].includes(form.kind);
  const presets = PAYLOAD_PRESETS[type] ?? PAYLOAD_PRESETS.other;

  return (
    <>
      <Field label="Urządzenie wykonawcze" error={errors.target} htmlFor="a-target" className="full">
        <Select id="a-target" value={form.target_id} onChange={(v) => update((f) => changeTarget(f, v, ctx))} options={deviceOptions(ctx.devices, ACTION_DEVICE_TYPES, form.target_id)} />
      </Field>
      <Field label="Akcja" className="full">
        <div className="checks">
          {kinds.map((k) => (
            <Chip key={k} name="action-kind" active={form.kind === k} onChange={() => update((f) => changeKind(f, k, type))}>
              {ACTION_KINDS[k]}
            </Chip>
          ))}
        </div>
      </Field>

      {sockets && (
        <Field label="Gniazdo listwy" className="full">
          <div className="checks">
            {[
              ['all', 'Wszystkie'],
              ['1', 'Gniazdo 1'],
              ['2', 'Gniazdo 2'],
              ['3', 'Gniazdo 3'],
            ].map(([v, label]) => (
              <Chip key={v} name="socket" active={form.socket === v} onChange={() => patch({ socket: v })}>
                {label}
              </Chip>
            ))}
          </div>
        </Field>
      )}

      {form.kind === 'color' && (
        <>
          <Field label="Kolor" className="full">
            <div className="stack" style={{ gap: 10 }}>
              <div className="swatches">
                {COLOR_PRESETS.map((c) => (
                  <button key={c} type="button" className={`swatch${form.color.toLowerCase() === c ? ' active' : ''}`} style={{ background: c }} title={c} aria-label={`Kolor ${c}`} onClick={() => patch({ color: c })} />
                ))}
              </div>
              <div className="row">
                <input type="color" className="input" value={/^#[0-9a-f]{6}$/i.test(form.color) ? form.color : '#000000'} onChange={(e) => patch({ color: e.target.value })} aria-label="Wybierz kolor" />
                <input className="input mono" style={{ width: 120 }} value={form.color} onChange={(e) => patch({ color: e.target.value.trim() })} aria-label="Kolor HEX" />
                <Select value={form.colorEffect} onChange={(v) => patch({ colorEffect: v })} options={COLOR_EFFECTS} aria-label="Efekt" className="select-auto" />
              </div>
            </div>
          </Field>
        </>
      )}

      {form.kind === 'brightness' && (
        <Field label="Jasność" className="full">
          <Slider value={form.brightness} min={1} max={100} onChange={(v) => patch({ brightness: v })} format={(v) => `${v}%`} label="Jasność" />
        </Field>
      )}

      {form.kind === 'color_temp' && (
        <Field label="Barwa bieli" className="full">
          <div className="row-nowrap">
            <span className="scene-dot" style={{ background: kelvinToHex(form.kelvin), width: 16, height: 16 }} />
            <div style={{ flex: 1 }}>
              <Slider value={clampKelvin(form.kelvin)} min={KELVIN_MIN} max={KELVIN_MAX} step={100} onChange={(v) => patch({ kelvin: v })} format={(v) => `${v} K`} label="Barwa bieli" />
            </div>
          </div>
        </Field>
      )}

      {form.kind === 'scene' && (
        <Field label="Scena" className="full">
          <div className="effect-grid">
            {LIGHT_SCENES.map((s) => (
              <button key={s.id} type="button" className={`effect-btn${form.scene === s.id ? ' active' : ''}`} onClick={() => patch({ scene: s.id })}>
                <strong>
                  <span className="scene-dot" style={{ background: s.swatch }} />
                  {s.label}
                </strong>
                <small>{s.description}</small>
              </button>
            ))}
          </div>
        </Field>
      )}

      {form.kind === 'effect' && (
        <Field label="Efekt" className="full">
          <div className="effect-grid">
            {LIGHT_EFFECTS.map((e) => (
              <button key={e.id} type="button" className={`effect-btn${form.effect === e.id ? ' active' : ''}`} onClick={() => patch({ effect: e.id })}>
                <strong>{e.label}</strong>
                <small>{e.description}</small>
              </button>
            ))}
          </div>
        </Field>
      )}

      {form.kind === 'custom' && (
        <Field label="Komenda (JSON dla Zigbee2MQTT)" error={errors.payload} hint="Pola jak w „exposes” urządzenia, np. state, brightness, color, state_l1" className="full">
          <div className="stack" style={{ gap: 8 }}>
            <textarea className={`textarea${errors.payload ? ' invalid' : ''}`} rows={5} spellCheck={false} value={form.custom} onChange={(e) => patch({ custom: e.target.value })} aria-label="Komenda JSON" />
            <div className="row">
              {presets.map((p) => (
                <Button key={p.label} size="sm" variant="ghost" onClick={() => patch({ custom: JSON.stringify(p.payload, null, 2) })}>
                  {p.label}
                </Button>
              ))}
            </div>
          </div>
        </Field>
      )}
    </>
  );
}

function RuleModal({ open, rule, initial, ctx, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !initial) return;
    setErrors({});
    setForm(initial);
  }, [open, initial]);

  const patch = (p) => setForm((f) => ({ ...f, ...p }));
  const update = (fn) => setForm((f) => fn(f));

  const { body } = formToRule(form, ctx);
  const target = ctx.devices.find((d) => String(d.id) === String(form.target_id));
  const built = buildPayload(ctx.typeOf(form.target_id), form);
  const autoTitle = autoName(body, ctx.nameOf);

  const save = async () => {
    const { errors: e, body: data } = formToRule(form, ctx);
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      const res = rule ? await api.updateAutomation(rule.automation_id, data) : await api.createAutomation(data);
      sourceToast(toast, res, rule ? 'Zapisano regułę' : 'Dodano regułę', data.name);
      onSaved();
      onClose();
    } catch (err) {
      toast({ tone: 'danger', title: 'Nie udało się zapisać reguły', description: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={rule ? `Edycja reguły: ${rule.name}` : 'Nowa automatyzacja'}
      footer={
        <>
          <Toggle checked={form.is_enabled} onChange={(v) => patch({ is_enabled: v })} label={form.is_enabled ? 'Reguła aktywna' : 'Reguła wyłączona'} />
          <span className="spacer" />
          <Button onClick={onClose}>Anuluj</Button>
          <Button variant="primary" icon={Save} loading={saving} onClick={save}>
            {rule ? 'Zapisz zmiany' : 'Dodaj regułę'}
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 22 }}>
        <Field label="Nazwa reguły" error={errors.name} hint="Puste = nazwa utworzona z opisu reguły" htmlFor="a-name">
          <input id="a-name" className={`input${errors.name ? ' invalid' : ''}`} value={form.name} onChange={(e) => patch({ name: e.target.value })} placeholder={autoTitle} maxLength={100} />
        </Field>

        <section>
          <div className="rule-step">
            <span className="rule-step-kw">Jeżeli</span>
            <span className="subtle">co ma uruchomić regułę</span>
          </div>
          <div className="radio-cards" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
            {Object.entries(TRIGGERS).map(([key, t]) => (
              <label key={key} className={`radio-card${form.trigger_type === key ? ' active' : ''}`}>
                <input type="radio" name="trigger-type" className="sr-only" checked={form.trigger_type === key} onChange={() => update((f) => changeTrigger(f, key, ctx))} />
                <div className={`icon-box tone-${t.tone}`}>
                  <t.icon size={16} />
                </div>
                <div>
                  <strong>{t.label}</strong>
                  <span>{t.description}</span>
                </div>
              </label>
            ))}
          </div>
          <div className="form-grid" style={{ marginTop: 16 }}>
            <TriggerFields form={form} patch={patch} update={update} errors={errors} ctx={ctx} />
          </div>
        </section>

        <section>
          <div className="rule-step">
            <span className="rule-step-kw then">To</span>
            <span className="subtle">co ma się wykonać</span>
          </div>
          <div className="form-grid">
            <ActionFields form={form} patch={patch} update={update} errors={errors} ctx={ctx} />
          </div>
        </section>

        <div className="grid-2">
          <Field label="Opis reguły">
            <div className="rule-sentence">
              <Sentence rule={body} nameOf={ctx.nameOf} />
            </div>
          </Field>
          <Field label="Komenda wysyłana przez backend (MQTT)" error={form.kind !== 'custom' ? errors.payload : null}>
            <pre className="code-block" style={{ maxHeight: 180 }}>
              {`zigbee2mqtt/${target?.ieee || '<adres_ieee>'}/set\n`}
              {built.payload ? JSON.stringify(built.payload, null, 2) : `// ${built.error}`}
            </pre>
          </Field>
        </div>
      </div>
    </Modal>
  );
}

// ========================= Lista reguł =========================

function RuleRow({ rule, nameOf, lastRun, busy, onToggle, onRun, onEdit, onDelete }) {
  const meta = TRIGGERS[rule.trigger_type] ?? { icon: Workflow, tone: 'neutral', label: rule.trigger_type };
  return (
    <div className={`rule${rule.is_enabled ? '' : ' off'}`}>
      <div className={`icon-box lg tone-${meta.tone}`} title={meta.label}>
        <meta.icon size={18} />
      </div>
      <div className="rule-main">
        <div className="rule-head">
          <span className="rule-name">{rule.name}</span>
          {rule.is_ai_generated && (
            <Badge tone="violet" title="Reguła zaproponowana automatycznie na podstawie zebranych danych">
              <Sparkles size={12} /> AI{rule.ai_confidence_score !== null && rule.ai_confidence_score !== undefined ? ` · ${Math.round(rule.ai_confidence_score * 100)}%` : ''}
            </Badge>
          )}
          {!rule.is_enabled && <Badge>Wyłączona</Badge>}
        </div>
        <Sentence rule={rule} nameOf={nameOf} />
        <div className="rule-foot">
          <History size={13} />
          {rule.last_triggered_at ? <span title={fmtDateTime(rule.last_triggered_at)}>ostatnio uruchomiona {fmtRelative(rule.last_triggered_at)}</span> : <span>jeszcze nie uruchomiona</span>}
          {lastRun?.status === 'FAILED' && (
            <Badge tone="danger" title="Ostatnia komenda tej reguły nie trafiła do urządzenia (np. brak połączenia z brokerem MQTT)">
              nie wysłano
            </Badge>
          )}
        </div>
      </div>
      <div className="rule-side">
        <Toggle checked={rule.is_enabled} disabled={Boolean(busy)} onChange={() => onToggle(rule)} label={rule.is_enabled ? 'Aktywna' : 'Wyłączona'} />
        <div className="row-nowrap" style={{ gap: 2 }}>
          <Button size="sm" icon={Play} loading={busy === 'run'} disabled={Boolean(busy)} onClick={() => onRun(rule)} title="Wykonaj akcję teraz, bez czekania na warunek">
            Uruchom
          </Button>
          <Button variant="ghost" size="sm" iconOnly icon={Pencil} title="Edytuj" aria-label="Edytuj" onClick={() => onEdit(rule)} />
          <Button variant="ghost" size="sm" iconOnly icon={Trash2} className="btn-danger-ghost" title="Usuń" aria-label="Usuń" onClick={() => onDelete(rule)} />
        </div>
      </div>
    </div>
  );
}

// ========================= Widok =========================

export default function Automations() {
  const toast = useToast();
  const rulesQ = useApi(() => api.automations(), [], { poll: true });
  const commandsQ = useApi(() => api.commands(100), [], { poll: true });
  const stateQ = useApi(() => api.state(), []);
  const devicesQ = useDevices();
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState(null); // null | { rule, form }
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(null); // { id, what }
  const [removing, setRemoving] = useState(false);

  const devices = useMemo(() => devicesQ.data ?? [], [devicesQ.data]);
  const states = useMemo(() => stateQ.data ?? {}, [stateQ.data]);
  const ctx = useMemo(() => {
    const byId = new Map(devices.map((d) => [String(d.id), d]));
    return {
      devices,
      states,
      typeOf: (id) => byId.get(String(id))?.type ?? null,
      nameOf: (id) => byId.get(String(id))?.name ?? null,
    };
  }, [devices, states]);

  const rules = rulesQ.data ?? [];
  const active = rules.filter((r) => r.is_enabled).length;
  const shown = rules.filter((r) => filter === 'all' || (filter === 'on' ? r.is_enabled : !r.is_enabled));
  const runs = useMemo(() => (commandsQ.data ?? []).filter((c) => automationIdOf(c) !== null), [commandsQ.data]);
  const lastRunOf = useMemo(() => {
    const m = new Map();
    for (const c of runs) if (!m.has(automationIdOf(c))) m.set(automationIdOf(c), c); // runs: od najnowszej
    return m;
  }, [runs]);
  const runs24 = runs.filter((c) => c.t > Date.now() - DAY);
  const failed24 = runs24.filter((c) => c.status === 'FAILED').length;
  const lastRule = rules.filter((r) => r.last_triggered_at).sort((a, b) => Date.parse(b.last_triggered_at) - Date.parse(a.last_triggered_at))[0];
  const loadingRules = rulesQ.loading && !rulesQ.data;

  const reloadAll = () => {
    rulesQ.reload(true);
    commandsQ.reload(true);
  };

  const toggle = async (rule) => {
    setBusy({ id: rule.automation_id, what: 'toggle' });
    try {
      const res = await api.updateAutomation(rule.automation_id, { ...ruleBody(rule), is_enabled: !rule.is_enabled });
      sourceToast(toast, res, rule.is_enabled ? `Wyłączono: ${rule.name}` : `Włączono: ${rule.name}`);
      rulesQ.reload(true);
    } catch (err) {
      toast({ tone: 'danger', title: 'Nie udało się zmienić reguły', description: err.message });
    } finally {
      setBusy(null);
    }
  };

  const run = async (rule) => {
    setBusy({ id: rule.automation_id, what: 'run' });
    try {
      const res = await api.runAutomation(rule.automation_id);
      if (res.source === 'backend') {
        toast({ tone: 'success', title: `Wykonano: ${rule.name}`, description: res.data?.message ?? 'Komenda wysłana do urządzenia' });
      } else {
        toast({
          tone: 'warning',
          title: `${rule.name} – symulacja`,
          description: res.reason === 'mode' ? 'Tryb demo: akcja zmieniła tylko dane przykładowe.' : `Backend niedostępny (${res.error?.message ?? 'brak odpowiedzi'}). Zmiana widoczna tylko w danych demo.`,
        });
      }
    } catch (err) {
      toast({ tone: 'danger', title: 'Nie udało się wykonać akcji', description: err.message });
    } finally {
      setBusy(null);
      reloadAll(); // także po błędzie 503 – komenda zapisana w historii jako FAILED
    }
  };

  const confirmDelete = async () => {
    setRemoving(true);
    try {
      const res = await api.deleteAutomation(deleting.automation_id);
      sourceToast(toast, res, `Usunięto: ${deleting.name}`);
      setDeleting(null);
      rulesQ.reload(true);
    } catch (err) {
      toast({ tone: 'danger', title: 'Nie udało się usunąć', description: err.message });
    } finally {
      setRemoving(false);
    }
  };

  const openNew = () => setEditing({ rule: null, form: newForm(ctx) });
  const openTemplate = (tpl) => setEditing({ rule: null, form: templateForm(tpl, ctx) });
  const openEdit = (rule) => setEditing({ rule, form: ruleToForm(rule, ctx) });

  return (
    <div className="stack-lg">
      <div className="tiles-4">
        <StatTile label="Aktywne reguły" icon={Workflow} tone="accent" loading={loadingRules} value={active} foot={`z ${rules.length} zapisanych`} />
        <StatTile
          label="Uruchomienia (24 h)"
          icon={Zap}
          tone={failed24 ? 'warning' : 'success'}
          loading={commandsQ.loading && !commandsQ.data}
          value={runs24.length}
          foot={failed24 ? `w tym niewysłane: ${failed24}` : 'komendy wysłane przez reguły'}
        />
        <StatTile label="Ostatnie uruchomienie" icon={History} tone="info" loading={loadingRules} value={lastRule ? fmtRelative(lastRule.last_triggered_at) : '—'} foot={lastRule?.name ?? 'żadna reguła jeszcze nie zadziałała'} />
        <StatTile label="Propozycje AI" icon={Sparkles} tone="violet" loading={loadingRules} value={rules.filter((r) => r.is_ai_generated).length} foot="reguły wyuczone z danych" />
      </div>

      <div className="grid-main-side">
        <Card
          title="Reguły „Jeżeli → To”"
          icon={Workflow}
          subtitle="Zależności między urządzeniami – wykonuje je backend, także przy zamkniętym panelu"
          actions={
            <>
              <SourceBadge source={rulesQ.source} reason={rulesQ.reason} />
              <Button variant="primary" icon={Plus} onClick={openNew} disabled={devicesQ.loading && !devicesQ.data}>
                Nowa reguła
              </Button>
            </>
          }
          flush
        >
          <div style={{ padding: '0 20px 14px' }}>
            <Segmented
              size="sm"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `Wszystkie (${rules.length})` },
                { value: 'on', label: `Aktywne (${active})` },
                { value: 'off', label: `Wyłączone (${rules.length - active})` },
              ]}
            />
          </div>
          <QueryState query={rulesQ} endpoint="GET /api/automations" owner="Osoba 2" empty={() => false}>
            {() =>
              shown.length ? (
                <div>
                  {shown.map((r) => (
                    <RuleRow
                      key={r.automation_id}
                      rule={r}
                      nameOf={ctx.nameOf}
                      lastRun={lastRunOf.get(r.automation_id)}
                      busy={busy?.id === r.automation_id ? busy.what : null}
                      onToggle={toggle}
                      onRun={run}
                      onEdit={openEdit}
                      onDelete={setDeleting}
                    />
                  ))}
                </div>
              ) : (
                <div style={{ borderTop: '1px solid var(--border)' }}>
                  <EmptyState
                    icon={Workflow}
                    title={rules.length ? 'Brak reguł w tym filtrze' : 'Brak automatyzacji'}
                    action={
                      !rules.length && (
                        <Button variant="primary" icon={Plus} onClick={openNew}>
                          Dodaj pierwszą regułę
                        </Button>
                      )
                    }
                  >
                    <p>{rules.length ? 'Zmień filtr, aby zobaczyć pozostałe reguły.' : 'Zacznij od gotowego przykładu, np. pilot przełączający lampkę.'}</p>
                  </EmptyState>
                </div>
              )
            }
          </QueryState>
        </Card>

        <div className="stack">
          <Card title="Gotowe przykłady" icon={Sparkles} subtitle="Otwierają formularz z wypełnionymi polami">
            <div className="effect-grid" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
              {TEMPLATES.map((t) => (
                <button key={t.id} type="button" className="effect-btn" onClick={() => openTemplate(t)} disabled={devicesQ.loading && !devicesQ.data}>
                  <strong>
                    <t.icon size={14} className="subtle" />
                    {t.title}
                  </strong>
                  <small>{t.hint}</small>
                </button>
              ))}
            </div>
          </Card>

          <Card title="Ostatnie uruchomienia" icon={History} subtitle="Komendy wysłane przez reguły (command_queue, typ automation:<id>)">
            <QueryState query={commandsQ} endpoint="GET /api/commands" owner="Osoba 2 / 4" skeletonHeight={160} empty={() => !runs.length} emptyText="Żadna reguła jeszcze się nie uruchomiła.">
              {() => (
                <div className="list">
                  {runs.slice(0, 8).map((c) => {
                    const id = automationIdOf(c);
                    const r = rules.find((x) => x.automation_id === id);
                    const st = COMMAND_STATUS[c.status] ?? { tone: 'neutral', label: String(c.status ?? '–').toLowerCase() };
                    return (
                      <div key={c.command_id ?? `${c.t}-${id}`} className="list-item">
                        <div className={`icon-box tone-${st.tone}`}>
                          <Zap size={15} />
                        </div>
                        <div className="list-main">
                          <div className="list-title">{r?.name ?? `Reguła #${id} (usunięta)`}</div>
                          <div className="list-sub">
                            {ctx.nameOf(c.device_id) ?? `urządzenie #${c.device_id}`}: {describePayload(c.payload).join(', ') || 'komenda'}
                          </div>
                        </div>
                        <div className="list-meta">
                          <div title={fmtDateTime(c.t)}>{fmtRelative(c.t)}</div>
                          <Badge tone={st.tone}>{st.label}</Badge>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </QueryState>
          </Card>
        </div>
      </div>

      <Callout tone="info" icon={Info} title="Jak to działa" className="no-print">
        <span>
          Reguły są zapisane w bazie (tabela <code className="inline-code">automations</code>) i wykonuje je backend – działają także wtedy, gdy panel jest zamknięty. Warunek z
          czujnika uruchamia akcję raz, w chwili przekroczenia progu, a harmonogram – raz o podanej godzinie. Każde wykonanie trafia do historii komend jako{' '}
          <code className="inline-code">automation:&lt;id&gt;</code>, a zmiana wyjścia do <code className="inline-code">binary_io_logs</code> (wyzwolone przez AUTOMATION). Przycisk
          „Uruchom” wykonuje akcję od razu – do testu bez czekania na warunek.
        </span>
      </Callout>

      <RuleModal open={editing !== null} rule={editing?.rule ?? null} initial={editing?.form ?? null} ctx={ctx} onClose={() => setEditing(null)} onSaved={reloadAll} />
      <ConfirmModal open={Boolean(deleting)} title="Usunąć regułę?" danger confirmLabel="Usuń" loading={removing} onClose={() => setDeleting(null)} onConfirm={confirmDelete}>
        <p>
          Reguła <strong>{deleting?.name}</strong> przestanie działać. Historia jej wykonań zostaje w dzienniku komend. Jeśli to tymczasowe – lepiej ją wyłączyć przełącznikiem.
        </p>
      </ConfirmModal>
    </div>
  );
}
