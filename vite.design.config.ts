import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { MILL_VERSION } from './manifest.shared';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __MILL_TARGET__: JSON.stringify('chrome'),
    __MILL_VERSION__: JSON.stringify(MILL_VERSION),
    __MILL_BUILD__: JSON.stringify(''),
  },
  server: {
    host: '127.0.0.1',
    port: 5179,
    strictPort: false,
    open: false,
  },
});
