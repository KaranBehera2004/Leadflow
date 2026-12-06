import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 5185 so it can run next to PMS (5180), WABA (5173) and Cakemagic (5190).
export default defineConfig({
  plugins: [react()],
  server: { port: 5185, strictPort: true },
  preview: { port: 5185, strictPort: true },
});
