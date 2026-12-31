import {loadSuite} from '../suites.mjs';
import {createSandbox} from './startup.mjs';

export default async function register({pinned, invoke, packages}) {
  const argSpec = await pinned('appium/test/unit/schema/arg-spec.spec.ts',
    '101ffd282c07c67e484675d066e8ad2b86c8be744fabb082f2073ebd2dc98b49');
  const cliArgs = await pinned('appium/test/unit/schema/cli-args.spec.ts',
    '4f780c0528971467ffe9d4ce2126abe7de2de7f2c60830ea0d4f31e1ac19f42f');
  const transformers = await pinned('appium/test/unit/schema/cli-transformers.spec.ts',
    '00228bff7e3b838171f5a019cc12752c66ca60994cde5dff79ef812afc673a67');
  const format = await pinned('appium/test/unit/schema/format-errors.spec.ts',
    '2bf8c1431255762c2c08aa73e87482ce2b66edd240cdfcbed62fe0d3bed10fd6');
  const schema = await pinned('appium/test/unit/schema/schema.spec.ts',
    'dfc4d9bd8185d9c3fb29b8725b2d7c2a7f67a4fe839a2770e70eb9c5821f8714');

  const config = await pinned('schema/lib/appium-config-schema.ts',
    'fdcdc813887175aa427aa96f4fa5bf119b22cf53cabd7bf79c77a3770c45a8e3');
  const fakeDriver = await pinned('fake-driver/lib/fake-driver-schema.ts',
    'cddc547b9e5bdadff8488e31aa2ca31cd4f5fbbf7fa90c0d389cffee48a45b73');
  const driver = await pinned('appium/test/fixtures/driver-schema.js',
    'f3a23547d3a2e1392226c1278470a499657b1aea88e07934a8493de6e192ed14');
  const defaults = await pinned('appium/test/fixtures/default-args.ts',
    '667d3d9f1763878f4bbdf8afc7ef727e627de466b08bd5b6759241d5affd71b6');
  const flattened = await pinned('appium/test/fixtures/flattened-schema.ts',
    '6e6c6bbcd21de54d1b2d777ff41b7c867aa945aa3e81d14e7fa29017b81ac916');

  const run = await loadSuite('hemium:unit-schema', `
import assert from 'node:assert/strict';
import {before, after, beforeEach, afterEach, describe, it} from 'node:test';
import {readdirSync, readFileSync, realpathSync} from 'node:fs';
${transformers(2, 4)}
${config(9, 463)}
export default function run({invoke, createSandbox, fakeDriverSchema, DRIVER_SCHEMA_FIXTURE, defaultArgsFixture, flattenedSchemaFixture}) {
  const DRIVER_TYPE = 'driver';
  const PLUGIN_TYPE = 'plugin';
  const APPIUM_CONFIG_SCHEMA_ID = 'appium.json';
  class SchemaFinalizationError extends Error {}
  class SchemaUnknownSchemaError extends Error {}
  class SchemaUnsupportedSchemaError extends Error {}
  const exceptions = {TypeError, SchemaFinalizationError, SchemaUnknownSchemaError, SchemaUnsupportedSchemaError};

  function call(name, ...args) {
    try { return invoke(name, ...args); }
    catch (error) {
      if (Object.hasOwn(exceptions, error.error)) throw new exceptions[error.error](error.message);
      throw error;
    }
  }

  class ArgSpec {
    static create(name, {extType, extName, dest, defaultValue} = {}) {
      const fields = call('argument', name, {appiumCliDest: dest, default: defaultValue}, extType, extName);
      return Object.freeze(Object.assign(new ArgSpec(), fields));
    }
    static toSchemaRef(name, ...ext) { return call('argument', name, {}, ...ext).ref; }
    static toSchemaBaseRef(...ext) { return call('schemaBase', ...ext); }
    static toArg(name, ...ext) { return call('argument', name, {}, ...ext).arg; }
    static extensionInfoFromRootSchemaId(id) { return call('extensionInfo', id); }
  }

  class RoachHotelMap {
    constructor(entries = []) {
      this.entries = [];
      for (const [key, value] of entries) this.set(key, value);
    }
    set(key, value) {
      call('map.set', this.entries, key, value);
      this.entries.push([key, value]);
      return this;
    }
    get(key) { return call('map.get', this.entries, key); }
    delete(key) { return call('map.delete', this.entries, key); }
    clear() { return call('map.clear', this.entries); }
  }

  let history = [];
  function resetSchema() { history = []; }
  async function update(method, ...args) {
    const result = call(method, history, ...args);
    history.push([method, ...args]);
    return result;
  }
  async function withNewSchema(initialize) {
    await update('enter');
    try { return await initialize(); }
    finally { await update('leave'); }
  }
  const registerSchema = (...args) => update('registerSchema', ...args);
  const finalizeSchema = () => update('finalizeSchema');
  const isFinalized = () => call('isFinalized', history);
  const getSchema = (...args) => call('getSchema', history, ...args);
  const getDefaultsForSchema = () => call('getDefaultsForSchema', history);
  const flattenSchema = () => call('flattenSchema', history);
  const validate = (...args) => call('validate', history, ...args);

  function toParserArgs(warn) {
    const registry = history.slice();
    const entries = call('toParserArgs', registry);
    for (const [flags, options] of entries) {
      if (options.type) {
        options.type = input => {
          const {value, warning} = call('parseArgument', registry, flags[0], input);
          if (warning) warn(warning);
          return value;
        };
      }
    }
    return entries;
  }

  // Pass only regular files from the suite's fresh temporary directory.
  function transform(kind, input) {
    const dir = process.cwd();
    assert.equal(path.dirname(dir), realpathSync(os.tmpdir()));
    assert.ok(path.basename(dir).startsWith('appium-cli-transformers-'));
    const files = {};
    for (const file of readdirSync(dir, {withFileTypes: true})) {
      if (!file.isFile()) continue;
      const name = path.join(dir, file.name);
      files[name] = readFileSync(name, 'utf8');
    }
    return call('transform', kind, input, files);
  }
  const transformers = {csv: v => transform('csv', v), json: v => transform('json', v)};

  ${argSpec(7, 74)}
  ${cliArgs(12, 385)}
  ${transformers(9, 63)}

  // The upstream stub is the formatter. Blood supplies its four arguments.
  ${format(9, 10)}
    ${format(12, 12)}
    const schema = {finalizeSchema, getSchema};
    function formatErrors(errors = [], config = {}, options = {}) {
      const [document, value, issues, opts] = call('errorReport', history, errors, config, options);
      return betterAjvMock(document, value, issues, {...opts, json: opts.json ?? undefined});
    }
    ${format(18, 21)}
    ${format(27, 29)}
    ${format(31, 89)}

  // Use independent registry instances instead of importing a module singleton.
  ${schema(14, 14)}
    beforeEach(resetSchema);
    ${schema(53, 517)}
}
`);
  run({
    invoke, createSandbox,
    fakeDriverSchema: await loadSuite('hemium:unit-schema-fake', fakeDriver(1, 43)),
    DRIVER_SCHEMA_FIXTURE: await loadSuite('hemium:unit-schema-driver', driver(1, 15)),
    defaultArgsFixture: await loadSuite('hemium:unit-schema-defaults', defaults(1, 30)),
    flattenedSchemaFixture: await loadSuite('hemium:unit-schema-flattened', flattened(1, 446)),
  });
}
