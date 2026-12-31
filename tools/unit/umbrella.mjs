import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {mock} from 'node:test';
import {EventEmitter} from 'node:events';
import {appiumIpc} from './events.mjs';
import {simulatedServer} from './httpserver.mjs';
import {createBindings} from './bidi.mjs';
import {loadSuite} from '../suites.mjs';
import {baseDriver} from './base.mjs';
import {objectTable} from './environment.mjs';
import {createSandbox} from './timeouts.mjs';

// Sinon-style expectations over Node's recorded calls. A missing call, an
// extra call, or the wrong arguments must make the original verify() fail.
function expectations(object) {
  const methods = new Map();
  const rules = [];
  return {
    object,
    expects(name) {
      if (!methods.has(name)) {
        const fn = mock.method(object, name, (...args) => {
          const rule = rules.find(rule => rule.name === name && rule.hits < rule.count);
          assert(rule, 'Unexpected call to ' + name);
          rule.hits++;
          if (rule.args) {
            assert.deepEqual(rule.exact ? args : args.slice(0, rule.args.length), rule.args);
          }
          if ('error' in rule) throw rule.error;
          if (rule.callback) return rule.callback.apply(object, args);
          return rule.value;
        });
        methods.set(name, fn);
      }
      const rule = {name, hits: 0, count: 1};
      rules.push(rule);
      return {
        never() { rule.count = 0; return this; },
        once() { rule.count = 1; return this; },
        withExactArgs(...args) { rule.exact = true; rule.args = args; return this; },
        withArgs(...args) { rule.args = args; return this; },
        returns(value) { rule.value = value; return this; },
        callsFake(fn) { rule.callback = fn; return this; },
        resolves(value) { return this.callsFake(async () => value); },
        throws(error) { rule.error = error; return this; },
      };
    },
    verify() {
      for (const rule of rules) assert.equal(rule.hits, rule.count, rule.name);
      for (const [name, fn] of methods) {
        const wanted = rules.filter(rule => rule.name === name);
        const got = fn.mock.calls;
        assert.equal(got.length, wanted.reduce((n, rule) => n + rule.count, 0), name);
        for (const call of got) {
          if (call.error instanceof assert.AssertionError) throw call.error;
        }
      }
      this.restore();
    },
    restore() {
      for (const fn of methods.values()) fn.mock.restore();
      methods.clear();
      rules.length = 0;
    },
  };
}

function suiteSandbox() {
  const sandbox = createSandbox();
  const {stub: originalStub, spy: originalSpy} = sandbox;
  return Object.assign(sandbox, {
    mock: expectations,
    spy(target, method) {
      if (!target) return mock.fn();
      const spy = originalSpy(target, method);
      const recorded = target[method].mock;
      return Object.defineProperty(spy, 'returnValues', {get: () => recorded.calls.map(call => call.result)});
    },
    stub(target, method) {
      const stub = originalStub(target, method);
      const calls = [];
      let index = 0;
      function configure(slot, fn) {
        calls[slot] = fn;
        return stub.callsFake(function (...args) { return calls[index++]?.apply(this, args); });
      }
      const onCall = slot => ({
        callsFake: fn => configure(slot, fn),
        returns: value => configure(slot, () => value),
        resolves: value => configure(slot, async () => value),
      });
      return Object.defineProperties(stub, {
        notCalled: {get: () => !stub.called},
        onFirstCall: {value: () => onCall(0)},
        onSecondCall: {value: () => onCall(1)},
      });
    },
  });
}

function featureArgs(instance) {
  const {allowInsecure, denyInsecure, relaxedSecurityEnabled} = instance;
  return {allowInsecure, denyInsecure, relaxedSecurityEnabled};
}

export default async function register({pinned, invoke, invokeFor, errors, packages}) {
  const features = await pinned('appium/test/unit/insecure-features.spec.ts',
    '79fcdf3cd3d2906521b8cb66b79a55ea2110716719c35882f5dc7ea3dc35664a');
  const appium = await pinned('appium/test/unit/appiumdriver.spec.ts',
    'a2739abd7fb8954e59d5eb3ba0aac95fb7333ba33b31c030b7532e8a11c4b5c4');
  const helpers = await pinned('appium/test/helpers.ts',
    '856abe74bd73019d44e16f67a80c631fefecf687ac599a7a272353bb52d2472e');
  const support = await pinned('driver-test-support/lib/helpers.ts',
    'a5719c79ed459a1d803c71aff83c918056e1ae27763d1234f39623e023fd3060');
  const http = simulatedServer(invokeFor.bind(null, 'httpserver'), invokeFor);
  const bidi = createBindings(invokeFor.bind(null, 'bidi'), invokeFor);
  const AppiumIpc = appiumIpc(invokeFor.bind(null, 'events'));
  const MockConfig = {updateBuildInfo: suiteSandbox().stub().resolves(), APPIUM_VER: '2.0'};
  const logger = {info() {}};
  async function httpPost(url, value) {
    const response = await http.fetch(url, {
      method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(value),
    });
    return {status: response.status, data: await response.json()};
  }
  let schema = [];
  function resetSchema() { schema = []; }
  async function updateSchema(action, ...args) {
    const result = invokeFor('schema', action, schema, ...args);
    schema.push([action, ...args]);
    return result;
  }

  // Keep Error identities (including subclass fields and stack) in the host.
  // Blood classifies and marks protocol envelopes before they enter HTTP.
  function wrapped(value, failed = false) {
    const error = failed ? value : value?.error;
    const payload = failed ? {message: error?.message ?? String(error)} : value;
    const result = invoke('wrapped', payload, failed);
    if (result.error && error instanceof Error) result.error = error;
    else if (failed) result.error = new Error(result.error.message);
    return result;
  }
  function handlers(cmd, plugins) {
    const methods = plugins.map(plugin => [cmd, 'handle'].filter(key => typeof plugin[key] === 'function'));
    return invoke('handlers', cmd, methods);
  }
  function apply(target, report, writer) {
    Object.assign(target, report.values);
    for (const message of report.info) writer.info(message);
    for (const message of report.warnings) writer.warn(message);
  }
  function configureGlobalFeatures() { apply(this, invoke('global', this.args), logger); }
  function configureDriverFeatures(driver, name) {
    apply(driver, invoke('driver', featureArgs(this), this.driverConfig?.installedExtensions ?? {}, name), this.log);
  }

  class BaseDriver extends baseDriver(invokeFor, errors) {
    allowInsecure = [];
    denyInsecure = [];
    relaxedSecurityEnabled = false;
    get noCommandTimer() { return this.state.commandDeadline ?? null; }
    setProtocolW3C() { this.state.protocol = 'W3C'; }
    isFeatureEnabled(feature) {
      return invoke('enabled', featureArgs(this), feature, this.opts.automationName);
    }
    assertFeatureEnabled(feature) {
      assert(this.isFeatureEnabled(feature), 'Feature disabled: ' + feature);
    }
    idle(action) {
      this.state = invoke('idle', this.state, action, Date.now());
      this.listenForDeadline();
    }
    async assignIpc(bus) { this.ipc = bus; await this.onIpcInit(); }
    async onIpcInit() {}
    async updateSettings(values) {
      const updated = invokeFor('timeouts', 'updateSettings', this.state.settings ?? {}, values);
      this.state.settings = updated.settings;
    }
  }
  class FakeDriver extends BaseDriver {
    get bidiProxyUrl() { return this._bidiProxyUrl ?? super.bidiProxyUrl; }
    async createSession(caps) {
      const created = invokeFor('fake', 'createSession', this.state, caps, this.shouldValidateCaps);
      this.state = created.state;
      return created.result;
    }
    async getWindowHandle() { return invokeFor('fake', 'getWindowHandle', this.state); }
    async proxyCommand(...args) { return this.proxy.command(...args); }
    async fakeCommand(cmd, payload) {
      const {state, result} = invoke('fakeCommand', this.state, cmd, payload);
      this.state = state;
      return result;
    }
    async getPageSource() { return this.fakeCommand('getPageSource', {}); }
    async execute(script, args) { return this.fakeCommand('execute', {script, args}); }
    async stopClock() { return this.fakeCommand('fakeStopClock', {}); }
    async deleteSession(...args) {
      await this.stopClock();
      await super.deleteSession(...args);
    }
  }
  class BasePlugin {
    eventEmitter = new EventEmitter();
    constructor(name, args = {}, driverId) {
      Object.assign(this, invokeFor('plugins', 'newBasePlugin', name, args, driverId));
    }
    async assignIpc(bus) { this.ipc = bus; await this.onIpcInit?.(); }
  }
  class Manifest {
    data = invoke('manifest');
    static getInstance() { return new Manifest(); }
    setExtension(kind, name, entry) { this.data = invoke('put', this.data, {kind, name}, entry); }
  }
  const DriverConfig = {
    create(manifest) {
      return {
        installedExtensions: manifest.data.drivers,
        async requireAsync() { throw new Error('Only injected constructors may be loaded'); },
        async findMatchingDriver(caps) {
          const result = invoke('match', manifest.data, caps);
          assert(result.ok, result.error);
          return {...result, driver: await this.requireAsync(result.driverName)};
        },
      };
    },
  };

  // JS holds the upstream's object identities and callback promises. Native
  // methods negotiate the request, produce the driver's outbound commands,
  // select its permissions, set the idle deadline and report live sessions.
  class AppiumDriver extends BaseDriver {
    configureGlobalFeatures = configureGlobalFeatures;
    configureDriverFeatures = configureDriverFeatures;
    sessions = {};
    sessionIpcs = {};
    sessionPlugins = {};
    bidiSockets = {};
    bidiProxyClients = {};
    onBidiMessage = bidi.onBidiMessage;
    onBidiConnection = bidi.onBidiConnection;
    cleanupBidiSockets = bidi.cleanupBidiSockets;
    pluginClasses = new Map();
    sessionlessPlugins = [];
    pendingTeardowns = new Map();
    log = {debug() {}, info() {}, warn() {}};
    constructor(args) {
      super();
      this.args = {...args};
      this._log = this.log;
      void (async () => {
        try { await MockConfig.updateBuildInfo(); }
        catch (error) { this.log.debug(invoke('buildFailure', error?.message ?? String(error))); }
      })();
    }
    getStatus() { return invoke('status', this.shuttingDown); }
    driverForSession(id) { return this.sessions[id] ?? null; }
    sessionExists(id) { return this.driverForSession(id)?.sessionId != null; }
    createPluginInstances(driverId = null) {
      return Array.from(this.pluginClasses, ([Plugin, name]) => {
        const plugin = new Plugin(name, invoke('pluginArgs', this.args, name), driverId);
        plugin.updateBidiCommands?.(Plugin.newBidiCommands ?? {});
        return plugin;
      });
    }
    pluginsForSession(id = null) {
      const scope = invoke('plugins', id, {
        sessions: Object.keys(this.sessions), cached: Object.keys(this.sessionPlugins),
        shared: this.sessionlessPlugins.length > 0,
      });
      switch (scope) {
        case 'newSession': return this.sessionPlugins[id] = this.createPluginInstances(this.sessions[id].constructor.name);
        case 'cached': return this.sessionPlugins[id];
        case 'newShared': return this.sessionlessPlugins = this.createPluginInstances();
        case 'shared': return this.sessionlessPlugins;
        case 'missing': return [];
        default: throw new Error('Unknown plugin scope ' + scope);
      }
    }
    pluginsToHandleCmd(cmd, id) {
      const plugins = this.pluginsForSession(id);
      return handlers(cmd, plugins).map(({index}) => plugins[index]);
    }
    async getAppiumSessions() {
      const entries = Object.entries(this.sessions).map(([id, driver]) => ({id, caps: driver.caps ?? {}}));
      return invoke('list', entries, featureArgs(this));
    }
    async createSession(caps) {
      const shape = invoke('shape', caps);
      try {
        const plan = invoke('select', caps, this.args);
        const match = await this.driverConfig.findMatchingDriver(plan.caps);
        if (plan.override) await this.deleteAllSessions();
        const driver = new match.driver();
        driver.cliArgs = invoke('args', this.args, match.driverName);
        driver.serverPath = invoke('base', this.basePath ?? this.args.basePath ?? '');
        this.configureDriverFeatures(driver, match.driverName);
        const calls = invoke('settings', 'pending', plan.settings, false).commands;
        for (const [, settings] of calls) {
          const {nodes, values} = objectTable(settings);
          for (const i of invokeFor('environment', 'deepFreeze', nodes)) Object.freeze(values[i]);
          driver.initialSettings = settings;
        }
        const [id, returned] = await driver.createSession(plan.forward);
        const setup = invoke('settings', id, plan.settings, false);
        this.sessions[id] = driver;
        try {
          this.sessionIpcs[id] = new AppiumIpc({
            maxObjSize: this.args.maxIpcDataSize, maxTopics: this.args.maxIpcTopics,
          });
          await driver.assignIpc(this.sessionIpcs[id]);
          driver.onUnexpectedShutdown(async cause => {
            for (const plugin of this.sessionPlugins[id] ?? []) {
              try { await plugin.onUnexpectedShutdown?.(driver, cause ?? new Error('Unknown error')); }
              catch (error) { this.log.warn(error); }
            }
            this.cleanupBidiSockets(id);
            this.unlink(id);
          });
          for (const [method, value] of setup.commands) await driver[method](value);
          const {address, port} = this.args;
          const connection = {address, port, secure: this.server?.isSecure?.(), base: driver.serverPath};
          const result = invoke('advertise', returned, connection, id);
          driver.caps = result;
          await driver.startNewCommandTimeout();
          return wrapped([id, result, 'W3C']);
        } catch (error) {
          const rollback = invoke('settings', id, plan.settings, true);
          await this.cleanupFailedSession(id, rollback.commands.slice(setup.commands.length));
          return wrapped(error, true);
        }
      } catch (error) {
        if (!shape || error instanceof assert.AssertionError) throw error;
        return wrapped(error, true);
      }
    }
    async cleanupFailedSession(id, rollback = []) {
      try {
        try { await this.sessions[id]?.clearNewCommandTimeout(); }
        finally {
          if (rollback.length) {
            for (const [method, value] of rollback) await this[method](value);
          } else await this.deleteSession(id);
        }
      } catch (error) { this.log.warn(error); }
    }
    unlink(id) {
      delete this.sessions[id];
      delete this.sessionIpcs[id];
      delete this.sessionPlugins[id];
    }
    async deleteSession(id) {
      const driver = this.driverForSession(id);
      if (!driver) return wrapped(new Error('Session not found'), true);
      delete this.sessions[id];
      try {
        this.cleanupBidiSockets(id);
        const teardown = driver.deleteSession(id);
        this.pendingTeardowns.set(id, teardown);
        return wrapped(await teardown);
      } catch (error) { return wrapped(error, true); }
      finally {
        this.pendingTeardowns.delete(id);
        this.unlink(id);
      }
    }
    async deleteAllSessions({force = false, reason} = {}) {
      const work = invoke('drain', Object.keys(this.sessions), [...this.pendingTeardowns.keys()], force);
      const results = await Promise.allSettled(work.map(async ({id, action}) => {
        if (action === 'wait') return await this.pendingTeardowns.get(id);
        if (action === 'deleteSession') return await this.deleteSession(id);
        return await this.sessions[id][action](reason ? new Error(reason) : undefined);
      }));
      for (const result of results) if (result.status === 'rejected') this.log.debug(result.reason);
    }
    async shutdown(reason) {
      this.shuttingDown = true;
      await this.deleteAllSessions({force: true, reason});
    }

    // The host owns the continuations. The native plan selects the receiver,
    // deferred proxy arguments, plugin order, activity and cleanup obligations.
    async executeCommand(cmd, ...args) {
      const request = http.getProxyReq();
      const proxy = request && {originalUrl: request.originalUrl, method: request.method, body: request.body};
      const plan = invoke('route', cmd, args.at(-1), {sessions: Object.keys(this.sessions), proxy});
      const inner = this.driverForSession(plan.session);
      const driver = plan.driver ? inner : this;
      const plugins = plan.create ? this.createPluginInstances() : this.pluginsForSession(plan.session);
      const hooks = handlers(cmd, plugins);
      const tracking = plan.create && plugins.length > 0;
      let tracker;
      const record = async (result, settle) => {
        const {state, outcome} = invoke('creation', tracker, result, settle);
        tracker = state;
        for (const id of outcome.cleanup) {
          if (this.sessionExists(id)) await this.cleanupFailedSession(id);
        }
        if (outcome.error) return wrapped(new Error(outcome.error), true);
        if (outcome.retain) {
          this.sessionPlugins[outcome.retain] = plugins;
          for (const plugin of plugins) await plugin.assignIpc(this.sessionIpcs[outcome.retain]);
        }
        return result;
      };
      let next = async () => {
        if (plan.proxy_args.length) {
          const args = plan.proxy_args.map(raw => raw === '' ? undefined : JSON.parse(raw));
          return await inner.executeCommand(plan.command, ...args);
        }
        if (plan.driver) return await inner.executeCommand(plan.command, ...args);
        const result = await this[plan.command](...args);
        return tracking ? await record(result, false) : result;
      };
      for (const {index, method, generic} of hooks) {
        const plugin = plugins[index], previous = next;
        next = () => plugin[method](previous, driver, ...(generic ? [cmd, ...args] : args));
      }
      const suspend = inner && hooks.length;
      if (suspend) inner.idle('suspend');
      let result;
      try { result = wrapped(await http.withoutProxyReq(next)); }
      catch (error) { result = wrapped(error, true); }
      finally { if (suspend) inner.idle(plan.restart ? 'resume' : 'release'); }
      return tracking ? await record(result, true) : result;
    }
  }

  const registerTests = await loadSuite('hemium:unit-umbrella', `
    import assert from 'node:assert/strict';
    import {describe, it, before, beforeEach, afterEach} from 'node:test';
    import {join} from 'node:path';
    import {tmpdir} from 'node:os';
    import {randomUUID} from 'node:crypto';
    ${support(7, 7)}
    export default function run({logger, configureGlobalFeatures, configureDriverFeatures, suiteSandbox, BaseDriver,
                                AppiumDriver, Manifest, DriverConfig, invokeFor, TEST_FAKE_APP, FakeDriver, BasePlugin,
                                MockConfig, resetSchema, registerSchema, finalizeSchema, httpPost, getTestPort,
                                runWithProxyReq, routeConfiguringFunction, server, WebSocket, WebSocketServer, cleanup}) {
      const sinon = {
        createSandbox: suiteSandbox,
        assert: {notCalled: fn => assert.equal(fn.mock.callCount(), 0)},
      };
      ${features(13, 100)}
      const CORS_FEATURE = 'cors';
      const SESSION_DISCOVERY_FEATURE = 'session_discovery';
      const PLUGIN_TYPE = 'plugin';
      const insertAppiumPrefixes = caps => invokeFor('core', 'insertAppiumPrefixes', caps);
      const removeAppiumPrefixes = caps => invokeFor('core', 'removeAppiumPrefixes', caps);
      const getResponseForW3CError = error => [error.w3cStatus, {value: error}];
      ${helpers(25, 37)}
      ${appium(33, 47)}
      // Inject the native driver directly instead of mock.module + cache-busted TS imports.
      beforeEach(async () => {
        sandbox = suiteSandbox();
        resetSchema();
        await finalizeSchema();
        MockConfig.updateBuildInfo = sandbox.stub().resolves();
        MockConfig.getBuildInfo = sandbox.stub().callsFake(() => ({version: MockConfig.APPIUM_VER}));
      });
      afterEach(cleanup);
      ${appium(95, 1734)}
    }`);
  registerTests({
    logger, configureGlobalFeatures, configureDriverFeatures, suiteSandbox, BaseDriver, AppiumDriver,
    FakeDriver, BasePlugin, MockConfig, resetSchema, httpPost, getTestPort: http.getTestPort,
    routeConfiguringFunction: http.routeConfiguringFunction, server: http.server, cleanup: http.cleanup,
    runWithProxyReq: http.runWithProxyReq, WebSocket: bidi.WebSocket, WebSocketServer: bidi.WebSocketServer,
    registerSchema: updateSchema.bind(null, 'registerSchema'),
    finalizeSchema: updateSchema.bind(null, 'finalizeSchema'),
    Manifest, DriverConfig, invokeFor, TEST_FAKE_APP: resolve(packages, 'fake-driver/test/fixtures/app.xml'),
  });
}
