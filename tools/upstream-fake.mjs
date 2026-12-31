// Run the original Fake-driver assertions with a native Hemium listener.
// The five pinned suites only import Node builtins and one session helper.
import assert from 'node:assert/strict';
import {launch} from './loopback.mjs';
import {http} from './suites.mjs';
import {startDriver} from './driver-host.mjs';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {after, before, describe, it} from 'node:test';
import {pathToFileURL} from 'node:url';

const [checkout, binary, dependencies, reference] = process.argv.slice(2);
if (!dependencies) throw new Error('usage: node tools/upstream-fake.mjs APPIUM_CHECKOUT HEMIUM_BINARY WDIO_PREFIX [APPIUM_PREFIX]');
const root = resolve(checkout, 'packages/fake-driver');
const lib = resolve(dependencies, 'node_modules/webdriverio');
assert.equal(JSON.parse(await readFile(resolve(lib, 'package.json'))).version, '10.3.0');
const webdriver = pathToFileURL(resolve(lib, 'build/node.js')).href;
// Keep the upstream driver.e2e.spec.ts execution order.
const suites = [
  ['context', 'contextTests', '3e8d75544b4e08fda262973d84545831af57bd6dcffb053d1e56cb2a54e25a50'],
  ['find-element', 'findElementTests', 'db4b8dd72a8d41e0b972559ba6fc1cbeafe8f3bd5a12be25bcc4b65a55824550'],
  ['element-interaction', 'elementTests', 'b01319ff29f32af39197ebb4f1387ffef6a1e1f83ef93d8a6139b8f61e628856'],
  ['alert', 'alertTests', '1d3d21fb9aad9d9f3932d915fc07be2ad206cbddbb5fface019b8588ef174979'],
  ['general', 'generalTests', '6e45c306c12f32b28a3da346a7b2b13610d4f45a5f1a64ed07c56b7c1154af79'],
];
async function verified(path, sha) {
  const bytes = await readFile(path);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha, path);
  return bytes;
}

const xml = resolve(root, 'test/fixtures/app.xml');
const screenshot = resolve(root, 'lib/screen.png');
await verified(xml, '2215caaaba1605e09a7913522330e51def21d51eb1d994a7cf718526e1300d25');
await verified(screenshot, 'b326011f7d08a34f21830074b769afc48b681c192b23c367e999b6dfb1e391cc');
const sources = new Map();
for (const [file, , hash] of suites) {
  const path = resolve(root, 'test/e2e', file + '.e2e.spec.ts');
  sources.set(pathToFileURL(path).href, await verified(path, hash));
}

// Replace the shared test harness only. Preserve the upstream capabilities,
// fixture, test bodies and skip annotations. WebdriverIO sends real HTTP.
const helper = `
import {remote} from ${JSON.stringify(webdriver)};
export const W3C_PREFIXED_CAPS = {
  'appium:deviceName': 'Commodore 64', 'appium:app': ${JSON.stringify(xml)}, platformName: 'Fake',
};
export function initSession(capabilities, options) {
  return remote({hostname: '127.0.0.1', connectionRetryCount: 0, connectionRetryTimeout: 5000,
    logLevel: 'silent', strictSelectors: false, ...options, capabilities});
}
export async function deleteSession(driver) {
  if (driver?.sessionId) await driver.deleteSession();
}
`;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (sources.has(context.parentURL) && specifier === '../helpers.js') {
      return {shortCircuit: true, url: 'hemium:test-helpers'};
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === 'hemium:test-helpers') return {shortCircuit: true, format: 'module', source: helper};
    if (sources.has(url)) return {shortCircuit: true, format: 'module-typescript', source: sources.get(url)};
    return next(url, context);
  },
});
const checks = [];
try {
  for (const [index, url] of [...sources.keys()].entries()) {
    checks.push((await import(url))[suites[index][1]]);
  }
} finally {
  hooks.deregister();
}

// Optionally send the very same commands through Hemium to Appium's Node
// Fake driver. Start with port zero and let the OS choose the loopback port.
async function startReference() {
  const modules = resolve(reference, 'node_modules');
  for (const [name, version] of Object.entries({
    appium: '4.2.0', '@appium/fake-driver': '7.1.1',
    '@appium/base-driver': '11.1.0', '@appium/http-server': '1.1.0',
  })) {
    const manifest = JSON.parse(await readFile(resolve(modules, name, 'package.json')));
    assert.equal(manifest.version, version, name);
  }
  return startDriver(reference, '@appium/fake-driver');
}

const driver = reference ? 'proxied @appium/fake-driver' : 'native Fake driver';
describe('Appium 4.2.0 assertions against Hemium with ' + driver, {concurrency: 1}, () => {
  const context = {port: 0};
  let processHandle;
  let upstream;
  let home;
  before(async () => {
    let options = [
      '--screenshot', screenshot, '--fixtures', JSON.stringify({[xml]: xml}),
      '--default-capabilities', '{"appium:automationName":"Fake"}',
    ];
    if (reference) {
      home = await mkdtemp(resolve(tmpdir(), 'hemium-appium-'));
      process.env.APPIUM_HOME = home;
      upstream = await startReference();
      const {port, address} = upstream.address();
      assert.equal(address, '127.0.0.1');
      assert(port > 0);
      assert.equal(upstream.routeName, 'Reference');
      options = [
        '--driver-ports', JSON.stringify({[upstream.routeName]: port}),
        '--default-capabilities', '{"appium:automationName":"Reference"}',
      ];
    }
    processHandle = await launch(binary, options);
    context.port = processHandle.port;
  });
  after(async () => {
    try {
      await processHandle?.close();
    } finally {
      try { await upstream?.close(); }
      finally { if (home) await rm(home, {recursive: true, force: true}); }
    }
  });
  for (const check of checks) check(context);
  // A Hemium integration case, separate from the pinned upstream assertions.
  it('keeps dialogs and custom state local to each overlapping session', async () => {
    const open = new Set();
    const call = async (method, path, body, status = 200) => {
      const response = await http(method, processHandle.base + path, body, {throwOnError: false});
      assert.equal(response.status, status, JSON.stringify(response.data));
      return response.data.value;
    };
    async function create() {
      const {sessionId} = await call('POST', '/session', {capabilities: {alwaysMatch: {
        platformName: 'Fake', 'appium:app': xml, 'appium:deviceName': 'Commodore 64',
      }}});
      assert.ok(sessionId);
      const path = '/session/' + encodeURIComponent(sessionId);
      assert.ok(!open.has(path));
      open.add(path);
      return path;
    }
    async function close(path) {
      await call('DELETE', path);
      open.delete(path);
    }
    async function clean(path) {
      assert.equal((await call('GET', path + '/alert/text', undefined, 404)).error, 'no such alert');
      assert.equal(await call('GET', path + '/fakedriver'), null);
    }
    try {
      const first = await create();
      await call('POST', first + '/fakedriver', {thing: 'first'});
      const element = await call('POST', first + '/element', {using: 'id', value: 'AlertButton'});
      await call('POST', first + '/element/' + encodeURIComponent(element['element-6066-11e4-a52e-4f735466cecf']) + '/click', {});
      const second = await create();
      await clean(second);
      await call('POST', second + '/fakedriver', {thing: 'second'});
      assert.equal(await call('GET', first + '/alert/text'), 'Fake Alert');
      await close(first);
      assert.equal((await call('GET', first + '/fakedriver', undefined, 404)).error, 'invalid session id');
      await clean(await create());
      assert.equal(await call('GET', second + '/fakedriver'), 'second');
    } finally {
      for (const path of open) await close(path);
    }
  });
});
