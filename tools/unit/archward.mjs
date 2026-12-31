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

export default async function register({pinned, invoke}) {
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
