// Shared harness for the pinned TypeScript HTTP suites.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';

export function pinFiles(packages) {
  return async function pinned(relative, hash) {
    const path = resolve(packages, relative);
    const bytes = await readFile(path);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, relative);
    const lines = bytes.toString('utf8').split('\n');
    return (first, last) => lines.slice(first - 1, last).join('\n');
  };
}

export async function loadSuite(name, source) {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === name) return {shortCircuit: true, url: specifier};
      return next(specifier, context);
    },
    load(url, context, next) {
      if (url === name) return {shortCircuit: true, format: 'module-typescript', source};
      return next(url, context);
    },
  });
  try { return (await import(name)).default; }
  finally { hooks.deregister(); }
}

export async function http(method, url, body, {throwOnError = true, timeout = 5000} = {}) {
  assert.equal(new URL(url).hostname, '127.0.0.1');
  const response = await fetch(url, {
    method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout), redirect: 'error',
  });
  const data = await response.json();
  if (!response.ok && throwOnError) throw new Error(`HTTP ${response.status} ${JSON.stringify(data)}`);
  return {status: response.status, data, headers: Object.fromEntries(response.headers)};
}
