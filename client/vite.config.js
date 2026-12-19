import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig(({ command, mode }) => {
  // loadEnv can set Vite's NODE_ENV even with a PORT prefix. Only the development
  // proxy needs server configuration. Keep it out of the production compiler.
  const { PORT = '5000' } =
    command === 'serve'
      ? loadEnv(mode, path.resolve(import.meta.dirname, '../server'), 'PORT')
      : {};
  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': 'http://127.0.0.1:' + PORT },
    },
    test: { environment: 'jsdom' },
  };
});
