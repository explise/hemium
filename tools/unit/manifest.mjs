// Original Appium assertions on in-memory manifests and extension metadata.
import {loadSuite} from '../suites.mjs';

export default async function register({pinned, invoke, packages}) {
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

  const run = await loadSuite('hemium:unit-manifest', `
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {describe, it, beforeEach} from 'node:test';
${constants(6, 6)}
${constants(11, 11)}
${constants(99, 99)}
${helpers(57, 59)}

export default function register(invoke) {
  const APPIUM_VER = invoke('appiumVersion');
  // JSON has no undefined value. Omitted diagnostic values round-trip as undefined.
  const problems = values => values.map(({err, val}) => ({err, val}));
  const manifestValidator = {
    validateManifestEnvelope: data => invoke('validateManifestEnvelope', data),
    describeValidationErrors: errors => invoke('describeValidationErrors', errors),
    getCommonManifestProblems: data => problems(invoke('getCommonManifestProblems', data)),
    getDriverManifestProblems: data => problems(invoke('getDriverManifestProblems', data)),
  };

  // Keep one handle per test home. All data changes come back as Blood snapshots.
  class Manifest {
    data = invoke('initialData');
    static getInstance(home) {
      const handles = Manifest.getInstance.cache;
      if (!handles.has(home)) handles.set(home, new Manifest());
      return handles.get(home);
    }
    get schemaRev() { return this.data.schemaRev; }
    setSchemaRev(rev) { this.data = invoke('setSchemaRev', this.data, rev); }
    getExtensionData(kind) { return invoke('getExtensionData', this.data, kind); }
    setExtension(kind, key, entry) {
      this.data = invoke('setExtension', this.data, kind, key, entry).data;
    }
    addExtensionFromPackage(pkg, path) {
      const result = invoke('addExtensionFromPackage', this.data, pkg, path);
      this.data = result.data;
      return result.changed;
    }
    hasDriver(key) { return invoke('hasExtension', this.data, DRIVER_TYPE, key); }
    hasPlugin(key) { return invoke('hasExtension', this.data, PLUGIN_TYPE, key); }
  }
  Manifest.getInstance.cache = new Map();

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
  class ExtensionConfig {
    seen = [];
    constructor(kind, manifest) {
      this.kind = kind;
      this.manifest = manifest;
    }
    addExtension(key, data) { this.manifest.setExtension(this.kind, key, data); }
    extensionDesc(key, data) { return invoke('extensionDesc', this.kind, key, data); }
    getGenericConfigProblems(data) { return manifestValidator.getCommonManifestProblems(data); }
    getWarnings(key, data) { return invoke('getWarnings', data); }
    diagnostics(method, data, key) {
      const result = invoke(method, this.kind, data, key, this.seen);
      this.seen = result.seen;
      return problems(result.problems);
    }
    getConfigProblems(data, key) { return this.diagnostics('getConfigProblems', data, key); }
    getSchemaProblems(data, key) { return this.diagnostics('getSchemaProblems', data, key); }
    getProblems(key, data) { return this.diagnostics('getProblems', data, key); }
  }
  const DriverConfig = {create: m => new ExtensionConfig(DRIVER_TYPE, m)};
  const PluginConfig = {create: m => new ExtensionConfig(PLUGIN_TYPE, m)};

  // Entire validator and migration suites, then only value-based cases.
  ${validator(7, 181)}
  ${migrations(10, 124)}

  ${manifest(15, 15)}
  ${manifest(113, 120)}
  ${manifest(302, 500)}
  ${manifest(558, 594)}

  ${extension(15, 15)}
  ${extension(54, 181)}
  ${extension(579, 580)}

  ${driver(33, 33)}
  ${driver(35, 35)}
  ${driver(67, 68)}
  ${driver(74, 74)}
  ${driver(125, 125)}
  ${driver(203, 401)}
  ${driver(418, 421)}
  ${driver(470, 471)}

  ${plugin(30, 30)}
  ${plugin(32, 32)}
  ${plugin(55, 56)}
  ${plugin(62, 62)}
  ${plugin(113, 204)}
  ${plugin(223, 269)}
  ${plugin(327, 328)}
}
`);
  run(invoke);
}
