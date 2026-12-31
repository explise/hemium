import assert from 'node:assert/strict';
import {once} from 'node:events';
import {Transform, Writable} from 'node:stream';
import {loadSuite} from '../suites.mjs';
import {createSandbox} from './timeouts.mjs';

function encodingStream(invoke) {
  let tail = [];
  function write(chunk, flush, callback) {
    try {
      const result = invoke('encode', tail, [...chunk], flush);
      tail = result.tail;
      callback(null, Buffer.from(result.text, 'ascii'));
    } catch (error) {
      callback(error);
    }
  }
  return new Transform({
    transform(chunk, _encoding, callback) { write(chunk, false, callback); },
    flush(callback) { write([], true, callback); },
  });
}

// The tests need a writable with an asynchronous open and close lifecycle.
// It stores no file on the host and relies on Node's real stream events.
function createWriteStream() {
  const stream = new Writable({
    write(_chunk, _encoding, done) { done(); },
    destroy(error, done) { setImmediate(done, error); },
  });
  queueMicrotask(() => stream.emit('open'));
  return stream;
}

function prototypeKind(value) {
  if (value == null) return 'null';
  const prototype = Object.getPrototypeOf(value);
  if (prototype === null) return 'null';
  return prototype === Object.prototype ? 'Object' : 'custom';
}

// Preserve the Blob/Buffer distinction and original position alongside JSON.
async function binaryFields(fields) {
  const pairs = Array.isArray(fields) ? fields : Object.entries(fields ?? {});
  const binary = [];
  for (const [index, [, value]] of pairs.entries()) {
    if (Buffer.isBuffer(value)) {
      binary.push({index, kind: 'buffer', bytes: [...value]});
    } else if (value instanceof Blob) {
      binary.push({index, kind: 'blob', mime: value.type, bytes: [...new Uint8Array(await value.arrayBuffer())]});
    }
  }
  return binary;
}

class AxiosError extends Error {
  static ECONNABORTED = 'ECONNABORTED';
}

function uploadBindings(invoke) {
  const files = new Map();
  const fixtures = new Map();
  let serial = 0;
  const fs = {
    async writeFile(path, data) { files.set(path, Buffer.from(data)); },
    async rimraf(dir) {
      for (const key of files.keys()) if (key.startsWith(dir + '/')) files.delete(key);
    },
  };
  const tempDir = {openDir: async () => '/streams/' + ++serial};

  // URLs here are opaque keys for Blood's HTTP stub. No server is created.
  async function startServer(status = 201, respond = true) {
    const url = new URL('http://127.0.0.1/upload/' + ++serial);
    const fixture = {requests: [], status, respond};
    fixtures.set(url.href, fixture);
    return {url, requests: fixture.requests, close: async () => { fixtures.delete(url.href); }};
  }
  async function uploadFileToHttp({localPath, url, options, log}) {
    const fixture = fixtures.get(url.href);
    assert(fixture && files.has(localPath), 'Unknown in-memory upload fixture');
    const input = {
      url: url.href, path: localPath, body: [...files.get(localPath)],
      status: fixture.status, respond: fixture.respond,
    };
    const result = invoke('uploadFileToHttp', input, options, await binaryFields(options.formFields));
    for (const [level, message] of result.logs) log[level](message);
    for (const request of result.requests) {
      fixture.requests.push({...request, body: Buffer.from(request.body)});
    }
    if (result.failure?.name === 'TypeError') throw new TypeError(result.failure.message);
    if (result.failure) throw Object.assign(new AxiosError(), result.failure);
  }
  async function closeStream(stream) {
    let completion;
    for (const step of invoke('closeStream', stream.closed)) {
      if (step === 'watch') completion = once(stream, 'close');
      else if (step === 'destroy') stream.destroy();
      else throw new Error('Unknown stream operation ' + step);
    }
    await completion;
  }
  return {fs, tempDir, startServer, uploadFileToHttp, createWriteStream, closeStream, AxiosError};
}

export default async function register({pinned, invoke, packages}) {
  const encoding = await pinned('support/test/unit/internal/base64-encode-stream.spec.ts',
    'e2ba47f9a0a7c58101acc1a2374e38d8b4a5c45d23087eecbec606b497627213');
  const upload = await pinned('support/test/unit/internal/http-upload.spec.ts',
    '4ab1ade2cb225829436bb3c75ba9850dc292407a493bf00a63af5df4380b3268');
  // Omit the server implementation and two comparison cases which send a
  // second request through axios directly. Keep the original multipart parser.
  const run = await loadSuite('hemium:unit-streams', `
import assert from 'node:assert/strict';
import {posix as path} from 'node:path';
import {after, before, describe, it} from 'node:test';
export default function run({createBase64EncodeStream, fs, tempDir, createWriteStream, closeStream,
                             startServer, uploadFileToHttp, AxiosError, sinon, toAxiosAuth, DEFAULT_TIMEOUT_MS}) {
  ${encoding(6, 96)}
  ${upload(21, 29)}
  ${upload(58, 248)}
  ${upload(269, 282)}
  ${upload(297, 416)}
}
`);
  const sandbox = createSandbox();
  const sinon = {
    spy: () => sandbox.stub(),
    assert: {
      calledOnce: fn => assert.equal(fn.callCount, 1),
      notCalled: fn => assert.equal(fn.callCount, 0),
    },
  };
  run({
    createBase64EncodeStream: () => encodingStream(invoke),
    ...uploadBindings(invoke), sinon,
    toAxiosAuth: value => invoke('toAxiosAuth', value, prototypeKind(value)),
    DEFAULT_TIMEOUT_MS: invoke('DEFAULT_TIMEOUT_MS'),
  });
}
