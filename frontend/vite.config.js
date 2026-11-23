import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Panel komunikuje się z backendem bezpośrednio (backend ma włączony CORS).
// Adres API ustawia się w .env (VITE_API_URL) albo w widoku „Ustawienia”.
export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    port: 5173,
    host: true,
  },
  build: {
    chunkSizeWarningLimit: 1200,
  },
});
