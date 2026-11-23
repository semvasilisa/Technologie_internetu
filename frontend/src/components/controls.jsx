// Panele sterowania urządzeniami wykonawczymi (używane w „Sterowaniu” i na Pulpicie).
import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Power, Siren, Sparkles, TimerReset, Zap } from 'lucide-react';
import { Badge, Button, Segmented, Select, Slider, Toggle } from './ui.jsx';
import {
  brightnessToPct,
  COLOR_CYCLES,
  COLOR_PRESETS,
  isOn,
  KELVIN_MAX,
  KELVIN_MIN,
  kelvinToHex,
  light,
  LIGHT_EFFECTS,
  LIGHT_SCENES,
  lightPreviewColor,
  miredToKelvin,
  PAYLOAD_PRESETS,
  relay,
  strip,
} from '../lib/zigbee.js';
import { fmtNum, fmtRelative } from '../lib/format.js';

const clampK = (k) => Math.min(KELVIN_MAX, Math.max(KELVIN_MIN, k));

// Wartości do optymistycznego podglądu stanu (bez pól jednorazowych).
function localValues(payload) {
  const { transition, effect, ...rest } = payload;
  if ('color' in payload) Object.assign(rest, { color_temp: undefined, color_mode: 'xy' });
  if ('color_temp' in payload) Object.assign(rest, { color: undefined, color_mode: 'color_temp' });
  return rest;
}

function LastPayload({ device, payload }) {
  if (!payload) return null;
  return (
    <div className="code-block" style={{ fontSize: 12 }}>
      <span className="subtle">zigbee2mqtt/{device.ieee}/set ←</span> {JSON.stringify(payload)}
    </div>
  );
}

export function LightControl({ device, state, send, applyLocal, compact = false }) {
  const on = isOn(state?.state);
  const [brightness, setBrightness] = useState(brightnessToPct(state?.brightness ?? 203));
  const [kelvin, setKelvin] = useState(state?.color_temp ? clampK(miredToKelvin(state.color_temp)) : 4000);
  const [hex, setHex] = useState(state?.color?.hex ?? '#3b82f6');
  const [tab, setTab] = useState('color');
  const [transition, setTransition] = useState(1);
  const [cycle, setCycle] = useState(null);
  const [cycleSpeed, setCycleSpeed] = useState(4);
  const [last, setLast] = useState(null);
  const cycleIdx = useRef(0);

  useEffect(() => {
    if (state?.brightness !== undefined) setBrightness(brightnessToPct(state.brightness));
  }, [state?.brightness]);
  useEffect(() => {
    if (state?.color_temp) setKelvin(clampK(miredToKelvin(state.color_temp)));
  }, [state?.color_temp]);

  const exec = (payload, type, label, silent = false) => {
    applyLocal?.(device.id, localValues(payload));
    setLast(payload);
    return send(device, payload, type, { label, silent });
  };

  // Sekwencja kolorów sterowana z panelu – co `cycleSpeed` s kolejny kolor z płynnym przejściem.
  useEffect(() => {
    if (!cycle) return undefined;
    const colors = COLOR_CYCLES.find((c) => c.id === cycle)?.colors ?? [];
    const step = () => {
      const color = colors[cycleIdx.current % colors.length];
      cycleIdx.current += 1;
      exec(light.color(color, Math.max(1, cycleSpeed - 1)), 'light_color_cycle', 'Sekwencja kolorów', true);
    };
    step();
    const timer = setInterval(step, cycleSpeed * 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cycle, cycleSpeed]);

  const preview = lightPreviewColor(state);
  const previewStyle = { '--light-color': preview, '--light-level': Math.max(0.25, brightness / 100) };

  const powerToggle = (
    <Toggle checked={on} onChange={(v) => exec(light.state(v), 'light_state', v ? 'Żarówka włączona' : 'Żarówka wyłączona')} label={on ? 'Włączona' : 'Wyłączona'} />
  );

  const brightnessSlider = (
    <Slider
      label="Jasność"
      value={brightness}
      min={1}
      max={100}
      onChange={setBrightness}
      onCommit={(v) => exec(light.brightness(v, transition), 'light_brightness', `Jasność ${v}%`)}
      format={(v) => `${v}%`}
    />
  );

  const swatches = (list) => (
    <div className="swatches">
      {list.map((c) => (
        <button
          key={c}
          type="button"
          className={`swatch${state?.color?.hex?.toLowerCase() === c ? ' active' : ''}`}
          style={{ background: c }}
          title={c}
          aria-label={`Kolor ${c}`}
          onClick={() => {
            setHex(c);
            exec(light.color(c, transition), 'light_color', `Kolor ${c}`);
          }}
        />
      ))}
    </div>
  );

  if (compact) {
    return (
      <div className="stack" style={{ gap: 12 }}>
        <div className="row-nowrap" style={{ gap: 14 }}>
          <span className={`light-preview${on ? '' : ' off'}`} style={{ ...previewStyle, width: 44, height: 44 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="list-title">{device.name}</div>
            <div className="list-sub">{on ? `${brightness}% · ${state?.color_mode === 'color_temp' ? `${kelvin} K` : preview}` : 'Wyłączona'}</div>
          </div>
          {powerToggle}
        </div>
        {brightnessSlider}
        {swatches(COLOR_PRESETS.slice(0, 8))}
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="light-hero">
        <span className={`light-preview${on ? '' : ' off'}`} style={previewStyle} />
        <div className="stack" style={{ gap: 6, flex: 1, minWidth: 200 }}>
          <div className="row">
            {powerToggle}
            <Badge tone={on ? 'success' : 'neutral'} dot>
              {on ? 'ON' : 'OFF'}
            </Badge>
            {state?.color_mode && <Badge>{state.color_mode === 'color_temp' ? `Biała ${kelvin} K` : 'Kolor RGB'}</Badge>}
          </div>
          <div className="subtle" style={{ fontSize: 12.5 }}>
            Ostatni raport: {fmtRelative(state?.last_seen)}
            {state?.linkquality !== undefined && ` · LQI ${state.linkquality}`}
          </div>
        </div>
        <div className="field" style={{ width: 170 }}>
          <span className="field-label">Czas przejścia</span>
          <Select
            value={transition}
            onChange={(v) => setTransition(Number(v))}
            options={[0, 1, 2, 5].map((s) => ({ value: s, label: s ? `${s} s` : 'Natychmiast' }))}
          />
        </div>
      </div>

      <div className="field">
        <span className="field-label">Jasność</span>
        {brightnessSlider}
      </div>

      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'color', label: 'Kolor' },
          { value: 'white', label: 'Barwa biała' },
          { value: 'scenes', label: 'Sceny' },
          { value: 'effects', label: 'Efekty' },
        ]}
      />

      {tab === 'color' && (
        <div className="stack" style={{ gap: 12 }}>
          {swatches(COLOR_PRESETS)}
          <div className="row">
            <input type="color" className="input" value={hex} onChange={(e) => setHex(e.target.value)} aria-label="Wybierz kolor" />
            <input className="input mono" style={{ width: 120 }} value={hex} onChange={(e) => setHex(e.target.value)} aria-label="Kolor HEX" />
            <Button variant="primary" onClick={() => /^#[0-9a-f]{6}$/i.test(hex) && exec(light.color(hex, transition), 'light_color', `Kolor ${hex}`)}>
              Ustaw kolor
            </Button>
          </div>
        </div>
      )}

      {tab === 'white' && (
        <div className="stack" style={{ gap: 8 }}>
          <Slider
            className="kelvin"
            label="Temperatura barwowa"
            value={kelvin}
            min={KELVIN_MIN}
            max={KELVIN_MAX}
            step={100}
            onChange={setKelvin}
            onCommit={(k) => exec(light.colorTemp(k, transition), 'light_color_temp', `Barwa ${k} K`)}
            format={(k) => `${k} K`}
          />
          <div className="row subtle" style={{ fontSize: 12, justifyContent: 'space-between', paddingRight: 76 }}>
            <span>Ciepła 2700 K</span>
            <span>Neutralna 4000 K</span>
            <span>Zimna 6500 K</span>
          </div>
          <div className="row">
            {[2700, 3000, 4000, 5000, 6500].map((k) => (
              <Button key={k} size="sm" onClick={() => exec(light.colorTemp(k, transition), 'light_color_temp', `Barwa ${k} K`)}>
                <span className="scene-dot" style={{ background: kelvinToHex(k) }} />
                {k} K
              </Button>
            ))}
          </div>
        </div>
      )}

      {tab === 'scenes' && (
        <div className="effect-grid">
          {LIGHT_SCENES.map((s) => (
            <button key={s.id} type="button" className="effect-btn" onClick={() => exec(s.payload, 'light_scene', `Scena: ${s.label}`)}>
              <strong>
                <span className="scene-dot" style={{ background: s.swatch }} />
                {s.label}
              </strong>
              <small>{s.description}</small>
            </button>
          ))}
        </div>
      )}

      {tab === 'effects' && (
        <div className="stack" style={{ gap: 14 }}>
          <div>
            <div className="section-title">Efekty wbudowane (Zigbee2MQTT)</div>
            <div className="effect-grid">
              {LIGHT_EFFECTS.map((e) => (
                <button key={e.id} type="button" className="effect-btn" onClick={() => exec(light.effect(e.id), 'light_effect', `Efekt: ${e.label}`)}>
                  <strong>
                    <Sparkles size={13} />
                    {e.label}
                  </strong>
                  <small>{e.description}</small>
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="section-title">Sekwencje zmiany kolorów (sterowane z panelu)</div>
            <div className="row" style={{ marginBottom: 10 }}>
              <span className="subtle" style={{ fontSize: 12.5 }}>Zmiana co</span>
              <Segmented size="sm" value={cycleSpeed} onChange={setCycleSpeed} options={[2, 4, 8].map((s) => ({ value: s, label: `${s} s` }))} />
            </div>
            <div className="effect-grid">
              {COLOR_CYCLES.map((c) => (
                <button key={c.id} type="button" className={`effect-btn${cycle === c.id ? ' active' : ''}`} onClick={() => setCycle((cur) => (cur === c.id ? null : c.id))}>
                  <strong>
                    {cycle === c.id ? <Pause size={13} /> : <Play size={13} />}
                    {c.label}
                  </strong>
                  <span className="row-nowrap" style={{ gap: 4 }}>
                    {c.colors.map((col) => (
                      <span key={col} className="scene-dot" style={{ background: col }} />
                    ))}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <LastPayload device={device} payload={last} />
    </div>
  );
}

export function StripControl({ device, state, send, applyLocal, names = {}, compact = false }) {
  const [last, setLast] = useState(null);
  const exec = (payload, label) => {
    applyLocal?.(device.id, payload);
    setLast(payload);
    return send(device, payload, 'socket_state', { label });
  };
  const sockets = [1, 2, 3].map((n) => ({ n, on: isOn(state?.[`state_l${n}`]), name: names[n] || `Gniazdo ${n}` }));
  const onCount = sockets.filter((s) => s.on).length;

  if (compact) {
    return (
      <div className="stack" style={{ gap: 10 }}>
        <div className="row-nowrap">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="list-title">{device.name}</div>
            <div className="list-sub">
              {onCount} z 3 włączone · {state?.power !== undefined ? `${fmtNum(state.power, 1)} W` : 'moc: brak danych'}
            </div>
          </div>
        </div>
        <div className="row" style={{ gap: 14 }}>
          {sockets.map((s) => (
            <Toggle key={s.n} tone="success" checked={s.on} label={s.name} onChange={(v) => exec(strip.socket(s.n, v), `${s.name}: ${v ? 'wł.' : 'wył.'}`)} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="sockets">
        {sockets.map((s) => (
          <div key={s.n} className={`socket${s.on ? ' on' : ''}`}>
            <div className="row-nowrap">
              <Power size={16} className={s.on ? '' : 'subtle'} style={s.on ? { color: 'var(--success-text)' } : undefined} />
              <span className="socket-name">{s.name}</span>
              <span className="spacer" />
              <Badge tone={s.on ? 'success' : 'neutral'}>{s.on ? 'ON' : 'OFF'}</Badge>
            </div>
            <Toggle tone="success" checked={s.on} onChange={(v) => exec(strip.socket(s.n, v), `${s.name}: ${v ? 'wł.' : 'wył.'}`)} label={s.on ? 'Zasilanie włączone' : 'Zasilanie wyłączone'} />
          </div>
        ))}
      </div>
      <div className="row">
        <Button icon={Power} onClick={() => exec(strip.all(true), 'Wszystkie gniazda włączone')}>
          Włącz wszystkie
        </Button>
        <Button icon={Power} onClick={() => exec(strip.all(false), 'Wszystkie gniazda wyłączone')}>
          Wyłącz wszystkie
        </Button>
      </div>
      <div className="metrics">
        <Metric label="Moc chwilowa" value={fmtNum(state?.power, 1)} unit="W" icon={Zap} />
        <Metric label="Napięcie" value={fmtNum(state?.voltage, 1)} unit="V" />
        <Metric label="Prąd" value={fmtNum(state?.current, 2)} unit="A" />
        <Metric label="Energia (licznik)" value={fmtNum(state?.energy, 2)} unit="kWh" />
      </div>
      <LastPayload device={device} payload={last} />
    </div>
  );
}

export function Metric({ label, value, unit, icon: Icon }) {
  return (
    <div className="metric">
      <div className="metric-label">
        {Icon && <Icon size={12} />}
        {label}
      </div>
      <div className="metric-value">
        {value}
        {unit && <small>{unit}</small>}
      </div>
    </div>
  );
}

export function SwitchControl({ device, state, send, applyLocal, compact = false }) {
  const on = isOn(state?.state);
  const [pulsing, setPulsing] = useState(false);
  const exec = (v, label) => {
    applyLocal?.(device.id, relay.state(v));
    return send(device, relay.state(v), 'switch_state', { label });
  };
  const pulse = async () => {
    setPulsing(true);
    await exec(true, 'Impuls: wyjście włączone na 3 s');
    setTimeout(async () => {
      await exec(false, 'Impuls zakończony');
      setPulsing(false);
    }, 3000);
  };
  return (
    <div className={compact ? 'row-nowrap' : 'stack'} style={compact ? undefined : { gap: 14 }}>
      {compact && (
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="list-title">{device.name}</div>
          <div className="list-sub">{on ? 'Wyjście aktywne' : 'Wyjście nieaktywne'}</div>
        </div>
      )}
      <div className="row">
        <Toggle checked={on} onChange={(v) => exec(v, v ? 'Wyjście włączone' : 'Wyjście wyłączone')} label={compact ? undefined : on ? 'Wyjście włączone (ON)' : 'Wyjście wyłączone (OFF)'} />
        {!compact && (
          <Button icon={TimerReset} loading={pulsing} onClick={pulse}>
            Impuls 3 s
          </Button>
        )}
      </div>
      {!compact && (
        <p className="subtle" style={{ fontSize: 12.5 }}>
          Impuls włącza wyjście i po 3 s wysyła komendę wyłączenia – np. do zwolnienia rygla drzwi. Ostatni raport: {fmtRelative(state?.last_seen)}.
        </p>
      )}
    </div>
  );
}

export function SirenControl({ device, state, send }) {
  const presets = PAYLOAD_PRESETS.vibration;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="metrics">
        <Metric label="Wibracje" value={state?.vibration ? 'Wykryto' : 'Brak'} />
        <Metric label="Syrena" value={isOn(state?.alarm) ? 'Włączona' : 'Wyłączona'} />
        <Metric label="Bateria" value={fmtNum(state?.battery, 0)} unit="%" />
      </div>
      <div className="row">
        <Button icon={Siren} variant="danger" onClick={() => send(device, presets[0].payload, 'siren', { label: 'Syrena włączona' })}>
          Test syreny
        </Button>
        <Button onClick={() => send(device, presets[1].payload, 'siren', { label: 'Syrena wyłączona' })}>Wyłącz syrenę</Button>
      </div>
      <p className="subtle" style={{ fontSize: 12.5 }}>
        Payload <code className="inline-code">{JSON.stringify(presets[0].payload)}</code> – nazwę pola należy potwierdzić z listą „exposes” z Zigbee2MQTT (Osoba 1). W razie potrzeby użyj sekcji „Własna komenda”.
      </p>
    </div>
  );
}
