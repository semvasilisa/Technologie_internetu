import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useSettings } from './useSettings.js';
import { api } from '../api/endpoints.js';
import { normalizeDevice } from '../lib/devices.js';

// Globalne „odśwież wszystko” (przycisk w górnym pasku).
let tick = 0;
const subs = new Set();
export function refreshAll() {
  tick += 1;
  subs.forEach((fn) => fn());
}
const subscribeTick = (fn) => {
  subs.add(fn);
  return () => subs.delete(fn);
};
const getTick = () => tick;

/**
 * Ładuje dane funkcją z api.* i śledzi źródło (backend / demo).
 * @param {() => Promise<{data, source, reason}>} loader
 * @param {Array} deps zależności loadera
 * @param {{ poll?: boolean, enabled?: boolean }} options
 */
export function useApi(loader, deps = [], { poll = false, enabled = true } = {}) {
  const { dataMode, apiUrl, apiKey, refreshSec } = useSettings();
  const refreshTick = useSyncExternalStore(subscribeTick, getTick, getTick);
  const [state, setState] = useState({ data: undefined, loading: enabled, error: null, source: null, reason: null });
  const seq = useRef(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const run = useCallback(
    async (silent = false) => {
      if (!enabled) return;
      const id = ++seq.current;
      if (!silent) setState((s) => ({ ...s, loading: true }));
      try {
        const res = await loaderRef.current();
        if (id === seq.current) setState({ data: res.data, source: res.source, reason: res.reason ?? null, error: null, loading: false });
      } catch (error) {
        if (id === seq.current) setState({ data: undefined, source: null, reason: null, error, loading: false });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [...deps, dataMode, apiUrl, apiKey, enabled],
  );

  useEffect(() => {
    run();
  }, [run, refreshTick]);

  useEffect(() => {
    if (!poll || !enabled) return undefined;
    const timer = setInterval(() => run(true), Math.max(5, refreshSec) * 1000);
    return () => clearInterval(timer);
  }, [run, poll, enabled, refreshSec]);

  // Zapytanie włączone, ale jeszcze nic nie wróciło (np. przejście enabled false → true przed pierwszym
  // efektem) liczy się jako ładowanie – inaczej komponent na jedną klatkę dostaje data = undefined.
  const pending = enabled && state.data === undefined && !state.error;
  return { ...state, loading: state.loading || pending, reload: run };
}

// Lista urządzeń znormalizowana + ręczne przypisania typów z Ustawień.
export function useDevices({ poll = false } = {}) {
  const q = useApi(() => api.devices(), [], { poll });
  const { deviceTypes } = useSettings();
  const devices = useMemo(() => (q.data ? q.data.map((row) => normalizeDevice(row, deviceTypes)) : undefined), [q.data, deviceTypes]);
  return { ...q, data: devices };
}

// Stan urządzeń z /api/state + optymistyczne nadpisania po wysłaniu komendy.
export function useDeviceState({ poll = true } = {}) {
  const q = useApi(() => api.state(), [], { poll });
  const [overrides, setOverrides] = useState({});

  const merged = useMemo(() => {
    const base = q.data ?? {};
    const out = { ...base };
    for (const [id, ov] of Object.entries(overrides)) {
      const reported = base[id]?.last_seen ? Date.parse(base[id].last_seen) : 0;
      out[id] = ov.at > reported ? { ...(base[id] ?? {}), ...ov.values } : base[id];
    }
    return out;
  }, [q.data, overrides]);

  const applyLocal = useCallback((deviceId, values) => {
    setOverrides((o) => ({ ...o, [deviceId]: { at: Date.now(), values: { ...(o[deviceId]?.values ?? {}), ...values } } }));
  }, []);

  return { ...q, data: merged, applyLocal };
}
