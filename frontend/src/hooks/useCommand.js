import { useCallback, useState } from 'react';
import { api } from '../api/endpoints.js';
import { useToast } from '../components/Toast.jsx';

// Wysyła komendę przez POST /api/command i pokazuje wynik w powiadomieniu.
export function useCommand() {
  const toast = useToast();
  const [pending, setPending] = useState(null);

  const send = useCallback(
    async (device, payload, commandType = 'set', { label, silent = false } = {}) => {
      setPending(`${device.id}:${commandType}`);
      try {
        const res = await api.command(device, payload, commandType);
        if (!silent) {
          if (res.source === 'backend') {
            toast({ tone: 'success', title: label ?? 'Komenda wysłana', description: `${device.name} · zigbee2mqtt/${device.ieee}/set` });
          } else {
            toast({
              tone: 'warning',
              title: `${label ?? 'Komenda'} – symulacja`,
              description:
                res.reason === 'mode'
                  ? 'Tryb demo: komenda nie trafiła do urządzenia.'
                  : `Backend niedostępny (${res.error?.message ?? 'brak odpowiedzi'}). Zmiana widoczna tylko w danych demo.`,
            });
          }
        }
        return res;
      } catch (err) {
        toast({ tone: 'danger', title: 'Nie udało się wysłać komendy', description: err.message });
        return null;
      } finally {
        setPending(null);
      }
    },
    [toast],
  );

  return { send, pending };
}
