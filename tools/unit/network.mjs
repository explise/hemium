import assert from 'node:assert/strict';
import {EventEmitter, once} from 'node:events';
import {Readable, Writable} from 'node:stream';
import {bindings as filesystem} from './fs.mjs';
import {loadSuite} from '../suites.mjs';

// Run the suite's own server callback on real Node streams. Both ends stay
// in this process. The HTTP request head and body were serialized by Blood.
async function respond(server, {head, body}) {
  const [start, ...lines] = head.split('\r\n');
  const [method, url] = start.split(' ');
  const headers = Object.fromEntries(lines.filter(Boolean).map(line => {
    const colon = line.indexOf(':');
    assert(colon > 0, 'Malformed HTTP request header');
    return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()];
  }));
  const req = Object.assign(Readable.from([Buffer.from(body, 'base64')]), {method, url, headers});
  const chunks = [];
  const res = new Writable({
    write(chunk, _encoding, done) { chunks.push(Buffer.from(chunk)); done(); },
  });
  const reply = {status: 200, headers: {}};
  res.writeHead = (status, fields = {}) => {
    assert(!res.headersSent);
    Object.assign(reply, {status, headers: fields});
    res.flushHeaders();
    return res;
  };
  res.flushHeaders = () => { res.headersSent = true; };
  const closed = once(res, 'close');
  server.handler(req, res);
  await closed;
  req.destroy();
  return {...reply, body: Buffer.concat(chunks).toString('base64'), aborted: !res.writableFinished};
}

// Keep the suite's writer spy attached to real streams. Every operation is
// driven by a completed native staging-file operation. On commit compare all
// bytes with the destination independently read from the MemFs snapshot.
async function observeWriter(fs, path, events) {
  let writer;
  let closed;
  for (const event of events) {
    if (event === 'open') {
      assert(!writer);
      writer = fs.createWriteStream(path);
      closed = once(writer, 'close');
    } else if (event.startsWith('write:')) {
      writer.write(Buffer.from(event.slice(6), 'base64'));
    } else {
      if (event === 'commit') writer.end();
      else if (event === 'abort') writer.destroy();
      else throw new Error('Unknown download event ' + event);
      await closed;
      if (event === 'commit') assert.deepEqual(Buffer.concat(writer.chunks), await fs.readFile(path));
      writer = undefined;
    }
  }
  assert(!writer, 'Native download left a writer open');
}

function fileBindings(invoke, invokeFor, servers, env) {
  const {call, fs, tempDir} = filesystem((name, ...args) =>
    name === 'downloadFile' || name === 'uploadFile' ? invoke(name, ...args) : invokeFor('fs', name, ...args));
  fs.createWriteStream = path => {
    const chunks = [];
    return Object.assign(new Writable({
      write(chunk, _encoding, done) { chunks.push(Buffer.from(chunk)); done(); },
    }), {path, chunks});
  };
  async function transfer(name, path, url, options = {}) {
    const input = {path, url, options, env};
    // Capture first so local validation errors never contact the fixture.
    // Replay the same request against the original handler's actual response.
    let result = call(name, input);
    if (result.requests.length) {
      assert.equal(result.requests.length, 1);
      const request = result.requests[0];
      const target = new URL(request.url);
      const server = servers.get(Number(target.port));
      assert(server?.handler && server.host === target.hostname, 'Unknown in-memory listener');
      const response = await respond(server, request);
      result = call(name, {...input, response});
      assert.deepEqual(result.requests, [request]);
    }
    await observeWriter(fs, path, result.events);
    if (result.failure) throw new Error(result.failure);
  }
  return {
    fs, tempDir,
    uploadFile: (path, url, options) => transfer('uploadFile', path, url, options),
    downloadFile: (url, path, options) => transfer('downloadFile', path, url, options),
  };
}

export default async function register({pinned, invoke, invokeFor}) {
  const network = await pinned('http-server/test/unit/network.spec.ts',
    'f7a426f633eae9916d6ad1e36f4f398baeb819706745d6de763b55c8d25be364');
  const net = await pinned('support/test/unit/net.spec.ts',
    'b034686d81604dbf62df8618ec34c8672a727125da40d82baa7019d02249d9e1');
  const support = await pinned('support/test/helpers.ts',
    '9ce5a70a78c03438e256d846aa8dd01bd6b378122e50728e558df1423ff68615');
  const helpers = await pinned('driver-test-support/test/unit/index.spec.ts',
    'dc05dcb9b33c6e4719cd2c8af0ad5fbf6b0a978dd53ba5fd9ebab5ebf4de8a05');

  // Let the original node:test mocks replace the snapshot and observe each
  // log call without exposing any real OS or logger singleton.
  const os = {networkInterfaces: () => ({
    loopback: [
      {address: '127.0.0.1', family: 'IPv4', internal: true},
      {address: '::1', family: 'IPv6', internal: true},
    ],
    example: [{address: '192.0.2.7', family: 4, internal: false}],
  })};
  const log = {info() {}};
  const snapshot = () => Object.values(os.networkInterfaces()).flat();
  const fetchInterfaces = family => invoke('fetchInterfaces', snapshot(), family);
  function logServerAddress(url) {
    for (const line of invoke('logServerAddress', snapshot(), url)) log.info(line);
  }

  // Blood handles assignment, wildcard bindings, conflicts, ranges and status.
  const bound = new Map();
  const listeners = () => Array.from(bound.values(), ({port, host}) => ({port, host}));
  class NoFreePortError extends Error { name = 'NoFreePortError'; }
  async function portCall(name, options) {
    try { return invoke(name, listeners(), options); }
    catch (error) {
      if (error.error === 'invalid argument') throw new RangeError(error.message);
      if (error.error === 'no free port') throw Object.assign(new NoFreePortError(error.message), error);
      throw error;
    }
  }
  class Listener extends EventEmitter {
    constructor(handler) { super(); this.handler = handler; }
    listen(port, host, ready) {
      this.host = host;
      try { this.port = invoke('bindFixture', listeners(), {port, host}); }
      catch (error) { this.emit('error', error); return this; }
      bound.set(this.port, this);
      ready();
      return this;
    }
    address() { return {port: this.port, address: this.host}; }
    close(done) { bound.delete(this.port); done(); }
  }
  const createServer = handler => new Listener(handler);

  // Batch concurrent requests and replay the cumulative reservations in a
  // single Blood process, preserving the pool across the two helper tests.
  let requested = 0;
  let batch;
  async function getTestPort() {
    const index = requested++;
    batch ??= Promise.resolve().then(() => {
      batch = undefined;
      return invoke('getTestPort', requested);
    });
    return (await batch)[index];
  }

  function createAppiumURL(address, port, ...args) {
    const build = (session, path) => invoke('createAppiumURL', address, port, session, path);
    return args.length ? build(...args) : build;
  }

  const run = await loadSuite('hemium:unit-network', `
import assert from 'node:assert/strict';
import {posix as path} from 'node:path';
import {after, before, describe, it} from 'node:test';
import {promisify} from 'node:util';
import {gzip} from 'node:zlib';
const process = {env: {}};
${support(29, 60)}
export default function run({os, log, fetchInterfaces, logServerAddress, formatHostnameForUrl,
    http, net, files, checkPortStatus, getFreePort, NoFreePortError, TEST_HOST, getTestPort, createAppiumURL}) {
  const {fs, tempDir, uploadFile, downloadFile} = files(process.env);
  ${network(8, 37)}
  ${net(20, 443)}
  ${helpers(6, 54)}
}
`);
  run({
    os, log, fetchInterfaces, logServerAddress, NoFreePortError, getTestPort, createAppiumURL,
    http: {createServer}, net: {createServer},
    files: env => fileBindings(invoke, invokeFor, bound, env),
    formatHostnameForUrl: host => invoke('formatHostnameForUrl', host),
    checkPortStatus: (port, options) => portCall('checkPortStatus', {...options, port}),
    getFreePort: (options = {}) => portCall('getFreePort', options),
    TEST_HOST: invoke('TEST_HOST'),
  });
}
