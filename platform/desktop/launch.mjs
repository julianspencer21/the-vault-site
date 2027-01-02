// Runs VaultScope on this computer only and opens it in the browser. Saved data lives outside this folder, so a new download keeps it.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';

const home = os.homedir(), P = process.platform;
process.env.DATA_DIR ||= path.join(P === 'win32' ? process.env.LOCALAPPDATA || home : P === 'darwin' ? path.join(home, 'Library/Application Support') : path.join(home, '.local/share'), 'VaultScope', 'data');
process.env.HOST = '127.0.0.1';
process.env.VAULT_LOCAL = '1';
const open = (url) => { if (process.env.VAULT_NO_BROWSER) return; const [c, a] = P === 'win32' ? ['explorer.exe', [url]] : P === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]; spawn(c, a, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref(); };
const running = (port) => fetch(`http://127.0.0.1:${port}/api/status`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json()).then((j) => 'scan' in j && 'tempStorage' in j, () => false);
const free = (port) => new Promise((ok) => { const s = createServer().once('error', () => ok(false)).once('listening', () => s.close(() => ok(true))).listen(port, '127.0.0.1'); });

// Guest data belongs to the address, so always try the same port first.
let port = 0;
for (let p = 4870; p < 4890 && !port; p++) {
  if (await free(p)) port = p;
  else if (await running(p)) { console.log(`VaultScope is already open at http://localhost:${p}`); open(`http://localhost:${p}`); process.exit(0); }
}
if (!port) { console.error('Could not find a free port.'); process.exit(1); }
process.env.PORT = String(port);
await import('../server/index.js');
for (let i = 0; i < 60 && !(await running(port)); i++) await new Promise((r) => setTimeout(r, 500));
console.log('\n  Keep this window open while you use VaultScope. Close it to stop.\n  The first scan takes about 10 to 20 minutes. Stocks appear as they are graded.\n');
open(`http://localhost:${port}`);
