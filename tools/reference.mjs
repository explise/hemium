// Launch the pinned Appium server itself for local differential checks.
// The temporary package root contains only the published Fake driver.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, mkdtemp, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './loopback.mjs';
import {pinFiles} from './suites.mjs';

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const {port} = probe.address();
  await new Promise((done, reject) => probe.close(error => error ? reject(error) : done()));
  return port;
}

async function startAppium(home, prefix) {
  const modules = resolve(prefix, 'node_modules');
  const dependencies = {appium: '4.2.0', '@appium/fake-driver': '7.1.1'};
  await mkdir(resolve(home, 'node_modules/@appium'), {recursive: true});
  for (const [name, version] of Object.entries(dependencies)) {
    const pkg = resolve(modules, name);
    const manifest = JSON.parse(await readFile(resolve(pkg, 'package.json'), 'utf8'));
    assert.equal(manifest.name, name);
    assert.equal(manifest.version, version);
    await symlink(pkg, resolve(home, 'node_modules', name), 'dir');
  }
  await writeFile(resolve(home, 'package.json'), JSON.stringify({
    name: 'hemium-reference', private: true, version: '1.0.0', dependencies,
  }));
  const {main} = await import(pathToFileURL(resolve(modules, 'appium/build/lib/main.js')));
  const port = await freePort();
  const listener = await main({
    appiumHome: home, port, address: '127.0.0.1', useDrivers: ['fake'],
    logLevel: 'error', throwInsteadOfExit: true, allowInsecure: ['*:session_discovery'],
  });
  return {base: 'http://127.0.0.1:' + port, close: () => listener.close()};
}

export async function compare([checkout, binary, prefix], exercise) {
  if (!prefix) throw new Error('Expected APPIUM_CHECKOUT HEMIUM_BINARY APPIUM_PREFIX');
  const packages = resolve(checkout, 'packages');
  const pinned = pinFiles(packages);
  await pinned('fake-driver/test/fixtures/app.xml', '2215caaaba1605e09a7913522330e51def21d51eb1d994a7cf718526e1300d25');
  await pinned('fake-driver/lib/screen.png', 'b326011f7d08a34f21830074b769afc48b681c192b23c367e999b6dfb1e391cc');
  const app = resolve(packages, 'fake-driver/test/fixtures/app.xml');
  const screen = resolve(packages, 'fake-driver/lib/screen.png');
  const caps = {
    platformName: 'Fake', 'appium:automationName': 'Fake',
    'appium:app': app, 'appium:deviceName': 'Commodore 64',
  };
  const home = await mkdtemp(resolve(tmpdir(), 'hemium-reference-'));
  process.env.APPIUM_HOME = home;
  process.env.npm_config_offline = 'true';
  async function run(start) {
    const server = await start();
    try { return await exercise(server.base, caps); }
    finally { await server.close(); }
  }
  try {
    const expected = await run(() => startAppium(home, prefix));
    const actual = await run(() => launch(binary, [
      '--fixtures', JSON.stringify({[app]: app}), '--screenshot', screen, '--allow-insecure', '*:session_discovery',
    ]));
    return {expected, actual};
  } finally { await rm(home, {recursive: true, force: true}); }
}

// Compare normalized results without putting local paths, session IDs, image
// bytes or environment-dependent command output into the committed reports.
export async function report(protocol, entries, expected, actual) {
  const {isDeepStrictEqual} = await import('node:util');
  const http = protocol === 'HTTP';
  const slug = protocol.toLowerCase();
  const url = new URL('../docs/fake-' + slug + '.md', import.meta.url);
  const rows = [];
  const totals = [];
  const code = value => String.fromCharCode(96) + value + String.fromCharCode(96);
  function label(entry) {
    const status = entry.status ? String(entry.status) + ' ' : '';
    return status + (entry.error ?? 'success');
  }
  for (const scope of ['core', 'fake']) {
    const counts = {success: 0, unsupported: 0, error: 0, differences: 0};
    const selected = entries.filter(entry => entry.scope === scope);
    rows.push('## ' + (scope === 'core' ? 'Core' : 'Fake driver') + ' ' + protocol, '',
      '| Request | Appium | Hemium | Comparison |', '| --- | --- | --- | --- |');
    for (const {key} of selected) {
      const a = expected.get(key), b = actual.get(key);
      assert.ok(a && b, key);
      let result;
      if (!isDeepStrictEqual(a, b)) {
        counts.differences++;
        result = '**Different**';
        if (process.argv.includes('--verbose')) {
          console.log('DIFF', key, JSON.stringify(a).slice(0, 160), JSON.stringify(b).slice(0, 160));
        }
      } else if (a.error === 'unknown method' && (!http || a.status === 405)) {
        counts.unsupported++;
        result = 'Both unsupported';
      } else if (a.error) {
        counts.error++;
        result = 'Same error';
      } else {
        counts.success++;
        result = 'Same value';
      }
      rows.push('| ' + [code(key), label(a), label(b), result].join(' | ') + ' |');
    }
    rows.push('');
    totals.push('| ' + [scope, selected.length, ...Object.values(counts)].join(' | ') + ' |');
    console.log(protocol, 'comparison', scope, counts);
  }
  const lines = [
    '# ' + protocol + ' comparison with Appium 4.2.0', '',
    'The [comparison runner](../tools/compare-' + slug + '.mjs) sends one scenario per entry to each server in order, using the same [Fake application](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/fake-driver/test/fixtures/app.xml). Both servers run locally, one at a time. The reference uses Appium 4.2.0 with @appium/fake-driver 7.1.1. Hemium runs its native Fake driver. [Reproduce this comparison](../CONTRIBUTING.md#client-integration).', '',
    '| Scope | Cases | Matching successes | Both unsupported | Other matching errors | Different |',
    '| --- | ---: | ---: | ---: | ---: | ---: |', ...totals, '',
    'A matching result applies to the sampled input and session state only. A shared unsupported response does not demonstrate a working command. No device driver, plugin or other configuration is measured here.', '',
    http
      ? 'Success requires the same HTTP status and normalized JSON value. The runner checks readiness and the presence of build and message strings on the status endpoint. It maps opaque session and element IDs, validates and normalizes creation times and replaces log timestamps. Errors compare the HTTP status and WebDriver error code. Error text and stack traces vary by implementation. The virtual credential creation sample uses an incomplete request and exercises parameter validation only.'
      : 'The runner validates reply IDs and success or error envelopes. It compares normalized success values or the WebDriver error code. It checks readiness and the presence of a status message, maps dynamic IDs and reuses each server’s IDs for cleanup. Event timing, error messages and stack traces are outside this comparison.',
    '',
    http
      ? 'Hemium supports local URL changes, parent frames and active element lookup. The upstream Fake driver reports those methods as unimplemented. In a native context without focus or a parent frame, the two implementations can therefore report different errors.'
      : 'Hemium supports additional session, user context and tab operations. On navigation it returns a navigation identifier and URL. The Appium Fake driver updates the URL and returns an empty object.',
    '', ...rows,
  ];
  const content = lines.join('\n');
  if (process.argv.includes('--write')) await writeFile(url, content);
  else if ((await readFile(url, 'utf8')) !== content) {
    throw new Error(protocol + ' comparison changed. Review with --verbose before regenerating with --write.');
  }
}
