// Original Appium assertions on in-memory manifests and extension metadata.
import {loadSuite} from '../suites.mjs';
import {probeDependencyChange} from './packages.mjs';
import {timeoutDriver} from './timeouts.mjs';
import os from 'node:os';
import {createRequire, registerHooks} from 'node:module';
import {mock} from 'node:test';
import * as realFs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';

const require = createRequire(import.meta.url);

// Translate the upstream Sinon-style API to actual recorded node:test calls.
function createSandbox() {
  function record(target, property, initial) {
    const original = target && Object.getOwnPropertyDescriptor(target, property);
    const restore = () => {
      if (!target) return;
      if (original) Object.defineProperty(target, property, original);
      else delete target[property];
    };
    const variants = [];
    const base = {implementation: initial};
    const fn = mock.fn(function (...args) {
      const behavior = variants.find(item => isDeepStrictEqual(item.args, args)) ?? base;
      return behavior.implementation?.apply(this, args);
    });
    function methods(behavior) {
      const set = implementation => { behavior.implementation = implementation; return fn; };
      return {
        callsFake: set,
        returns: value => set(() => value),
        resolves: value => set(async () => value),
        rejects: error => set(async () => { throw error ?? new Error(); }),
      };
    }
    const getCalls = () => fn.mock.calls.map(call => ({args: call.arguments}));
    const calledWith = (...args) => getCalls().some(call => isDeepStrictEqual(call.args.slice(0, args.length), args));
    Object.assign(fn, methods(base), {
      getCalls, calledWith, restore,
      calledOnceWith: (...args) => fn.mock.callCount() === 1 && calledWith(...args),
      withArgs(...args) {
        const behavior = {args};
        variants.unshift(behavior);
        return methods(behavior);
      },
    });
    Object.defineProperties(fn, {
      called: {get: () => fn.mock.callCount() > 0},
      calledOnce: {get: () => fn.mock.callCount() === 1},
    });
    if (target) Object.defineProperty(target, property, {configurable: true, writable: true, value: fn});
    return fn;
  }
  return {
    spy: (target, property) => record(target, property, target[property]),
    stub(target, property) {
      if (target && property === 'installedExtensions') {
        return {get: getter => Object.defineProperty(target, property, {configurable: true, get: mock.fn(getter)})};
      }
      return record(target, property);
    },
  };
}

// The checkout has TypeScript sources and no built node_modules tree. Resolve
// only the pinned fixture package and its two Appium host imports. Node still
// evaluates the real unmodified class and owns its module identity.
function relaxedLoader(packages, metadata, entry, source) {
  const root = path.join(packages, 'relaxed-caps-plugin');
  const expected = pathToFileURL(path.resolve(root, metadata.exports['.'].import)).href;
  const implementation = new URL('./plugin.js', expected).href;
  const bridge = import.meta.url;
  return registerHooks({
    resolve(specifier, context, next) {
      if (specifier === metadata.name && context.parentURL === 'hemium:unit-manifest') {
        return {shortCircuit: true, url: expected};
      }
      if (specifier === expected) return {shortCircuit: true, url: expected};
      if (context.parentURL === expected && specifier === './plugin.js') return {shortCircuit: true, url: implementation};
      if (context.parentURL === implementation && ['appium/driver.js', 'appium/plugin.js'].includes(specifier)) {
        return {shortCircuit: true, url: bridge};
      }
      return next(specifier, context);
    },
    load(url, context, next) {
      if (url === expected || url === implementation) {
        return {shortCircuit: true, format: 'module-typescript', source: url === expected ? entry : source};
      }
      return next(url, context);
    },
  });
}

let callHost;
export const isStandardCap = key => callHost('manifest', 'isStandardCap', key);
export class BasePlugin {
  constructor(name, cliArgs = {}, driverId = null) {
    Object.assign(this, callHost('plugins', 'newBasePlugin', name, cliArgs, driverId));
  }
}

function environment(invoke, errors, packages, initMocks, yamlFixture) {
  const log = {warn: console.warn};
  const dirs = new Set();
  const schemaFiles = new Set(['driver-schema.js', 'plugin-schema.js'].map(name =>
    path.join(packages, 'appium/test/fixtures', name)));
  const fs = {
    ...realFs,
    async mkdtemp(prefix) {
      const dir = await realFs.mkdtemp(prefix);
      dirs.add(dir);
      return dir;
    },
    async rm(dir, options) {
      if (!dirs.has(dir)) throw new Error('Untracked fixture directory');
      await realFs.rm(dir, options);
      dirs.delete(dir);
    },
    async rimraf(dir) { await fs.rm(dir, {recursive: true, force: true}); },
  };
  const schemas = new Map();
  let mocks;
  let reload = 0;
  const resetSchema = () => schemas.clear();
  const reset = (yaml = false) => {
    Manifest.getInstance.cache = new Map();
    resetSchema();
    mocks = initMocks(createSandbox());
    if (yaml) mocks.MockAppiumSupport.fs.readFile.resolves(yamlFixture);
    mocks.migrate = mocks.sandbox.stub().resolves();
    return mocks;
  };
  const getResponseForW3CError = error => [error.w3cStatus, {value: error}];
  const problems = values => values.map(({err, val}) => ({err, val}));
  const manifestValidator = {
    validateManifestEnvelope: data => invoke('validateManifestEnvelope', data),
    describeValidationErrors: errors => invoke('describeValidationErrors', errors),
    getCommonManifestProblems: data => problems(invoke('getCommonManifestProblems', data)),
    getDriverManifestProblems: data => problems(invoke('getDriverManifestProblems', data)),
  };

  class Manifest {
    data = invoke('initialData');
    constructor(home) { this.handle = invoke('handle', home); }
    static getInstance(home) {
      const cache = Manifest.getInstance.cache;
      if (!cache.has(home)) cache.set(home, new Manifest(home));
      return cache.get(home);
    }
    get appiumHome() { return this.handle.home; }
    get manifestPath() { return this.handle.path || undefined; }
    get schemaRev() { return this.data.schemaRev; }
    setSchemaRev(rev) { this.data = invoke('setSchemaRev', this.data, rev); }
    getExtensionData(kind) { return invoke('getExtensionData', this.data, kind); }
    setExtension(kind, key, entry) {
      this.data = invoke('setExtension', this.data, kind, key, entry).data;
      return this.data[kind + 's'][key];
    }
    addExtensionFromPackage(pkg, file) {
      const result = invoke('addExtensionFromPackage', this.data, pkg, file);
      this.data = result.data;
      return result.changed;
    }
    hasDriver(key) { return invoke('hasExtension', this.data, 'driver', key); }
    hasPlugin(key) { return invoke('hasExtension', this.data, 'plugin', key); }
    async resolve() {
      if (!this.manifestPath) {
        const file = await mocks.MockAppiumSupport.env.resolveManifestPath(this.appiumHome);
        this.handle = invoke('path', this.handle, file);
      }
      return this.manifestPath;
    }
    io(write, work) {
      const {handle, first} = invoke('start', this.handle, write);
      this.handle = handle;
      const slot = write ? 'writing' : 'reading';
      if (first) this[slot] = work().finally(() => {
        this.handle = invoke('finish', this.handle, write);
        delete this[slot];
      });
      return this[slot];
    }
    read() {
      return this.io(false, async () => {
        const file = await this.resolve();
        const {fs, env} = mocks.MockAppiumSupport;
        let raw;
        try { raw = await fs.readFile(file, 'utf8'); }
        catch (error) {
          if (error.code !== 'ENOENT') return invoke('ioError', this.handle, 'read', error.message);
        }
        const plan = invoke('read', this.handle, raw);
        this.data = plan.data;
        if (plan.warning) log.warn(plan.warning);
        const migrated = plan.migrate && await mocks.migrate(this);
        const local = await env.hasAppiumDependency(this.appiumHome);
        const context = {reset: plan.reset, migrated, local};
        const refresh = () => invoke('refresh', context);
        if (refresh().compare) {
          context.changed = await probeDependencyChange(callHost.bind(null, 'packages'), mocks, this.appiumHome);
        }
        if (refresh().sync) context.synced = await this.syncWithInstalledExtensions(local);
        if (refresh().write) await this.write();
        return this.data;
      });
    }
    write() {
      return this.io(true, async () => {
        const file = await this.resolve();
        const {fs} = mocks.MockAppiumSupport;
        const directory = invoke('directory', this.handle);
        try { await fs.mkdirp(directory); }
        catch (error) { return invoke('ioError', this.handle, 'mkdir', error.message); }
        try { await fs.writeFile(file, JSON.stringify(this.data), 'utf8'); }
        catch (error) { return invoke('ioError', this.handle, 'write', error.message); }
        return true;
      });
    }
    async syncWithInstalledExtensions(local = false) {
      const {fs} = mocks.MockAppiumSupport;
      const {root, directory} = invoke('scan', this.appiumHome);
      let names;
      try { names = await fs.readdir(directory); }
      catch (error) { if (error.code !== 'ENOENT') throw error; names = []; }
      const groups = {};
      for (const scope of invoke('scan', this.appiumHome, names).scopes) {
        groups[scope] = await fs.readdir(scope).catch(() => []);
      }
      const files = {};
      for (const file of [root, ...invoke('scan', this.appiumHome, names, groups).files]) {
        if (file !== root && !await fs.exists(file)) continue;
        try { files[file] = await fs.readFile(file, 'utf8'); }
        catch { /* skip unreadable package metadata */ }
      }
      const change = invoke('sync', this.data, this.appiumHome, files, local);
      this.data = change.data;
      return change.changed;
    }
  }
  Manifest.getInstance.cache = new Map();

  async function listExtensionData(config) {
    const result = {};
    const home = config.manifest.appiumHome;
    for (const [name, data] of Object.entries(config.installedExtensions)) {
      if (data.installType !== 'npm') {
        result[name] = invoke('listItem', data);
        continue;
      }
      const latest = await mocks.MockNpm.getLatestVersion(home, data.pkgName);
      const safe = await mocks.MockNpm.getLatestSafeUpgradeVersion(home, data.pkgName, data.version);
      result[name] = invoke('listItem', data, latest, safe);
      if (result[name].unsafeUpdateVersion) {
        const metadata = await mocks.MockNpm.getPackageInfo(data.pkgName + '@' + latest);
        result[name] = invoke('listItem', data, latest, safe, metadata);
      }
    }
    return result;
  }

  const inFixture = file => [...dirs].some(dir => file.startsWith(dir + path.sep));
  class ExtensionConfig {
    seen = [];
    cache = invoke('cache');
    constructor(kind, manifest) {
      this.kind = kind;
      this.manifest = manifest;
    }
    // The original tests intentionally mutate the live manifest object.
    get installedExtensions() { return this.manifest.data[this.kind + 's']; }
    addExtension(key, data) { this.manifest.setExtension(this.kind, key, data); }
    extensionDesc(key, data) { return invoke('extensionDesc', this.kind, key, data); }
    getGenericConfigProblems(data) { return manifestValidator.getCommonManifestProblems(data); }
    getWarnings(key, data) { return this.getGenericConfigWarnings(data, key); }
    diagnostics(method, data, key, document) {
      const result = invoke(method, this.kind, data, key, this.seen, document);
      this.seen = result.seen;
      return problems(result.problems);
    }
    getConfigProblems(data, key) { return this.diagnostics('getConfigProblems', data, key); }
    getProblems(key, data) { return this.withSchema('getProblems', data, key); }
    getSchemaProblems(data, key) { return this.withSchema('getSchemaProblems', data, key); }
    async withSchema(method, data, key) {
      let document;
      if (typeof data?.schema === 'string') {
        try { document = await this.loadSchema(data); }
        catch (error) {
          if (!(error instanceof TypeError) && error.code !== 'MODULE_NOT_FOUND') throw error;
        }
      }
      return this.diagnostics(method, data, key, document);
    }
    async loadSchema(data) {
      let id;
      try { id = invoke('schemaMember', this.kind, data); }
      catch (error) {
        if (error.error === 'invalid argument') throw new TypeError(error.message);
        throw error;
      }
      if (!id) return data.schema;
      const resolved = await mocks.MockResolveFrom(this.manifest.appiumHome, id).catch(error => {
        throw Object.assign(error, {code: 'MODULE_NOT_FOUND'});
      });
      if (!schemaFiles.has(resolved) && !inFixture(resolved)) {
        throw Object.assign(new Error('Cannot find module ' + id), {code: 'MODULE_NOT_FOUND'});
      }
      if (resolved.endsWith('.json')) return JSON.parse(await realFs.readFile(resolved, 'utf8'));
      const mod = await import(invoke('schemaUrl', resolved));
      const schema = 'default' in mod ? mod.default : mod;
      return schema.__esModule ? schema.default : schema;
    }
    async readExtensionSchema(key, data) {
      const document = await this.loadSchema(data);
      const id = this.kind + '/' + key;
      const registered = invoke('registerSchema', this.kind, key, document, schemas.get(id));
      schemas.set(id, registered);
      return registered;
    }
    setListProvider(provider) {
      if (provider === this.provider) return;
      this.provider = provider;
      this.cache = invoke('replace', this.cache, !!provider);
    }
    getListData() {
      const {cache, action, result} = invoke('request', this.cache);
      this.cache = cache;
      if (action === 'empty' || action === 'cached') return Promise.resolve(result);
      if (action === 'load') {
        const complete = data => { this.cache = invoke('complete', this.cache, cache.generation, data); };
        this.pending = this.provider(this).then(
          data => { complete(data); return data; },
          error => { complete(null); throw error; },
        );
      }
      return this.pending;
    }
    async getGenericConfigWarnings(record, key) {
      const list = this.provider && invoke('needsInfo', record) ? await this.getListData() : null;
      return invoke('configWarnings', this.kind, key, record, list);
    }
    async _validate(entries) {
      const results = {};
      for (const [name, data] of Object.entries(entries)) {
        results[name] = {errors: await this.getProblems(name, data), warnings: await this.getWarnings(name, data)};
      }
      this.summary = invoke('summary', this.kind, await this.manifest.resolve(), results);
      for (const name of this.summary.invalid) delete entries[name];
      return entries;
    }
    printValidationSummary(sink) {
      const summary = this.summary;
      this.summary = undefined;
      for (const line of summary?.errors ?? []) sink.error(line);
      for (const line of summary?.warnings ?? []) sink.warn(line);
    }
    getInstallPath(key) {
      return invoke('installPath', this.manifest.appiumHome, this.installedExtensions[key]);
    }
    async requireAsync(name) {
      const root = this.getInstallPath(name);
      const io = mocks.MockAppiumSupport.fs;
      const pkg = await io.readFile(path.join(root, 'package.json'), 'utf8');
      const plan = invoke('module', root, this.installedExtensions[name], pkg,
        process.env.APPIUM_RELOAD_EXTENSIONS ? ++reload : undefined);
      const pinned = root === path.join(packages, 'relaxed-caps-plugin');
      if (!inFixture(plan.path) && !pinned) {
        require.resolve(plan.path);
        throw new Error('Unexpected extension fixture ' + plan.path);
      }
      if (!await io.exists(plan.path)) {
        throw new Error('Cannot find module ' + plan.path);
      }
      if (plan.evict) delete require.cache[await io.realpath(plan.path)];
      const exported = (await import(plan.url))[plan.symbol];
      if (!exported) throw new ReferenceError('Missing export ' + plan.symbol);
      return exported;
    }
    async findMatchingDriver(caps) {
      const lookup = (cause, exported) => {
        try { return invoke('findDriver', this.installedExtensions, caps, cause?.message, exported); }
        catch (error) {
          if (error.error === 'invalid argument') throw new Error(error.message);
          if (error instanceof errors.SessionNotCreatedError) error.cause = cause ?? new Error(error.message);
          throw error;
        }
      };
      const {driverName, version} = lookup();
      let driver;
      try { driver = await this.requireAsync(driverName); }
      catch (cause) { return lookup(cause, true); }
      return driver ? {driver, driverName, version} : lookup(undefined, false);
    }
  }
  const configFor = kind => class extends ExtensionConfig {
    static instances = new WeakMap();
    static create(manifest) {
      manifest.handle = invoke('attach', manifest.handle, kind);
      const config = new this(kind, manifest);
      this.instances.set(manifest, config);
      return config;
    }
    static getInstance(manifest) { return this.instances.get(manifest); }
  };

  // import-paths.spec.ts writes its own module tree below this temporary root.
  const tempDir = {
    async openDir() {
      const {MockResolveFrom, MockAppiumSupport} = reset();
      MockResolveFrom.callsFake(async (home, id) => path.join(home, 'node_modules', id));
      MockAppiumSupport.fs.readFile.callsFake(realFs.readFile);
      MockAppiumSupport.fs.realpath.callsFake(realFs.realpath);
      MockAppiumSupport.fs.exists.callsFake(file => realFs.access(file).then(() => true, () => false));
      return fs.mkdtemp(path.join(os.tmpdir(), 'hemium-import-'));
    },
  };
  return {
    reset, resetSchema, fs, realFs: fs, log, tempDir, manifestValidator, Manifest, ExtensionConfig,
    DriverConfig: configFor('driver'), PluginConfig: configFor('plugin'), listExtensionData,
    getResponseForW3CError, BaseDriver: timeoutDriver(callHost.bind(null, 'timeouts')),
  };
}

export default async function register({pinned, invoke, packages, errors, invokeFor}) {
  callHost = invokeFor;
  const constants = await pinned('appium/lib/constants.ts',
    '485168a02d372e8e2d799350b6cf3d9c7cd298f21b8e94434142a786cef29686');
  const helpers = await pinned('appium/test/helpers.ts',
    '856abe74bd73019d44e16f67a80c631fefecf687ac599a7a272353bb52d2472e');
  const validator = await pinned('appium/test/unit/extension/manifest-validator.spec.ts',
    '5efaa6b58e861b63731d726939822d63afbe2b426937ca96117d771d291f6a35');
  const migrations = await pinned('appium/test/unit/extension/manifest-migrations.spec.ts',
    'ad7e56c2f53ac011da4b232883b8526a64dbbd42b611faf75daea78264c9039e');
  const manifest = await pinned('appium/test/unit/extension/manifest.spec.ts',
    'cd8c57aee42b9126d7ad2b5ad699f55e0cfa5879b9e6a5a5f10c4d3fbe294af4');
  const extension = await pinned('appium/test/unit/extension/extension-config.spec.ts',
    'ae31e7626c9eb398549f3c9308255086123302342afde4ddbe27862bf31592a0');
  const driver = await pinned('appium/test/unit/extension/driver-config.spec.ts',
    'd5a55812a4f5967b4d6c49d6ec0ff1a4003c5db416d7a5997beb4b9a9461251c');
  const plugin = await pinned('appium/test/unit/extension/plugin-config.spec.ts',
    '0e9943e1108853fd1c670ac0fd51c47344dbec4c02745991cd25a35974aaf386');

  const mocksSource = await pinned('appium/test/unit/extension/mocks.ts',
    'acdb34230d07ee820fc7a9d5ac62224d704e186d9e8ad0e9c04b70abe333beaf');
  const yaml = await pinned('appium/test/fixtures/manifest/v3.yaml',
    '1ccec447146e160a2e9a0de9a136360f21e2822d2095a5a29da16a74d4c595f9');
  const imports = await pinned('appium/test/unit/extension/import-paths.spec.ts',
    '1ef71941d8c4db2ab0500c54f64f97b080933239d86ea0add6885c2b4752e698');
  await pinned('appium/test/fixtures/driver-schema.js',
    'f3a23547d3a2e1392226c1278470a499657b1aea88e07934a8493de6e192ed14');
  await pinned('appium/test/fixtures/plugin-schema.js',
    '4754a306093a662a1dce9835842515fc042465459658740ab36007edfda9754c');
  const pluginMetadata = await pinned('relaxed-caps-plugin/package.json',
    'f39cd9d482780b1b18cc6587079989452e64321b261ded20758268b819ae8758');
  const pluginEntry = await pinned('relaxed-caps-plugin/lib/index.ts',
    'c395c79fa1eb325535372cd46c36cde75b17a6e69a9869699f9cfe6398639c67');
  const pluginSource = await pinned('relaxed-caps-plugin/lib/plugin.ts',
    '676f1603d4aa81d0fef5d3c31ca36e0b3e2b6b190d14fe45999535ecfec2f67a');

  const run = await loadSuite('hemium:unit-manifest', `
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {isDeepStrictEqual} from 'node:util';
import {describe, it, before, after, beforeEach, afterEach, mock} from 'node:test';
${constants(6, 6)}
${constants(11, 11)}
${constants(99, 99)}
${helpers(57, 59)}

function initMocks(sandbox) {
  ${mocksSource(84, 100)}
  ${mocksSource(107, 110)}
  ${mocksSource(112, 113)}
  ${mocksSource(118, 148)}

export default function register(invoke, errors, packages, env, yamlFixture, installPlugin) {
  const {reset, resetSchema, fs, realFs, log, tempDir, manifestValidator, Manifest, ExtensionConfig,
    DriverConfig, PluginConfig, listExtensionData, getResponseForW3CError, BaseDriver}
    = env(invoke, errors, packages, initMocks, yamlFixture);
  const PROJECT_ROOT = path.dirname(packages);
  const APPIUM_ROOT = path.join(packages, 'appium');
  const FAKE_DRIVER_DIR = path.join(packages, 'fake-driver');
  ${helpers(50, 52)}
  const YAML = {stringify: JSON.stringify};
  const APPIUM_VER = invoke('appiumVersion');
  function migrate(manifest) {
    const result = invoke('migrate', {
      drivers: manifest.getExtensionData(DRIVER_TYPE),
      plugins: manifest.getExtensionData(PLUGIN_TYPE),
      schemaRev: manifest.schemaRev,
    });
    if (result.schemaRev !== manifest.schemaRev) manifest.setSchemaRev(result.schemaRev);
    return result.refresh;
  }

  const resolveEsmEntryPoint = exports => invoke('resolveEsmEntryPoint', exports);

  ${validator(7, 181)}
  ${migrations(10, 124)}

  ${manifest(15, 19)}
    beforeEach(() => {
      mocks = reset(true);
      ${manifest(29, 30)}
    });
  ${manifest(50, 155)}
  ${manifest(157, 594)}

  ${extension(15, 18)}
    beforeEach(() => {
      mocks = reset();
      ${extension(41, 42)}
    });
  ${extension(54, 200)}
  ${extension(202, 470)}
    let hooks;
    before(() => { hooks = installPlugin(); });
    after(() => hooks?.deregister());
  ${extension(471, 580)}

  ${driver(33, 33)}
  ${driver(35, 36)}
    beforeEach(() => { mocks = reset(true); manifest = Manifest.getInstance('/somewhere/'); });
  ${driver(76, 471)}

  ${plugin(30, 30)}
  ${plugin(32, 33)}
    beforeEach(() => { mocks = reset(true); manifest = Manifest.getInstance('/somewhere/'); });
  ${plugin(64, 328)}

  ${imports(11, 70)}
}
`);
  run(invoke, errors, packages, environment, yaml(1, 27),
    () => relaxedLoader(packages, JSON.parse(pluginMetadata(1, 70)), pluginEntry(1, 8), pluginSource(1, 84)));
}
