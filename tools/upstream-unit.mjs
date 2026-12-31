// Run the original pinned TypeScript assertions against native Blood functions.
// The adapter only translates calling conventions and values between languages.
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {loadSuite, pinFiles} from './suites.mjs';

const [checkout, binary] = process.argv.slice(2);
if (!binary) throw new Error('usage: node tools/upstream-unit.mjs APPIUM_CHECKOUT UNIT_API');
const packages = resolve(checkout, 'packages');
const pinned = pinFiles(packages);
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

class InvalidArgumentError extends Error {}

// An infrastructure error must fail the harness, even inside assert.throws().
let transportError;
function invoke(name, ...args) {
  let result;
  try {
    result = JSON.parse(execFileSync(resolve(binary), [JSON.stringify({name, args})], {
      encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'],
    }));
    if (result.status === 200) return result.value;
    if (result.value.error !== 'invalid argument') throw new Error(JSON.stringify(result));
  } catch (error) {
    transportError = error;
    throw error;
  }
  throw Object.assign(new InvalidArgumentError(result.value.message), result.value, {w3cStatus: result.status});
}

const register = await loadSuite('hemium:unit-suites', `
import assert from 'node:assert/strict';
import {after, describe, it} from 'node:test';
export default function register({invoke, TEST_FAKE_APP, errors, checkTransport}) {
  after(checkTransport);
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
register({
  invoke, TEST_FAKE_APP: resolve(packages, 'fake-driver/test/fixtures/app.xml'),
  errors: {InvalidArgumentError}, checkTransport() { if (transportError) throw transportError; },
});
