import {join} from 'node:path';
import {loadSuite} from '../suites.mjs';

// An isolated fixture map in place of @appium/support's temporary directories.
// Only test setup and assertions use these methods. Blood handles package
// lookup, YAML, inheritance, scaffold merging and each decision to write.
function fixtures() {
  let serial = 0;
  const files = Object.create(null);
  const directories = new Set();
  return {
    snapshot: () => ({cwd: '/', files, directories: [...directories]}),
    tempDir: {openDir() {
      const path = '/docutils/' + ++serial;
      directories.add(path);
      return path;
    }},
    fs: {
      mkdirp(path) { directories.add(path); },
      writeFile(path, text) { files[path] = text; },
      readFile(path) {
        if (!Object.hasOwn(files, path)) throw new Error('Missing docutils fixture ' + path);
        return files[path];
      },
      exists(path) { return Object.hasOwn(files, path) || directories.has(path); },
      rimraf(path) {
        for (const key of Object.keys(files)) if (key.startsWith(path + '/')) delete files[key];
        for (const key of directories) if (key === path || key.startsWith(path + '/')) directories.delete(key);
      },
    },
  };
}

export default async function register({pinned, invoke, packages}) {
  const spec = (name, digest) => pinned('docutils/test/unit/' + name + '.spec.ts', digest);
  const validate = await spec('validate', '5eefe84491cee273c6293fec2489d26de48cd4fd4efd6ff8657b2da143b6b54e');
  const site = await spec('site', 'ad524bb75c9ed9f7e4673a97c203118413435168611858125d16bc7d695472e9');
  const deploy = await spec('deploy', 'acd1250d0fa4bb168958cc59660f3e4c647d0719842b807cd6eb506c1ef73a32');
  const util = await spec('util', 'c6a7346c33ebeb3f8e6d9d8d29170ca93e2f1b85c606c9da738d5f058ba834e7');
  const init = await spec('init', 'b0d444bd916fa7571d21b8a5a906fe8e42d3b25e32e71fbe6f33ae74c3ded49c');
  const python = await spec('find-python', '907c5f50495a21f0e79c5367bb8916610dcaef23158e176432ec74760ee1d958');
  const installed = await spec('mkdocs-installed', 'd7ec267ea9bfc4d0dd31e9a7f55873ba2dc52f04bd7ae163d0212d2da0ea6a79');
  const builder = await spec('builder', '0346a3fc4c7549953f34af7a39751fed3671ec432641d6e8525b46426b2e79c1');
  const config = await spec('fs', '8555a0e843df9a9b0f1f4750cf9f3e7fa2c9bcba7bcb0e1341e8e6346bc201a1');
  const scaffold = await spec('scaffold', '9cce4e4dc6b08b8d94281d3ee5a850323bb319157ea9ef611d8e07d9191a80e5');
  const constants = await pinned('docutils/lib/constants.ts',
    'd3fe1cc5f47e52652298c5bb1c3b78eff1cf08dd592e18383cab82e1cd983845');
  const errors = await pinned('docutils/lib/error.ts',
    '3c4ac572304cef049ffdb267f0f4daf995969e39d915d7d28ba1f2d0ecb8cf7c');
  const requirementsPath = join(packages, 'docutils/requirements.txt');

  // The native plan requests an operation, the original node:test mock
  // answers it, and the next call supplies its result. No executable is run.
  async function drive(name, opts, handlers, cache) {
    const start = Date.now();
    const replies = Object.create(null);
    const causes = Object.create(null);
    for (;;) {
      const result = invoke(name, {opts, replies, cache, requirementsPath,
        cwd: process.cwd(), elapsed: Date.now() - start});
      if (!result.request) return {...result, causes};
      const [key, method, args] = result.request;
      if (Object.hasOwn(replies, key) || !Object.hasOwn(handlers, method)) {
        throw new Error('Unexpected docutils request ' + method);
      }
      try {
        replies[key] = {args, value: await handlers[method](...args)};
      } catch (error) {
        if (name !== 'validate' && !(name === 'buildSite' && (key === 'python' || key === 'exec0'))) throw error;
        causes[key] = error;
        replies[key] = {args, error: error.message, code: error.code};
      }
    }
  }

  const run = await loadSuite('hemium:unit-docutils', `
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import path from 'node:path';
import {after, afterEach, before, beforeEach, describe, it, mock} from 'node:test';
import {format} from 'node:util';
${constants(16, 16)}
${constants(21, 21)}
${constants(30, 30)}
${constants(87, 87)}
${constants(123, 123)}
${constants(130, 130)}
${errors(7, 7)}
export default function register({invoke, drive, process, requirementsPath, fixtures}) {
  const unavailable = () => { throw new Error('Unmocked docutils host operation'); };
  {
    const argify = invoke.bind(null, 'argify');
    const relative = (cwd, to) => to === undefined ? invoke.bind(null, 'relative', cwd) : invoke('relative', cwd, to);
    ${util(7, 67)}
  }
  {
    const supportFs = {readFile: unavailable};
    ${validate(13, 66)}
    DocutilsValidator = class extends EventEmitter {
      static BEGIN = 'begin';
      static END = 'end';
      static FAILURE = 'fail';
      static SUCCESS = 'ok';
      constructor(options) {
        super();
        this.options = options;
      }
      async validate() {
        const report = await drive('validate', this.options, {
          exec, findPython, isMkDocsInstalled, findMkDocsYml, readMkDocsYml, readFile: supportFs.readFile,
        }, this.cache);
        this.cache = report.cache;
        for (const [event, value] of report.events) {
          this.emit(event, event === DocutilsValidator.FAILURE ? new DocutilsError(value) : value);
        }
        if (report.error) throw new DocutilsError(report.error, {cause: report.causes.requirements});
      }
    };
    ${validate(75, 528)}
  }
  {
    ${site(13, 42)}
    buildSite = async (opts = {}) => {
      const plan = await drive('buildSite', opts, {
        requirePython, isMkDocsInstalled, findMkDocsYml, readMkDocsYml, execWithErrorHandling, spawnBackgroundProcess,
      });
      if (plan.warning) log.warn(plan.warning);
      if (plan.success) log.success(plan.success);
      if (plan.error) {
        const original = Object.values(plan.causes).find(error => error.message === plan.error);
        throw original ?? new DocutilsError(plan.error);
      }
    };
    ${site(51, 285)}
  }
  {
    ${deploy(10, 34)}
    deploy = async opts => {
      const plan = await drive('deploy', opts, {
        requirePython, isMkDocsInstalled, findMkDocsYml, findMike, execWithErrorHandling, spawnBackgroundProcess,
      });
      if (plan.error) throw new DocutilsError(plan.error);
    };
    ${deploy(45, 118)}
  }
  {
    ${init(9, 19)}
    initPython = async opts => {
      const command = invoke('initPython', {env: process.env, requirementsPath}, opts);
      if (command) await exec(...command);
    };
    ${init(22, 62)}
  }
  // Only cache the original mock's PATH lookups. Every invocation of the
  // library function still enters Blood.
  function withPathCache(fs, callback) {
    const cache = new Map();
    const which = name => {
      if (!cache.has(name)) cache.set(name, fs.which(name));
      return cache.get(name);
    };
    return Object.assign(() => callback(which), {cache});
  }
  {
    const fs = {which: unavailable};
    ${python(9, 18)}
    findPython = withPathCache(fs, async which => invoke('findPython', {
      python: await which('python'), python3: await which('python3'),
      virtualEnv: process.env.VIRTUAL_ENV, windows: process.platform === 'win32',
    }));
    ${python(20, 49)}
  }
  {
    const fs = {which: unavailable};
    ${installed(9, 15)}
    ${installed(18, 18)}
    isMkDocsInstalled = withPathCache(fs, async which => {
      const host = {mkdocs: await which('mkdocs'), python3: await which('python3')};
      const command = invoke('mkdocsProbe', host);
      if (command) host.module = await exec(...command).then(() => true, () => false);
      return invoke('isMkDocsInstalled', host);
    });
    ${installed(20, 49)}
  }
  const {fs, tempDir, snapshot} = fixtures();
  const findDeployVersion = async (packageJson, usePrefixedMajorVersion, cwd) =>
    invoke('findDeployVersion', snapshot(), {packageJson, usePrefixedMajorVersion, cwd});
  ${builder(10, 48)}
  const stringifyYaml = invoke.bind(null, 'stringifyYaml');
  const readMkDocsYml = async filepath => invoke('readMkDocsYml', snapshot(), filepath);
  ${config(10, 78)}
  const YAML = {parse: invoke.bind(null, 'parseYaml')};
  async function applyScaffold(name, opts, ...args) {
    let change;
    try {
      change = invoke(name, snapshot(), opts, ...args);
    } catch (error) {
      if (error.error === 'invalid argument') throw new DocutilsError(error.message);
      throw error;
    }
    if (change.written !== null) fs.writeFile(change.result.path, change.written);
    return change.result;
  }
  const initMkDocs = opts => applyScaffold('initMkDocs', opts);
  function createScaffoldTask(filename, defaults, description, {transform, serialize, deserialize} = {}) {
    return async opts => {
      const values = transform ? transform(defaults, ...invoke('transformArgs', snapshot(), opts)) : defaults;
      return applyScaffold('scaffold', opts, filename, values, serialize === stringifyYaml && deserialize === YAML.parse);
    };
  }
  ${scaffold(15, 177)}
}
`);
  // The original tests set two environment variables. They are scoped to
  // this suite and no host environment values are sent through the bridge.
  run({invoke, drive, requirementsPath, fixtures,
    process: {env: Object.create(null), cwd: () => process.cwd(), platform: process.platform}});
}
