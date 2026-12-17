import { defineConfig } from 'vite';

// base './' so the build works from any path, including GitHub Pages (/Gaming/).
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
});
