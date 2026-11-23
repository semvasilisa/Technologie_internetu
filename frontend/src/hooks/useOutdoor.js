import { useEffect, useState } from 'react';
import { useSettings } from './useSettings.js';
import { api } from '../api/endpoints.js';
import { fetchOutdoorDaily } from '../lib/weather.js';

// Temperatura zewnętrzna do analiz: gdy dane energii są demo – z generatora, w pozostałych z Open-Meteo.
// dataSource: źródło danych, z którymi temperatura będzie zestawiana (null = jeszcze nieznane).
export function useOutdoor(dataSource) {
  const { weather } = useSettings();
  const [state, setState] = useState({ daily: null, current: null, source: null, error: null, loading: true });
  const useDemo = dataSource === 'demo';

  useEffect(() => {
    let alive = true;
    if (!dataSource) return undefined;
    if (useDemo) {
      const daily = api.demoOutdoor();
      const values = [...daily.values()];
      setState({ daily, current: values[values.length - 1] ?? null, source: 'demo', error: null, loading: false });
      return undefined;
    }
    setState((s) => ({ ...s, loading: true }));
    fetchOutdoorDaily(weather, 31)
      .then((res) => alive && setState({ daily: res.daily, current: res.current, source: 'open-meteo', error: null, loading: false }))
      .catch((error) => alive && setState({ daily: null, current: null, source: null, error, loading: false }));
    return () => {
      alive = false;
    };
  }, [dataSource, useDemo, weather?.lat, weather?.lon]);

  return { ...state, place: weather?.name };
}
