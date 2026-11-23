import { useSyncExternalStore } from 'react';
import { getSettings, subscribeSettings } from '../lib/settings.js';

export function useSettings() {
  return useSyncExternalStore(subscribeSettings, getSettings, getSettings);
}
