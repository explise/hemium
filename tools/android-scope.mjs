// Compare registration names with trusted, pinned npm packages. This does
// not start a server or give a command credit for passing a device test.
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const [prefix, mode = '--check'] = process.argv.slice(2);
if (!prefix || !['--check', '--print', '--write'].includes(mode)) {
  throw new Error('usage: node tools/android-scope.mjs NPM_PREFIX [--check|--print|--write]');
}
const root = dirname(fileURLToPath(new URL('../package.blood', import.meta.url)));
const installed = resolve(prefix, 'node_modules/appium-uiautomator2-driver');
async function expectPackage(folder, name, version) {
  const pkg = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'));
  assert.equal(pkg.name, name);
  assert.equal(pkg.version, version);
}
await expectPackage(installed, 'appium-uiautomator2-driver', '10.13.4');
const fromDriver = createRequire(join(installed, 'package.json'));
const android = dirname(fromDriver.resolve('appium-android-driver/package.json'));
await expectPackage(android, 'appium-android-driver', '17.0.24');
const {executeMethodMap} = await import(pathToFileURL(join(installed, 'build/lib/execute-method-map.js')));
const {newMethodMap} = await import(pathToFileURL(join(installed, 'build/lib/method-map.js')));
const source = await readFile(join(root, 'src/android_inspector.blood'), 'utf8');
const registry = name => {
  const result = source.match(new RegExp('pub const ' + name + ': str = """([\\s\\S]*?)"""'));
  assert(result, 'Missing ' + name);
  return JSON.parse(result[1]);
};
const ours = registry('ANDROID_EXECUTE');
const routes = registry('ANDROID_METHODS');
const mobile = Object.keys(executeMethodMap).filter(name => name.startsWith('mobile: ')).sort();
const format = name => '`' + name + '`';
const gaps = [];
function compare(name, local, reference, field) {
  assert(reference, 'Unknown upstream entry ' + name);
  assert.equal(local.command, reference.command, name);
  assert.equal(Boolean(local.deprecated), Boolean(reference.deprecated), name);
  assert.equal(local[field]?.unwrap, reference[field]?.unwrap, name);
  for (const key of ['required', 'optional']) {
    const parameters = local[field]?.[key] ?? [];
    const expected = reference[field]?.[key] ?? [];
    assert.deepEqual(parameters, expected.filter(arg => parameters.includes(arg)), name);
    const omitted = expected.filter(arg => !parameters.includes(arg));
    if (omitted.length) gaps.push('| ' + format(name) + ' | ' + omitted.map(format).join(', ') + ' |');
  }
}
for (const [name, value] of Object.entries(ours)) {
  assert(mobile.includes(name), 'Not in the pinned mobile map ' + name);
  compare(name, value, executeMethodMap[name], 'params');
}
const entries = table => Object.entries(table).flatMap(([path, handlers]) =>
  Object.entries(handlers).map(([method, spec]) => ({name: method + ' ' + path, path, method, spec})));
const native = entries(routes);
for (const {name, path, method, spec} of native) {
  compare(name, spec, newMethodMap[path]?.[method], 'payloadParams');
}
const coreSource = await readFile(join(root, 'src/route_table.blood'), 'utf8');
const core = new Set([...coreSource.matchAll(/^(GET|POST|DELETE|PATCH|PUT) (\S+) .+ core$/gm)].map(m => m[1] + ' ' + m[2]));
assert.equal(core.size, 131);
const upstream = entries(newMethodMap);
const extra = upstream.filter(row => !core.has(row.name));
const absent = mobile.filter(name => !(name in ours)).map(name => name.slice(8));
const unlisted = extra.filter(row => !native.some(item => item.name === row.name));
assert.equal(unlisted.length + native.length, extra.length);
const output = [
  '# Native Android coverage by command name', '',
  'Compared with the exported maps of [UiAutomator2 10.13.4](https://www.npmjs.com/package/appium-uiautomator2-driver/v/10.13.4) ' +
    'and [Android driver 17.0.24](https://www.npmjs.com/package/appium-android-driver/v/17.0.24). ' +
    'The comparison uses exact method names and HTTP verb and path pairs. See [the emulator checks](android.md#what-ran-on-the-emulator) for actual behavior.', '',
  '| Registry | Native Hemium | Pinned driver |', '| --- | ---: | ---: |',
  '| `mobile:` methods | ' + Object.keys(ours).length + ' | ' + mobile.length + ' |',
  '| Additional HTTP routes outside the Appium base map | ' + native.length + ' | ' + extra.length + ' |', '',
  'The driver registers ' + upstream.length + ' HTTP verb and path pairs. Of these, ' + (upstream.length - extra.length) +
    ' overlap Appium’s base map and are excluded here. HTTP and mobile entries can expose the same operation. ' +
    'A shared name does not establish support for every argument, device model, Android version or error response.', '',
  '## Options omitted from the native Inspector', '',
  '| Command | Unadvertised parameters |', '| --- | --- |', ...gaps.sort(), '',
  '## Mobile methods outside the native registry', '',
  'Names below omit the `mobile:` prefix. Use the optional [external driver](../README.md#use-an-installed-appium-driver) ' +
    'when a test needs other UiAutomator2 features. Device setup and driver restrictions still apply.', '',
  ...(absent.length ? absent.map(name => '- ' + format(name)) : ['All mobile method names are registered.']), '',
  '## Additional HTTP routes outside the native registry', '',
  ...(unlisted.length ? unlisted.map(row => row.name).sort().map(name => '- ' + format(name))
    : ['All additional route names are registered. See the emulator checks for supported options and limits.']), '',
  '[Reproduce the comparison](../CONTRIBUTING.md#android-emulator) with the [registry checker](../tools/android-scope.mjs).', '',
].join('\n');
const path = join(root, 'docs/android-scope.md');
if (mode === '--write') await writeFile(path, output);
else if (mode === '--print') process.stdout.write(output);
else assert.equal(await readFile(path, 'utf8'), output, 'Stale Android command inventory');
