import { defineConfig, type Plugin } from 'vite';
// @ts-expect-error Node's types are not installed, and one call doesn't justify a new package.
import { execFileSync } from 'node:child_process';
import { version } from './package.json';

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
        const wasm = Object.keys(bundle ?? {}).find((f) => /rapier_wasm3d_bg.*\.wasm$/.test(f));
        if (!wasm) return;
        return [{ tag: 'link', attrs: { rel: 'preload', as: 'fetch', type: 'application/wasm', crossorigin: '', href: `./${wasm}` }, injectTo: 'head' }];
      },
    },
  };
}

/**
 * Stamps the page with what it was built from: version, commit and commit day in
 * California. It sits in the page, not the script, so the script's name and bytes
 * change only when the game does. "+" marks a build with uncommitted changes.
 */
function buildStamp(): Plugin {
  const git = (...args: string[]) => String(execFileSync('git', args, { encoding: 'utf8' })).trim();
  return {
    name: 'build-stamp',
    transformIndexHtml() {
      let content: string = version;
      try {
        const day = new Date(git('log', '-1', '--format=%cI')).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
        content += ` ${git('rev-parse', '--short=7', 'HEAD')}${git('status', '--porcelain') ? '+' : ''} ${day}`;
      } catch {
        /* no git here: the tab says the build is unknown */
      }
      return [{ tag: 'meta', attrs: { name: 'build', content }, injectTo: 'head' }];
    },
  };
}

// base './' so the build works from any path, including GitHub Pages (/Gaming/).
export default defineConfig({
  base: './',
  plugins: [rapierWasmFile(), buildStamp()],
  // The dev server must not pre-bundle rapier, or the plugin above never sees it.
  optimizeDeps: { exclude: ['@dimforge/rapier3d-compat'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
