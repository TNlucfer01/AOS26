// AOS26: Vite builds and serves the React website.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// Tailwind CSS v4 runs as a Vite plugin: it reads src/styles/theme.css and
// only ships the classes the code actually uses.
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // In local development, calls to /api go to the Express server on port 4000.
    // Why: the browser then sees one address, so the login cookie just works.
    proxy: { '/api': 'http://localhost:4000' },
  },
});
