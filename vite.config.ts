import { defineConfig, type Plugin } from 'vite';

const RAPIER_JS = /rapier3d-compat[\\/]dist[\\/]rapier\.mjs$/;

/**
 * rapier3d-compat carries its 3 MB WebAssembly file as base64 text inside the
 * script. The browser then downloads and decodes about 40% more than it needs.
 * This ships the package's own .wasm file next to the script instead. The labs
 * run in Node without Vite and keep using the package as it is.
 */
function rapierWasmFile(): Plugin {
  return {
    name: 'rapier-wasm-file',
    enforce: 'pre',
    transform(code, id) {
      if (!RAPIER_JS.test(id.split('?')[0])) return;
      const inlined = /module_or_path:\w+\.toByteArray\("[A-Za-z0-9+/=]+"\)\.buffer/g;
      const found = code.match(inlined)?.length ?? 0;
      if (found !== 1) this.error(`rapier3d-compat changed: expected 1 inlined wasm, found ${found}. Update vite.config.ts.`);
      return {
        code: `import rapierWasmUrl from './rapier_wasm3d_bg.wasm?url';\n${code.replace(inlined, 'module_or_path:rapierWasmUrl')}`,
        map: null,
      };
    },
    // Start the .wasm download with the script, not after it.
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle }) {
        const wasm = Object.keys(bundle ?? {}).find((f) => f.endsWith('.wasm'));
        if (!wasm) return;
        return [{ tag: 'link', attrs: { rel: 'preload', as: 'fetch', type: 'application/wasm', crossorigin: '', href: `./${wasm}` }, injectTo: 'head' }];
      },
    },
  };
}

// base './' so the build works from any path, including GitHub Pages (/Gaming/).
export default defineConfig({
  base: './',
  plugins: [rapierWasmFile()],
  // The dev server must not pre-bundle rapier, or the plugin above never sees it.
  optimizeDeps: { exclude: ['@dimforge/rapier3d-compat'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
