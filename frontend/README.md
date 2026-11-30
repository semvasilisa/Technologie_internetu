# ZigBee Hub: panel WWW systemu IoT (frontend)

Aplikacja kliencka systemu IoT dla biura: monitoring warunków w pomieszczeniach, sterowanie urządzeniami ZigBee, kontrola dostępu RFID/PIN, ciepłomierz, raporty i analizy.
Komunikuje się z backendem Express (`../server.js`), który rozmawia z Zigbee2MQTT przez MQTT i zapisuje dane w MySQL.

Autorka frontendu: Osoba 3 (Ola Dżugaj).

## Technologie

| Element | Wybór |
|---|---|
| Framework UI | React 18 + Vite 5 (JavaScript, JSX) |
| Routing | React Router 6 (`HashRouter`: działa z każdego serwera plików) |
| Wykresy | Recharts 2 |
| Ikony / czcionka | lucide-react, Inter (lokalnie, przez @fontsource; działa bez internetu) |
| Style | własny CSS z tokenami kolorów, jasny i ciemny motyw, układ responsywny |

## Uruchomienie

Wymagany Node.js 18+. Backend (katalog nadrzędny) potrzebuje MySQL/MariaDB z bazą utworzoną poleceniem `npm run db:init` (schemat w [baza/schema.sql](../baza/schema.sql), instrukcja w [baza/README.md](../baza/README.md)) oraz brokera MQTT. Bez bazy też wystartuje – panel pokaże wtedy „Backend z błędami” i w trybie „Automatycznym” dane demo.

Backend (w katalogu głównym projektu):

```bash
npm start
```

Panel w trybie deweloperskim (w drugim terminalu, w folderze `frontend`):

```bash
npm install
npm run dev
```

Panel otworzy się pod adresem http://localhost:5173 i połączy się z backendem na http://localhost:3000.

Adres backendu można zmienić w panelu: **Ustawienia → Połączenie z backendem** (presety: ten komputer i Raspberry Pi w laboratorium) albo w pliku `.env` (zob. `.env.example`). Tam też wpisuje się klucz API, jeśli w `.env` backendu ustawiono `API_KEY`.

### Tryby danych (Ustawienia → Źródło danych)

- **Automatyczny** (domyślny): dane z backendu. Gdy backend nie odpowiada albo zwraca błąd serwera (np. brak tabeli w bazie), widok pokazuje dane przykładowe z etykietą „Dane demo”. Błędy danych (np. zajęta karta) panel zawsze pokazuje użytkownikowi.
- **Tylko backend**: wyłącznie prawdziwe dane, a w miejscu braków – opis błędu.
- **Demo**: wszystkie widoki na danych przykładowych, np. do prezentacji bez sprzętu. Komendy nie trafiają wtedy do urządzeń.

Opis endpointów i wiadomości MQTT jest w pliku [API_KONTRAKT.md](API_KONTRAKT.md). Zakładka **Ustawienia → Pokrycie API** sprawdza na żywo, czy backend odpowiada na każdy z nich.

## Wdrożenie na Raspberry Pi

```bash
npm run build
```

Polecenie tworzy katalog `dist/`, który backend serwuje automatycznie (`express.static` w `server.js`). Po `npm start` w katalogu głównym panel jest dostępny pod `http://<adres-pi>:3000` i sam łączy się z API pod tym samym adresem.

## Widoki a wymagania projektu

| Wymaganie | Gdzie w panelu |
|---|---|
| Moduł czujników środowiska (temperatura, wilgotność) | **Środowisko**: wykresy, strefa komfortu, statystyki dobowe, anomalie, tabela, CSV |
| Moduły wejść binarnych (przyciski) | **Zdarzenia**: oś czasu, pilot TS0044 (12 scen), SNZB-01P, czujnik obecności, alarmy |
| Moduł wyjść binarnych | **Sterowanie**: listwa A11Z (3 gniazda, pomiar energii), wyjście ESP32 (impuls rygla) |
| Sterowanie oświetleniem z efektami koloru | **Sterowanie → żarówka RGB**: kolor, barwa 2700–6500 K, jasność, sceny, efekty Z2M, sekwencje kolorów |
| Kontrola dostępu kodem / identyfikatorem | **Kontrola dostępu**: dziennik wejść, symulator decyzji |
| Dodawanie i usuwanie użytkowników z różnymi prawami | **Kontrola dostępu → Użytkownicy**: role, strefy, harmonogram, ważność, blokada; UID karty odczytywany z czytnika („Odczytaj”) |
| Programowanie zależności między urządzeniami | **Automatyzacje**: reguły „Jeżeli → To” (pilot → lampka, czujnik → akcja, harmonogram, kontrola dostępu), wykonywane przez backend; gotowe przykłady, „Uruchom teraz”, historia wykonań |
| Sygnalizacja kolorami i komunikatami | **Kontrola dostępu → Sygnalizacja**: podgląd czytnika, test koloru na żarówce |
| Ciepłomierz na baterii, oszczędzanie energii | **Ciepłomierz**: bateria, interwał raportowania, deep sleep, przewidywany czas pracy |
| Dzienne zużycie energii | **Ciepłomierz**, **Sterowanie → listwa**, **Raporty** |
| Wykresy, tabele, dane historyczne | wszystkie widoki: zakresy 24 h / 7 dni / 30 dni / własny |
| Eksport danych | przyciski **Eksport CSV** (pomiary, zdarzenia, dziennik, raporty) |
| Raport z dostępu danego użytkownika | **Raporty → Dostęp użytkownika** (CSV, druk / PDF); skrót z tabeli użytkowników |
| Korelacja z temperaturą zewnętrzną | **Ciepłomierz**: wykres punktowy, r Pearsona, regresja, prognoza, stopniodni |
| Analizy, wykresy historyczne, statystyki | **Raporty → Analiza danych**: Przegląd (mapa obecności 7×24, wyuczony harmonogram, oszczędność), Historia (wykresy z pasmem min–max, oś zdarzeń), Statystyki (min/średnia/max z porównaniem do poprzedniego okresu), Wzorce (mapy cieplne dzień × godzina, profil dobowy), Aktywność (zdarzenia i dostęp), Jakość danych (liczba pomiarów na dobę, luki) |
| Aplikacja kliencka: kontrola i prezentacja | **Pulpit**, **Urządzenia**, **Ustawienia** |

## Struktura kodu

```
src/
  api/client.js       – HTTP: timeout, rozpoznanie 404 / braku połączenia
  api/endpoints.js    – wszystkie wywołania API + automatyczne przejście na dane demo
  api/demo.js         – generator danych przykładowych (sprzęt z laboratorium)
  hooks/              – useApi (ładowanie, odświeżanie), useDevices, useDeviceState, useCommand, useOutdoor
  lib/zigbee.js       – budowanie payloadów Zigbee2MQTT (kolor, mired, efekty, gniazda)
  lib/access.js       – role, strefy, reguła decyzji dostępu, sygnalizacja
  lib/automations.js  – automatyzacje: opisy reguł po polsku, gotowe akcje, budowa payloadu
  lib/stats.js        – statystyki, regresja, korelacja, anomalie, uczenie harmonogramu
  lib/export.js       – eksport CSV (polski Excel), druk do PDF
  components/         – układ strony, karty, tabela, modale, wykresy, panele sterowania
  pages/              – widoki: Pulpit, Urządzenia, Środowisko, Ciepłomierz, Zdarzenia, Sterowanie, Automatyzacje, Kontrola dostępu, Raporty, Ustawienia
  pages/analytics/    – zakładka „Analiza danych”: AnalysisHub (pasek zakresu i urządzeń) oraz widoki Historia, Statystyki, Wzorce, Aktywność, Jakość danych
  lib/analytics.js    – katalog wielkości, składanie szeregów do wykresów, statystyki okresowe, profil dobowo-tygodniowy
```

Fragmenty, które warto opisać w raporcie:

- `api/endpoints.js` → `resolve()`: jeden mechanizm obsługi brakujących endpointów i trybu demo;
- `lib/zigbee.js`: przeliczenie kelwinów na mired i budowa komend dla żarówki i listwy;
- `lib/access.js` → `evaluateAccess()`: reguła decyzji dostępu;
- `lib/stats.js` → `linearRegression()`, `pearson()`, `learnSchedule()`: analiza energii i uczenie harmonogramu;
- `hooks/useApi.js` → `useDeviceState()`: optymistyczna aktualizacja stanu po wysłaniu komendy.

## Backend (katalog nadrzędny)

```
server.js          – start: Express, klucz API, serwowanie panelu (frontend/dist), endpointy rooms/lighting
mqtt.js            – klient MQTT, pamięć stanu urządzeń, rozpoznawanie danych po polach payloadu, obsługa czytnika, wysyłanie komend
db.js              – pula połączeń MySQL
lib/http.js        – czytelne błędy bazy, zakresy dat, klucz API
lib/access.js      – reguła decyzji dostępu, skróty PIN (scrypt), walidacja użytkowników, sygnalizacja
lib/automations.js – silnik automatyzacji: warunki (przycisk, próg czujnika, harmonogram, dostęp) → komenda
routes/devices.js  – health, devices, state, readings, command, commands, events
routes/access.js   – users, access-logs, access/signals
routes/energy.js   – heatmeter/readings|daily|status, energy/daily
routes/automations.js – automations (dodawanie, edycja, usuwanie, „Uruchom teraz”)
routes/analytics.js – analytics/series|profile (agregaty średnia/min/max liczone w bazie; zakładka „Analiza danych”)
baza/              – schemat bazy (model Osoby 4 z poprawkami), dane startowe, npm run db:init
```

Fragmenty backendu do opisania w raporcie:

- `mqtt.js` → `handleMessage()`: jedno miejsce, które rozpoznaje dane z różnych urządzeń ZigBee i zapisuje je w bazie;
- `mqtt.js` → `handleAccess()`: pełna ścieżka kontroli dostępu: odczyt karty/PIN → decyzja → dziennik → odpowiedź do czytnika;
- `routes/energy.js`: zużycie dzienne z przyrostów licznika (`LAG()`), z całkowaniem mocy, gdy licznika brak;
- `lib/automations.js` → `onDevice()` / `tick()`: reguły „Jeżeli → To”, próg czujnika wyzwalany tylko przy przejściu warunku z fałszu na prawdę;
- `lib/access.js` → `hashPin()` / `verifyPin()`: PIN przechowywany wyłącznie jako skrót z solą.
