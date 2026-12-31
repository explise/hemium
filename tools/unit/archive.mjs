import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {buffer as consume} from 'node:stream/consumers';
import {loadSuite} from '../suites.mjs';
import {applicationTransport, ruleFactory} from './appcache.mjs';

// A case-sensitive in-memory fixture mount. Symlinks are records only. No
// fixture API can read, write, follow links or create paths on the host.
function fixtures() {
  const entries = new Map();
  let serial = 0;
  const lookup = name => {
    if (!entries.has(name)) throw Object.assign(new Error('Missing fixture ' + name), {code: 'ENOENT'});
    return entries.get(name);
  };
  const fs = {
    realpath: name => path.resolve(name),
    mkdir: name => entries.set(name, {directory: true}),
    exists: name => entries.has(name),
    readdir: root => [...entries.keys()].filter(name => path.dirname(name) === root).map(name => path.basename(name)),
    symlink: (target, name) => entries.set(name, {link: true, data: Buffer.from(target).toString('base64')}),
    async stat(name) {
      const node = lookup(name);
      return {mode: node.mode, isDirectory: () => node.directory, isSymbolicLink: () => node.link};
    },
    async lstat(name) { return fs.stat(name); },
    async readFile(name, encoding) {
      const bytes = Buffer.from(lookup(name).data, 'base64');
      return encoding ? bytes.toString(encoding) : bytes;
    },
    async writeFile(name, bytes, options) {
      entries.set(name, {data: Buffer.from(bytes).toString('base64'), mode: options?.mode});
    },
    async read(name, buffer, offset, length, position) {
      const data = await fs.readFile(name);
      return data.copy(buffer, offset, position, position + length);
    },
    async openFile(open) { return open(); },
    rimraf(root) {
      for (const key of entries.keys()) if (key === root || key.startsWith(root + path.sep)) entries.delete(key);
    },
  };
  const tempDir = {openDir(parent = '/zip-fixtures') {
    const name = path.resolve(parent, String(++serial));
    fs.mkdir(name);
    return name;
  }};
  function snapshot(root) {
    const nodes = Object.create(null);
    for (const [key, node] of entries) {
      if (key.startsWith(root + path.sep)) nodes[path.relative(root, key).split(path.sep).join('/')] = node;
    }
    return nodes;
  }
  function apply(root, nodes) {
    for (const [key, node] of Object.entries(nodes)) entries.set(path.join(root, key), node);
  }
  return {fs, tempDir, snapshot, apply};
}

function writerClass(call, host) {
  return class ZipEntryWriter {
    constructor({dir, fs, ...options}) {
      this.root = dir;
      this.fs = fs;
      this.options = options;
    }
    // During stream parsing, even a successfully opened destination remains
    // staged until Blood has verified the archive and its central directory.
    begin() { this.pending = host.snapshot(this.root); }
    commit() { host.apply(this.root, this.pending); this.discard(); }
    discard() { this.pending = undefined; }
    step(kind, input) {
      const snapshot = this.pending ?? host.snapshot(this.root);
      const {nodes, value} = call('writer', this.options, snapshot, {kind, ...input});
      if (this.pending) this.pending = nodes;
      else host.apply(this.root, nodes);
      return value;
    }
    async prepareFile(fileName, mode) { return this.step('prepareFile', {fileName, mode}); }
    async openPrepared(prepared) {
      return this.fs.openFile(() => {
        const created = this.step('openPrepared', prepared);
        let closed = false;
        const file = {
          writeFile: async bytes => {
            if (closed) throw new Error('File is closed');
            this.step('openPrepared', {...prepared, data: Buffer.from(bytes).toString('base64')});
          },
          async close() { closed = true; },
        };
        return {file, created};
      });
    }
    async write({fileName, mode, isDir, isSymlink, openBody}) {
      const data = isDir ? undefined : (await consume(await openBody())).toString('base64');
      this.step('write', {fileName, mode, isDir, isSymlink, data});
    }
    async applyMode(fileName, mode) { this.step('applyMode', {fileName, mode}); }
    async convertToSymlinks(names) {
      for (const fileName of names) this.step('convertToLink', {fileName});
    }
    async detectNaming() {
      // The in-memory mount uses exact string keys, as does the native tree.
      this.normalize = name => call('key', name);
    }
    pathKey(name) { return path.resolve(this.root, (this.normalize ?? (s => call('key', s)))(name)); }
    async folderKey(name) { return this.pathKey(name); }
  };
}

// Map Node's asynchronous iterator and mockable file handles onto native
// reservations. Handle failures even while the iterator's next() is stalled.
function streamAdapter(call) {
  return async function extractZipStream(source, writer) {
    const iterator = source[Symbol.asyncIterator]();
    const chunks = [];
    const jobs = new Map();
    const failure = Promise.withResolvers();
    let count = 0;
    writer.begin();
    try {
      for (;;) {
        const {done, value} = await Promise.race([iterator.next(), failure.promise]);
        if (done) break;
        const valid = value instanceof Uint8Array;
        chunks.push(valid ? Buffer.from(value).toString('base64') : null);
        let entries;
        try { entries = call('feed', chunks, count); }
        catch (error) {
          if (!valid && error.error === 'invalid argument') throw new TypeError(error.message);
          throw error;
        }
        if (chunks.length === 1) await writer.detectNaming();
        count += entries.length;
        for (const item of entries) {
          if (item.isDir) {
            await writer.write(item);
            await writer.folderKey(item.fileName);
          } else {
            const job = writer.prepareFile(item.fileName, item.mode).then(prepared => writer.openPrepared(prepared));
            jobs.set(item.fileName, job);
            job.catch(failure.reject);
          }
        }
      }
      const result = call('finish', chunks);
      await Promise.all([...jobs].map(async ([name, job]) => {
        const {file} = await job;
        try { await file.writeFile(Buffer.from(result.files[name], 'base64')); }
        finally { await file.close(); }
      }));
      for (const [name, mode] of Object.entries(result.modes)) await writer.applyMode(name, mode);
      writer.commit();
      return {archiveSize: result.archiveSize};
    } catch (error) {
      source.destroy?.();
      iterator.return?.().catch(() => {});
      await Promise.allSettled(jobs.values());
      writer.discard();
      if (!error.error && chunks.every(chunk => chunk !== null)) call('abort', chunks, error.message);
      throw error;
    }
  };
}

function extractorClass(call) {
  return class ZipExtractor {
    constructor(archive, {dir}, fs) { Object.assign(this, {archive, dir, fs}); }
    async extract() {
      const buffer = Buffer.alloc(16384);
      const chunks = [];
      let position = 0;
      for (;;) {
        const count = await this.fs.read(this.archive, buffer, 0, buffer.length, position);
        if (!count) break;
        chunks.push(buffer.subarray(0, count).toString('base64'));
        position += count;
      }
      const result = call('extract', chunks);
      for (const [name, bytes] of Object.entries(result.files)) {
        await this.fs.writeFile(path.join(this.dir, name), Buffer.from(bytes, 'base64'));
      }
    }
  };
}

export default async function register({pinned, invoke, invokeFor, packages}) {
  const sink = await pinned('support/test/unit/internal/zip-entry-sink.spec.ts',
    '6582928ae98b6cfea0b9083e5efdf8667bcdaeaa2aee36c58802a5a58b7b522f');
  const writer = await pinned('support/test/unit/internal/zip-entry-writer.spec.ts',
    'c664e1f86b0f817743afdfb9fec32bdc4bfbe45b265b22a11d907bf7bd3b7217');
  const extractor = await pinned('support/test/unit/internal/zip-extractor.spec.ts',
    '7a2b8e861af4a49596dc2bf7769f27d42717a9ff9489c24d934d93e06dfc0f82');
  const folders = await pinned('support/test/unit/internal/zip-stream-parser-folders.spec.ts',
    '2aa832569330f39517343dcd54fbb7da642bb9245118c3e2a7a04633334ff6bd');
  const parser = await pinned('support/test/unit/internal/zip-stream-parser.spec.ts',
    'c1405ce0acf6ae4546bb85a48fa518ff0e1f884c92f1e03ee5630248e5d73d65');
  const builder = await pinned('support/test/zip-builder.ts',
    '97df2cbcdd4a6ae82b332ffbaf1e0e49c95bb28be388cd0f0eaea7c7c28dd4e1');
  const constants = await pinned('support/lib/internal/zip-entry-sink.ts',
    'dc44d79d8c96810632f4ca1d69a875a6ea236b9f84179f49ec52036b3ff22da7');
  const configure = await pinned('base-driver/test/unit/basedriver/configure-app.spec.ts',
    '365509e9823f456239b1f01759ccb29ccaa257c14123d980abf772469b134bf0');
  const fixtureHost = await pinned('driver-test-support/lib/helpers.ts',
    'a5719c79ed459a1d803c71aff83c918056e1ae27763d1234f39623e023fd3060');
  const run = await loadSuite('hemium:unit-archive', `
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import {Readable} from 'node:stream';
import {after, afterEach, before, beforeEach, describe, it, type TestContext} from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import zlib from 'node:zlib';
${constants(8, 11)}
${fixtureHost(7, 7)}
${builder(8, 174)}
export default function register({fs, tempDir, ZipEntryWriter, ZipExtractor, extractZipStream,
                                  normalizeConcurrency, configureApp, FIXTURE_ROOT, process,
                                  appUrlRules, http, getTestPort}) {
  const isWindows = () => process.platform === 'win32';
  ${sink(6, 24)}
  ${writer(10, 111)}
  ${extractor(12, 95)}
  ${folders(12, 78)}
  ${parser(12, 210)}
  ${configure(18, 349)}
}
`);

  const host = fixtures();
  const FIXTURE_ROOT = path.resolve(packages, 'base-driver/test/fixtures');
  const files = Object.create(null);
  // These three pinned original checkout fixtures include a binary ZIP. Read
  // them once here, never resolve a filesystem path supplied by a test.
  for (const [name, hash] of [
    ['FakeIOSApp.app', '58985b2d81c16481ed345ea9258a9429aeae60caa61c7bde9fa9b9431b87cb39'],
    ['FakeAndroidApp.apk', '2a2061859487209c7750da79aab31e3019dfe583899bab74da4fcca2b4f4e431'],
    ['FakeIOSApp.app.zip', 'ad6928f0778ccd4eec8e354d0628ec1257b9c2fcc664856c0f9652213fe8713d'],
  ]) {
    const file = path.join(FIXTURE_ROOT, name);
    const bytes = await readFile(file);
    if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error('Fixture changed: ' + name);
    files[file] = bytes.toString('base64');
    await host.fs.writeFile(file, bytes);
  }
  function call(name, ...args) {
    if (Buffer.byteLength(JSON.stringify({group: 'archive', name, args})) > 96 * 1024) {
      throw new RangeError('Archive fixture exceeds in-memory argument limit');
    }
    return invoke(name, ...args);
  }
  const process = {env: Object.create(null), platform: globalThis.process.platform};
  const app = invokeFor.bind(null, 'appcache');
  const appUrlRules = ruleFactory(app, process.env, {warn() {}})();
  const {http, getTestPort, exchange} = applicationTransport();
  async function configureApp(name, ext) {
    const extensions = Array.isArray(ext) ? ext : [ext];
    if (!app('remote', name)) return call('configureApp', name, extensions, files);
    const hosts = {localhost: ['127.0.0.1', '::1']};
    const rules = appUrlRules.config;
    const next = (url, redirects, reply) => app('downloadStep', rules, {url, extensions, redirects, hosts}, process.env, reply);
    let step = next(name, 0, null);
    const directory = await host.tempDir.openDir(process.env.APPIUM_TMP_DIR);
    for (;;) {
      const {body, ...metadata} = await exchange(step.proxy || step.url, step.target);
      step = next(step.url, step.redirects, {...metadata, bytes: body.length});
      if (step.filename) {
        const dest = path.join(directory, step.filename);
        await host.fs.writeFile(dest, body);
        return dest;
      }
    }
  }
  run({
    fs: host.fs, tempDir: host.tempDir, FIXTURE_ROOT,
    ZipEntryWriter: writerClass(call, host), ZipExtractor: extractorClass(call),
    extractZipStream: streamAdapter(call),
    normalizeConcurrency: value => call('normalizeConcurrency', value === undefined ? null : String(value)),
    configureApp, process, appUrlRules, getTestPort, http,
  });
}
