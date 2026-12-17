import react from '@vitejs/plugin-react';
import 'dotenv/config';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'client',
  plugins: [react()],
  build: { outDir: '../dist/client', emptyOutDir: true },
  server: {
    port: 5610,
    strictPort: true, // stop with a clear error instead of quietly moving to another port
    proxy: { '/api': `http://localhost:${process.env.PORT || 4610}` },
  },
});
