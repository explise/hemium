import {EventEmitter} from 'node:events';
import {stripTypeScriptTypes} from 'node:module';
import {mock} from 'node:test';
import {loadSuite} from '../suites.mjs';
import {baseBidiDriver} from './basebidi.mjs';

// Paired in-memory endpoints for the original spec's FakeUpstream and Client.
// Only the transport lives here. No ports are opened, addresses resolved or
// production TypeScript libraries loaded.
const servers = new Map();
// URL normalizes ws:80 to an empty port. Use the same high range as an ephemeral listener.
let nextPort = 49152;
class WebSocketServer extends EventEmitter {
  port = nextPort++;
  constructor() {
    super();
    servers.set(this.port, this);
    queueMicrotask(() => this.emit('listening'));
  }
  address() { return {port: this.port}; }
  close(done) { servers.delete(this.port); done?.(); }
}

class WebSocket extends EventEmitter {
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  OPEN = WebSocket.OPEN;
  readyState = this.OPEN;
  bufferedAmount = 0;
  constructor(address) {
    super();
    if (!address) return;
    const {port, pathname} = new URL(address);
    const server = servers.get(Number(port));
    if (!server) throw new Error('No in-memory WebSocket peer');
    this.peer = new WebSocket();
    this.peer.peer = this;
    queueMicrotask(() => {
      server.emit('connection', this.peer, {url: pathname});
      this.emit('open');
    });
  }
  send(data, options, callback) {
    if (typeof options === 'function') callback = options;
    const bytes = Buffer.from(data);
    queueMicrotask(() => {
      if (this.peer.readyState === this.OPEN) this.peer.emit('message', bytes, !!options?.binary);
      callback?.();
    });
  }
  close(code = 1000, reason = '') {
    if (this.readyState === WebSocket.CLOSED) return;
    this.readyState = this.peer.readyState = WebSocket.CLOSED;
    for (const endpoint of [this, this.peer]) {
      queueMicrotask(() => endpoint.emit('close', code, Buffer.from(reason)));
    }
  }
  ping() {
    queueMicrotask(() => {
      if (this.peer.readyState !== this.OPEN) return;
      this.peer.emit('ping');
      this.emit('pong');
    });
  }
  terminate() { this.close(1006); }
}

// Map the small test-double surface used in these fixtures to node:test.
const timers = new Set();
function spy(impl = () => {}) {
  const calls = [];
  function fn(...args) { calls.push({args}); return impl.apply(this, args); }
  return Object.defineProperties(fn, {
    callCount: {get: () => calls.length},
    firstCall: {get: () => calls[0]},
  });
}
const sinon = {
  spy,
  stub(object, key) {
    const original = object?.[key];
    return {
      returns(value) { return spy(() => value); },
      callsFake(fn) { object[key] = fn; return this; },
      restore() { object[key] = original; },
    };
  },
  useFakeTimers({toFake}) {
    mock.timers.enable({apis: toFake.filter(name => !name.startsWith('clear')), now: Date.now()});
    return {
      async tickAsync(ms) {
        mock.timers.tick(ms);
        await new Promise(resolve => setImmediate(resolve));
      },
      restore: () => sinon.restore(),
    };
  },
  restore() {
    for (const cancel of timers) cancel();
    mock.timers.reset();
  },
};

const BIDI_EVENT_NAME = 'bidiEvent';
const logger = {debug() {}, warn() {}, error() {}, info() {}};
const declarations = extensions => extensions.map(extension => extension?.constructor?.newBidiEvents);

class BidiUpstreamError extends Error {
  constructor(code, message, stacktrace) {
    super(message);
    this.code = code;
    this.upstreamStacktrace = stacktrace;
  }
}

export function createBindings(invoke, invokeFor) {
  const sources = new WeakMap();
  const connections = new WeakMap();
  let nextConsumer = 1;
  const channelKeyOf = driver => invoke('key', driver.bidiProxyChannelKey) || undefined;

  class BaseDriver extends baseBidiDriver(invokeFor) {
    log = logger;
    newCommandTimeoutMs = 0;
    idle(op, elapsed) {
      if (!this.newCommandTimeoutMs) return;
      clearTimeout(this.timer);
      const {state, delay} = invoke('idle', this.idleState, {
        op, elapsed, timeout: this.newCommandTimeoutMs, session: this.sessionId,
      });
      this.idleState = state;
      this.sessionId = state.session_id || null;
      if (delay) this.timer = setTimeout(() => this.idle('tick', delay), delay);
      this.timer?.unref?.();
    }
    async startNewCommandTimeout() { this.idle('start'); }
    async clearNewCommandTimeout() { clearTimeout(this.timer); }
    async executeCommand() { this.idle('activity'); }
  }
  class BasePlugin { eventEmitter = new EventEmitter(); log = logger; }

  class BidiUpstreamChannel {
    callbacks = new Map();
    next = 0;
    constructor(upstream, sendUpstream, sendClient, driver, key) {
      Object.assign(this, {sendUpstream, sendClient, driver, key});
      upstream.on('message', (bytes, binary) => {
        if (binary) this.sendClient(bytes, {binary});
        else this.step('receive', bytes.toString());
      });
      upstream.on('close', () => this.step('close'));
    }
    channelOf(frame) { return invoke('channelOf', this.key, frame) ?? undefined; }
    tag(frame, channel) { return invoke('tag', this.key, frame, channel); }
    releaseClientCommands() { this.step('release'); }
    forward(bytes, onResponse, complete) {
      return this.request('forward', bytes.toString(), onResponse, undefined, complete);
    }
    execute(method, params, onResponse, channel) {
      return this.request('execute', JSON.stringify({method, params}), onResponse, channel);
    }
    request(op, raw, onResponse, channel, complete) {
      const token = ++this.next;
      const callback = Promise.withResolvers();
      this.callbacks.set(token, {...callback, onResponse, complete});
      this.driver.idle('suspend');
      this.step(op, raw, token, !!(onResponse || complete), channel);
      return callback.promise;
    }
    step(op, raw, token, observe, channel) {
      const {state, effects} = invoke('channel', this.state, {op, raw, token, observe, channel, key: this.key});
      this.state = state;
      for (const effect of effects) {
        if (effect.op === 'send') { this.sendUpstream(effect.data); continue; }
        if (effect.op === 'client') { this.sendClient(effect.data, {binary: false}); continue; }
        const task = this.callbacks.get(effect.token);
        this.callbacks.delete(effect.token);
        this.driver.idle('resume');
        if (effect.op === 'reject') {
          task.reject(new Error(effect.data));
          continue;
        }
        const response = effect.data && JSON.parse(effect.data);
        if (response?.type === 'success') {
          try { task.onResponse?.(response.result); } catch (error) { this.driver.log.warn(error); }
        }
        task.complete?.(response);
        if (effect.op === 'answer' && response.type === 'error') {
          task.reject(new BidiUpstreamError(response.error, response.message, response.stacktrace));
        } else task.resolve(response?.result);
      }
    }
  }

  function startEventDelivery({ws, driver, plugins, send, guard, subscriptions, onDispose}) {
    const removals = [];
    const consumer = String(nextConsumer++);
    let gate;
    function publish(source, event, ready) {
      const result = invoke('publish', gate, sources.get(driver), {
        consumer, ready, event, subscriptions: driver.bidiEventSubs,
        channels: subscriptions?.channelsOf(event?.method, event?.context),
        wanted: subscriptions?.hasSubscription(event?.method),
        buffered: ws.bufferedAmount, limit: guard.limit,
      });
      gate = result.gate;
      sources.set(driver, result.source);
      const {debug, warning, frames, signals, dispose} = result.out;
      if (debug) source.log.debug(debug);
      if (warning) source.log.warn(warning);
      for (const data of signals) {
        try { source.eventEmitter.emit('bidiBackpressure', JSON.parse(data)); }
        catch (error) { source.log.warn(error); }
      }
      for (const frame of frames) send(frame);
      if (dispose) {
        for (const remove of removals) remove();
        guard.dispose();
        onDispose?.();
      }
    }
    const dispose = () => publish(driver, undefined, WebSocket.CLOSED);
    for (const source of [driver, ...plugins]) {
      if (!source.eventEmitter) continue;
      const listener = event => {
        if (guard.checkBuffer()) publish(source, event, ws.readyState);
        else dispose();
      };
      source.eventEmitter.on(BIDI_EVENT_NAME, listener);
      removals.push(() => source.eventEmitter.off(BIDI_EVENT_NAME, listener));
    }
    ws.once('close', dispose);
    removals.push(() => ws.off('close', dispose));
    return dispose;
  }

  function createGuard(ws, options) {
    let state, heartbeat, timer;
    function cancel() {
      clearInterval(heartbeat);
      clearTimeout(timer);
      timers.delete(cancel);
    }
    function check(op) {
      const result = invoke('guard', state, {
        op, now: Date.now(), options, ready: ws.readyState, buffered: ws.bufferedAmount,
      });
      state = result.state;
      clearTimeout(timer);
      if (!state.heartbeat_ms) clearInterval(heartbeat);
      const deadline = state.deadline || state.terminate_at;
      if (deadline) {
        timer = setTimeout(() => check('tick'), Math.max(0, deadline - Date.now()));
        timer.unref?.();
      }
      const {allowed, close_code, reason, ping, terminate} = result.action;
      if (close_code) ws.close(close_code, reason);
      if (ping) ws.ping();
      if (terminate) ws.terminate();
      return allowed;
    }
    check('init');
    if (state.heartbeat_ms && typeof ws.ping === 'function') {
      heartbeat = setInterval(() => check('heartbeat'), state.heartbeat_ms);
      heartbeat.unref?.();
    }
    timers.add(cancel);
    ws.on('pong', () => check('pong'));
    ws.once('close', cancel);
    return {
      limit: state.limit,
      checkBuffer: () => check('check'),
      dispose() { if (!state.terminate_at) cancel(); },
    };
  }

  async function onBidiMessage(data, driver, plugins = []) {
    const {id, method, params} = JSON.parse(data.toString());
    const extensions = [...plugins, driver];
    driver.idle('suspend');
    try {
      const handler = invoke('handler', method, extensions.map(ext =>
        Object.keys(ext).filter(name => typeof ext[name] === 'function')));
      const result = handler
        ? await extensions[handler.index][handler.name](params)
        : await driver.executeBidiCommand(method, params);
      return invoke('success', id, result);
    } catch (error) {
      return invoke('failure', id, error.error || 'unknown error', error.message);
    } finally { driver.idle('resume'); }
  }

  function attachRelay(appium, ws, driver, plugins, send, id) {
    const upstream = new WebSocket(driver.bidiProxyUrl);
    const key = channelKeyOf(driver);
    const wireCode = code => invokeFor('umbrella', 'closeCode', code);
    const clients = appium.bidiProxyClients ??= {};
    clients[id] = upstream;
    upstream.once('close', (code, reason) => {
      if (clients[id] === upstream) delete clients[id];
      if (ws.readyState === WebSocket.OPEN) ws.close(wireCode(code), reason);
    });
    const channel = new BidiUpstreamChannel(upstream, data => upstream.send(data), send, driver, key);
    let snapshot;
    function step(input) {
      const {state, actions} = invoke('subscriptions', snapshot, input);
      snapshot = state;
      for (const {kind, seq, method, body, channel: name, on_response} of actions) {
        const complete = reply => {
          if (!seq || !reply) return;
          const success = reply.type === 'success';
          step({op: 'complete', seq, success, body: success ? reply.result : reply});
        };
        if (kind === 'deliver' || kind === 'send') send(body);
        if (kind === 'forward') channel.forward(body, undefined, seq ? complete : undefined);
        if (kind === 'execute') {
          const success = result => complete({type: 'success', result});
          channel.execute(method, JSON.parse(body), on_response ? success : undefined, name || undefined)
            .then(on_response ? undefined : success, error => complete({
              type: 'error', error: error.code, message: error.message, stacktrace: error.upstreamStacktrace,
            }));
        }
        if (kind === 'local') {
          const packet = Buffer.from(JSON.stringify({id: seq, method, params: JSON.parse(body)}));
          appium.onBidiMessage(packet, driver, plugins).then(complete);
        }
      }
    }
    step({op: 'init', modules: declarations([driver, ...plugins]), key});
    const publish = event => step({op: 'event', event});
    for (const ext of [driver, ...plugins]) ext.eventEmitter.on(BIDI_EVENT_NAME, publish);
    ws.on('message', bytes => step({op: 'plan', raw: bytes.toString()}));
    return (ended, code = 1000, reason) => {
      step({op: 'close', ended});
      for (const ext of [driver, ...plugins]) ext.eventEmitter.off(BIDI_EVENT_NAME, publish);
      channel.releaseClientCommands();
      if (upstream.readyState === WebSocket.OPEN) upstream.close(wireCode(code), reason);
    };
  }

  function onBidiConnection(ws, req) {
    const id = req.url.split('/').at(-1);
    const driver = this.sessions[id];
    const plugins = this.pluginsForSession(id);
    const guard = createGuard(ws, this.args);
    const send = data => {
      ws.send(data, {binary: false}, () => {});
      guard.checkBuffer();
    };
    let dispose;
    if (driver.bidiProxyUrl) {
      dispose = attachRelay(this, ws, driver, plugins, send, id);
    } else {
      dispose = startEventDelivery({ws, driver, plugins, send, guard});
      ws.on('message', async data => {
        const reply = await this.onBidiMessage(data, driver, plugins);
        if (guard.checkBuffer()) send(JSON.stringify(reply));
      });
    }
    const sockets = this.bidiSockets[id] ??= [];
    sockets.push(ws);
    connections.set(ws, dispose);
    ws.once('close', (code, reason) => {
      connections.get(ws)?.(false, code, reason);
      connections.delete(ws);
      const index = sockets.indexOf(ws);
      if (index >= 0) sockets.splice(index, 1);
    });
  }

  function cleanupBidiSockets(id) {
    for (const ws of [...(this.bidiSockets[id] ?? [])]) {
      connections.get(ws)?.(true);
      connections.delete(ws);
      ws.close(1001);
    }
    delete this.bidiSockets[id];
    this.bidiProxyClients?.[id]?.close(1000);
    delete this.bidiProxyClients?.[id];
  }

  class AppiumDriver {
    sessions = {};
    sessionPlugins = {};
    bidiSockets = {};
    onBidiConnection = onBidiConnection;
    onBidiMessage = onBidiMessage;
    cleanupBidiSockets = cleanupBidiSockets;
    constructor(args) { this.args = args; }
    pluginsForSession(id) { return this.sessionPlugins[id] ?? []; }
  }

  return {
    AppiumDriver, BaseDriver, BasePlugin, BidiUpstreamChannel, BidiUpstreamError,
    WebSocket, WebSocketServer, BIDI_EVENT_NAME, sinon, channelKeyOf,
    startEventDelivery, onBidiConnection, onBidiMessage, cleanupBidiSockets,
    eventCountsOf: driver => sources.get(driver)?.counts,
    declaredEvents: extensions => invoke('declared', declarations(extensions)),
    classifyBidiEvent: (event, declared = []) => invoke('classify', event, declared),
  };
}

export default async function register({pinned, invoke, invokeFor}) {
  const dir = 'appium/test/unit/bidi/';
  const routing = await pinned(dir + 'event-routing.spec.ts',
    '78423317f9e3a3a322d8bdbfe1ff83b67c33a1e4dc710914c36fd5badc5c77cc');
  const delivery = await pinned(dir + 'event-delivery.spec.ts',
    'b28d65b0acd40250ef643a496b63c611292083491a3dfddc63302e3b290c4908');
  const events = await pinned(dir + 'events.spec.ts',
    'b35f956ba6f847f426f0053ab60e2c4694f0532ec44d871f776c578920e7848d');
  const upstream = await pinned(dir + 'upstream.spec.ts',
    '3016ecf3e00cf22b084bfbbecc64895c591f8e31358ba7938f503b7c2d9dd8ff');
  const commands = await pinned(dir + 'commands.spec.ts',
    '2ba3834a7bb090f065395299e6ce4682fc400fe04366ada192a8a378c91cc289');
  const flow = await pinned(dir + 'flow-control.spec.ts',
    '1033958bd802385cd9ea1e08e5787f02691eaac0521c482802ce7c72a498ef07');
  const api = createBindings(invoke, invokeFor);
  async function suite(name, imports, bodies) {
    const run = await loadSuite(`hemium:unit-bidi-${name}`, `
      ${imports}
      export default function run({${Object.keys(api).join(',')}}) {
        ${bodies}
      }
    `);
    run(api);
  }
  await suite('routing', routing(1, 2), routing(6, 79));
  await suite('delivery', delivery(1, 3), delivery(14, 160));
  await suite('events', events(1, 6), events(15, 101));
  await suite('commands', commands(1, 4), commands(15, 125));
  await suite('upstream', upstream(1, 2), upstream(11, 424));
  await suite('flow', flow(1, 5), flow(14, 516));

  const forwarded = await pinned(dir + 'forwarded-subscriptions.spec.ts',
    '101b80ecf061ae0a94076d27e0316c6cc4d4390b626c35a57417bceb5fcbac0c');
  // The original mock classes use TypeScript constructor parameter properties,
  // which require transform mode. The test bodies stay in strip-only mode.
  const fixtures = stripTypeScriptTypes(forwarded(14, 321), {mode: 'transform'});
  // Include all nine high-volume capacity loops in the published totals.
  const body = forwarded(323, 2124);
  await suite('forwarded', forwarded(1, 3), [fixtures, body].join('\n'));
}
