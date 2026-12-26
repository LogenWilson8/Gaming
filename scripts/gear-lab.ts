/**
 * Outfits and boards: every starter color replaced on every part, the starters always come back exactly, and changing
 * gear reuses the same textures. The checks are in gear-page.ts and run in a real Chrome, because they need canvases.
 *   npm run gear:lab
 */
import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

// After sh scripts/build-hunter-print.sh, run with PRINT_MODEL=1 to
// repeat every gear, wrist and contact check on that separate skeleton.
const illustrated = process.env.PRINT_MODEL === '1';
const page = readFileSync(new URL('./gear-page.js', import.meta.url)), hunter = readFileSync(new URL('../public/assets/rider/hunter-sage.glb', import.meta.url));
const printModel = illustrated && readFileSync(new URL('../dist/assets/rider/hunter-print.glb', import.meta.url));
const profile = fileURLToPath(new URL('./gear-chrome', import.meta.url));
rmSync(profile, { recursive: true, force: true });
let answer: (r: [boolean, string][]) => void;
const answered = new Promise<[boolean, string][]>((ok) => (answer = ok));
const server = createServer(async (q, r) => {
  if (q.url === '/done') { let body = ''; for await (const part of q) body += part; r.end(); return answer(JSON.parse(body)); }
  const [type, body] = q.url === '/page.js' ? ['text/javascript', page] : q.url === '/hunter-print.glb' && printModel ? ['model/gltf-binary', printModel] : q.url?.startsWith('/hunter-sage.glb') ? ['model/gltf-binary', hunter] : ['text/html', '<!doctype html><script type="module" src="/page.js"></script>'];
  r.setHeader('content-type', type);
  r.end(body);
});
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
const chrome = spawn(process.env.CHROME ?? 'google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', `--user-data-dir=${profile}`, `http://127.0.0.1:${(server.address() as AddressInfo).port}/${illustrated ? '?print' : ''}`], { stdio: 'ignore' });
chrome.on('error', (e) => answer([[false, `no browser: ${e.message}. Set CHROME to a Chrome or Chromium program`]]));
setTimeout(() => answer([[false, 'the browser did not answer within 60 s']]), 60_000);
const results = await answered;
for (const [ok, what] of results) console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
chrome.kill();
const failed = results.filter(([ok]) => !ok).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
