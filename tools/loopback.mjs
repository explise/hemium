// Manage one loopback listener per test suite. Always reap it, even on a
// startup error or a failed assertion before the suite can install teardown.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

export async function launch(binary, options, path = '', env = process.env) {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const {port} = probe.address();
  await new Promise((done, reject) => probe.close(err => err ? reject(err) : done()));
  const child = spawn(resolve(binary), [
    '--port', String(port), '--log-level', 'silent', ...options,
  ], {stdio: ['ignore', 'ignore', 'inherit'], env});
  async function close() {
    if (!child.pid || child.exitCode !== null || child.signalCode) return;
    const done = once(child, 'exit');
    child.kill();
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
    try { await done; } finally { clearTimeout(timer); }
  }
  try {
    await once(child, 'spawn');
    const prefix = path.replace(/^\/+|\/+$/g, '');
    const base = 'http://127.0.0.1:' + port + (prefix ? '/' + prefix : '');
    for (let i = 0; i < 100 && child.exitCode === null && !child.signalCode; i++) {
      try {
        const res = await fetch(base + '/status', {signal: AbortSignal.timeout(500)});
        if ((await res.json()).value?.ready) return {port, base, close};
      } catch {}
      await delay(30);
    }
    throw new Error('Hemium listener did not start');
  } catch (error) {
    await close();
    throw error;
  }
}
