import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {loadSuite} from '../suites.mjs';
import {createSandbox as callSandbox} from './timeouts.mjs';

// Translate Sinon expectations to Node's call records. Both the configured
// return sequence and the exact expected call count come from the tests.
function createSandbox() {
  const base = callSandbox();
  const methods = [];
  const verify = () => {
    for (const {name, method, expected} of methods) {
      assert.equal(method.mock.callCount(), expected, name + ' call count');
    }
  };
  return {
    ...base, verify,
    restore() {
      for (const {method} of methods) method.mock.restore();
      base.restore();
    },
    mock(target) {
      return {verify, expects(name) {
        const method = mock.method(target, name);
        const record = {name, method, expected: 1};
        methods.push(record);
        let index;
        return {
          once() { record.expected = 1; return this; },
          twice() { record.expected = 2; return this; },
          thrice() { record.expected = 3; return this; },
          onFirstCall() { index = 0; return this; },
          onSecondCall() { index = 1; return this; },
          returns(value) {
            if (index === undefined) method.mock.mockImplementation(() => value);
            else method.mock.mockImplementationOnce(() => value, index);
            return this;
          },
        };
      }};
    },
  };
}

// Marshal object references as indices. All properties, including symbols,
// non-enumerable names and array extensions, are passed to Blood for traversal.
export function objectTable(root) {
  const ids = new Map();
  const values = [];
  const nodes = [];
  function add(value) {
    if (ids.has(value)) return ids.get(value);
    const id = values.push(value) - 1;
    ids.set(value, id);
    return id;
  }
  add(root);
  for (let id = 0; id < values.length; id++) {
    const value = values[id];
    const node = {kind: typeof value, text: '', bytes: [], properties: []};
    if (value === null) node.kind = 'null';
    else if (typeof value === 'symbol') node.text = value.description ?? '';
    else if (typeof value === 'string') node.text = value;
    else if (Buffer.isBuffer(value)) {
      node.kind = 'buffer';
      node.bytes = [...value];
    } else if (typeof value === 'object') {
      if (Array.isArray(value)) node.kind = 'array';
      for (const key of Reflect.ownKeys(value)) {
        const symbol = typeof key === 'symbol';
        node.properties.push({
          name: symbol ? key.description ?? '' : key,
          target: add(value[key]), symbol, enumerable: Object.prototype.propertyIsEnumerable.call(value, key),
        });
      }
    }
    nodes.push(node);
  }
  return {nodes, values};
}

function objectBindings(invoke, files) {
  const handles = new WeakMap();
  let serial = 0;
  let ids = {};
  return {
    getObjectSize(value) { return invoke('getObjectSize', objectTable(value).nodes); },
    getObjectId(value) {
      if (!handles.has(value)) handles.set(value, String(++serial));
      const reply = invoke('getObjectId', ids, handles.get(value));
      ids = reply.ids;
      return reply.id;
    },
    deepFreeze(value) {
      const {nodes, values} = objectTable(value);
      for (const handle of invoke('deepFreeze', nodes)) Object.freeze(values[handle]);
      return value;
    },
    getModuleRootSync: (name, file) => invoke('getModuleRootSync', {files}, name, file),
  };
}

export function systemBindings(invoke, os, readMachine) {
  function probe(name, receiver) {
    const history = {types: []};
    for (;;) {
      const reply = invoke(name, history);
      if (!reply.call) return reply.value;
      if (reply.call === 'type') history.types.push(os.type());
      else if (reply.call === 'win64') history.win64 = receiver.isOSWin64();
      else if (reply.call === 'machine') history.machine = readMachine().stdout;
      else throw new Error('Unknown system query ' + reply.call);
    }
  }
  return {
    isMac: () => invoke('isMac', os.type()),
    isWindows: () => invoke('isWindows', os.type()),
    isLinux() { return probe('isLinux', this); },
    isOSWin64: () => invoke('isOSWin64', 'x64', false),
    async arch() { return probe('arch', this); },
  };
}

export function timerBindings(invoke, process) {
  return class Timer {
    _startTime = null;
    start() { this._startTime = process.hrtime.bigint(); return this; }
    getDuration() {
      const start = typeof this._startTime === 'bigint' ? String(this._startTime) : this._startTime;
      const reply = invoke('getDuration', start);
      return reply.readClock ? invoke('getDuration', start, String(process.hrtime.bigint())) : reply;
    }
  };
}

// Only pinned metadata enters this in-memory directory. Package sources are
// copied as data by Blood's MemFs and are never imported as JavaScript.
async function fixtureFiles(pinned) {
  const files = {};
  const digests = [
    ['appium-v1-dependency.package.json', '03d5e7b61c2b5625d5370512f557f389ee446e34216134fa0cbd1a850e2bf4fb'],
    ['appium-v2-dependency.package.json', 'f7c2b35de2ad66ce76c78708d6f4b8096f460f0daf8aa3609fcb7ea33cbdb044'],
    ['appium-v1-package/package.json', '6ba94d41064cd47e7b2e2b885fece92779212f252b8955f239d51a5457fe8d37'],
    ['appium-v2-package/package.json', '344372b7c3e7acee1875e8280c7d81a24f3f6ae6c55fa725c968efe5bbb86108'],
  ];
  for (const [name, hash] of digests) {
    const file = await pinned('appium/test/fixtures/appium-dependency/' + name, hash);
    files['/fixtures/appium-dependency/' + name] = file(1, 7);
  }
  const support = await pinned('support/package.json', 'c75af85fe7eeeede471fee62a29926d7c1eb75745cac7c3f48c3af1aa25c6ee2');
  files['/repo/support/package.json'] = support(1, 81);
  return files;
}

function packageBindings(invoke, files, process) {
  const home = '/users/fixture';
  const operations = [];
  const fs = {};
  for (const method of ['mkdirp', 'rimraf', 'unlink', 'copyFile']) {
    fs[method] = async (path, target) => {
      operations.push({method, path, target});
      invoke('files', {files, operations});
    };
  }
  let serial = 0;
  const tempDir = {async openDir() {
    const dir = '/tmp/fixture-' + ++serial;
    await fs.mkdirp(dir);
    return dir;
  }};
  function makeEnv(reader) {
    const env = invoke('constants', {home});
    for (const name of ['resolveAppiumHome', 'resolveManifestPath', 'hasAppiumDependency',
                        'findAppiumDependencyPackage', 'readPackageInDir']) {
      env[name] = async (...args) => {
        const state = {home, cwd: process.cwd(), appiumHome: process.env.APPIUM_HOME};
        if (reader) {
          try { state.package = await reader({cwd: args[0] ?? state.cwd, normalize: true}); }
          catch (error) { state.readError = error.code ?? error.message; }
        } else Object.assign(state, {files, operations});
        try {
          const value = invoke(name, state, ...args);
          return value === null ? undefined : value;
        } catch (error) {
          if (error.error === 'invalid argument') throw new TypeError(error.message);
          throw error;
        }
      };
    }
    return env;
  }
  return {fs, tempDir, makeEnv};
}

export default async function register({pinned, invoke, packages}) {
  const env = await pinned('appium/test/unit/utils/env.spec.ts',
    'e8539f3cda4903abc48d21afd0c6f558398fc60fb5eaaa15434684495cba83b6');
  const resolution = await pinned('appium/test/unit/utils/env-resolution.spec.ts',
    '1881422423b1ae4a2568af6519d99e8378cb1ca9b2546673f294b8679b3d94d7');
  const node = await pinned('support/test/unit/node.spec.ts',
    '0434d3f3e917325cff913671bee9390175a4cf49d5ad3a6e7cf7ad13517cd5c8');
  const system = await pinned('support/test/unit/system.spec.ts',
    '2d4639c7e23036374ef2144d7e815d6c9d9bbec6fd409e4708926ac71c4a4c9b');
  const timing = await pinned('support/test/unit/timing.spec.ts',
    '8af91fc8861ef1968fc77e8f7a0a7bc55dc7a9920fda1bb6ee54b0564e48acf9');

  // Replace module-loading setup with per-test bindings. Only the local
  // process fixture receives chdir, environment or clock operations.
  const run = await loadSuite('hemium:unit-environment', `
import assert from 'node:assert/strict';
import {posix as path} from 'node:path';
import {after, afterEach, before, beforeEach, describe, it} from 'node:test';
export default function run({process, os, createSandbox, fs, tempDir, makeEnv, node, system,
                             importSystemWithMockedExec, timing}) {
  const systemObj = system;
  const resolveFixture = name => path.join('/fixtures', name);
  import.meta.dirname = '/repo/support/test/unit';
  import.meta.filename = path.join(import.meta.dirname, 'node.spec.ts');
  ${env(7, 11)}
  ${env(15, 19)}
  ${env(22, 22)}
  ${env(24, 29)}
    env = makeEnv(readPackage);
  ${env(38, 44)}
  ${env(46, 230)}
  const {DEFAULT_APPIUM_HOME, findAppiumDependencyPackage, readPackageInDir,
         resolveAppiumHome, resolveManifestPath} = makeEnv();
  ${resolution(16, 185)}
  ${node(7, 134)}
  ${system(27, 111)}
  ${timing(8, 80)}
}
`);
  const files = await fixtureFiles(pinned);
  let cwd = '/repo/project';
  const process = {
    env: {}, cwd: () => cwd, chdir: next => { cwd = next; },
    hrtime: {bigint() { throw new Error('Unexpected clock read'); }},
  };
  const os = {type: () => 'Linux'};
  run({
    process, os, createSandbox, ...packageBindings(invoke, files, process),
    node: objectBindings(invoke, files), timing: {Timer: timerBindings(invoke, process)},
    system: systemBindings(invoke, os, () => ({stdout: 'x86_64'})),
    importSystemWithMockedExec: async (_context, read) => ({system: systemBindings(invoke, os, read)}),
  });
}
