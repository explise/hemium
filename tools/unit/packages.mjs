// Replay original mock-only npm assertions and the registry's metadata fixtures.
// There is no npm executable, package loading, registry server or filesystem I/O.
import {loadSuite} from '../suites.mjs';
import {createSandbox} from './timeouts.mjs';

// Both the package-change assertions and the manifest loader use the same
// directory, hash options and write decision returned by the native code.
export async function probeDependencyChange(invoke, {MockAppiumSupport, MockPackageChanged}, home) {
  let probe;
  try { probe = invoke('hashProbe', home); }
  catch (error) {
    if (error.error === 'invalid argument') throw new TypeError(error.message);
    throw error;
  }
  try { await MockAppiumSupport.fs.mkdirp(probe.directory); }
  catch (error) { return invoke('packageDidChange', home, {mkdirError: error.message}); }
  const result = await MockPackageChanged.isPackageChanged(probe.options).catch(() => ({}));
  const plan = invoke('packageDidChange', home, result);
  if (plan.writeHash) {
    try { await result.writeHash(); }
    catch (error) { return invoke('packageDidChange', home, {...result, writeError: error.message}); }
  }
  return plan.changed;
}

export default async function register({pinned, invoke}) {
  const constants = await pinned('appium/lib/constants.ts',
    '485168a02d372e8e2d799350b6cf3d9c7cd298f21b8e94434142a786cef29686');
  const metadata = await pinned('appium/package.json',
    '902458593b904f42ee2491a49628e977ae8b52e4921b100229884ae62cf14f43');
  const lock = await pinned('../package-lock.json',
    'feb8d09a887e1766a4e87a6cf65c13d7a53f7ff6935efdf545291d2068693034');
  const packageJson = await pinned('appium/test/unit/utils/package-json.spec.ts',
    '31f77545d9fd1d060d61fd7fc2a2fadba0c2e453f0af9bd2eedec410d4307ce6');
  const read = await pinned('appium/test/unit/utils/read-package.spec.ts',
    'b3666efe31671e93d830aa8e2a10c93546ce91415f32f451c0c90428b5bb4fbb');
  const npm = await pinned('appium/test/unit/utils/npm.spec.ts',
    '8998190515d05eb307d3a5686796b2384fe16c87364ad933648c6aab767518eb');
  const release = await pinned('appium/test/unit/utils/npm-registry.spec.ts',
    '22a97683ac276d9ec2e1f0d6fd36089580c7367d4862b74338a3a57be909489c');
  const changed = await pinned('appium/test/unit/extension/package-changed.spec.ts',
    '9953a87c708d2a126c13fe87439194684a27c8039830aa3403299fb04866d80c');
  const mocks = await pinned('appium/test/unit/extension/mocks.ts',
    'acdb34230d07ee820fc7a9d5ac62224d704e186d9e8ad0e9c04b70abe333beaf');

  const run = await loadSuite('hemium:unit-packages', `
import assert from 'node:assert/strict';
import path from 'node:path';
import {afterEach, beforeEach, describe, it} from 'node:test';
${constants(72, 72)}
${constants(77, 77)}
${constants(82, 82)}
${npm(12, 15)}

// The original tests construct their own package trees. Paths below index only this map.
const files = new Map();
const directories = new Set();
const modes = new Map();
const links = new Map();
const locks = new Map();
const resolve = file => links.get(file) ?? file;
const snapshot = () => Object.fromEntries([...files, ...Array.from(links, ([file, target]) => [file, files.get(target)])]);
const mkdir = async dir => { directories.add(dir); };
let serial = 0;
const tempDir = {async openDir() {
  const dir = '/fixtures/project-' + (++serial);
  await mkdir(dir);
  return dir;
}};
const writeFile = async (file, data, options) => {
  const target = resolve(file);
  if (files.has(target) && options?.flag === 'wx') throw new Error('File already exists');
  files.set(target, data);
  modes.set(target, modes.get(target) ?? options?.mode ?? 0o644);
};
const fs = {
  writeFile, mkdir, mkdirp: mkdir,
  async realpath(dir) { return path.resolve(resolve(dir)); },
  async exists(file) { return files.has(resolve(file)) || directories.has(file); },
  async which() { throw new Error('Executable lookup requires a mock'); },
  async stat(file) { return {mode: modes.get(resolve(file))}; },
  async chmod(file, mode) { modes.set(resolve(file), mode); },
  async symlink(target, file) { links.set(file, target); },
  async lstat(file) { return {isSymbolicLink: () => links.has(file)}; },
  async readdir(dir) {
    return [...files.keys(), ...directories, ...links.keys()]
      .filter(entry => path.dirname(entry) === dir).map(entry => path.basename(entry));
  },
  async rename(file, target) {
    if (!files.has(file)) throw new Error('Missing fixture ' + file);
    files.set(target, files.get(file));
    modes.set(target, modes.get(file));
    files.delete(file);
    modes.delete(file);
  },
  async readFile(file) {
    if (!files.has(resolve(file))) throw new Error('Missing fixture ' + file);
    return files.get(resolve(file));
  },
  async rimraf(dir) {
    for (const entries of [files, directories, modes, links]) {
      for (const file of entries.keys()) {
        if (file === dir || file.startsWith(dir + path.sep)) entries.delete(file);
      }
    }
  },
};
const log = {warn: console.warn};
${npm(985, 996)}

export default function register(invoke, metadata, createSandbox, inventory, probeDependencyChange) {
  const npmPackage = invoke('readPackage', metadata);
  const readPackage = async ({cwd}) => invoke('readPackage', files.get(path.join(cwd, 'package.json')));
  ${packageJson(6, 12)}
  ${read(10, 52)}

  // Recreate the original injected dependencies for each test instead of
  // overwriting Node's module cache. Calls are recorded by node:test.
  ${changed(12, 18)}
    beforeEach(() => {
      const sandbox = createSandbox();
      ${mocks(84, 95)}
      };
      ${mocks(120, 128)}
      mocks = {MockPackageChanged, MockAppiumSupport};
    });
    beforeEach(() => {
      ${changed(28, 29)}
      packageDidChange = home => probeDependencyChange(invoke, mocks, home);
    });
  ${changed(51, 128)}

  // Use the pinned workspace's lockfile layout as the installed module snapshot.
  const resolveFrom = async (cwd, id) => invoke('resolveFrom', cwd, id, inventory);
  const replace = async (file, data) => {
    const target = await fs.realpath(file);
    const {mode} = await fs.stat(target);
    const plan = invoke('replacement', file, target, mode, String(++serial));
    try {
      await fs.writeFile(plan.temporary, data, {mode: plan.mode, flag: 'wx'});
      if (plan.restore != null) await fs.chmod(plan.temporary, plan.restore);
      await fs.rename(plan.temporary, plan.target);
    } catch (error) {
      await fs.rimraf(plan.temporary);
      throw error;
    }
  };
  const system = {isWindows: () => process.platform === 'win32'};
  // Every command, policy change, lock path and receipt comes from the native plan.
  // Feed each original t.mock.method callback's result back into the next step.
  class NPM {
    async exec() {
      if (!fs.which.mock) throw new Error('Only mocked commands are supported');
      try { await fs.which(this.executable); }
      catch (cause) {
        try { invoke('npmExecutable', this.platform, null); }
        catch (error) { throw Object.assign(error, {cause}); }
      }
      throw new Error('External execution is disabled');
    }
    async replay(method, cwd, spec, options) {
      const captures = [];
      let before = snapshot();
      const step = cleanupError => invoke('npm', {
        method, cwd, spec, options, before, captures, cleanupError, files: snapshot(),
      });
      let lock, failure;
      try {
        for (;;) {
          let next = step();
          if (next.lock && next.lock !== lock) {
            if (lock) throw new Error('Lock path changed');
            while (locks.has(next.lock)) await locks.get(next.lock).promise;
            lock = next.lock;
            locks.set(lock, Promise.withResolvers());
            files.set(lock, '');
            // Replan against the snapshot after the preceding writer released its lock.
            before = snapshot();
            continue;
          }
          try {
            for (const [file, value] of Object.entries(next.files ?? {})) {
              if (value === null) await fs.rimraf(file);
              else await replace(file, value);
            }
          } catch (err) {
            if (next.argv) throw err;
            next = step(err.message);
          }
          for (const message of next.warnings ?? []) log.warn(message);
          if (next.error) throw new Error(next.error);
          if (!next.argv) return next.value;
          if (!this.exec.mock || captures.length >= 8) throw new Error('Unexpected npm command');
          const [command, ...args] = next.argv;
          const opts = {cwd};
          if (args.at(-1) === '--json') { args.pop(); opts.json = true; }
          try {
            captures.push({argv: next.argv, output: await this.exec(command, args, opts)});
          } catch (err) {
            failure = err;
            captures.push({argv: next.argv, failure: err.message});
          }
        }
      } catch (err) {
        if (err.w3cStatus && failure?.message === err.message) throw failure;
        throw err;
      } finally {
        if (lock) {
          files.delete(lock);
          locks.get(lock).resolve();
          locks.delete(lock);
        }
      }
    }
    resolveVersion(cwd, spec) { return this.replay('version', cwd, spec); }
    getLatestVersion(cwd, pkg) { return this.replay('latest', cwd, pkg); }
    getLatestSafeUpgradeVersion(cwd, pkg, current) { return this.replay('safe', cwd, pkg, current); }
    resolveRegistryPackage(cwd, spec, pkg) { return this.replay('policy', cwd, spec, pkg); }
    getPackageInfo(spec, fields) { return this.replay('info', process.cwd(), spec, fields); }
    installPackage(cwd, spec, options) { return this.replay('install', cwd, spec, options); }
    uninstallPackage(cwd, pkg) { return this.replay('uninstall', cwd, pkg); }
  }
  ${npm(17, 17)}
    // The shim failure assertion uses a Windows host with a mocked which().
    function registerShim(platform, NPM) {
      const system = {isWindows: () => platform === 'win32'};
      ${npm(18, 28)}
    }
    registerShim('win32', class extends NPM {
      platform = 'win32';
      executable = 'npm.cmd';
    });
  ${npm(30, 795)}
    const appiumRoot = '/repo/packages/appium';
  ${npm(797, 983)}

  {
    // Reuse the original package documents, excluding the tarball and HTTP transport.
    ${release(16, 24)}
    ${release(45, 70)}
    const documents = new Map();
    for (const [name, meta] of Object.entries(PACKAGES)) {
      ${release(89, 89)}
      documents.set(name, {
        ${release(94, 97)}
        ${release(99, 110)}
        ${release(116, 120)}
      });
    }
    const query = (method, cwd, name, extra = {}) => invoke('registry', {
      method, name, document: documents.get(name), settings: files.get(path.join(cwd, '.npmrc')),
      now: new Date().toISOString(), ...extra,
    });
    class NPM {
      async getLatestVersion(cwd, name) { return query('latest', cwd, name); }
      async getLatestSafeUpgradeVersion(cwd, name, current) { return query('safe', cwd, name, {current}); }
      async resolveRegistryPackage(cwd, spec, name) { return query('policy', cwd, name, {spec}); }
    }
    class Manifest {
      static getInstance(cwd) {
        const cache = Manifest.getInstance.cache;
        if (!cache.has(cwd)) cache.set(cwd, invoke('initialData'));
        return cache.get(cwd);
      }
    }
    const loadExtensions = async cwd => ({
      driverConfig: {cwd, installedExtensions: Manifest.getInstance(cwd).drivers},
    });
    class DriverCommand {
      constructor({config}) { this.config = config; }
      async checkForExtensionUpdate(key) {
        const record = this.config.installedExtensions[key];
        return query('updates', this.config.cwd, record.pkgName, {record});
      }
    }
    ${release(135, 136)}
      const registry = 'fixture';
      const supportsMinReleaseAge = invoke('registry', {
        method: 'minReleaseAge', settings: 'min-release-age=1', now: new Date().toISOString(),
      }) > 0;
    ${release(143, 149)}
    ${release(183, 304)}
  }
}
`);
  const inventory = Object.keys(JSON.parse(lock(1, 15367)).packages)
    .filter(dir => dir.includes('node_modules/')).map(dir => '/repo/' + dir + '/package.json');
  run(invoke, metadata(1, 99), createSandbox, inventory, probeDependencyChange);
}
