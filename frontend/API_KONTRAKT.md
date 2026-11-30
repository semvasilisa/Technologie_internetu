# Kontrakt API: frontend ↔ backend

Dokument dla **Osoby 2 (backend)**, **Osoby 4 (baza danych)**, **Osoby 5 (ciepłomierz)**, **Osoby 6 (moduł RFID/PIN)** i **Osoby 7 (raporty, testy)**.
Opisuje, czego panel WWW oczekuje od backendu i jakie wiadomości MQTT backend rozumie.

**Stan:** wszystkie endpointy z tego dokumentu są zaimplementowane w backendzie (`server.js`, `routes/`, `mqtt.js`, `lib/`) i przetestowane na MariaDB. Schemat bazy (model Osoby 4 z poprawkami) jest w [baza/schema.sql](../baza/schema.sql), instrukcja w [baza/README.md](../baza/README.md).
Pokrycie sprawdzisz w panelu: **Ustawienia → Pokrycie API → Sprawdź endpointy**.

## Konwencje

- Format: JSON (`Content-Type: application/json`).
- Daty: ISO 8601, np. `2026-10-25T08:15:00.000Z`. Pola dzienne mają postać `"day": "2026-10-25"` (data lokalna).
- Filtry czasu: `?from=<ISO>&to=<ISO>`. Bez nich backend zwraca domyślny zakres (zwykle 7 dni). Kolejność wierszy nie ma znaczenia – panel sortuje sam.
- Błędy: kod HTTP i `{ "error": "opis" }`.
  - `400` – błędne dane (opis, co poprawić),
  - `401` – brak klucza API (gdy włączony),
  - `404` z `error` – brak rekordu (np. urządzenia); `404` bez JSON-a – trasa nie istnieje,
  - `409` – konflikt (np. karta przypisana innej osobie),
  - `500` – błąd bazy; komunikat podaje brakującą tabelę lub kolumnę,
  - `503` – komenda zapisana, ale nie wysłana (brak połączenia z brokerem MQTT).
- Panel w trybie „Automatycznym” zamienia na dane demo tylko odpowiedzi 404 (brak trasy), 5xx i brak połączenia. Błędy 4xx pokazuje użytkownikowi.

## Klucz API (opcjonalny)

Gdy w `.env` backendu ustawiono `API_KEY`, nagłówek `X-API-Key: <klucz>` jest wymagany dla:
- wszystkich zmian (`POST`, `PUT`, `DELETE`),
- odczytu danych osobowych (`GET /api/users`, `GET /api/access-logs`).

Pozostałe odczyty działają bez klucza. Panel wysyła klucz wpisany w **Ustawienia → Połączenie z backendem**. Bez `API_KEY` w `.env` API jest otwarte (wygodne w trakcie prac).

---

## 1. Urządzenia, pomiary, sterowanie

### `GET /api/health`

```json
{ "api": "ok", "mqtt": "connected", "db": "ok", "uptime_s": 264430 }
```

`mqtt`: `connected` | `disconnected`; `db`: `ok` | `error` (`SELECT 1`).

### `GET /api/devices`

`SELECT * FROM devices` – kolumny opisuje plik ze wskazówkami do schematu. Panel czyta je elastycznie: `device_id`, `ieee_address`, `friendly_name`, `device_type`, `model`, `vendor`, `location`.

### `GET /api/state` – ostatni stan urządzeń

Backend zapamiętuje w pamięci ostatnią wiadomość MQTT każdego urządzenia (łączy kolejne raporty).

```json
[
  { "device_id": 3, "ieee_address": "0xa4c1…0003", "last_seen": "2026-10-25T18:52:00Z", "payload": { "state": "ON", "brightness": 203, "color_temp": 286, "color_mode": "color_temp", "linkquality": 188 } },
  { "device_id": 4, "ieee_address": "0xa4c1…0004", "last_seen": "…", "payload": { "state_l1": "ON", "state_l2": "OFF", "state_l3": "ON", "power": 86.4, "voltage": 231.6, "current": 0.37, "energy": 48.27 } }
]
```

Po restarcie backendu stan jest pusty do pierwszego raportu urządzenia.

### `GET /api/readings/:deviceId?from&to&limit`

Pola: `device_id`, `temperature_c`, `humidity_rh`, `pressure_hpa`, `recorded_at`. Domyślnie ostatnie 7 dni, `limit` do 20 000 (domyślnie 5000).

### `POST /api/command`

```json
{ "device_id": 3, "command_type": "light_color", "payload": { "state": "ON", "color": { "hex": "#22c55e" }, "transition": 1 } }
```

- `device_id` i `command_type` są wymagane, `payload` musi być obiektem.
- Adres IEEE backend bierze z tabeli `devices` – pole `ieee_address` z ciała żądania jest ignorowane.
- Komenda trafia do `command_queue` ze statusem `PENDING`, potem jest publikowana na `zigbee2mqtt/<ieee_address>/set` i dostaje status `SENT` albo `FAILED`.
- Odpowiedź: `{ "success": true, "command_id": 12, "topic": "zigbee2mqtt/0x…/set" }`; `404` – brak urządzenia; `503` – broker niedostępny.

| `command_type` | Przykładowy `payload` |
|---|---|
| `light_state` | `{"state":"ON"}` |
| `light_brightness` | `{"state":"ON","brightness":203,"transition":1}` (0–254) |
| `light_color` | `{"state":"ON","color":{"hex":"#3b82f6"}}` |
| `light_color_temp` | `{"state":"ON","color_temp":286}` (mired = 1 000 000 / K; 2700–6500 K → 370–154) |
| `light_effect` | `{"effect":"breathe"}` (`blink`, `breathe`, `okay`, `channel_change`, `finish_effect`, `stop_effect`) |
| `light_scene`, `light_color_cycle` | kombinacje powyższych |
| `socket_state` | `{"state_l1":"ON"}`, `{"state_l1":"OFF","state_l2":"OFF","state_l3":"OFF"}` |
| `switch_state` | `{"state":"ON"}` (moduł wyjść ESP32-C6) |
| `siren` | `{"alarm":"ON"}` – **nazwę pola trzeba potwierdzić z „exposes” NOUS E14 (Osoba 1)** |
| `access_signal_test` | kolor na żarówce – test sygnalizacji dostępu |
| `custom` | dowolny JSON z sekcji „Własna komenda” |

### `GET /api/commands?limit=50`

Wiersze `command_queue`: `command_id`, `device_id`, `command_type`, `payload` (tekst JSON), `status`, `created_at`.

### `GET /api/events?from&to&type&device_id`

```json
[
  { "event_id": 1, "device_id": 5, "device_name": "Pilot scen 4×3", "type": "button", "action": "2_double", "value": null, "recorded_at": "…" },
  { "event_id": 2, "device_id": 7, "device_name": "Czujnik obecności", "type": "occupancy", "action": "occupied", "value": true, "recorded_at": "…" }
]
```

`type`: `button` | `occupancy` (`action`: `occupied`/`vacant`) | `vibration` | `alarm` (`action`: `siren_on`).

---

## 2. Kontrola dostępu

### Użytkownicy: `GET /api/users`, `POST /api/users`, `PUT /api/users/:id`, `DELETE /api/users/:id`

```json
{
  "user_id": 2, "name": "Piotr Nowak", "email": "p.nowak@biuro.local",
  "role": "employee", "card_uid": "04:7C:91:E2", "has_pin": true,
  "zones": ["main", "r101", "office"],
  "schedule": { "days": [1, 2, 3, 4, 5], "from": "07:00", "to": "18:00" },
  "valid_until": null, "active": true
}
```

- `role`: `admin` | `employee` | `service` | `guest`; `zones`: `main`, `r101`, `office`, `server`, `tech`; `schedule.days`: 0 = niedziela … 6 = sobota.
- W `POST`/`PUT` panel wysyła `"pin": "1234"` tylko przy ustawianiu lub zmianie PIN-u. Backend zapisuje wyłącznie skrót (scrypt z solą) i zwraca `has_pin`.
- Walidacja: imię min. 3 znaki, UID w HEX, PIN 4–8 cyfr, co najmniej jeden identyfikator, strefy z listy, poprawny harmonogram. Błędy → `400`.
- Ta sama karta albo ten sam PIN u innej osoby → `409`.
- `DELETE` → `204`; historia wejść zostaje w dzienniku.

**Reguła decyzji** (identyczna w `lib/access.js` backendu i `frontend/src/lib/access.js`):

1. nieznany UID → `unknown_card`; nieznany lub błędny PIN → `denied` („Błędny kod PIN”)
2. konto nieaktywne lub po `valid_until` → `blocked`
3. strefa spoza `zones` → `denied`
4. dzień lub godzina spoza `schedule` → `outside_hours`
5. w pozostałych przypadkach → `granted`

### `GET /api/access-logs?from&to&user_id&result&limit`

```json
[{ "log_id": 1, "recorded_at": "…", "user_id": 2, "user_name": "Piotr Nowak", "method": "rfid", "credential": "04:7C:91:E2", "point": "Czytnik – drzwi główne", "zone": "main", "result": "granted", "message": "Dostęp przyznany" }]
```

Z tego endpointu powstaje **raport dostępu użytkownika** (Raporty → Dostęp użytkownika, CSV i PDF).

**Odczyt karty przy dodawaniu użytkownika** (formularz użytkownika → „Odczytaj”) korzysta z tego samego endpointu, bez osobnej trasy: panel zapamiętuje najwyższe `log_id` (`?limit=20`), potem co 1,5 s (do 30 s) pyta `?limit=10` i bierze pierwszy nowy wpis z `method` = `rfid` lub `rfid_pin`. UID karty to pole `credential` (nieznana karta ma `result: "unknown_card"`). Karta przypisana innej osobie nie jest wpisywana – panel pokazuje ostrzeżenie.

### `GET` / `PUT /api/access/signals`

```json
{
  "granted":       { "color": "#22c55e", "message": "Dostęp przyznany. Witaj, {imie}!", "duration_s": 3, "buzzer": "short" },
  "denied":        { "color": "#ef4444", "message": "Odmowa dostępu", "duration_s": 4, "buzzer": "long" },
  "unknown_card":  { "color": "#f59e0b", "message": "Nieznana karta – zgłoś się do recepcji", "duration_s": 4, "buzzer": "double" },
  "outside_hours": { "color": "#8b5cf6", "message": "Poza godzinami dostępu", "duration_s": 4, "buzzer": "double" },
  "blocked":       { "color": "#64748b", "message": "Konto zablokowane – skontaktuj się z administratorem", "duration_s": 5, "buzzer": "long" }
}
```

`buzzer`: `none` | `short` | `double` | `long`. Gdy tabela jest pusta, backend zwraca wartości domyślne.

---

## 3. Energia

### `GET /api/heatmeter/readings?from&to&device_id`

```json
[{ "recorded_at": "…", "supply_temp_c": 53.8, "return_temp_c": 43.8, "flow_m3h": 0.211, "power_kw": 2.46, "energy_kwh": 4311.4 }]
```

### `GET /api/heatmeter/daily?from&to&device_id`

```json
[{ "day": "2026-10-24", "energy_kwh": 69.2, "avg_power_kw": 2.88, "avg_supply_c": 54.7, "avg_return_c": 44.2 }]
```

Zużycie dzienne = suma przyrostów licznika `energy_kwh` w danym dniu. Gdy moduł nie przysyła licznika, energia jest całkowana z mocy. Temperaturę zewnętrzną panel pobiera z Open-Meteo.

### `GET /api/heatmeter/status`

```json
{ "battery_pct": 78, "battery_v": 3.86, "report_interval_s": 900, "sleep_mode": "deep_sleep", "zigbee_role": "Sleepy End Device", "last_report": "…", "next_report": "…", "avg_current_ua": 46, "est_battery_days": 214 }
```

`est_battery_days` backend szacuje z trendu baterii z ostatnich 14 dni. Pola, których moduł nie raportuje, mają wartość `null`. Brak pomiarów → `null`.

### `GET /api/energy/daily?device_id&from&to` (listwa)

```json
[{ "day": "2026-10-24", "device_id": 4, "energy_kwh": 2.91 }]
```

---

## 3a. Analiza danych: agregaty historyczne

Surowe endpointy (`/api/readings`, `/api/heatmeter/readings`) zwracają najwyżej 20 000 **najnowszych** wierszy, więc dłuższy zakres byłby po cichu obcięty. Zakładka **Raporty → Analiza danych** korzysta z agregatów liczonych w bazie (`routes/analytics.js`).

`:source` = `env` (czujniki T/H, tabela `env_readings`) | `power` (listwa, `energy_readings`) | `heat` (ciepłomierz, `heat_meter_readings`). Nieznane źródło → `404` z `{ "error": … }`.

### `GET /api/analytics/series/:source?from&to&device_id&bucket`

- `device_id`: jedno lub kilka ID po przecinku (max 20); niepoprawne wartości są pomijane. Bez parametru – wszystkie urządzenia.
- `bucket`: `auto` (domyślnie) albo liczba sekund: `60`, `300`, `900`, `3600`, `86400`. Przy `auto` backend wybiera najmniejszy przedział dający ≤ 1000 punktów na urządzenie (24 h → 5 min, 7 dni → 15 min, 30 dni → 1 godz., 90 dni i więcej → doba). Zbyt drobny przedział dla długiego zakresu (> 5000 punktów) jest podnoszony do automatycznego. Odpowiedź zawiera faktycznie użyty `bucket_s`.
- Doba (`86400`) jest liczona wg północy w strefie bazy, pozostałe przedziały wg epoki. Domyślny zakres: 7 dni.

```json
{
  "source": "env", "bucket_s": 900, "from": "2026-11-23T00:00:00.000Z", "to": "2026-11-30T00:00:00.000Z",
  "rows": [
    { "t": 1795996800000, "device_id": 1, "n": 15,
      "temperature": { "avg": 21.3, "min": 20.9, "max": 21.8 },
      "humidity": { "avg": 47.6, "min": 46.9, "max": 48.4 } }
  ]
}
```

`t` – początek przedziału w ms (Unix), `n` – liczba pomiarów w przedziale. Wielkość bez żadnego pomiaru w przedziale ma wartość `null`.

| Źródło | Wielkości w odpowiedzi |
|---|---|
| `env` | `temperature` [°C], `humidity` [%], `pressure` [hPa] |
| `power` | `power` [W], `voltage` [V], `current` [A], `energy` [kWh, licznik narastający] |
| `heat` | `supply`, `return`, `delta` [°C / K], `flow` [l/min], `power` [W], `energy` [kWh, licznik], `battery` [%] |

### `GET /api/analytics/profile/:source?from&to&device_id`

Średnia wielkości wg dnia tygodnia i godziny w zakresie (domyślnie 28 dni). Podstawa map cieplnych; działa dla dowolnie długiego zakresu. Liczniki narastające (`energy`) są pomijane.

```json
{ "source": "env", "rows": [ { "device_id": 1, "dow": 0, "hour": 14, "n": 360, "temperature": 22.4, "humidity": 46.1 } ] }
```

`dow`: 0 = poniedziałek … 6 = niedziela; `hour`: 0–23 (strefa bazy). Daty i godziny zależą od strefy czasowej bazy – musi się zgadzać ze strefą systemu (zob. `baza/README.md`).

---

## 4. Automatyzacje „Jeżeli → To”

Reguły są w tabeli `automations` (schemat bez zmian). Wykonuje je backend (`lib/automations.js`), więc działają także przy zamkniętym panelu. W panelu: **Zarządzanie → Automatyzacje**.

### `GET /api/automations`

```json
[{
  "automation_id": 1, "name": "Pilot: przycisk 1 przełącza lampkę", "is_enabled": true,
  "is_ai_generated": false, "ai_confidence_score": null,
  "trigger_type": "BUTTON_ACTION", "trigger_config": { "device_id": 5, "action": "1_single" },
  "action_config": { "device_id": 3, "payload": { "state": "TOGGLE" }, "label": "przełącz" },
  "last_triggered_at": "2026-11-29T08:15:02.000Z", "created_at": "…"
}]
```

`trigger_config` i `action_config` są już rozpakowanym JSON-em, flagi mają wartości `true`/`false`.

### `POST /api/automations`, `PUT /api/automations/:id`, `DELETE /api/automations/:id`

Ciało `POST` i `PUT` (PUT wymaga kompletu pól): `name` (do 100 znaków), `is_enabled`, `trigger_type`, `trigger_config`, `action_config`. Odpowiedź: zapisana reguła (`201` przy dodaniu); `DELETE` → `204`. Błędy: `400` – błędne dane albo nieistniejące `device_id`, `404` – brak reguły. Zmiany działają od razu. Backend dodatkowo co minutę czyta tabelę, więc widzi też reguły dopisane w bazie ręcznie. Pól `is_ai_generated` i `ai_confidence_score` API nie zmienia – ustawia je moduł analizy bezpośrednio w bazie.

| `trigger_type` | `trigger_config` | Kiedy reguła się uruchamia |
|---|---|---|
| `BUTTON_ACTION` | `{"device_id": 5, "action": "1_single"}` | wiadomość z polem `action` równym podanemu (TS0044: `1_single` … `4_hold`; SNZB-01P: `single`, `double`, `long`) |
| `SENSOR_THRESHOLD` | `{"device_id": 1, "metric": "temperature", "operator": "<", "value": 19}` | w chwili, gdy warunek **zaczyna** być spełniony (przejście fałsz → prawda), a nie przy każdym raporcie. `operator`: `<`, `>`, `=`, `!=`. Pola tak/nie (`occupancy`, `vibration`): `value` `true`/`false` z `=` lub `!=` |
| `TIME_SCHEDULE` | `{"time": "07:30", "days": [1, 2, 3, 4, 5]}` | raz o podanej godzinie według zegara serwera; `days`: 0 = niedziela … 6 = sobota |
| `ACCESS_EVENT` | `{"result": "granted", "device_id": 9}` | po decyzji czytnika. `result`: `granted`, `refused` (każda odmowa: nieznana karta, błędny PIN, poza godzinami, blokada) albo `any`. `device_id` jest opcjonalne (`null` = dowolny czytnik) |

`action_config`: `{"device_id": 3, "payload": {…}, "label": "opis"}`. `payload` ma taką postać jak w `POST /api/command` (tabela w sekcji 1), np. `{"state":"ON","color":{"hex":"#22c55e"},"effect":"blink"}` albo `{"state_l1":"OFF","state_l2":"OFF","state_l3":"OFF"}`. `label` to opis do podglądu.

### `POST /api/automations/:id/run` – „Uruchom teraz”

Wykonuje akcję od razu, bez czekania na warunek (test z panelu):

```json
{ "success": true, "command_id": 41, "topic": "zigbee2mqtt/0x…/set", "message": "Wysłano do: Żarówka RGB – recepcja" }
```

`503` – komenda zapisana, ale broker MQTT niedostępny; `409` – urządzenie z akcji nie istnieje.

### Wykonanie reguły

- komenda trafia do `command_queue` z `command_type = automation:<id>` (PENDING → SENT albo FAILED) i jest publikowana na `zigbee2mqtt/<ieee_address>/set`,
- przełączenia wyjść (`state`, `state_l1`…) trafiają do `binary_io_logs` jako OUTPUT z `triggered_by = AUTOMATION`,
- `automations.last_triggered_at` dostaje czas wykonania, a konsola backendu wpis `[AUTOMATYZACJA] …`,
- ta sama reguła wykonuje się najwyżej raz na 2 s (ochrona przed zapętleniem reguł).

---

## 5. Wiadomości MQTT, które rozumie backend

Backend subskrybuje `zigbee2mqtt/+`, `zigbee2mqtt/+/availability` i `zigbee2mqtt/bridge/devices`.

- **Rejestracja urządzeń:** z `zigbee2mqtt/bridge/devices` (lista sparowanych urządzeń, publikowana przez Zigbee2MQTT) backend sam dodaje nowe urządzenia do tabeli `devices` – z typem zgadniętym z „exposes”, modelem i producentem. Wyłączenie: `AUTO_REGISTER_DEVICES=false` w `.env`.
- **Stan łączności:** każda wiadomość aktualizuje `devices.last_seen`, `lqi`, `battery_percent` i `is_online` (maks. raz na minutę), a temat `…/availability` – `is_online`.
- **Dane** rozpoznawane są po polach payloadu:

| Pola w payloadzie | Urządzenie | Zapis |
|---|---|---|
| `temperature` + `humidity` (+ `pressure`) | NOUS E5 | `env_readings` |
| `action` | TS0044, SNZB-01P | `binary_io_logs` (BUTTON, kanał + akcja, `raw_action`) |
| `occupancy` (przy zmianie) | SNZB-06P | `binary_io_logs` (OCCUPANCY, DETECTED/CLEARED) |
| `vibration: true`, `alarm: "ON"` (przy zmianie) | NOUS E14 | `binary_io_logs` (VIBRATION, ALARM) |
| `state`, `brightness`, `color`, `color_temp` | żarówka (typ RGB_LIGHT) | `lighting_states` (kolor xy przeliczany na #RRGGBB) |
| `power`, `voltage`, `current`, `energy` | NOUS A11Z | `energy_readings` (maks. 1/min) |
| `temp_supply_c` / `supply_temp_c` + temp. powrotu | ciepłomierz (Osoba 5) | `heat_meter_readings` |
| `card_uid` i/lub `pin` | czytnik RFID/PIN (Osoba 6) | decyzja → `access_logs` → odpowiedź do czytnika |

Przełączenia wyjść wysłane z panelu (`state`, `state_l1`…) trafiają do `binary_io_logs` jako OUTPUT z `triggered_by = CLIENT_APP`, a wysłane przez automatyzacje – z `triggered_by = AUTOMATION`.

Podgląd każdej wiadomości MQTT w konsoli backendu: `MQTT_DEBUG=true` w `.env` (PIN i UID karty są maskowane).

### Ciepłomierz – co ma wysyłać moduł (Osoba 5)

Temat `zigbee2mqtt/<ciepłomierz>`. Najprościej w nazwach i jednostkach tabeli `heat_meter_readings`:

```json
{ "temp_supply_c": 53.8, "temp_return_c": 43.8, "flow_rate_lpm": 3.517, "thermal_power_w": 2460, "total_energy_kwh": 4311.4,
  "total_volume_m3": 182.3, "error_flags": 0, "battery": 78,
  "battery_v": 3.86, "report_interval_s": 900, "sleep_mode": "deep_sleep", "zigbee_role": "Sleepy End Device", "avg_current_ua": 46 }
```

Wymagane: temperatury zasilania i powrotu. Backend przyjmuje też wcześniejsze nazwy (`supply_temp_c`, `return_temp_c`, `flow_m3h`, `power_kw`, `energy_kwh`) i przelicza je na jednostki bazy. Gdy nie ma mocy, liczy ją ze wzoru `Q [W] = 69,78 · przepływ [l/min] · ΔT`. Zalecany jest narastający licznik `total_energy_kwh` – bez niego zużycie dzienne będzie przybliżone. Pola `battery_v`, `report_interval_s`, `sleep_mode`, `zigbee_role`, `avg_current_ua` trafiają do widoku „Bateria i oszczędzanie energii”.

### Czytnik RFID/PIN – wymiana wiadomości (Osoba 6)

Czytnik wysyła na `zigbee2mqtt/<czytnik>`:

```json
{ "card_uid": "04:A3:2F:1B", "zone": "main", "scan_id": 17 }
{ "pin": "1234", "scan_id": 18 }
{ "card_uid": "04:A3:2F:1B", "pin": "1234", "scan_id": 19 }
```

- `zone` jest opcjonalne – domyślnie `devices.access_zone` albo `main`.
- Backend szuka identyfikatora w `access_credentials` (karta: `RFID_TAG`, PIN: `PIN_CODE`), sprawdza aktywność i ważność identyfikatora oraz osoby, strefę i harmonogram, a wynik zapisuje w `access_logs` (`access_granted`, `denial_reason`).
- `scan_id` to licznik zwiększany przy każdym odczycie. Zalecany, bo Zigbee2MQTT potrafi powtórzyć ostatni stan przy innym raporcie urządzenia. Bez `scan_id` backend pomija powtórzenie tego samego identyfikatora w ciągu 5 s. Dodatkowo warto wyłączyć buforowanie tych pól w ustawieniach urządzenia w Zigbee2MQTT (opcja `filtered_cache` – sprawdźcie nazwę w dokumentacji swojej wersji).

Backend odpowiada na `zigbee2mqtt/<czytnik>/set`:

```json
{ "access_result": "granted", "led_color": "#22c55e", "message": "Dostęp przyznany. Witaj, Anna!", "duration_s": 3, "buzzer": "short" }
```

Na `granted` moduł zwalnia rygiel, na pozostałe wyniki tylko sygnalizuje. Konwerter Zigbee2MQTT dla modułu musi udostępniać pola odczytu i przyjmować te pola w `/set`.

Uwaga do raportu: PIN przechodzi przez sieć ZigBee i MQTT jawnym tekstem – w laboratorium to akceptowalne, w realnym wdrożeniu należałoby włączyć TLS na brokerze.
