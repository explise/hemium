// Original storage and image assertions. The test harness starts Hemium in
// place of installing Node extensions. No media is copied into the repo.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as files from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {after, before, describe} from 'node:test';
import {pathToFileURL} from 'node:url';
import {launch} from './loopback.mjs';
import {http, loadSuite, pinFiles} from './suites.mjs';

const [checkout, binary, dependencies] = process.argv.slice(2);
if (!dependencies) throw new Error('usage: node tools/upstream-plugins.mjs APPIUM_CHECKOUT HEMIUM_BINARY WDIO_PREFIX');
const packages = resolve(checkout, 'packages');
const pinned = pinFiles(packages);
const lib = resolve(dependencies, 'node_modules/webdriverio');
assert.equal(JSON.parse(await files.readFile(resolve(lib, 'package.json'))).version, '10.3.0');
const {remote} = await import(pathToFileURL(resolve(lib, 'build/node.js')).href);
const sharp = createRequire(resolve(dependencies, 'package.json'))('sharp');
assert.equal(sharp.versions.sharp, '0.35.6');
sharp.concurrency(1);
const images = await pinned('images-plugin/test/e2e/plugin.e2e.spec.ts',
  '4804ed6ff21a34581134d13c12c1429e4fab40e53e73995c19d63da8967d66a6');
const opencv = await pinned('opencv/test/e2e/opencv.e2e.spec.ts',
  '4ed4c812f096fd89a6a104948c3d38eee831177311357fb1933fa4803a8883f0');
const storage = await pinned('storage-plugin/test/e2e/storage.e2e.spec.ts',
  '633e701721e87b1ea2ac1ce6ece0bbc455b1727e03578b39dbfc89313b447aed');
for (const [file, digest] of Object.entries({
  'fake-driver/test/fixtures/app.xml': '2215caaaba1605e09a7913522330e51def21d51eb1d994a7cf718526e1300d25',
  'fake-driver/lib/screen.png': 'b326011f7d08a34f21830074b769afc48b681c192b23c367e999b6dfb1e391cc',
  'images-plugin/test/fixtures/appstore.png': '09b3e680ccc9ce0efe54181a603064e8ebec16f5b0b4d49fde70e02e454745d3',
  'images-plugin/test/fixtures/img1.png': 'b6084f54d71a1d6992bf79af21cac2dbbf58c00dbf6cb849ae3873a8dd10aab4',
  'images-plugin/test/fixtures/img2.png': '5274c3c5780380fa311fb4a9e8f2f68332b5040e68f5cf77facd9ba288d75e12',
  'opencv/test/e2e/images/cc1.png': '5e04a16a767381a9525b2e8998366c8ba4a1d7d0e467e2d06629b101c806b6fd',
  'opencv/test/e2e/images/cc2.png': '056ce7bbbecfd65d16489a7f9a9188225b13972c936a69db2c28297a6246777d',
  'opencv/test/e2e/images/cc_rotated.png': '8f18d38fd1653a07b7e3f02ae577e0749a0dcb6b4191060f0690a3fa4b74a221',
  'opencv/test/e2e/images/findwaldo.jpg': 'b938b35fd3c098e0623634ad12aea347fdd240ce58c2b0ba8b2c146a5a65ca8e',
  'opencv/test/e2e/images/full-image.b64': '4fcf078dcc6bb783a965024ac31f56ad53e6d64f94e4e0356e6cb240f2823cfe',
  'opencv/test/e2e/images/number5.png': '50ce69738e2b069e855b8a30ae32e4720867b5806efd2f3e5a6d3ab6cc1c34e3',
  'opencv/test/e2e/images/waldo.jpg': '69929e89dc4dd31781c71d02564c918837a93f45c7eca57f3bada937b58da3b2',
  'storage-plugin/package.json': '7a02f7cd7791e254cff5e7a6cb5d63ee77f3871d62706a737084e9821dd3be7f',
})) await pinned(file, digest);

const xml = resolve(packages, 'fake-driver/test/fixtures/app.xml');
const screenshot = resolve(packages, 'fake-driver/lib/screen.png');
const source = `
import assert from 'node:assert/strict';
import path from 'node:path';
import {after, afterEach, before, beforeEach, describe, it} from 'node:test';
export default function register({packages, fs, tempDir, sharp, wdio, httpGet, httpPost, pluginE2EHarness, xml, startImages, compare}) {
  const TEST_FAKE_APP = xml;
  const TEST_HOST = '127.0.0.1';
  const APPIUM_HOME = '';
  const FAKE_DRIVER_DIR = path.join(packages, 'fake-driver');
  {
    const THIS_PLUGIN_DIR = path.join(packages, 'images-plugin');
    const MATCH_FEATURES_MODE = 'matchFeatures';
    const GET_SIMILARITY_MODE = 'getSimilarity';
    ${images(18, 21)}
    ${images(24, 51)}
    ${images(55, 130)}
  }
  {
    const THIS_PLUGIN_DIR = path.join(packages, 'storage-plugin');
    ${storage(13, 13)}
    ${storage(19, 45)}
    ${storage(49, 223)}
  }
  describe('OpenCV assertions over WebDriver', () => {
    let session;
    const FIXTURES_ROOT = path.join(packages, 'opencv/test/e2e/images');
    class InvalidArgumentError extends Error {}
    class NoImageOccurrencesError extends Error {}
    before(async () => { session = await startImages(); });
    after(async () => { if (session) await session.close(); });
    const invoke = async (mode, first, second, options = {}) => {
      const {status, data: {value}} = await compare(session.url, mode, first, second, options);
      if (status === 400 && value.error === 'invalid argument') throw new InvalidArgumentError(value.message);
      if (status === 500 && value.error === 'unknown error' && value.message.includes('threshold')) {
        throw new NoImageOccurrencesError(value.message);
      }
      assert.equal(status, 200, value.message);
      return Array.isArray(value) ? {multiple: value} : value;
    };
    const getImagesMatches = invoke.bind(null, 'matchFeatures');
    const getImagesSimilarity = invoke.bind(null, 'getSimilarity');
    const getImageOccurrence = invoke.bind(null, 'matchTemplate');
    ${opencv(24, 175)}
  });
}
`;
const register = await loadSuite('hemium:plugin-suites', source);

describe('Hemium with Appium 4.2.0 image and storage suites', {concurrency: 1, timeout: 180000}, () => {
  let root;
  const listeners = new Set();
  before(async () => { root = await files.mkdtemp(resolve(tmpdir(), 'hemium-plugins-')); });
  after(async () => {
    try { for (const instance of listeners) await instance.close(); }
    finally { if (root) await files.rm(root, {recursive: true, force: true}); }
  });
  function pluginE2EHarness({pluginName, serverArgs}) {
    let instance;
    return {
      async setup() {
        const flags = ['--fixtures', JSON.stringify({[xml]: xml}), '--use-plugins', pluginName];
        if (pluginName === 'images') flags.push('--screenshot', screenshot);
        if (serverArgs?.basePath) flags.push('--base-path', serverArgs.basePath);
        instance = await launch(binary, flags, serverArgs?.basePath);
        listeners.add(instance);
        return {server: {address: () => ({port: instance.port})}};
      },
      async teardown() {
        if (!instance) return;
        await instance.close();
        listeners.delete(instance);
      },
    };
  }
  register({
    packages, sharp, xml, pluginE2EHarness,
    async startImages() {
      const server = await launch(binary, ['--use-plugins', 'images']);
      listeners.add(server);
      const {data: {value}} = await http('POST', server.base + '/session', {
        capabilities: {alwaysMatch: {platformName: 'Fake', 'appium:automationName': 'Fake'}},
      });
      const url = server.base + '/session/' + value.sessionId;
      return {
        url: url + '/appium/compare_images',
        async close() {
          try { await http('DELETE', url); }
          finally { await server.close(); listeners.delete(server); }
        },
      };
    },
    compare: (url, mode, first, second, options) => http('POST', url, {
      mode, firstImage: first.toString('base64'), secondImage: second.toString('base64'), options,
    }, {throwOnError: false, timeout: 30000}),
    wdio: options => remote({logLevel: 'silent', connectionRetryTimeout: 10000, ...options}),
    httpGet: http.bind(null, 'GET'), httpPost: http.bind(null, 'POST'),
    tempDir: {openDir: () => files.mkdtemp(resolve(root, 'case-'))},
    fs: {
      readFile: files.readFile, openFile: files.open, stat: files.stat,
      hash: async file => createHash('sha1').update(await files.readFile(file)).digest('hex'),
      exists: file => files.access(file).then(() => true, () => false),
      rimraf: file => {
        assert(resolve(file).startsWith(resolve(root, 'case-')));
        return files.rm(file, {recursive: true, force: true});
      },
    },
  });
});
