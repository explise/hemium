import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {dirname, basename, resolve} from 'node:path';
import {PassThrough, Readable, Writable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {mock} from 'node:test';
import {deflateRawSync} from 'node:zlib';
import {loadSuite} from '../suites.mjs';

// All filesystem fixtures stay in memory, including uploads from genuine
// loopback WebSockets. The native snapshot is authoritative inside a root.
function fixtures() {
  const files = new Map();
  const directories = new Set();
  let serial = 0;
  const fs = {
    exists: path => files.has(path) || directories.has(path),
    readFile(path) {
      if (!files.has(path)) throw new Error('Missing fixture ' + path);
      return Buffer.from(files.get(path));
    },
    writeFile(path, bytes) { files.set(path, Buffer.from(bytes)); },
    hash(path) { return createHash('sha1').update(fs.readFile(path)).digest('hex'); },
    readdir(path) { return [...files.keys()].filter(file => dirname(file) === path).map(file => basename(file)); },
    rimraf(path) {
      directories.delete(path);
      for (const key of files.keys()) if (key === path || key.startsWith(path + '/')) files.delete(key);
    },
    createReadStream(path) { return Readable.from([fs.readFile(path)]); },
    createWriteStream(path, write) {
      return new Writable({
        highWaterMark: 1,
        write(chunk, encoding, callback) {
          try { write(chunk, false); }
          catch (error) { callback(error); return; }
          setImmediate(callback);
        },
        final(callback) {
          try { write(Buffer.alloc(0), true); callback(); }
          catch (error) { callback(error); }
        },
      });
    },
  };
  const tempDir = {openDir() {
    const path = '/storage-fixtures/' + ++serial;
    directories.add(path);
    return path;
  }};
  function snapshot(root) {
    const input = Object.create(null);
    if (root) {
      for (const [path, bytes] of files) {
        if (dirname(path) === root || root === path || root.startsWith(path + '/')) input[path] = bytes.toString('base64');
      }
    }
    return {root, present: directories.has(root), files: input};
  }
  function apply(root, snapshot) {
    if (!root) return;
    directories.add(root);
    for (const key of files.keys()) if (dirname(key) === root) files.delete(key);
    for (const [path, data] of Object.entries(snapshot)) files.set(path, Buffer.from(data, 'base64'));
  }
  return {fs, tempDir, snapshot, apply};
}

function storageClass(call, {fs, snapshot, apply}) {
  return class Storage {
    history = [];
    waiting = new Map();
    constructor(root, preserveRoot, preserveFiles) {
      this.host = {...snapshot(root), preserveRoot, preserveFiles};
    }
    step(operation) {
      this.history.push(operation);
      const result = call('directory', this.host, this.history);
      if (!result.root) fs.rimraf(this.host.root);
      else apply(result.root, result.files);
      return result.value;
    }
    async list() { return this.step({kind: 'list'}); }
    async delete(name) { return this.step({kind: 'delete', name}); }
    async reset() { this.step({kind: 'reset'}); }
    async add(opts, source) {
      const socket = typeof source.pipe !== 'function';
      let permit;
      try { permit = this.step({kind: 'begin', opts, socket}); }
      catch (error) {
        if (error.closeCode) source.close(error.closeCode);
        throw error;
      }
      if (permit.waiting) await new Promise(resolve => this.waiting.set(permit.id, resolve));
      try {
        await this._addFromStream(opts, source, permit, socket);
      } finally {
        const next = this.step({kind: 'release', id: permit.id});
        if (next) {
          this.waiting.get(next)();
          this.waiting.delete(next);
        }
      }
    }
    async _addFromStream(opts, source, permit, socket) {
      const stream = socket ? new PassThrough() : source;
      if (socket) {
        source.on('message', data => stream.write(data));
        source.once('close', () => stream.end());
        source.once('error', error => stream.destroy(error));
      }
      const destination = fs.createWriteStream(permit.path, (bytes, end) => {
        const chunk = deflateRawSync(bytes).toString('base64');
        const complete = this.step({kind: 'write', id: permit.id, chunk, end});
        if (complete && socket && !end) stream.end();
      });
      await pipeline(stream, destination);
    }
  };
}

// The pinned tests use Sinon for a call counter and a controllable clock.
// Delegate both to Node's test mocks. The TTL and renewal decisions live in Blood.
const sinon = {
  stub(object, name) {
    if (!object) {
      const fn = mock.fn();
      return Object.defineProperty(fn, 'callCount', {get: () => fn.mock.callCount()});
    }
    const replacement = mock.method(object, name);
    return {callsFake(fn) {
      replacement.mock.mockImplementation(fn);
      return {restore: () => replacement.mock.restore()};
    }};
  },
  useFakeTimers({now}) {
    mock.timers.enable({apis: ['Date', 'setTimeout'], now});
    return {
      get now() { return Date.now(); },
      tick(ms) { mock.timers.tick(ms); },
      async tickAsync(ms) { mock.timers.tick(ms); },
      restore() { mock.timers.reset(); },
    };
  },
};

function storagePlugin(invoke, {snapshot, apply}, env, WebSocketServer) {
  const instances = new WeakMap();
  function attach(server) {
    const history = [];
    const peers = new Map();
    const handlers = new Map();
    let sequence = 0;
    let timer;
    let mounted = false;
    function step(operation) {
      const now = Math.floor(performance.now());
      history.push({...operation, now});
      const result = invoke('plugin', server.basePath, history);
      apply(result.root, result.files);
      clearTimeout(timer);
      for (const [id, message, code] of result.messages) {
        const peer = peers.get(id);
        if (!peer) continue;
        if (code) peers.delete(id);
        if (peer.readyState !== peer.OPEN) continue;
        if (code) peer.close?.(code);
        else peer.send(message);
      }
      for (const path of result.removed) void server.removeWebSocketHandler(path);
      if (result.deadline !== undefined) {
        timer = setTimeout(() => step({kind: 'tick'}), result.deadline - now);
        timer.unref?.();
      }
      return result;
    }
    function channel(path) {
      // Match the plugin's short disposal grace for detached socket pairs.
      const handler = new WebSocketServer({noServer: true, closeTimeout: 100});
      handlers.set(path, handler);
      handler.on('connection', peer => {
        const id = ++sequence;
        peers.set(id, peer);
        peer.on('message', bytes => {
          if (peers.has(id)) step({kind: 'message', id, chunk: deflateRawSync(bytes).toString('base64')});
        });
        peer.on('error', () => { if (peers.has(id)) step({kind: 'error', id}); });
        peer.once('close', () => {
          if (peers.delete(id)) step({kind: 'close', id});
        });
        step({kind: 'connection', path, id});
      });
      const close = handler.close.bind(handler);
      handler.close = (...args) => {
        handlers.delete(path);
        if (!handlers.size) clearTimeout(timer);
        return close(...args);
      };
      return handler;
    }
    return async (method, path, req, res) => {
      const host = mounted ? undefined : {...snapshot(env.APPIUM_STORAGE_ROOT), keepAll: env.APPIUM_STORAGE_KEEP_ALL};
      const result = step({kind: 'http', path, method, body: req.body, host});
      if (result.status < 500) mounted = true;
      const stream = result.body.value?.ws?.stream;
      if (stream) {
        const active = await server.getWebSocketHandlers(stream);
        for (const added of result.added) {
          if (!Object.hasOwn(active, added)) await server.addWebSocketHandler(added, channel(added));
        }
      }
      res.status(result.status).send(result.body);
    };
  }
  return {
    async updateServer(app, server) {
      if (!instances.has(server)) instances.set(server, attach(server));
      for (const [method, path] of invoke('routes', server.basePath)) {
        app[method.toLowerCase()](path, instances.get(server).bind(null, method, path));
      }
    },
  };
}

export default async function register({pinned, invoke, errors, packages}) {
  const {WebSocket, WebSocketServer} = createRequire(resolve(process.env.APPIUM_PREFIX ?? packages, 'package.json'))('ws');
  const storage = await pinned('storage-plugin/test/unit/storage.spec.ts',
    '0c01ec8a15d7beae47ea70eecbaa4ca20c1b3b61b697072c0775cc2dc79bcc17');
  const concurrent = await pinned('storage-plugin/test/unit/concurrent-upload.spec.ts',
    '96753182a16ff5dfaaa66974a716210d2e5651ca50d7bd70ec21b5b3eb27ff7c');
  const plugin = await pinned('storage-plugin/test/unit/plugin.spec.ts',
    'fd1bfb7ee1e3b73f92191132da9a32ae0697e5a99f93615f7fde6bb2be4bdf53');
  const first = await pinned('storage-plugin/test/unit/first-upload.spec.ts',
    '6d8cd0e285b275713afd932a78fa48d6dda733c5c6d261618ea0d1185b7e5d95');

  // The first-upload helper receives a fresh in-memory plugin on each import.
  const run = await loadSuite('hemium:unit-storage', `
import assert from 'node:assert/strict';
import {AsyncLocalStorage} from 'node:async_hooks';
import {createHash} from 'node:crypto';
import {EventEmitter, once} from 'node:events';
import {createServer} from 'node:http';
import path from 'node:path';
import {PassThrough, Readable} from 'node:stream';
import {after, afterEach, before, beforeEach, describe, it, mock} from 'node:test';
import {setImmediate as immediate} from 'node:timers/promises';
export default function register({Storage, StorageArgumentError, validateStorageItemName, errors,
                                  fs, tempDir, createPlugin, sinon, WebSocket, WebSocketServer}) {
  const logger = {getLogger: () => console};
  const getResponseForW3CError = error => [error.w3cStatus, {value: error}];
  ${storage(13, 263)}
  ${concurrent(13, 112)}
  {
    const setImmediate = immediate;
    const process = {env: Object.create(null)};
    const StoragePlugin = createPlugin(process.env);
    ${plugin(17, 437)}
  }
  {
    const process = {env: Object.create(null)};
    ${first(11, 72)}
    ${first(76, 77)}
    const StoragePlugin = createPlugin(process.env);
    ${first(80, 112)}
  }
}
`);
  class StorageArgumentError extends errors.InvalidArgumentError {}
  function call(...args) {
    try { return invoke(...args); }
    catch (error) {
      if (error instanceof errors.InvalidArgumentError) Object.setPrototypeOf(error, StorageArgumentError.prototype);
      throw error;
    }
  }
  const host = fixtures();
  run({
    Storage: storageClass(call, host), StorageArgumentError, errors, fs: host.fs, tempDir: host.tempDir, sinon,
    validateStorageItemName: call.bind(null, 'validateStorageItemName'),
    WebSocket, WebSocketServer, createPlugin: env => storagePlugin(invoke, host, env, WebSocketServer),
  });
}
