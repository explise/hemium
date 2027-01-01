// Exercise the pinned driver's actual command queue and router with an isolated
// device fixture. No Apple runtimes, hardware or audio inputs are used here.
import assert from 'node:assert/strict';
import {mkdir, writeFile, mkdtemp, readFile, rm, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve, join} from 'node:path';
import {once, EventEmitter} from 'node:events';
import {createServer} from 'node:net';
import {spawn} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {startDriver} from './driver-host.mjs';
import {adapter, handlers, runtimeLoader} from './ios-services.mjs';

const [prefix, binary] = process.argv.slice(2);
const udid = '12345678-1234-1234-1234-123456789ABC';
const load = runtimeLoader(resolve(prefix, 'node_modules/appium-xcuitest-driver'));
const groups = JSON.parse(
  (await readFile(new URL('../src/ios_registry.blood', import.meta.url), 'utf8')).split('"""')[3],
);
assert.deepEqual(
  Object.keys(handlers).sort(),
  [
    ...Object.keys(groups).filter((key) => groups[key].startsWith('mac-')),
    'getLog',
    'getLogTypes',
    'submit',
  ].sort(),
);
const scratch = await mkdtemp(join(tmpdir(), 'hemium-device-'));
let active,
  service,
  child,
  session = '',
  port;
let enrolled = false,
  recording = false;
const invoked = new Set();
const events = new EventEmitter();
events.getLogs = async () => [{message: 'hello'}];
const device = {
  udid,
  getAppContainer: async () => scratch,
  enrollBiometric: async (value) => {
    enrolled = value;
  },
  isBiometricEnrolled: async () => enrolled,
  getPermission: async (bundle, service) => bundle + '/' + service,
  pushNotification: async (payload) => assert.equal(payload['Simulator Target Bundle'], 'example.app'),
  shake: async () => {},
  sendBiometricMatch: async (match, type) => {
    assert.equal(match, false);
    assert.equal(type, 'faceId');
  },
  clearKeychains: async () => {},
  configureLocalization: async ({language}) => language.skipSyncUiDialogTranslation,
  updateSafariSettings: async (prefs) => assert.equal(prefs.test, true),
  addCertificate: async (data, opts) => {
    assert.equal(data, 'abc');
    assert.equal(opts.isRoot, false);
  },
};
const wrap = adapter({udid, wda: 8100, load});
function fake(Driver, ...rest) {
  class Fixture extends Driver {
    async createSession(caps) {
      assert.equal(caps.alwaysMatch['appium:webDriverAgentUrl'], 'http://127.0.0.1:8100');
      active = this;
      this._device = device;
      this._wda = {jwproxy: {sessionId: 'fixture-wda'}};
      this.sessionId = 'fixture-runtime';
      this.opts = {bundleId: 'example.app', platformName: 'iOS', udid};
      this.logs = {syslog: events};
      return [this.sessionId, {platformName: 'iOS'}];
    }
    async deleteSession() {
      this.sessionId = null;
      active = undefined;
    }
    isSimulator() {
      return true;
    }
    isRealDevice() {
      return false;
    }
    async executeCommand(cmd, ...args) {
      if (cmd === 'execute' && args[0]?.startsWith('hemium: ')) invoked.add(args[0].slice(8));
      return super.executeCommand(cmd, ...args);
    }
    async getContexts() {
      return [{id: 'NATIVE_APP'}];
    }
    async proxyCommand(path) {
      if (path === '/wda/apps/terminate') return true;
      if (path === '/wda/video') return recording ? {uuid: 'recording'} : null;
      if (path === '/wda/video/start') return {uuid: 'started'};
      throw Error('Unexpected WDA call ' + path);
    }
  }
  return wrap(Fixture, ...rest);
}
async function call(path, body, verb = 'POST', ok = true) {
  const response = await fetch('http://127.0.0.1:' + port + session + path, {
    method: verb,
    headers: {'content-type': 'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const {value} = await response.json();
  if (!ok) {
    assert.doesNotMatch(
      value?.message ?? '',
      /is not a function|is not defined|Cannot read properties|Cannot find module|is not a constructor/,
    );
  }
  assert.equal(response.ok, ok, JSON.stringify(value)?.slice(0, 550));
  return value;
}
const mobile = (name, options = {}, ok = true) =>
  call('/execute/sync', {script: 'mobile: ' + name, args: [options]}, 'POST', ok);
try {
  service = await startDriver(prefix, 'appium-xcuitest-driver', 0, fake);
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  child = spawn(
    resolve(binary),
    [
      '--port',
      String(port),
      '--ios-wda-port',
      '8100',
      '--ios-simulator',
      udid,
      '--ios-services-port',
      String(service.address().port),
    ],
    {stdio: 'inherit'},
  );
  for (let n = 0; n < 50; n++) {
    try {
      await call('/status', undefined, 'GET');
      break;
    } catch {
      await wait(60);
    }
  }
  const {sessionId, capabilities} = await call('/session', {
    capabilities: {
      alwaysMatch: {
        platformName: 'iOS',
        'appium:automationName': 'XCUITest',
        'appium:udid': udid,
        webSocketUrl: true,
      },
    },
  });
  session = '/session/' + sessionId;
  assert(!capabilities['hemium:wdaId']);
  assert.equal(new URL(capabilities.webSocketUrl).port, String(port));
  await mobile('enrollBiometric');
  assert.equal(await mobile('isBiometricEnrolled'), true);
  await call('/appium/simulator/toggle_touch_id_enrollment', {enabled: false});
  assert.equal(await mobile('isBiometricEnrolled'), false);
  await mobile('pushNotification', {bundleId: 'example.app', payload: {aps: {alert: 'Hi'}}});
  assert.equal(
    await mobile('getPermission', {bundleId: 'example.app', service: 'camera'}),
    'example.app/camera',
  );
  assert.deepEqual(await mobile('getContexts'), [{id: 'NATIVE_APP'}]);
  await call('/appium/device/shake', {});
  assert((await call('/log/types', undefined, 'GET')).includes('syslog'));
  const remotePath = '@example.app/Documents/a.txt',
    payload = Buffer.from('sample').toString('base64');
  await mobile('pushFile', {remotePath, payload});
  assert.equal(await mobile('pullFile', {remotePath}), payload);
  assert((await mobile('pullFolder', {remotePath: '@example.app/Documents/'})).startsWith('UEs'));
  await symlink(tmpdir(), join(scratch, 'outside'));
  await mobile('pullFile', {remotePath: '@example.app/outside/escape'}, false);
  await mobile('deleteFile', {remotePath});
  await mobile('deleteFolder', {remotePath: '@example.app/Documents/'});
  assert.equal((await mobile('startXCTestScreenRecording')).uuid, 'started');
  recording = true;
  assert.equal((await mobile('getXCTestScreenRecordingInfo')).uuid, 'recording');
  recording = false;
  await mobile('stopXCTestScreenRecording', {}, false);
  assert((await mobile('getMediaStreamCapabilities')).kinds.includes('jpeg'));
  await mobile('stopMediaStream', {streamId: 'missing'}, false);
  await mobile('sendBiometricMatch', {type: 'faceId', match: false});
  await mobile('clearKeychains');
  await mobile('updateSafariPreferences', {preferences: {test: true}});
  assert.equal(await mobile('configureLocalization', {language: {name: 'English'}}), true);
  await mobile('installCertificate', {content: 'YWJj', isRoot: false});
  assert.deepEqual(await call('/log', {type: 'syslog'}), [{message: 'hello'}]);
  await mobile('startLogsBroadcast');
  try {
    const stream = new WebSocket('ws://127.0.0.1:' + port + '/ws' + session + '/appium/device/syslog');
    await once(stream, 'open', {signal: AbortSignal.timeout(4000)});
    for (let i = 0; i < 30 && !events.listenerCount('output'); i++) await wait(50);
    const received = once(stream, 'message', {signal: AbortSignal.timeout(3500)});
    events.emit('output', {message: 'syslog-test'});
    assert.equal((await received)[0].data, 'syslog-test');
    stream.close();
  } finally {
    await mobile('stopLogsBroadcast');
  }
  await mkdir(join(scratch, 'en.lproj'));
  await writeFile(
    join(scratch, 'en.lproj', 'Localizable.strings'),
    '<?xml version="1.0"?><plist version="1.0"><dict><key>Sample</key><string>Hello</string></dict></plist>',
  );
  assert.equal((await mobile('getAppStrings', {language: 'en'})).Sample, 'Hello');
  assert.equal(await mobile('clearApp', {bundleId: 'example.app'}), true);
  await mobile('stopNetworkMonitor');
  await mobile('stopSystemMonitor');
  await mobile('stopAutomationSession');
  for (const [name, opts] of Object.entries({
    startAudioRecording: {audioInput: 'default'},
    startPerfRecord: {},
    stopPerfRecord: {},
    enableConditionInducer: {conditionID: 'test', profileID: 'test'},
    disableConditionInducer: {},
    startSystemMonitor: {},
    performIndigoHidEvent: {name: 'home'},
    listApps: {},
    killApp: {bundleId: 'example.app'},
    sendMemoryWarning: {bundleId: 'example.app'},
    removeCertificate: {name: 'none'},
    runXCTest: {testRunnerBundleId: 'one', appUnderTestBundleId: 'two', xctestBundleId: 'three'},
    listXCTestBundles: {},
    startAutomationSession: {},
    calibrateWebToRealCoordinatesTranslation: {},
  }))
    await mobile(name, opts, false);
  await call('/element/button/submit', {}, 'POST', false);
  await mobile('stopScreenRecording');
  await mobile('stopAudioRecording');
  await mobile('startMediaStream', {kind: 'bad'}, false);
  await mobile('startScreenRecording', {videoFilters: 'movie=/etc/hosts'}, false);
  await mobile('listCertificates', {}, false);
  await mobile('startNetworkMonitor', {}, false);
  await mobile('listConditionInducers', {}, false);
  await mobile('installXCTestBundle', {xctestApp: '/tmp/untrusted.app'}, false);
  await mobile('stopScreenRecording', {remotePath: 'http://invalid.example/'}, false);
  const ws = new WebSocket(capabilities.webSocketUrl);
  const next = async () =>
    JSON.parse((await once(ws, 'message', {signal: AbortSignal.timeout(4500)}))[0].data);
  await once(ws, 'open', {signal: AbortSignal.timeout(4500)});
  ws.send(JSON.stringify({id: 1, method: 'session.subscribe', params: {events: ['appium:mediaStream']}}));
  const reply = await next();
  assert.equal(reply.type, 'success', JSON.stringify(reply));
  active.eventEmitter.emit('bidiEvent', {method: 'appium:mediaStream.units', params: {streamId: 'one'}});
  assert.equal((await next()).params.streamId, 'one');
  ws.send(
    JSON.stringify({
      id: 2,
      method: 'session.unsubscribe',
      params: {subscriptions: [reply.result.subscription]},
    }),
  );
  assert.equal((await next()).type, 'success');
  ws.close();
  assert.deepEqual(
    Object.keys(handlers).filter((name) => !invoked.has(name)),
    [],
  );
  await call('', undefined, 'DELETE');
  session = '';
  assert.equal(active, undefined);
  console.log('Hemium device host checks passed with simulated Apple APIs');
} finally {
  if (session) await call('', undefined, 'DELETE').catch(() => {});
  if (child && child.exitCode === null && child.signalCode === null) {
    const exit = once(child, 'exit');
    child.kill();
    await exit;
  }
  await service?.close();
  await rm(scratch, {recursive: true, force: true});
}
