import assert from 'node:assert/strict';
import {readFileSync, realpathSync} from 'node:fs';
import os from 'node:os';
import {objectTable, systemBindings, timerBindings} from './environment.mjs';
import {bindings} from './fs.mjs';
import {decode as decodePlist} from './plist.mjs';
import {posix as path} from 'node:path';
import {loadSuite} from '../suites.mjs';

// These suites build temporary package trees. Record the original fixture
// operations in memory and pass snapshots to Blood without using the host FS.
function projects() {
  const base = '/projects';
  const dirs = new Set([base]);
  const files = new Map();
  let sequence = 0;

  function mkdir(dir, {recursive = false} = {}) {
    if (!dir.startsWith(base + '/')) throw new Error('Invalid fixture path');
    const parent = path.dirname(dir);
    if (!dirs.has(parent)) {
      if (!recursive) throw new Error('Missing fixture directory');
      mkdir(parent, {recursive});
    }
    dirs.add(dir);
  }

  return {
    tmpdir: () => base,
    mkdir,
    mkdtemp(prefix) {
      const dir = prefix + ++sequence;
      mkdir(dir);
      return dir;
    },
    writeFile(file, data) {
      if (!dirs.has(path.dirname(file))) throw new Error('Missing fixture directory');
      files.set(file, data);
    },
    rm(root, {recursive}) {
      if (!recursive || !dirs.has(root)) throw new Error('Invalid fixture cleanup');
      for (const file of files.keys()) if (file.startsWith(root + '/')) files.delete(file);
      for (const dir of dirs) if (dir === root || dir.startsWith(root + '/')) dirs.delete(dir);
    },
    snapshot(root) {
      if (!dirs.has(root)) throw new Error('Unknown fixture directory');
      return Object.fromEntries([...files]
        .filter(([file]) => file.startsWith(root + '/'))
        .map(([file, data]) => [path.relative(root, file), data]));
    },
  };
}

export default async function register({pinned, invoke, invokeFor, packages}) {
  await registerSupport(pinned, invoke, invokeFor, packages);
  const unit = (name, hash) => pinned('archward/test/unit/' + name, hash);
  const modules = await unit('analysis/modules.ts',
    '79eae778ff0e8f781f8689440a7cefaec243a2ebf18c44d984f63a0a2f975b67');
  const boundaries = await unit('analysis/boundaries.spec.ts',
    '69d7a4b03a6de6c41e664bb37e68304d134c2d7c220c27e4224842dfbac30da0');
  const cycles = await unit('analysis/cycles.spec.ts',
    '4a1471809c2573ba2ed5c43a002cbec3d56713f9f512d4a729ee98543bd58f92');
  const exports = await unit('analysis/exports.spec.ts',
    '3d418ab8370071a208db8f3e070c2bb9e111d8e27ccc1aaf2bb134ffafe9e776');
  const graph = await unit('analysis/graph.spec.ts',
    'ee2247dd9e63591219ff5eb060de7ffab346c09d3e0a708fdbba24dd8a921449');
  const model = await unit('analysis/model.spec.ts',
    'fb4c70671784b3c6e5733b1481fe1a667b3f00901bb407bf34c582782f1b27ed');
  const imports = await unit('analysis/package-imports.spec.ts',
    'cd88d238d115fd0ef65a975ea3e7918ed4abbb40c0b20e940c879a0d0be93d76');
  const baseline = await unit('baseline.spec.ts',
    'ac040782feb056ca785aacf9257bb2f42afc8009bb2c36855186effd89df33bd');
  const config = await unit('config.spec.ts',
    'e78aceede2ec564b185f3f58d78b2f06db702161efbf78579debcf35de8752e7');
  const init = await unit('init/derive.spec.ts',
    'edc4ab549948323aba21bd3e22256f58b5c483344dccfffbc15050c0b7a51060');
  const report = await unit('report.spec.ts',
    'e528446459563f1ab3f60dd0c32e406c665db4bc03ad1de180b15d22aa7278e1');
  const workspaces = await unit('workspaces.spec.ts',
    '91f51ed2cdadec3b90abe407af406a3c1a91318b45e6a88a17500254e657564d');

  const run = await loadSuite('hemium:unit-archward', `
    ${imports(1, 1)}
    ${imports(4, 5)}
    ${modules(3, 15)}
    export default function register({
      mkdir, mkdtemp, tmpdir, writeFile, rm, findWorkspacePackages,
      parseModel, buildOwnership, allowedEdges, findBoundaries, cycleKey, isRuntimeCycle,
      classifyCycles, findUnresolvedImports, isExportedSubpath, parseScopedSpecifier,
      externalPackageName, readDeclaredDependencies, findPackageImports, diffAgainstBaseline,
      parseConfig, normalizeSourceRoot, deriveComponents, deriveEdges, renderModel, formatReport,
    }) {
      ${boundaries(9, 65)}
      ${cycles(9, 43)}
      ${exports(6, 37)}
      ${graph(7, 19)}
      ${model(7, 55)}
      ${imports(16, 177)}
      ${baseline(6, 14)}
      ${config(6, 49)}
      ${init(7, 69)}
      ${report(7, 57)}
      ${workspaces(9, 48)}
    }
  `);

  const fixtures = projects();
  const models = new WeakMap();
  const call = name => invoke.bind(null, name);
  run({
    ...fixtures,
    parseModel(input) {
      invoke('parseModel', input);
      return input;
    },
    buildOwnership(input) {
      const ownership = {
        componentIds: new Set(invoke('buildOwnership', input)),
        ownersOf: file => invoke('ownersOf', input, file),
      };
      models.set(ownership, input);
      return ownership;
    },
    allowedEdges: (model, ids) => new Set(invoke('allowedEdges', model, [...ids])),
    findBoundaries(modules, {ownership, allowed, prefix}) {
      return invoke('findBoundaries', modules, models.get(ownership), {prefix, allowed: [...allowed]});
    },
    cycleKey: call('cycleKey'),
    isRuntimeCycle: (files, edges) => invoke('isRuntimeCycle', files, [...edges]),
    classifyCycles: call('classifyCycles'),
    findUnresolvedImports: call('findUnresolvedImports'),
    isExportedSubpath: call('isExportedSubpath'),
    parseScopedSpecifier: call('parseScopedSpecifier'),
    externalPackageName: call('externalPackageName'),
    async readDeclaredDependencies(root) {
      const {name, runtime, dev, typed} = invoke('readDeclaredDependencies', fixtures.snapshot(root)['package.json']);
      return {name, runtime: new Set(runtime), dev: new Set(dev), typed: new Set(typed)};
    },
    async findPackageImports(modules, {declared, ...context}) {
      const {name, runtime, dev, typed} = declared;
      return invoke('findPackageImports', modules, {
        ...context, declared: {name, runtime: [...runtime], dev: [...dev], typed: [...typed]},
      }, fixtures.snapshot(context.packageDir));
    },
    diffAgainstBaseline: call('diffAgainstBaseline'),
    parseConfig: call('parseConfig'),
    normalizeSourceRoot: call('normalizeSourceRoot'),
    deriveComponents: call('deriveComponents'),
    deriveEdges: call('deriveEdges'),
    renderModel: call('renderModel'),
    formatReport: call('formatReport'),
    async findWorkspacePackages(root) {
      return invoke('findWorkspacePackages', root, fixtures.snapshot(root));
    },
  });
}

// Bind the Blood package index to actual support functions. ES namespace
// imports share a sealed, null-prototype object. The named fs export is the
// same instance used by tempDir and by the archive reader.
function bindSupport(invoke, invokeFor) {
  const call = group => invokeFor.bind(null, group);
  const env = call('environment');
  const {fs, tempDir} = bindings(call('fs'));
  const methods = (group, names) => Object.fromEntries(names.map(name => [name, call(group).bind(null, name)]));
  const modules = {
    './fs.js': {fs},
    './tempdir.js': tempDir,
    './system.js': systemBindings(env, os, () => ({stdout: os.machine()})),
    './util.js': methods('util', ['wrapElement', 'escapeSpace', 'escapeRegExp', 'uniq']),
    './net.js': methods('network', ['formatHostnameForUrl']),
    './node.js': {getObjectSize: value => env('getObjectSize', objectTable(value).nodes)},
    './timing.js': {Timer: timerBindings(env, process)},
    './console.js': methods('console', ['styleText', 'stripColors']),
    './logging.js': {LEVELS: invokeFor('console', 'getLogger', {}).levels},
    './plist.js': {parsePlist: data => decodePlist(invokeFor('plist', 'parsePlist', Buffer.from(data).toString('base64')))},
    './doctor.js': Object.fromEntries(['ok', 'nok', 'okOptional', 'nokOptional']
      .map(method => [method, invoke.bind(null, 'doctorCheck', method)])),
    './zip.js': {async assertValidZip(file) {
      const data = await fs.exists(file) ? await fs.readFile(file) : undefined;
      return invoke('assertValidZip', file, data?.length, data?.toString('ascii', 0, 2));
    }},
  };
  const api = {};
  for (const {name, source, member} of invoke('supportIndex')) {
    const mod = modules[source];
    assert.ok(mod && !Object.hasOwn(api, name), 'Invalid support binding ' + name);
    api[name] = member === '*' ? Object.freeze(Object.assign(Object.create(null), mod)) : mod[member];
  }
  return api;
}

async function registerSupport(pinned, invoke, invokeFor, packages) {
  const index = await pinned('support/test/unit/index.spec.ts',
    'bb3f1c0c5ab8c420bffb42605d1362c1e5724e4517c85e8931b0c9cc015090e8');
  const layering = await pinned('support/test/unit/internal/layering.spec.ts',
    '443c0ad9d5d92cb99b171de719261155f265288f2e9c611fc1fa1992ba11cf9d');
  const barrel = await pinned('support/lib/index.ts',
    'ef809d24146554510b39ad8b2efac1c168d2e7a09a0cadde73a86906e3aea533');
  const lib = realpathSync(path.resolve(packages, 'support/lib'));
  const api = bindSupport(invoke, invokeFor);
  // Sanity checks for actual callable namespaces and the shared MemFs.
  assert.deepEqual(Object.keys(api), barrel(16, 27).match(/\w+/g));
  assert.ok(api.logger.LEVELS.includes('info'));
  assert.equal(api.system.isMac(), os.type() === 'Darwin');
  const dir = await api.tempDir.openDir();
  try { assert.equal(await api.fs.exists(dir), true); }
  finally { await api.fs.rimraf(dir); }
  assert.ok(Object.values(api.util.wrapElement('key')).includes('key'));

  const run = await loadSuite('hemium:unit-support-index', `
    ${layering(1, 4)}
    export default function register({LIB, AppiumSupport, readEdges}) {
      ${index(6, 46)}
      ${layering(10, 28)}
      ${layering(61, 124)}
    }
  `);
  function readEdges(file) {
    assert.ok(realpathSync(file).startsWith(lib + path.sep));
    const source = readFileSync(file, 'utf8');
    const edges = invoke('relativeImports', file, source);
    // Check that every declaration in the pinned snapshot reached the suite.
    // The source scan is only a cross-check. Blood selects and classifies edges.
    const targets = [...source.matchAll(/\b(?:from|import)\s*['"](\.{1,2}\/[^'"]+)['"]/g)]
      .map(([, spec]) => path.resolve(path.dirname(file), spec.replace(/\.js$/, '.ts')));
    assert.deepEqual(edges.map(edge => edge.to), targets, file);
    return edges;
  }
  run({LIB: lib, AppiumSupport: api, readEdges});
}
