import { useApi } from './useApi.js';
import { api } from '../api/endpoints.js';

// Agregaty historyczne jednego źródła (env | power | heat) dla wskazanych urządzeń.
// range = { from, to } w ms (stabilny obiekt, np. z useResolvedRange).
export function useSeries(source, range, deviceIds, { bucket = 'auto', enabled = true } = {}) {
  const key = deviceIds.join(',');
  return useApi(() => api.analyticsSeries(source, range, { deviceIds, bucket }), [source, range.from, range.to, key, bucket], {
    enabled: enabled && deviceIds.length > 0,
  });
}

// Średnia wg dnia tygodnia i godziny (mapy cieplne).
export function useProfile(source, range, deviceIds, { enabled = true } = {}) {
  const key = deviceIds.join(',');
  return useApi(() => api.analyticsProfile(source, range, { deviceIds }), [source, range.from, range.to, key], {
    enabled: enabled && deviceIds.length > 0,
  });
}
