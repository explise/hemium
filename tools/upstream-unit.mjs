// Run the original pinned TypeScript assertions against native Blood functions.
// The adapter only translates calling conventions and values between languages.
import {execFileSync} from 'node:child_process';
import {closeSync, mkdtempSync, openSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {loadSuite, pinFiles} from './suites.mjs';

const [checkout, binary, selected] = process.argv.slice(2);
if (!binary) throw new Error('usage: node tools/upstream-unit.mjs APPIUM_CHECKOUT UNIT_API [GROUP]');
const packages = resolve(checkout, 'packages');
const pin = pinFiles(packages);
const sources = new Map();
async function pinned(file, digest) {
  const slice = await pin(file, digest);
  if (!file.endsWith('.spec.ts')) return slice;
  return (first, last) => {
    if (!sources.has(file)) sources.set(file, []);
    sources.get(file).push([first, last]);
    return slice(first, last);
  };
}
const params = await pinned('base-driver/test/unit/protocol/params.spec.ts',
  'a16c255f792bc1bc15a51ddc89a13092f6e2c756980b559f5d14530614ccfe7e');
const validators = await pinned('base-driver/test/unit/protocol/validators.spec.ts',
  '4d2355d365e2dc469ff721c2511f8e2ee30ed512f0d98cb239578d55a9316536');
const helpers = await pinned('base-driver/test/unit/protocol/helpers.spec.ts',
  'd51b8868596ef68399d1ff279a86e7e9f252563b3fd05512a9a032d4a2c980c1');
const fakeCaps = await pinned('appium/test/helpers.ts',
  '856abe74bd73019d44e16f67a80c631fefecf687ac599a7a272353bb52d2472e');
const capability = await pinned('appium/test/unit/helpers/capability.spec.ts',
  '6a6db5b06f619cb9b7ded95b8596c63f6f8336730012b4ec47e47edb99d3476d');
const opencv = await pinned('opencv/test/unit/opencv.spec.ts',
  '86d20ef2b0a50fc3ab7ea05cb2622cd054a1f1891c1a862b754ca4c1f9f650f2');

class InvalidArgumentError extends Error { name = 'InvalidArgumentError'; }
class SessionNotCreatedError extends Error { name = 'SessionNotCreatedError'; }
class NoSuchElementError extends Error { name = 'NoSuchElementError'; }
class NotImplementedError extends Error { name = 'NotImplementedError'; }
const errors = {InvalidArgumentError, SessionNotCreatedError, NoSuchElementError, NotImplementedError};
const classes = new Map([
  ['invalid argument', InvalidArgumentError],
  ['session not created', SessionNotCreatedError],
  ['no such element', NoSuchElementError],
  ['unknown method', NotImplementedError],
]);

// Linux limits the size of a single argument. For large JSON requests send
// a regular file as standard input, with no path visible to the child process.
function runNative(input) {
  const execute = (args, stdin, timeout) => JSON.parse(execFileSync(resolve(binary), args, {
    encoding: 'utf8', timeout, maxBuffer: 32 * 1024 * 1024, stdio: [stdin, 'pipe', 'pipe'],
  }));
  const size = Buffer.byteLength(input);
  if (size <= 96 * 1024) return execute([input], 'ignore', 5000);
  if (size > 32 * 1024 * 1024) throw new RangeError('Test request exceeds 32 MiB');
  const dir = mkdtempSync(resolve(tmpdir(), 'hemium-unit-'));
  try {
    const path = resolve(dir, 'input');
    writeFileSync(path, input, {mode: 0o600, flag: 'wx'});
    const fd = openSync(path, 'r');
    try { return execute([], fd, 30000); }
    finally { closeSync(fd); }
  } finally { rmSync(dir, {recursive: true, force: true}); }
}

// An infrastructure error must fail the harness, even inside assert.throws().
let transportError;
function call(group, name, ...args) {
  let result;
  try {
    result = runNative(JSON.stringify({group, name, args}));
    if (result.status === 200) return result.value;
    if (!result.value.error || result.value.error === 'unknown command') throw new Error(JSON.stringify(result));
  } catch (error) {
    transportError = error;
    throw error;
  }
  const Exception = classes.get(result.value.error) ?? Error;
  throw Object.assign(new Exception(result.value.message), result.value, {w3cStatus: result.status});
}

const register = await loadSuite('hemium:unit-suites', `
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
export default function register({invoke, TEST_FAKE_APP, errors}) {
  const PROTOCOLS = {W3C: 'W3C', MJSONWP: 'MJSONWP'};
  const checkParams = (...args) => invoke('checkParams', ...args);
  const validators = {setUrl: url => invoke('validateSetUrl', url)};
  const key = 'appium.responseEnvelope';
  const marker = Symbol.for(key);
  function markResponseEnvelope(value) {
    const marked = invoke('markResponseEnvelope', value);
    marked[marker] = marked[key];
    delete marked[key];
    return marked;
  }
  function isProtocolResponseEnvelope(value) {
    return invoke('isProtocolResponseEnvelope',
      value && typeof value === 'object' && !Array.isArray(value) ? {...value, [key]: value[marker]} : value);
  }
  function parseCapsForInnerDriver(...args) {
    try { return invoke('parseCapsForInnerDriver', ...args); }
    catch (error) {
      if (error instanceof errors.InvalidArgumentError) return {error};
      throw error;
    }
  }
  const getResponseForW3CError = error => [error.w3cStatus, {value: error}];
  const insertAppiumPrefixes = caps => invoke('insertAppiumPrefixes', caps);
  const removeAppiumPrefixes = caps => invoke('removeAppiumPrefixes', caps);
  function pullSettings(caps) {
    const result = invoke('pullSettings', caps);
    for (const key of Object.keys(caps)) delete caps[key];
    Object.assign(caps, result.caps);
    return result.settings;
  }
  const calculateMatchedRect = points => invoke('calculateMatchedRect', points);
  ${fakeCaps(25, 37)}
  ${params(6, 123)}
  ${validators(7, 40)}
  ${helpers(7, 62)}
  ${capability(16, 303)}
  ${opencv(6, 42)}
}
`);
// A Node root-suite after hook can run between two awaited registrations
// (for example the support barrel and Archward). Wait for both the module
// and all registered suites to finish before freezing the source ledger.
process.once('beforeExit', () => {
  if (transportError) throw transportError;
  if (process.argv.includes('--sources')) {
    process.stderr.write('hemium-sources ' + JSON.stringify(Object.fromEntries(sources)) + '\n');
  }
});
if (selected && selected !== 'core') sources.clear();
if (!selected || selected === 'core') {
  register({
    invoke: call.bind(null, 'core'), TEST_FAKE_APP: resolve(packages, 'fake-driver/test/fixtures/app.xml'),
    errors,
  });
}
const groups = [
  'appcache', 'archive', 'archward', 'base', 'basebidi', 'bidi',
  'caps', 'console', 'docutils', 'environment', 'errors', 'events',
  'executor', 'extension', 'fake', 'fs', 'httpserver', 'images',
  'locks', 'logger', 'manifest', 'middleware', 'network', 'objects',
  'packages', 'parser', 'plist', 'plugins', 'protocols', 'proxy',
  'routes', 'schema', 'startup', 'storage', 'streams', 'strongbox',
  'timeouts', 'umbrella', 'util', 'xml',
];
if (selected && selected !== 'core' && !groups.includes(selected)) throw new Error(`Unknown group ${selected}`);
for (const group of groups) {
  if (selected && selected !== group) continue;
  const {default: run} = await import(`./unit/${group}.mjs`);
  await run({pinned, invokeFor: call, invoke: call.bind(null, group), packages, errors});
}
