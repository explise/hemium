import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {mock} from 'node:test';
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
    spy: (target, method) => target ? originalSpy(target, method) : mock.fn(),
    stub(target, method) {
      const stub = originalStub(target, method);
      return Object.defineProperty(stub, 'notCalled', {get: () => !stub.called});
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
  const logger = {info() {}};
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
    async onIpcInit() {}
    async updateSettings() { throw new Error('Expected a settings stub'); }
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
    log = {info() {}, warn() {}};
    constructor(args) { super(); this.args = {...args}; }
    getStatus() { return invoke('status'); }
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
        try {
          for (const [method, value] of setup.commands) await driver[method](value);
        } catch (error) {
          const rollback = invoke('settings', id, plan.settings, true);
          for (const [method, value] of rollback.commands.slice(setup.commands.length)) {
            try { await driver[method](value); } catch { /* keep the original driver error */ }
          }
          return {error};
        }
        const {address, port} = this.args;
        const connection = {address, port, secure: this.server?.isSecure?.(), base: driver.serverPath};
        const result = invoke('advertise', returned, connection, id);
        driver.caps = result;
        this.sessions[id] = driver;
        driver.onUnexpectedShutdown(() => { delete this.sessions[id]; });
        await driver.startNewCommandTimeout();
        return {value: [id, result]};
      } catch (error) {
        if (!shape || error instanceof assert.AssertionError) throw error;
        return {error};
      }
    }
    async deleteSession(id) {
      const driver = this.sessions[id];
      if (!driver) return {error: new Error('Session not found')};
      delete this.sessions[id];
      try {
        await driver.clearNewCommandTimeout();
        await driver.deleteSession(id);
        return {value: null};
      } catch (error) { return {error}; }
    }
    async deleteAllSessions() {
      for (const id of Object.keys(this.sessions)) await this.deleteSession(id);
    }
  }

  const registerTests = await loadSuite('hemium:unit-umbrella', `
    import assert from 'node:assert/strict';
    import {describe, it, before, beforeEach, afterEach} from 'node:test';
    import {join} from 'node:path';
    import {tmpdir} from 'node:os';
    import {randomUUID} from 'node:crypto';
    export default function run({logger, configureGlobalFeatures, configureDriverFeatures, suiteSandbox, BaseDriver,
                                AppiumDriver, Manifest, DriverConfig, invokeFor, TEST_FAKE_APP}) {
      const sinon = {
        createSandbox: suiteSandbox,
        assert: {notCalled: fn => assert.equal(fn.mock.callCount(), 0)},
      };
      ${features(13, 100)}
      const CORS_FEATURE = 'cors';
      const SESSION_DISCOVERY_FEATURE = 'session_discovery';
      const FakeDriver = BaseDriver;
      const insertAppiumPrefixes = caps => invokeFor('core', 'insertAppiumPrefixes', caps);
      const removeAppiumPrefixes = caps => invokeFor('core', 'removeAppiumPrefixes', caps);
      const getResponseForW3CError = error => [error.w3cStatus, {value: error}];
      ${helpers(25, 37)}
      ${appium(33, 34)}
      let sandbox = suiteSandbox();
      beforeEach(() => { sandbox = suiteSandbox(); });
      afterEach(() => { sandbox.restore(); });
      ${appium(123, 436)}
      ${appium(468, 581)}
      ${appium(1197, 1472)}
      });
    }`);
  registerTests({
    logger, configureGlobalFeatures, configureDriverFeatures, suiteSandbox, BaseDriver, AppiumDriver,
    Manifest, DriverConfig, invokeFor, TEST_FAKE_APP: resolve(packages, 'fake-driver/test/fixtures/app.xml'),
  });
}
