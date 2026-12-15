import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command }) => ({
  plugins: [react()],
  // GitHub Pages 주소(/watermark-studio/)에서 열리도록
  base: command === 'build' ? '/watermark-studio/' : '/',
  server: { port: 5180, open: false },
}));
