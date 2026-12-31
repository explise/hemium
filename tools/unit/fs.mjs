import {posix as path} from 'node:path';
import {stat} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {Readable} from 'node:stream';
import assert from 'node:assert/strict';
import {isDeepStrictEqual, promisify} from 'node:util';
import {createSandbox as sandboxFactory} from './timeouts.mjs';
import {loadSuite} from '../suites.mjs';

// Sinon call-through and exact arguments expressed with the shared node:test
// mock tracker. Unexpected arguments reach the original provider.
function createSandbox() {
  const sandbox = sandboxFactory();
  const stub = sandbox.stub;
  sandbox.stub = (target, method) => {
    const original = target?.[method];
    const probe = stub(target, method);
    if (original) probe.callThrough = () => {
      const call = (...args) => original.apply(target, args);
      probe.callsFake(call);
      probe.withArgs = (...expected) => ({
        resolves: value => probe.callsFake((...args) =>
          isDeepStrictEqual(args, expected) ? Promise.resolve(value) : call(...args)),
      });
      return probe;
    };
    return probe;
  };
  sandbox.assert = {
    notCalled(probe) { assert.equal(probe.callCount, 0); },
    calledOnceWithExactly(probe, ...args) { assert.deepEqual(probe.args, [args]); },
  };
  return sandbox;
}

// Only the jobs and their Promises live on the JS side. Blood decides when a
// key may start, what must wait, and when to surface the first rejection.
function queueClass(invoke) {
  return class WriteQueue {
    running = new Set();
    errors = [];
    constructor(jobs, bytes) {
      this.state = invoke('queue.new', {jobs, bytes});
    }
    command(name, args = {}) {
      const {op, state} = invoke('queue.' + name, {state: this.state, ...args});
      this.state = state;
      if (op === 'throw') throw this.errors[Number(state.failure)];
      return op;
    }
    async submit(key, bytes, job) {
      while (this.command('submit', {key, bytes}) === 'wait') await Promise.race(this.running);
      const finish = failure => {
        this.command('complete', {key, failure});
        this.running.delete(task);
      };
      const task = job().then(() => finish(''), error => finish(String(this.errors.push(error) - 1)));
      this.running.add(task);
    }
    async settle() {
      while (this.command('settle') === 'wait') await Promise.all(this.running);
    }
    async drain() {
      while (this.command('drain') === 'wait') await Promise.all(this.running);
    }
    throwIfFailed() { this.command('throwIfFailed'); }
  };
}

function stats(raw, options) {
  const integer = options?.bigint ? BigInt : Number;
  return {
    ...raw, atime: new Date(raw.atime), ino: integer(raw.ino), dev: integer(raw.dev),
    isDirectory: () => raw.kind === 'dir', isFile: () => raw.kind === 'file',
    isSymbolicLink: () => raw.kind === 'link',
  };
}

// Use a real object-mode Readable for stream delivery. The serialized native
// walker owns traversal, queue order, filtering, symlink policy and depth.
function walkerClass(call, nodeFs) {
  const read = (host, action, file) => new Promise(resolve =>
    host[action](file, (error, value) => resolve({error, value})));
  return class Walker extends Readable {
    constructor(root, options = {}) {
      super({objectMode: true});
      const {fs, filter, pathSorter, ...opts} = options;
      this.host = fs ?? nodeFs;
      this.directory = opts.directory;
      this.filter = filter;
      this.sorter = pathSorter;
      this.cursor = call('walk', {path: path.resolve('/', root), ...opts});
    }
    _read() { this.step().catch(error => this.destroy(error)); }
    async step() {
      const next = call('walk.next', {cursor: this.cursor});
      if (next.op === 'end') return this.push(null);
      const {item, cursor} = next;
      const info = await read(this.host, next.op, item.path);
      const record = {path: item.path, stats: info.value};
      let event = call('walk.info', {
        cursor, item, directory: this.directory, error: info.error && (info.error.code || 'EIO'), kind: info.value?.kind,
      });
      if (event.op === 'error' || event.op === 'skip') {
        this.cursor = event.cursor;
        if (event.op === 'error') this.emit('error', info.error, record);
        queueMicrotask(() => { if (!this.destroyed) this._read(); });
        return;
      }
      let dir;
      if (event.op === 'readdir') {
        dir = await read(this.host, event.op, item.path);
        const children = call('walk.children', {cursor: event.cursor, item, names: dir.value ?? []});
        const include = this.filter && Object.fromEntries(children.map(file => [file, this.filter(file)]));
        const order = this.sorter && Object.fromEntries(children.map(a =>
          [a, Object.fromEntries(children.map(b => [b, this.sorter(a, b)]))]));
        event = call('walk.enqueue', {cursor: event.cursor, item, children, include, order, error: Boolean(dir.error)});
      }
      this.cursor = event.cursor;
      this.push(record);
      if (event.op === 'itemError') this.emit('error', dir.error, record);
    }
  };
}

// Only inode type and permission metadata cross the boundary for the
// executable probes. Test writes, links and moves stay in the MemFs tree.
async function executableMetadata(file) {
  try {
    const result = await stat(file);
    return {regular: result.isFile(), mode: result.mode};
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) return null;
    throw error;
  }
}

export function bindings(invoke, fixtures = [], {platform = process.platform, mounted = new Map(), directories = ''} = {}) {
  const env = {};
  const isWindows = () => platform === 'win32';
  let state = {files: fixtures, shared: '', accessed: {}, versions: {}, streams: {}, clock: 0};
  function call(name, request) {
    const reply = invoke(name, {...request, windows: isWindows()}, state);
    state = reply.state;
    if (reply.error) throw Object.assign(new Error(reply.error.message), reply.error);
    return reply.result;
  }

  const tempDir = {
    openDir: async () => call('openDir', {root: env.APPIUM_TMP_DIR}),
    staticDir: async () => call('staticDir', {root: env.APPIUM_TMP_DIR}),
    path: async opts => call('tempPath', {root: env.APPIUM_TMP_DIR, ...opts}),
    open: async opts => call('tempOpen', {root: env.APPIUM_TMP_DIR, ...opts}),
  };
  const query = name => async file => call(name, {path: file});
  const fs = {
    ...Object.fromEntries(['exists', 'hasAccess', 'readlink', 'readdir', 'mkdirp', 'unlink']
      .map(name => [name, query(name)])),
    isExecutable: async file => call('isExecutable', {path: file, metadata: mounted.get(file)}),
    async which(file) {
      const query = {path: file, directories};
      const files = Object.create(null);
      for (const candidate of invoke('candidates', query)) files[candidate] = await executableMetadata(candidate);
      return call('which', {...query, files});
    },
    async open(path, flags) {
      return {path, handle: call('open', {path, flags}), runs: []};
    },
    async write(file, data) {
      // Coalesce adjacent, byte-identical writes for transport, avoiding an
      // allocation equal to the file size or one subprocess per chunk.
      const bytes = Buffer.from(data);
      if (!bytes.length) return;
      const encoded = bytes.toString('base64');
      const tail = file.runs.at(-1);
      if (tail?.data === encoded) tail.count++;
      else file.runs.push({data: encoded, count: 1});
    },
    async close(file) { call('close', file); },
    async md5(path) {
      let result = call('md5', {path});
      while (typeof result !== 'string') result = call('md5', {path, cursor: result});
      return result;
    },
    lstat: async (file, opts) => stats(call('lstat', {path: file}), opts),
    stat: async (file, opts) => stats(call('stat', {path: file}), opts),
    mkdir: async (file, opts) => call(opts?.recursive ? 'mkdirp' : 'mkdir', {path: file}),
    link: async (file, dest) => call('link', {path: file, dest}),
    symlink: async (target, file, type) => call('symlink', {target, path: file, type}),
    writeFile: async (file, data) => call('writeFile', {path: file, data: Buffer.from(data).toString('base64')}),
    appendFile: async (file, data) => call('appendFile', {path: file, data: Buffer.from(data).toString('base64')}),
    async readFile(file, encoding) {
      const bytes = Buffer.from(call('readFile', {path: file}), 'base64');
      return encoding ? bytes.toString(encoding) : bytes;
    },
    async rimraf(file, opts = {}) { await fsPromises.rm(file, invoke('removeOptions', opts)); },
    rimrafSync(file, opts) { call('rimraf', {path: file, ...opts}); },
    sanitizeName: (file, opts) => invoke('sanitizeName', {path: file, ...opts}),
    hash: async (file, algorithm) => call('hash', {path: file, algorithm}),
    async copyFile(file, dest, {filter, ...opts} = {}) {
      const include = filter && Object.fromEntries(state.files.map(({path}) => [path, filter(path)]));
      call('copyFile', {path: file, dest, include, ...opts});
    },
    async mv(file, dest, opts) {
      const snapshot = async method => {
        try {
          const {kind, dev, ino, inoHi} = await fsPromises[method](dest, {bigint: true});
          return {kind, dev: String(dev), ino: String(ino), inoHi};
        } catch (err) {
          if (err.code !== 'ENOENT') throw err;
        }
      };
      const entry = await snapshot('lstat');
      const followed = await snapshot('stat');
      const steps = call('mv', {path: file, dest, ...opts, entry, followed});
      for (const [method, ...args] of steps) {
        try { await fsPromises[method](...args); }
        catch (error) {
          const retry = invoke('moveRecovery', {method, code: error.code, path: args[0], dest: args[1]});
          if (!retry) throw error;
          for (const [operation, ...values] of retry) await fsPromises[operation](...values);
        }
      }
    },
    glob(pattern, {cwd, lazy, absolute}) {
      const values = call('glob', {pattern, path: cwd, absolute});
      return lazy ? (async function* () { yield* values; })() : Promise.resolve(values);
    },
    async walkDir(file, recursive, visit) {
      const stream = walk(file, {directory: true, recursive});
      for await (const entry of stream) {
        if (await visit(entry.path, entry.stats.isDirectory())) return entry.path;
      }
      return null;
    },
  };
  const fsPromises = {
    ...fs,
    cp: fs.copyFile,
    rm: async (file, opts) => call('rimraf', {path: file, ...opts}),
    rename: async (file, dest) => call('rename', {path: file, dest}),
    remove: query('remove'),
  };
  const nodeFs = Object.fromEntries(['stat', 'lstat', 'readdir'].map(name =>
    [name, (file, cb) => fs[name](file).then(value => cb(null, value), error => cb(error))]));
  const Walker = walkerClass(call, nodeFs);
  const walk = (file, opts) => new Walker(file, opts);
  fs.walk = walk;
  class MoveOperation {
    constructor(from, to, options, filesystem) { this.move = () => filesystem.mv(from, to, options); }
  }
  return {
    fs, fsPromises, nodeFs, call, tempDir, openDir: tempDir.openDir, process: {env},
    mkdir: fs.mkdir, writeFile: fs.writeFile, symlink: fs.symlink, rm: fs.rimraf,
    mkdtemp: async prefix => call('openDir', {root: path.dirname(prefix)}),
    os: {tmpdir: () => '/tmp'}, isWindows, system: {isWindows},
    Walker, walk, WriteQueue: queueClass(invoke), MoveOperation, createSandbox,
  };
}

export default async function register({pinned, invoke}) {
  const unit = (name, hash) => pinned('support/test/unit/' + name, hash);
  const basics = await unit('fs.spec.ts', '39262448dc5a352f33580858b17ffbc4417a1b33a64b99ba74f7d29c31f9a0af');
  const mv = await unit('fs-mv.spec.ts', '32f0567f795b3847a35e7e11ecf8eddd78c09b20559c462d82f66bedefc06e2f');
  const move = await unit('fs-move.spec.ts', '76f4c79dd041126f4bc93bb6f396e2b8b585ea74885c973be8bf4541146a0f4a');
  const op = await unit('internal/move-operation.spec.ts', 'b660d371a7e3c6e54f5a645baf14382f2c038374d18f22e187dfb995a8d0d6a7');
  const walker = await unit('internal/walker.spec.ts', '4615e14dc099328b4cf075a7928053db025934f30874ef31980232e6549d6bba');
  const queue = await unit('internal/write-queue.spec.ts', '40815d4daeb1c15e8acbe7da1a2fe6da558dbdd43509521a8c931751e7284c27');
  const temps = await unit('tempdir.spec.ts', '72f06fd2cfe577582e272d3f62bb085fbac22a2d1c40dace5645113625dcb104');
  const logger = await unit('logger/helpers.ts', '5d795b72e126a67a3da21fcffb0cbc4cf9cc91edabddfa372006fa134806272e');

  const directory = '/support/build/test/unit';
  const readFile = basics(60, 62);
  const fsSource = (file, text) => ({kind: 'file', path: path.join(directory, file), data: Buffer.from(text).toString('base64')});
  const moveFirst = move(79, 151);
  const mvSetup = mv(12, 26);
  const mvFirst = mv(27, 79);
  const mvEnd = mv(210, 210);
  const fsEnd = mv(239, 239);
  const fixtures = [
    ...['/tmp', directory, directory + '/logger', '/support/build/test/e2e'].map(path => ({kind: 'dir', path, data: ''})),
    fsSource('fs.spec.js', readFile),
    fsSource('fs-mv.spec.js', mvFirst),
    fsSource('fs-move.spec.js', moveFirst),
    fsSource('logger/helpers.js', logger(1, 58)),
  ];
  const run = await loadSuite('hemium:unit-fs', `
    ${basics(1, 1)}
    ${basics(4, 5)}
    Object.assign(import.meta, {filename: '${directory}/fs.spec.js', dirname: '${directory}'});
    export default function register({
      fs, fsPromises, nodeFs, tempDir, openDir, process, mkdir, writeFile, symlink, rm, mkdtemp,
      os, isWindows, system, Walker, walk, WriteQueue, MoveOperation, createSandbox, exec,
    }, windows) {
      ${basics(13, 59)}
      ${readFile}
      ${basics(64, 295)}
      ${mvSetup}
      ${mvFirst}
      ${mv(123, 209)}
      ${mvEnd}
      ${mv(211, 238)}
      ${fsEnd}
      {
        const {fs, openDir, isWindows} = windows;
        ${mvSetup}
        ${mv(80, 122)}
        ${mvEnd}
        ${fsEnd}
      }
      ${move(10, 78)}
      ${moveFirst}
      ${move(152, 213)}
      ${op(11, 62)}
      ${walker(12, 356)}
      ${queue(6, 107)}
      ${temps(6, 80)}
    }
  `);
  const mounted = new Map([['/bin/bash', await executableMetadata('/bin/bash')]]);
  const posix = bindings(invoke, fixtures, {directories: process.env.PATH, mounted});
  const windows = bindings(invoke, fixtures, {platform: 'win32'});
  run({...posix, exec: promisify(execFile)}, windows);
}
