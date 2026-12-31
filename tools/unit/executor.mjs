import {EventEmitter, once} from 'node:events';
import {loadSuite} from '../suites.mjs';
import {objectTable} from './environment.mjs';

// A private event bus for the upstream EventEmitter fixtures. Nothing
// subscribes to live diagnostic channels or imports a network library.
function connectionFixtures(invoke) {
  const bus = new EventEmitter();
  const topic = 'undici:client:connected';
  class TLSSocket extends EventEmitter {}
  const diagnosticsChannel = {
    channel: name => ({publish: value => bus.emit(name, value)}),
  };
  function pinServerCertificate(expected) {
    let state = {expected};
    const records = [];
    const subscriptions = new Map();
    let nextSource = 0;
    // Send opaque fixture identities only. The native observer decides
    // which connections can register further identities.
    function identify(value) {
      if (!value?.length) return 0;
      const index = records.findIndex(record => record.equals(value));
      return index < 0 ? records.push(value) : index + 1;
    }
    function connected(message) {
      const socket = message?.socket instanceof TLSSocket ? message.socket : undefined;
      const source = socket ? ++nextSource : 0;
      const observation = invoke('connection', state, source, identify(socket?.getSession()),
        socket?.getPeerCertificate().fingerprint256 ?? '');
      state = observation.state;
      if (observation.action === 'reject') socket.destroy();
      if (observation.action === 'observe') {
        const remember = value => {
          state = invoke('remember', state, source, identify(value)).state;
        };
        socket.on('session', remember);
        subscriptions.set(socket, remember);
      }
    }
    bus.on(topic, connected);
    function unsubscribe() {
      bus.off(topic, connected);
      for (const [socket, remember] of subscriptions) socket.off('session', remember);
      subscriptions.clear();
      records.length = 0;
    }
    return Object.assign(unsubscribe, {sawPinnedConnection: () => invoke('matched', state)});
  }
  return {diagnosticsChannel, TLSSocket, pinServerCertificate};
}

// Only the four console samples in the digest-checked upstream spec become
// callbacks in this test module. The input to run() is a lookup key. No
// arbitrary string is interpreted, and no script text goes to the Blood host.
async function consoleFixtures(source, invoke) {
  const literals = [...source.matchAll(/await run\(\x60([^\x60]*)\x60\)/g)].map(m => m[1]);
  if (new Set(literals).size !== 4) throw new Error('Unexpected console fixture selection');
  const entries = literals.map(body => '[' + JSON.stringify(body) + ', (console) => {' + body + '}]');
  const fixtures = await loadSuite('hemium:console-fixtures', 'export default new Map([' + entries.join(',') + ']);');
  return async function run(script) {
    const callback = fixtures.get(script);
    if (!callback) throw new Error('Expected a pinned log fixture');
    const entries = [];
    const console = Object.fromEntries(['log', 'warn', 'error'].map(level => [level, (...args) => {
      for (const value of args) {
        let graph;
        try {
          // JSON serialization consults toJSON before enumerating an object.
          if (value !== null && typeof value === 'object') Reflect.get(value, 'toJSON');
          graph = objectTable(value);
        } catch {
          entries.push({level, nodes: [{kind: 'inaccessible'}]});
          continue;
        }
        const {nodes, values} = graph;
        for (const [i, node] of nodes.entries()) {
          if (['number', 'boolean', 'bigint'].includes(node.kind)) node.text = String(values[i]);
        }
        entries.push({level, nodes});
      }
    }]));
    const result = callback(console);
    return invoke('scriptLogs', entries, result);
  };
}

export default async function register({pinned, invoke}) {
  const host = await pinned('execute-driver-plugin/test/unit/host.spec.ts',
    '67e0dfd139fceda58c68c96e5f1d7945cee1a6e32783dedaaad35462315688b6');
  const options = await pinned('execute-driver-plugin/test/unit/child-env.spec.ts',
    '58c04647ddde579726ffcd5c3c5c17d3a3963755b22ad316688cfe6358e3face');
  const child = await pinned('execute-driver-plugin/test/unit/execute-child.spec.ts',
    'f096d10cd97d38badab8f8f23919b5ec3b236920f3ff9487b506e9e5adba0d87');
  const plugin = await pinned('execute-driver-plugin/test/unit/plugin.spec.ts',
    '2d1244076f50fd20ba832c9eadf055d979d2f05bb2dece699c5c58d8d5710cb7');

  // Local parameters shadow the Node globals. The options suite changes only
  // this empty, ordinary object, including when simulating the Windows host.
  const sample = {env: Object.create(null), execArgv: [], platform: 'linux'};
  const channels = Object.create(null);
  const cases = child(68, 114);
  const runFixture = await consoleFixtures(cases, invoke);
  const run = await loadSuite('hemium:unit-executor', `
${options(1, 2)}
${plugin(3, 3)}
export default function register({process, cp, ExecuteDriverPlugin, run, isLocalServerHost,
    connectHost, childForkOptions, coerceScriptResult,
    diagnosticsChannel, TLSSocket, pinServerCertificate}) {
  ${host(6, 50)}
  ${options(6, 116)}
  ${child(12, 33)}
  ${child(35, 35)}
    ${cases}
  ${child(116, 166)}
  ${plugin(10, 334)}
}
`);

  // Only the upstream EventEmitter fixture can provide a channel. No
  // process module is imported. No script is inspected, sent or evaluated.
  const defaults = invoke('defaults');
  class ExecuteDriverPlugin {
    async executeDriverScript(_next, driver, _script, type = defaults.script_type, timeoutMs = defaults.timeout_ms) {
      const enabled = driver.isFeatureEnabled(defaults.feature);
      const {server} = driver;
      const {payload, forkOptions} = invoke('driverOptions', {
        host: driver.serverHost, port: driver.serverPort, path: driver.serverPath,
        secure: server?.isSecure(), bound: server?.address()?.address,
        fingerprint: server?.tlsCertificateFingerprint,
      }, sample.env, sample.execArgv, sample.platform, {
        enabled, type, sessionId: driver.sessionId, caps: driver.caps, timeoutMs,
      });
      const events = channels.fork(undefined, [], forkOptions);
      const controller = new AbortController();
      const listen = {signal: controller.signal};
      let timer;
      try {
        const result = Promise.race([
          once(events, 'message', listen).then(([message]) => ({message})),
          once(events, 'exit', listen).then(([code, signal]) => ({code, signal})),
          new Promise(resolve => {
            timer = setTimeout(() => resolve({elapsed: timeoutMs}), timeoutMs);
          }),
        ]);
        events.send(payload);
        return invoke('notification', await result, timeoutMs).success;
      } finally {
        clearTimeout(timer);
        controller.abort();
        if (events.connected) events.disconnect();
        if (events.exitCode === null) events.kill();
      }
    }
  }

  run({
    process: sample, cp: channels, ExecuteDriverPlugin, run: runFixture,
    ...connectionFixtures(invoke),
    isLocalServerHost: invoke.bind(null, 'isLocalServerHost'),
    connectHost(name, server) {
      let result = invoke('connectHost', name);
      if (result.requestAddress) result = invoke('connectHost', name, server?.address());
      return result.host;
    },
    childForkOptions(name) {
      return invoke('childForkOptions', name, sample.env, sample.execArgv, sample.platform);
    },
    coerceScriptResult(value) {
      // Preserve reference identities rather than serializing a cyclic
      // input directly. Scalar payloads are needed beyond object sizing.
      const {nodes, values} = objectTable(value);
      for (const [index, node] of nodes.entries()) {
        if (node.kind === 'number' || node.kind === 'boolean') node.text = JSON.stringify(values[index]);
      }
      return invoke('coerceScriptResult', nodes);
    },
  });
}
