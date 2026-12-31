// One deterministic scenario per HTTP route, run independently against the
// published Appium server and the native Hemium server using the same XML.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compare, report} from './reference.mjs';
import {http} from './suites.mjs';

const table = await readFile(new URL('../src/route_table.blood', import.meta.url), 'utf8');
const routes = table.split('\n').filter(line => /^(GET|POST|DELETE) \//.test(line)).map(line => {
  const [method, pattern, command, params, , scope] = line.split(' ');
  return {method, pattern, command, params: JSON.parse(params) ?? {}, scope};
});
assert.equal(routes.filter(r => r.scope === 'core').length, 131);
assert.equal(routes.length, 136);
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';
const locator = {using: 'id', value: 'input'};
const child = {using: 'id', value: 'li'};
const app = {appId: 'test.example'};
const samples = {
  timeouts: {implicit: 0}, setUrl: {url: 'about:blank'}, setWindow: {handle: '1'},
  setFrame: {id: null}, setWindowRect: {width: 400, height: 852},
  findElement: locator, findElements: locator, findElementFromElement: child, findElementsFromElement: child,
  findElementFromShadowRoot: locator, findElementsFromShadowRoot: locator, setValue: {text: 'Hemium'},
  execute: {script: 'fake: addition', args: [{num1: 7, num2: 8}]},
  executeAsync: {script: 'fake: getThing', args: []}, setCookie: {cookie: {name: 'sample', value: 'value'}},
  performActions: {actions: [{type: 'none', id: 'idle', actions: [{type: 'pause', duration: 0}]}]},
  setAlertText: {text: 'message'}, setOrientation: {orientation: 'PORTRAIT'}, setRotation: {x: 0, y: 0, z: 0},
  setContext: {name: 'NATIVE_APP'}, updateSettings: {settings: {sample: true}},
  getLogEvents: {type: 'hemium:check'}, logCustomEvent: {vendor: 'hemium', event: 'check'},
  activateApp: app, terminateApp: app, queryAppState: app, removeApp: app, isAppInstalled: app,
  installApp: {appPath: 'example.apk'}, pushFile: {path: 'test.txt', data: 'dGVzdA=='},
  pullFile: {path: 'test.txt'}, pullFolder: {path: 'data'},
  setPermissions: {descriptor: {name: 'geolocation'}, state: 'prompt'}, setDevicePosture: {posture: 'continuous'},
  createVirtualSensor: {type: 'accelerometer'}, updateVirtualSensorReading: {reading: {x: 1, y: 1, z: 1}},
  addVirtualAuthenticator: {protocol: 'ctap2', transport: 'usb'}, setUserAuthVerified: {isUserVerified: false},
  setSPCTransactionMode: {mode: 'autoReject'}, fedCMSelectAccount: {accountIndex: 0},
  fedCMClickDialogButton: {dialogButton: 'ConfirmIdpLoginContinue'}, fedCMSetDelayEnabled: {enabled: false},
  createVirtualPressureSource: {type: 'cpu'}, updateVirtualPressureSource: {sample: 'nominal'},
  setGlobalPrivacyControl: {gpc: true}, generateTestReport: {message: 'test'}, getLog: {type: 'actions'},
  executeCdp: {cmd: 'Browser.getVersion', params: {}}, setRPHRegistrationMode: {mode: 'autoReject'},
  setStorageAccess: {blocked: true, origin: 'https://example.test'}, setFakeThing: {thing: 'test'},
};
// The virtual credential creation route deliberately receives an incomplete
// body. No credential material is supplied or created in this fixture.
function bodyFor({method, command, params}) {
  if (method !== 'POST') return undefined;
  if (command === 'addAuthCredential') return {};
  const body = samples[command] ?? {};
  for (const key of params.required ?? []) {
    if (Array.isArray(key)) continue;
    assert.ok(Object.hasOwn(body, key), 'Missing sample for ' + command + '.' + key);
  }
  return body;
}

async function exercise(base, capabilities) {
  const results = new Map();
  async function call(method, path, body) {
    const {status, data} = await http(method, base + path, body, {throwOnError: false});
    assert.ok(Object.hasOwn(data, 'value'), method + ' ' + path);
    if (status >= 400) {
      assert.equal(typeof data.value?.error, 'string');
      return {status, error: data.value.error};
    }
    return {status, value: data.value};
  }
  const created = await call('POST', '/session', {capabilities: {alwaysMatch: capabilities}});
  assert.equal(created.status, 200);
  const id = created.value.sessionId;
  assert.ok(id);
  const session = '/session/' + encodeURIComponent(id);
  const aliases = new Map([[id, 'session']]);
  const key = route => route.method + ' ' + route.pattern;
  const save = (route, result) => results.set(key(route), result);
  async function element(value) {
    const response = await call('POST', session + '/element', {using: 'id', value});
    assert.equal(response.status, 200);
    const remote = response.value[ELEMENT];
    assert.equal(typeof remote, 'string');
    aliases.set(remote, value);
    return remote;
  }
  try {
    const input = await element('input');
    const list = await element('lv');
    const alert = await element('AlertButton');
    for (const route of routes) {
      const {command, method, pattern} = route;
      if (command === 'deleteSession') continue;
      if (command === 'createSession') { save(route, created); continue; }
      if (command.endsWith('Alert') || command.endsWith('AlertText')) {
        const opened = await call('POST', session + '/element/' + encodeURIComponent(alert) + '/click', {});
        assert.equal(opened.status, 200);
      }
      const args = {
        sessionId: id, elementId: command.endsWith('FromElement') ? list : input, name: 'name',
        shadowId: 'missing', propertyName: 'color', vendor: 'goog', sensorType: 'accelerometer',
        pressureSourceType: 'cpu', authenticatorId: 'missing', credentialId: 'missing',
      };
      const path = pattern.replace(/:(\w+)/g, (_, name) => {
        assert.ok(Object.hasOwn(args, name), name);
        return encodeURIComponent(args[name]);
      });
      const result = await call(method, path, bodyFor(route));
      save(route, result);
      if (command.endsWith('AlertText')) await call('POST', session + '/alert/dismiss', {});
    }
  } finally {
    save(routes.find(route => route.command === 'deleteSession'), await call('DELETE', session));
  }
  assert.equal(results.size, routes.length);
  function normalize(value) {
    if (Array.isArray(value)) return value.map(normalize);
    if (!value || typeof value !== 'object') return value;
    const data = {};
    for (const [name, v] of Object.entries(value)) {
      if (name === 'sessionId' || name === 'id' && v === id) {
        assert.equal(v, id);
        data[name] = 'session';
      } else if (name === ELEMENT || name === 'ELEMENT') {
        if (!aliases.has(v)) aliases.set(v, 'element' + aliases.size);
        data[name] = aliases.get(v);
      } else data[name] = normalize(v);
    }
    return data;
  }
  for (const route of routes) {
    const response = results.get(key(route));
    if (response.error) continue;
    if (route.command === 'getStatus') {
      assert.equal(typeof response.value.build?.version, 'string');
      assert.equal(typeof response.value.message, 'string');
      response.value = {ready: response.value.ready};
    }
    if (route.command === 'getAppiumSessions') {
      assert.equal(response.value.length, 1);
      for (const item of response.value) {
        assert.ok(Number.isSafeInteger(item.created) && Math.abs(Date.now() - item.created) < 60000);
        item.created = 0;
      }
    }
    if (route.command === 'getLog' && Array.isArray(response.value)) {
      for (const item of response.value) {
        if (typeof item.timestamp === 'number') item.timestamp = 0;
      }
    }
    response.value = normalize(response.value);
  }
  return results;
}

const args = process.argv.slice(2);
const strict = args.includes('--strict-fake');
// Keep inputs symmetric. Appium passes this extension capability through
// while Hemium selects its compatibility profile for just this session.
const {expected, actual} = await compare(args.filter(arg => arg !== '--strict-fake'),
  (base, caps) => exercise(base, strict ? {...caps, 'appium:strictFake': true} : caps));
const entries = routes.map(({method, pattern, scope}) => ({key: method + ' ' + pattern, scope}));
if (strict) {
  for (const {key} of entries) assert.deepEqual(actual.get(key), expected.get(key), key);
  console.log('HTTP strict Fake', entries.length, 'matching responses');
} else {
  await report('HTTP', entries, expected, actual);
}
