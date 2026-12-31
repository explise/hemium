import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {mock} from 'node:test';
import {isDeepStrictEqual} from 'node:util';
import {loadSuite} from '../suites.mjs';

// Project the Sinon accessors used by these specs onto actual Node call records.
export function createSandbox() {
  const methods = [], checks = [];
  function track(fn) {
    methods.push(fn);
    const replace = impl => { fn.mock.mockImplementation(impl); return view; };
    const view = Object.assign(function (...args) { return fn.apply(this, args); }, {
      callsFake: replace,
      rejects: error => replace(async () => { throw error; }),
      returnsThis: () => replace(function () { return this; }),
      getCall: i => ({args: view.args[i]}),
      calledWith: (...args) => view.args.some(call => isDeepStrictEqual(call.slice(0, args.length), args)),
      returns: value => replace(() => value),
      resolves: value => replace(async () => value),
      throws: error => replace(() => { throw error ?? new Error(); }),
      onCall: i => ({returns: value => fn.mock.mockImplementationOnce(() => value, i)}),
      resetBehavior: () => replace(() => {}),
      resetHistory: () => fn.mock.resetCalls(),
      restore: () => fn.mock.restore(),
    });
    return Object.defineProperties(view, {
      called: {get: () => fn.mock.callCount() > 0},
      callCount: {get: () => fn.mock.callCount()},
      calledOnce: {get: () => fn.mock.callCount() === 1},
      args: {get: () => fn.mock.calls.map(call => call.arguments)},
      firstCall: {get: () => ({args: view.args[0], firstArg: view.args[0][0]})},
    });
  }
  const stub = (target, key) => track(target ? mock.method(target, key, () => {}) : mock.fn());
  const verify = () => { for (const check of checks) check(); };
  return {
    stub, verify,
    spy: (target, key) => track(key ? mock.method(target, key) : mock.fn(target)),
    resetHistory: () => methods.forEach(fn => fn.mock.resetCalls()),
    restore: () => methods.splice(0).forEach(fn => fn.mock.restore()),
    mock: target => ({
      verify,
      expects(key) {
        const fn = stub(target, key);
        return Object.assign(fn, {
          once() { checks.push(() => assert.equal(fn.callCount, 1)); return fn; },
          withExactArgs(...args) { checks.push(() => assert.deepEqual(fn.args[0], args)); return fn; },
        });
      },
    }),
  };
}

// Only the three literal, digest-pinned modules created by the original
// bootstrap tests can be evaluated. Keep their writes and package resolution
// inside the in-memory fixtures and remove every loader hook after use.
const suiteURL = 'file:///hemium-unit-startup/test/unit/bootstrap/appium-initializer.spec.ts';
const apiURL = new URL('../../../lib/main.js', suiteURL).href;
const fixtureFormats = new Map([
  ['db35e87a45187e8d009bad14edfed6e20f0929f9e5b26fad9eed76d079d75b8f', 'commonjs'],
  ['7d089ff81d41ae492cd77a211d1b3d41dffeb1df5ef50aa8492b96ee8b40cc78', 'module'],
  ['bc6087820f7fe1672a02367547df60f6ef3684d7bb3299091b5738622eae691b', 'module'],
]);

function fixtureLoader(files, invoke) {
  let common;
  function checked(file, format) {
    const source = files.get(file);
    const digest = createHash('sha256').update(source).digest('hex');
    assert.equal(fixtureFormats.get(digest), format, 'Unpinned startup fixture ' + file);
    return {source, format, shortCircuit: true};
  }
  return {
    refresh(nodePath) {
      let entry, source;
      common?.deregister();
      common = registerHooks({
        resolve(name, context, next) {
          if (context.parentURL !== suiteURL || name.startsWith('node:')) return next(name, context);
          const file = invoke('resolveNodeModule', name, nodePath, Object.fromEntries(files));
          assert.ok(file, 'Missing module in NODE_PATH snapshot: ' + name);
          entry = pathToFileURL(file).href;
          source = checked(file, 'commonjs');
          return {url: entry, shortCircuit: true};
        },
        load(url, context, next) {
          return url === entry ? source : next(url, context);
        },
      });
    },
    clear() { common?.deregister(); common = undefined; },
    async loadDriver(file) {
      const entry = pathToFileURL(file).href;
      const source = checked(file, 'module');
      const hooks = registerHooks({
        resolve(name, context, next) {
          if (name === entry) return {url: entry, shortCircuit: true};
          if (context.parentURL !== entry || name === 'node:url') return next(name, context);
          assert.ok(name === apiURL || name === 'node:fs', 'Unexpected driver fixture import ' + name);
          return {url: suiteURL, shortCircuit: true};
        },
        load(url, context, next) {
          return url === entry ? source : next(url, context);
        },
      });
      try { return await import(entry); }
      finally { hooks.deregister(); }
    },
  };
}

export default async function register({pinned, invoke, invokeFor, packages}) {
  const extension = await pinned('appium/test/unit/cli/extension.spec.ts',
    '437207ff1e037017a8ea4b71e624c7168a461d2afbfb24b0547640a4910a4823');
  const initializer = await pinned('appium/test/unit/bootstrap/appium-initializer.spec.ts',
    '1df4a874b5c5ccb947a242144a3e9876ef807c6c7197085559f6995b252c9015');
  const cli = await pinned('appium/test/unit/cli/cli.spec.ts',
    '634584a10d815c299517d37bedcfb59469be80fff14d892add159b0ba27177d6');
  const node = await pinned('appium/test/unit/bootstrap/node-helpers.spec.ts',
    '501ec60b507c5dd706da2e5e47fb318b89024e581927c2da216b560d398c0588');
  const setup = await pinned('appium/test/unit/cli/setup-command.spec.ts',
    'f14c1deebe1ed3aec15a37dc2ecb2d48b95989ef4320ecf2fa1b3c4f43eca056');
  const schema = await pinned('appium/test/unit/cli/schema-args.spec.ts',
    'd1e3d8f1d0fe41c78819554003e0b922c42392644e812df427a40d7cc75655f2');
  const helpers = await pinned('appium/test/unit/bootstrap/main-helpers.spec.ts',
    'f997ae1c8e2cd6652791abd76957e079b7b96b049619fde517b3245ba6b41ce9');
  const build = await pinned('appium/test/unit/helpers/build.spec.ts',
    '4f0108561834e01904185c82dc1e488df438bbe6c67fc4ab2ff0b52c05e38ec0');
  const doctor = await pinned('appium/test/unit/doctor.spec.ts',
    '050c5ef544f76e717925c384a1afb4a48182a092f82117d98dccb60bec0391df');

  const {simulatedServer} = await import('./httpserver.mjs');
  const transport = simulatedServer(invokeFor.bind(null, 'httpserver'), invokeFor);
  const run = await loadSuite(suiteURL, `
import assert from 'node:assert/strict';
import {before, after, beforeEach, afterEach, describe, it, mock} from 'node:test';
import path from 'node:path';
import {access} from 'node:fs/promises';
import {Console} from 'node:console';
import {EventEmitter} from 'node:events';
import {Writable} from 'node:stream';
import {fileURLToPath} from 'node:url';
class SkippedError extends Error {}

// Expose the same registry and file handles to the importing driver.
export let writeFileSync, finalizeSchema, getSchema, readConfigFile, validate;
function exposeApi(bindings) {
  ({writeFileSync, finalizeSchema, getSchema, readConfigFile, validate} = bindings);
}

export default function run({invoke, invokeFor, packages, createSandbox, fixtureLoader, transport}) {
  // This process object and all writable paths belong to this suite alone.
  let process = Object.assign(new EventEmitter(), {env: {}, version: globalThis.process.version, argv: []});
  const files = new Map();
  const modules = fixtureLoader(files, invoke);
  const console = new Console(new Writable({write(_bytes, _encoding, done) { done(); }}));
  const os = {tmpdir: () => '/tmp'};
  const dirs = new Map(), aliases = new Map();
  let sequence = 0;
  const fs = {
    access,
    async mkdtemp(prefix) { const dir = prefix + (++sequence); dirs.set(dir, 0o700); return dir; },
    async chmod(dir, mode) { assert.ok(dirs.has(dir)); dirs.set(dir, mode); },
    async rmdir(dir) { assert.ok(dirs.delete(dir)); },
  };
  function checkNodeOk() { invoke('checkNode', process.version); }
  async function requireDir(dir) { invoke('requireDir', dir, dirs.get(dir)); }
  function adjustNodePath() {
    process.env = invoke('adjustNodePath', process.env, path.join(packages, 'appium'));
    modules.refresh(process.env.NODE_PATH);
  }
  ${node(9, 116)}
    afterEach(() => modules.clear());
  ${node(117, 156)}

  ${setup(9, 10)}
  ${setup(12, 12)}
  function getPresetDrivers(preset) {
    return invoke('getPresetDrivers', preset, mockSystem.isMac(), mockSystem.isWindows(), mockSystem.isLinux());
  }
  ${setup(17, 19)}
  });
  ${setup(27, 27)}
  ${setup(29, 64)}

  class SchemaFinalizationError extends Error {}
  let history = [];
  let cached;
  const references = new Map();
  function resetSchema() { history = []; cached = undefined; references.clear(); }
  function intern(ref, document) {
    if (references.has(ref)) assert.deepEqual(document, references.get(ref));
    else references.set(ref, document);
    return references.get(ref);
  }
  function finalizeSchema() {
    const docs = invokeFor('schema', 'finalizeSchema', history);
    for (const [ref, doc] of Object.entries(docs)) docs[ref] = intern(ref, doc);
    if (cached) assert.deepEqual(docs, cached);
    else {
      history.push(['finalizeSchema']);
      cached = docs;
    }
    return cached;
  }
  function getSchema(ref) {
    return intern(ref, invokeFor('schema', 'getSchema', history, ref));
  }
  const validate = (value, ref) => invokeFor('schema', 'validate', history, value, ref);
  function toParserArgs() {
    try { return new Map(invokeFor('schema', 'toParserArgs', history)); }
    catch (err) {
      if (err.error === 'SchemaFinalizationError') throw new SchemaFinalizationError(err.message);
      throw err;
    }
  }
  ${schema(7, 7)}
  ${schema(14, 43)}

  // The local metadata provider is the pinned source revision. Both the
  // git and HTTP interfaces below are mocks, never host commands or requests.
  const local = invoke('metadata');
  const axios = {get() { throw new Error('No tag fixture'); }};
  const teenProcess = {exec(_git, args) {
    const stdout = {'rev-parse': local.sha, show: local.timestamp}[args[0]];
    if (!stdout) throw new Error('Unknown metadata query');
    return {stdout};
  }};
  const execStub = createSandbox().stub().callsFake(teenProcess.exec);
  const info = invoke('build', {}, false, false).info;
  const APPIUM_VER = info.version;
  const getBuildInfo = () => info;
  async function lookup(fallback, date) {
    const replies = {};
    for (;;) {
      const step = invoke('build', replies, fallback, date);
      if (!step.operation) return step;
      const {operation, args} = step;
      assert.ok(!Object.hasOwn(replies, operation));
      try {
        replies[operation] = ['ref','tag'].includes(operation)
          ? await axios.get(...args) : await execStub('git', args);
      } catch { replies[operation] = null; }
    }
  }
  async function getGitRev(fallback = false) { return (await lookup(fallback, false)).sha || null; }
  async function updateBuildInfo(fallback = false) {
    const result = await lookup(fallback, true);
    Object.assign(info, result.info);
    return result;
  }
  async function showBuildInfo() { console.log((await updateBuildInfo(true)).output); }
  const logger = {info() {}};
  const supportConsole = {stripColors: text => invokeFor('parser', 'stripColorCodes', text)};
  const inspect = value => logger.info(invoke('inspect', value));
  ${helpers(12, 45)}
  ${build(15, 16)}
  ${build(38, 146)}

  const EXIT_CODE = Object.freeze({SUCCESS: 0, HAS_MAJOR_ISSUES: 127});
  class Doctor {
    log = {info() {}, warn() {}};
    constructor(checks = []) {
      this.checks = checks;
      for (const index of invoke('doctorLoggers', checks.map(check => check.log != null))) {
        checks[index].log = this.log;
      }
    }
    async run() {
      const replies = {};
      const checks = this.checks.map(c => ({optional: c.isOptional(), autofix: c.hasAutofix()}));
      let logged = 0;
      for (;;) {
        const {operation, index, logs, code} = invoke('diagnose', checks, replies);
        for (const [level, text] of logs.slice(logged)) this.log[level](text);
        logged = logs.length;
        if (!operation) return code;
        const key = operation + ':' + index;
        assert.ok(!Object.hasOwn(replies, key));
        const check = this.checks[index];
        if (operation === 'fix') {
          try { replies[key] = {value: await check.fix()}; }
          catch (error) { replies[key] = {error: error.message, skipped: error instanceof FixSkippedError}; }
        } else {
          replies[key] = {value: await check.diagnose()};
        }
      }
    }
  }
  const doctorUtils = {FixSkippedError: SkippedError, ...Object.fromEntries(['ok', 'nok', 'nokOptional']
    .map(method => [method, invokeFor.bind(null, 'archward', 'doctorCheck', method)]))};
  ${doctor(9, 9)}
  ${doctor(11, 193)}

  const sinon = {assert: {
    notCalled: fn => assert.equal(fn.callCount, 0),
    calledOnce: fn => assert.equal(fn.callCount, 1),
  }};
  const semver = {
    major: version => invoke('major', version),
    rcompare: (a, b) => invoke('rcompare', a, b),
  };
  const npm = {
    getLatestVersion() { throw new Error('Missing latest version fixture'); },
    getLatestSafeUpgradeVersion() { throw new Error('Missing safe version fixture'); },
    resolveVersion() { throw new Error('Missing eligible version fixture'); },
    getPackageInfo() { throw new Error('Missing metadata fixture'); },
  };
  class DriverCommand {
    constructor({config}) { this.config = config; }
    async checkForExtensionUpdate(name) {
      const request = {home: this.config.appiumHome, record: this.config.installedExtensions[name]};
      const replies = {};
      for (;;) {
        const step = invoke('checkUpdates', request, replies);
        if (step.result) return step.result;
        assert.ok(!Object.hasOwn(replies, step.key));
        replies[step.key] = await npm[step.operation](...step.args);
      }
    }
    async updateExtension() { throw new Error('No update callback'); }
    async _update(opts) {
      const name = opts.installSpec;
      const update = await this.checkForExtensionUpdate(name);
      const action = invoke('update', opts, update);
      const errors = {}, updates = {};
      if (action.warning) this.log.warn(action.warning);
      if (action.error) errors[name] = new Error(action.error);
      if (action.target) {
        await this.updateExtension(name, action.target);
        updates[name] = {from: update.current, to: action.target};
      }
      return {updates, errors};
    }
  }
  const tempDir = {openDir: () => fs.mkdtemp('/tmp/appium-')};
  ${cli(13, 23)}
    config = {appiumHome, installedExtensions: {}};
  ${cli(27, 42)}
    await fs.rmdir(appiumHome);
  ${cli(44, 238)}

  const mkdtemp = fs.mkdtemp;
  async function mkdir(dir) { dirs.set(dir, 0o700); }
  async function writeFile(path, contents) { files.set(path, contents); }
  async function readFile(path) { assert.ok(files.has(path)); return files.get(path); }
  Object.assign(fs, {mkdir, rm});
  async function rm(dir) {
    for (const entries of [dirs, files, aliases]) {
      for (const key of entries.keys()) if (key === dir || key.startsWith(dir + '/')) entries.delete(key);
    }
  }
  async function readConfigFile(path) {
    return invokeFor('parser', 'readConfigFile', history, {path}, Object.fromEntries(files), []);
  }
  const globalLog = new EventEmitter();
  let activeFilters = [];
  const clearLogSink = () => { activeFilters = []; };
  function warning(message) {
    globalLog.emit('log.warn', {message});
    globalLog.emit('log', {message});
  }
  const log = {
    unwrap: () => ({async loadSecureValuesPreprocessingRules(rules) { activeFilters = rules; }}),
    warn(text) { for (const message of invoke('mask', activeFilters, text)) warning(message); },
  };
  async function init(options = {}) {
    const input = {appiumHome: process.env.APPIUM_HOME, ...options};
    const result = invoke('initialize', history, input, process.argv.slice(2), Object.fromEntries(files));
    history = result.history;
    if (result.failure) throw new Error(result.failure);
    if (result.filters) activeFilters = result.filters;
    for (const message of result.warnings) warning(message);
    for (const [method, value] of result.output) console[method](value);
    const {manifest, args, defaults} = result;
    const config = kind => ({isInstalled: name => invoke('installed', manifest, kind, name)});
    const extensionArgs = (kind, name) => invoke('extensionArgs', args, defaults, kind, name) ?? undefined;
    return {
      parsedArgs: args, entries: result.entries,
      driverConfig: config('driver'),
      pluginConfig: config('plugin'),
      appiumDriver: {
        getCliArgsForDriver: name => extensionArgs('driver', name),
        getCliArgsForPlugin: name => extensionArgs('plugin', name),
      },
    };
  }
  exposeApi({finalizeSchema, getSchema, validate, readConfigFile, writeFileSync(url, contents) {
    const file = fileURLToPath(url);
    assert.ok(dirs.has(path.dirname(file)));
    files.set(file, contents);
  }});
  const fetch = transport.fetch;
  async function main(options) {
    const {parsedArgs, entries} = await init(options);
    for (const {path, member} of entries) {
      const driver = await modules.loadDriver(path);
      assert.equal(typeof driver[member], 'function', 'Missing driver export ' + member);
    }
    const routeConfiguringFunction = transport.routeConfiguringFunction({
      sessionExists: () => false,
      async executeCommand(command) {
        assert.equal(command, 'getStatus');
        return invokeFor('umbrella', 'status', false);
      },
    });
    return transport.server({
      port: parsedArgs.port, hostname: parsedArgs.address, cliArgs: parsedArgs, routeConfiguringFunction,
    });
  }
  ${initializer(14, 357)}

  // Manifest reads use JSON, a YAML subset. Owned locks are snapshots of
  // native exclusive-create files. The host only advances the mock clock
  // and invokes callbacks explicitly requested by the native transaction.
  const DRIVER_TYPE = 'driver';
  const YAML = JSON;
  const timers = new Map();
  let now = 0, locks = {};
  const sandbox = {
    useFakeTimers() {
      return {
        countTimers: () => timers.size,
        async tickAsync(ms) {
          now += ms;
          for (const [wake, due] of timers) {
            if (due <= now) { timers.delete(wake); wake(); }
          }
          await Promise.resolve();
        },
      };
    },
  };
  const existsSync = file => files.has(file) || Object.hasOwn(locks, file);
  Object.assign(fs, {
    rimraf: rm,
    symlink: async (target, alias) => { aliases.set(alias, target); },
    exists: async file => existsSync(file),
    readFile: async file => files.get(file),
    writeFile,
  });
  const snapshot = () => ({
    files: Object.fromEntries(files), modes: Object.fromEntries(dirs),
    aliases: Object.fromEntries(aliases), locks,
  });
  function resolveManifestPath(home) { return invoke('manifestPath', home); }
  function resolveManifestLockfilePath(home, user = '/users/appium') {
    return invoke('manifest', {home, user, operation: 'lockPath'}, snapshot());
  }
  const errors = {
    ${extension(137, 139)}
  };
  async function transaction(operation, home, {user = '/users/appium', behavior, config, args = {}} = {}) {
    const request = {operation, owner: String(++sequence), home, user, args};
    const start = now;
    let value;
    for (;;) {
      const result = invoke('manifest', {...request, elapsed: now - start}, snapshot());
      locks = result.locks;
      const event = result.event;
      if (event.write) {
        dirs.set(home, dirs.get(home) ?? 0o755);
        dirs.set(path.dirname(event.path), 0o755);
        files.set(event.path, event.write);
      }
      if (config && event.installed) {
        config.installedExtensions = JSON.parse(event.installed);
        config.printValidationSummary = logger => event.problems.forEach(text => logger.error(text));
      }
      switch (event.action) {
        case 'wait':
          await new Promise(wake => timers.set(wake, now + event.wait_ms));
          continue;
        case 'callback':
        case 'execute':
          try {
            value = event.action === 'callback'
              ? await behavior() : await new FakeExtensionCommand({config, json: event.json}).execute(args);
          } catch (error) { request.failure = error.message; }
          request.completed = true;
          continue;
        case 'quit': return errors.errAndQuit(event.json, event.message);
        case 'throw': throw new Error(event.message);
        case 'done': return value;
        default: assert.fail('Unknown transaction action: ' + event.action);
      }
    }
  }
  const withManifestLock = (home, behavior, user) => transaction('guard', home, {behavior, user});
  const Manifest = {getInstance: home => ({read: () => transaction('read', home)})};
  async function loadExtensions(home) {
    const driverConfig = {appiumHome: home};
    await transaction('load', home, {config: driverConfig});
    return {driverConfig};
  }
  function runExtensionCommand(args, config) {
    return transaction('command', config.appiumHome, {args, config});
  }
  ${extension(17, 17)}
  ${extension(23, 118)}
  ${extension(123, 123)}
  ${extension(150, 449)}
  ${extension(453, 453)}
  ${extension(457, 457)}
  ${extension(471, 472)}
    envModule = {
      resolveManifestLockfilePath: home => resolveManifestLockfilePath(home, fakeHomeDir),
      withManifestLock: (home, behavior) => withManifestLock(home, behavior, fakeHomeDir),
    };
  ${extension(474, 520)}
  after(() => {
    assert.deepEqual(locks, {});
    assert.equal(timers.size, 0);
  });
}
`);
  run({invoke, invokeFor, packages, createSandbox, fixtureLoader, transport});
}
