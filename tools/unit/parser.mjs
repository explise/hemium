import {valueGraph} from './util.mjs';
import path from 'node:path';
import {mock} from 'node:test';
import {isDeepStrictEqual} from 'node:util';
import {loadSuite} from '../suites.mjs';
import {createSandbox} from './timeouts.mjs';

// The loader tests use argument-specific async stubs and a standalone spy.
// Preserve their calls through node:test and expose the original call accessors.
function loaderSandbox() {
  const observed = [];
  function spy(target) {
    const fn = mock.fn(target);
    observed.push(fn);
    return Object.defineProperties(fn, {
      called: {get: () => fn.mock.callCount() > 0},
      calledOnce: {get: () => fn.mock.callCount() === 1},
      calledOnceWith: {value: (...values) => fn.mock.callCount() === 1 &&
        isDeepStrictEqual(fn.mock.calls[0].arguments, values)},
      resetHistory: {value: () => fn.mock.resetCalls()},
    });
  }
  function stub() {
    const routes = new Map();
    let fallback;
    const fn = spy(async path => routes.has(path) ? routes.get(path) : fallback());
    fn.resolves = value => { fallback = () => value; return fn; };
    fn.rejects = error => { fallback = () => { throw error; }; return fn; };
    fn.withArgs = path => ({resolves: value => routes.set(path, value)});
    return fn;
  }
  return {spy, stub, resetHistory: () => observed.forEach(fn => fn.mock.resetCalls())};
}

export default async function register({pinned, invoke, invokeFor, packages}) {
  const parser = await pinned('appium/test/unit/parser.spec.ts',
    'c70ba399a5a7afd0f07290df4e2c70c1bab84f37992a1280e7fcb8d6c134e689');
  const config = await pinned('appium/test/unit/bootstrap/config-file.spec.ts',
    'fa2132d20a1fcf86b3d852e42988981c8fc0671c989010e515be64c47a167aec');
  const fixtures = await pinned('appium/test/unit/bootstrap/config-file-fixtures.spec.ts',
    'a1fd4f70581178abb8c060a186e7814a5932b18768bb500ef7744301167b0756');
  const startup = await pinned('appium/test/unit/bootstrap/startup-config.spec.ts',
    '818881e3c8b4d02e1088057f6dbcca1d87dae88f925b20b1fed1eb5336e6ac91');
  const helpers = await pinned('appium/test/helpers.ts',
    '856abe74bd73019d44e16f67a80c631fefecf687ac599a7a272353bb52d2472e');
  const installTypes = await pinned('appium/lib/extension/manifest/install-types.ts',
    'd73a7bab2833f0ea7b7b04eccb23f81fa194ed841d25fbd9a20a3b19038a3bed');
  const fake = await pinned('fake-driver/lib/fake-driver-schema.ts',
    'cddc547b9e5bdadff8488e31aa2ca31cd4f5fbbf7fa90c0d389cffee48a45b73');
  const ext = await pinned('appium/test/fixtures/driver-schema.js',
    'f3a23547d3a2e1392226c1278470a499657b1aea88e07934a8493de6e192ed14');

  const APPIUM_ROOT = path.resolve(packages, 'appium');
  const snapshots = {};
  for (const [relative, digest] of [
    ['allow-feat.txt', 'a0ecb16ce8106af14deed5596adf5bc644d43f3b0be5e7121e74c84c7341f4a8'],
    ['deny-feat.txt', 'c3a2e29b3fde8a98363853863e06723d020d8717aa39ba2fa5f77f0c6202b87e'],
    ['caps.json', 'bf5d360a201497a7353c13dbd865c0968cacefcf8dd3b7a5904ecc8843a727f4'],
    ['log-filters.json', '6f6d98ce7f7af53f916f77c908a5981bebc417834e689477c49e8fb05008bf4a'],
    ['config/appium-config-driver-fake.json', 'bf70ae4ec97486d651774244ad381a4bd5a082ddb35dd8677ad60df25dc35560'],
    ['config/appium-config-good.yaml', '1f714392b7a20f34633585b2b2edb2cc2f1781454a774e7b21461b28cfcb9c86'],
    ['config/appium-config-good.json', '149041b5e17e1a2428ed6c4650d1c4ad8ec3f38e95930ad69654c77c27558d8f'],
    ['config/appium-config-bad.json', '0a5a4397199b4ff647974b5241871b40517f4644b4d3b05d5ffb753c99e23afa'],
    ['config/appium-config-security-array.json', 'c4e2c63b0662df1de40c8221ae69054c495e1ca61f67dff4467d59e4353941f0'],
    ['config/appium-config-security-delimited.json', '78e3e056a43fdd784dcc506a438d9cd58ebf9d47860e78e2eee45bc46093eb82'],
    ['config/appium-config-security-path.json', '31e80b7e7254d8990aa101bcf8661d2dcaca137a83c79499c2a23ba5ece45bf5'],
    ['config/appium-config-ext-unknown-props.json', '618412d495e11e7d633da1c3c8b3c33815157c1b8e525ac6edd31fd14a73451c'],
    ['config/appium-config-ext-good.json', 'c87c800b57ae473485ca11e63b1a971d460a60a2dc1ca86aa2644994bbf8486d'],
    ['config/appium-config-log-filters.json', '34594fe3224e7ec9f462891a079b74c94fb19bd3e3e5d0d267c235b74cfa5726'],
  ]) {
    const content = await pinned('appium/test/fixtures/' + relative, digest);
    snapshots[path.join(APPIUM_ROOT, 'test', 'fixtures', relative)] = content(1);
  }

  const run = await loadSuite('hemium:unit-parser', `
import assert from 'node:assert/strict';
import {Console} from 'node:console';
import {Writable} from 'node:stream';
import {readdirSync, readFileSync, realpathSync} from 'node:fs';
import {describe, it, beforeEach, afterEach, before, after, mock} from 'node:test';
${parser(2, 4)}
${fixtures(2, 2)}
${installTypes(9, 37)}

export default function run({invoke, invokeFor, valueGraph, createSandbox, loaderSandbox, APPIUM_ROOT, snapshots, fakeDriverSchema, extSchema}) {
  const DRIVER_TYPE = 'driver';
  const PLUGIN_TYPE = 'plugin';
  const SETUP_SUBCOMMAND = 'setup';
  const console = new Console(new Writable({write(chunk, encoding, done) { done(); }}));
  const log = console;
  const stripColorCodes = value => invoke('stripColorCodes', value);
  const util = {isEqual: (...args) => invokeFor('util', 'isEqual', ...valueGraph(...args))};
  const setPath = (target, ...args) => Object.assign(target, invokeFor('objects', 'setPath', target, ...args));
  ${helpers(50, 52)}

  let registry = [];
  function resetSchema() { registry = []; }
  async function registerSchema(...args) {
    invokeFor('schema', 'registerSchema', registry, ...args);
    registry.push(['registerSchema', ...args]);
  }
  async function finalizeSchema() {
    const result = invokeFor('schema', 'finalizeSchema', registry);
    if (registry.at(-1)?.[0] !== 'finalizeSchema') registry.push(['finalizeSchema']);
    return result;
  }
  const schema = {resetSchema, registerSchema, finalizeSchema,
    validate: value => invokeFor('schema', 'validate', registry, value)};
  const getDefaultsForSchema = () => invokeFor('schema', 'getDefaultsForSchema', registry);
  const normalizeConfig = input => invoke('normalizeConfig', registry, input);
  const getNonDefaultServerArgs = input => invoke('nonDefault', registry, input);
  function showConfig(...args) {
    for (const [method, value] of invoke('showConfig', ...args)) console[method](value);
  }

  // The fixture suite changes into its own temporary project. Snapshot that
  // tree only. Native discovery, parsing and validation run against MemFs.
  async function readConfigFile(filepath, options = {}) {
    const cwd = process.cwd();
    const home = os.homedir();
    const files = {};
    if (Object.hasOwn(snapshots, filepath)) {
      files[filepath] = snapshots[filepath];
    } else {
      const root = path.dirname(cwd);
      assert.equal(path.dirname(root), realpathSync(os.tmpdir()));
      assert.ok(path.basename(root).startsWith('appium-config-search-'));
      for (const entry of readdirSync(root, {recursive: true, withFileTypes: true})) {
        if (!entry.isFile()) continue;
        const file = path.join(entry.parentPath, entry.name);
        files[file] = readFileSync(file, 'utf8');
      }
    }
    const result = invoke('readConfigFile', registry, {path: filepath, cwd, home, ...options}, files);
    if (result.isEmpty) result.config = undefined;
    return result;
  }

  class ArgParser {
    constructor() {
      this.prog = invoke('programName', process.argv[1]);
      this.schema = registry.slice();
      this.rawArgs = new Map(invokeFor('schema', 'toParserArgs', this.schema));
      for (const [flags, opts] of this.rawArgs) {
        if (opts.type) opts.type = v => invokeFor('schema', 'parseArgument', this.schema, flags[0], v).value;
      }
    }
    static normalizeServerArgs(target) {
      const result = invoke('normalizeServerArgs', registry, target);
      for (const key of Object.keys(target)) delete target[key];
      return Object.assign(target, result);
    }
    parseArgsWithWarnings(tokens) {
      const dirs = [];
      const cwd = process.cwd();
      if (path.dirname(cwd) === realpathSync(os.tmpdir()) && path.basename(cwd).startsWith('appium-allow-insecure-')) {
        for (const entry of readdirSync(cwd, {withFileTypes: true})) if (entry.isDirectory()) dirs.push(entry.name);
      }
      const {args, warnings, absent, extraArgs} = invoke('parse', this.schema, tokens, snapshots, dirs);
      for (const key of absent) args[key] = undefined;
      args.extraArgs = extraArgs;
      return {args, warnings};
    }
    parseArgs(tokens) { return this.parseArgsWithWarnings(tokens).args; }
  }
  async function getParser() {
    await finalizeSchema();
    return new ArgParser();
  }

  ${parser(19, 546)}
  ${startup(13, 137)}
  {
    const fs = {readFileSync: path => snapshots[path]};
    const YAML = {parse: data => invoke('yaml', data)};
    ${config(11, 19)}
    ${config(21, 28)}
      const sandbox = loaderSandbox();
      let lc, validateSpy;
      before(async function () {
        resetSchema();
        await finalizeSchema();
        ${config(50, 60)}
      });
      ${config(81, 99)}

      // The loader returns data even for its mocked script-path case. No
      // JavaScript config is imported, parsed or evaluated by the reader.
      async function readConfigFile(path, options = {}) {
        const replies = {};
        const handlers = {...lc, validate: validateSpy};
        for (;;) {
          const step = invoke('loaded', registry, {path, cwd: process.cwd(), ...options, replies});
          if (!step.call) return step;
          if (Object.hasOwn(replies, step.call) || !Object.hasOwn(handlers, step.call)) {
            throw new Error('Unexpected config request ' + step.call);
          }
          try {
            replies[step.call] = {value: await handlers[step.call](step.arg)};
          } catch (error) {
            if (step.call === 'validate') throw error;
            replies[step.call] = {error: error.message, code: error.code ?? error.name};
          }
        }
      }
      ${config(101, 364)}
  }
  // The discovery matrix includes only the JSON, YAML and package data rows.
  // The executable module formats are intentionally unsupported.
  ${fixtures(15, 218)}
  ${fixtures(222, 223)}
  ${fixtures(230, 238)}
  ${fixtures(240, 355)}
}
`);
  run({
    invoke, invokeFor, valueGraph, createSandbox, loaderSandbox, APPIUM_ROOT, snapshots,
    fakeDriverSchema: await loadSuite('hemium:unit-parser-driver', fake(1, 43)),
    extSchema: await loadSuite('hemium:unit-parser-ext', ext(1, 15)),
  });
}
