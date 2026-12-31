// Run HTTP-facing tests from Appium's umbrella-driver and plugin suites.
// A digest check pins the exact line ranges before Node loads any source.
// Replace installation, server startup and the transport helpers. Never patch
// an assertion or supply a simulated answer from the server under test.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {registerHooks} from 'node:module';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {after, before, describe} from 'node:test';
import {pathToFileURL} from 'node:url';
import {launch} from './loopback.mjs';

const [checkout, binary, dependencies] = process.argv.slice(2);
if (!dependencies) throw new Error('usage: node tools/upstream-server.mjs APPIUM_CHECKOUT HEMIUM_BINARY WDIO_PREFIX');
const packages = resolve(checkout, 'packages');
const lib = resolve(dependencies, 'node_modules/webdriverio');
assert.equal(JSON.parse(await readFile(resolve(lib, 'package.json'))).version, '10.3.0');
const {remote} = await import(pathToFileURL(resolve(lib, 'build/node.js')).href);
async function pinned(relative, hash) {
  const path = resolve(packages, relative);
  const bytes = await readFile(path);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, relative);
  const lines = bytes.toString('utf8').split('\n');
  return (first, last) => lines.slice(first - 1, last).join('\n');
}
const xml = resolve(packages, 'fake-driver/test/fixtures/app.xml');
await pinned('fake-driver/test/fixtures/app.xml', '2215caaaba1605e09a7913522330e51def21d51eb1d994a7cf718526e1300d25');
const helper = await pinned('appium/test/helpers.ts', '856abe74bd73019d44e16f67a80c631fefecf687ac599a7a272353bb52d2472e');
const driver = await pinned('appium/test/e2e/driver.e2e.spec.ts', '3b2718dd27beb9920b96e0e13ee9d117a2722d67a0adff54f32e7b4093a0377e');
const plugin = await pinned('appium/test/e2e/plugin.e2e.spec.ts', 'd95c75a842ec17e7d74b82c4507fec8fb615448ea744d6ece62865f87ba6f1c1');

// driver:416-450 stubs a Node class prototype. Lines 569-574 inspect
// FakeDriver.newBidiEvents directly. Exercise the clock separately over the wire.
// The SSL and in-process log sink suites use a different server lifecycle.
const source = `
import assert from 'node:assert/strict';
import {after, afterEach, before, beforeEach, describe, it} from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
${helper(62, 84)}
export default function register({appiumServer, getHome, ports, wdOpts, wdio, httpGet, httpPost, httpDelete, xml}) {
  let appiumHome;
  before(() => { appiumHome = getHome(); });
  const TEST_FAKE_APP = xml;
  const TEST_HOST = '127.0.0.1';
  const W3C_PREFIXED_CAPS = wdOpts.capabilities;
  const removeAppiumPrefixes = obj => Object.fromEntries(Object.entries(obj).map(([k,v]) => [k.replace(/^appium:/, ''), v]));
  let port, testServerBaseUrl, testServerBaseSessionUrl;
  ports.update = server => {
    port = wdOpts.port = server.port;
    testServerBaseUrl = server.base;
    testServerBaseSessionUrl = server.base + '/session';
  };
  const baseServerArgs = {address: TEST_HOST, usePlugins: ['fake'], useDrivers: ['fake']};
  function createServer() {
    let instance;
    return {
      setup: async args => { instance = await appiumServer({...defaults, ...args}); },
      teardown: async () => { await instance?.close(); }
    };
  }
  let defaults = {};
  describe('Appium driver assertions', {concurrency: 1}, function () {
    ${driver(34, 40)}
    ${driver(124, 415)}
    ${driver(452, 568)}
    it('delivers a subscribed driver clock event', async function () {
      await driver.executeScript('fake: startClock', []);
      await assertClockEvent(driver);
    });
    ${driver(576, 662)}
  describe('Appium plugin assertions', {concurrency: 1}, function () {
    before(() => { defaults = baseServerArgs; });
    ${plugin(27, 28)}
    ${plugin(127, 469)}
}
`;

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'hemium:server-suites') return {shortCircuit: true, url: specifier};
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === 'hemium:server-suites') return {shortCircuit: true, format: 'module-typescript', source};
    return next(url, context);
  },
});
let register;
try { register = (await import('hemium:server-suites')).default; }
finally { hooks.deregister(); }

async function http(method, url, body, {throwOnError = true} = {}) {
  assert.equal(new URL(url).hostname, '127.0.0.1');
  const response = await fetch(url, {
    method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000), redirect: 'error',
  });
  const data = await response.json();
  if (!response.ok && throwOnError) throw new Error(`HTTP ${response.status} ${JSON.stringify(data)}`);
  return {status: response.status, data, headers: Object.fromEntries(response.headers)};
}

describe('Hemium with Appium 4.2.0 server suites', {concurrency: 1}, () => {
  const ports = {};
  const wdOpts = {
    hostname: '127.0.0.1', connectionRetryCount: 0, connectionRetryTimeout: 5000, logLevel: 'silent',
    capabilities: {'appium:automationName': 'Fake', 'appium:deviceName': 'Fake', 'appium:app': xml, platformName: 'Fake'},
  };
  const running = new Set();
  let home;
  before(async () => { home = await mkdtemp(resolve(tmpdir(), 'hemium-cli-')); });
  after(async () => {
    try { for (const instance of running) await instance.close(); }
    finally { if (home) await rm(home, {recursive: true, force: true}); }
  });

  async function appiumServer(args) {
    const flags = ['--fixtures', JSON.stringify({[xml]: xml})];
    if (args.basePath) flags.push('--base-path', args.basePath);
    if (args.defaultCapabilities) flags.push('--default-capabilities', JSON.stringify(args.defaultCapabilities));
    if (args.usePlugins) flags.push('--use-plugins', args.usePlugins.join(','));
    if (args.useDrivers) flags.push('--use-drivers', args.useDrivers.join(','));
    if (args.driver) flags.push('--driver-fake-silly-web-server-port', String(args.driver.fake.sillyWebServerPort),
                                '--driver-fake-silly-web-server-host', args.driver.fake.sillyWebServerHost);
    if (args.plugin) flags.push('--plugin-fake-silly-web-server-port', String(args.plugin.fake.sillyWebServerPort),
                                '--plugin-fake-host', args.plugin.fake.host);
    const instance = await launch(binary, flags, args.basePath, {...process.env, APPIUM_HOME: home});
    running.add(instance);
    ports.update(instance);
    return {close: async () => { await instance.close(); running.delete(instance); }};
  }
  describe('HTTP and BiDi', () => {
    register({
      ports, appiumServer, getHome: () => home, wdOpts, wdio: remote, xml,
      httpGet: http.bind(null, 'GET'), httpPost: http.bind(null, 'POST'), httpDelete: http.bind(null, 'DELETE'),
    });
  });
});
