import {registerHooks} from 'node:module';
import path from 'node:path';
import {Readable, Writable} from 'node:stream';
import {after} from 'node:test';
import {loadSuite} from '../suites.mjs';

// Adapt the upstream callback API to a native rule snapshot. Node receives
// no host environment, resolver, client or server in this suite.
export function ruleFactory(call, environment, logger) {
  const answers = new Map([['localhost', [
    {address: '127.0.0.1', family: 4},
    {address: '::1', family: 6},
  ]]]);
  let snapshot;
  function check(...args) {
    try { return call(...args); }
    catch (error) {
      if (error.error === 'invalid argument') logger.warn(error.message);
      throw error;
    }
  }
  return () => ({
    get config() { return snapshot; },
    configure(input) {
      const result = call('configure', input);
      if (result.error) {
        throw new TypeError(result.error, result.cause ? {cause: new Error(result.cause)} : undefined);
      }
      snapshot = result.config;
    },
    assertUrlAllowed(url) {
      check('validate', snapshot, url.href);
      return url;
    },
    assertRequestAllowed(request) {
      check('request', snapshot, request, environment);
      return request;
    },
    applyToRequest(request) {
      const rules = snapshot;
      const hooks = call('hooks', rules, request);
      if (!hooks.redirect) return request;
      const result = {...request, ...hooks.options};
      result.beforeRedirect = (redirect, ...details) => {
        check('redirect', rules, request, environment, redirect);
        request.beforeRedirect?.(redirect, ...details);
      };
      if (hooks.lookup) {
        result.lookup = (name, options, callback) => {
          const records = answers.get(name) ?? [];
          let addresses;
          try { addresses = check('lookup', rules, name, records.map(item => item.address), options.family); }
          catch (error) { callback(error); return; }
          const allowed = addresses.map(address => records.find(record => record.address === address));
          if (options.all) callback(null, allowed);
          else callback(null, allowed[0].address, allowed[0].family);
        };
      }
      return result;
    },
  });
}

// Keep the second-copy test's dynamic import intact. Only its precise
// module specifier from this suite can resolve to another bridge instance.
function bindCopy(suite) {
  const prefix = suite + '/rules?copy=';
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL === suite &&
          /^\.\.\/\.\.\/\.\.\/lib\/basedriver\/helpers\/app-url-rules\.js\?copy=\d+$/.test(specifier)) {
        return {shortCircuit: true, url: prefix + specifier.split('=')[1]};
      }
      if (context.parentURL?.startsWith(prefix) && specifier === suite) return {shortCircuit: true, url: suite};
      return next(specifier, context);
    },
    load(url, context, next) {
      if (!url.startsWith(prefix)) return next(url, context);
      return {shortCircuit: true, format: 'module',
        source: `import {factory} from '${suite}'; export const appUrlRules = factory();`};
    },
  });
  after(() => hooks.deregister());
}

// Callback-only HTTP fixtures shared with configure-app.spec.ts. Each
// virtual port is a key into this map, never bound to a socket.
export function applicationTransport() {
  const callbacks = new Map();
  let serial = 1024;
  const getTestPort = () => ++serial;
  async function exchange(endpoint, target, headers = {}) {
    const location = new URL(endpoint);
    if (!['127.0.0.1', 'localhost'].includes(location.hostname)) throw new Error('Unexpected fixture host');
    const handler = callbacks.get(Number(location.port));
    if (!handler) return {status: 0, headers: {}, error: 'ECONNREFUSED', complete: false, body: Buffer.alloc(0)};
    return new Promise((resolve, reject) => {
      const request = Object.assign(Readable.from([]), {method: 'GET', url: target, headers});
      const fields = Object.create(null);
      let status = 200;
      const chunks = [];
      function finish(complete) {
        resolve({status, headers: fields, complete, body: Buffer.concat(chunks), error: ''});
      }
      const response = new Writable({
        write(bytes, encoding, done) { chunks.push(Buffer.from(bytes)); done(); },
        final(done) { finish(true); done(); },
        destroy(error, done) {
          if (error) reject(error);
          else if (!this.writableFinished) finish(false);
          done();
        },
      });
      response.setHeader = (key, value) => { fields[key.toLowerCase()] = String(value); };
      response.getHeader = key => fields[key.toLowerCase()];
      response.writeHead = (code, values = {}) => {
        status = code;
        for (const [key, value] of Object.entries(values)) response.setHeader(key, value);
      };
      handler(request, response);
    });
  }
  const http = {
    createServer(handler) {
      let address;
      return {
        listen(port, host, callback) {
          address = {port: port || getTestPort(), address: typeof host === 'string' ? host : '127.0.0.1'};
          callbacks.set(address.port, handler);
          (typeof host === 'function' ? host : callback)?.();
        },
        address() { return address; },
        closeAllConnections() { callbacks.delete(address.port); },
        close(callback) { callbacks.delete(address.port); callback(); },
      };
    },
    // The upstream proxy fixture pipes a GET to a second callback.
    request(url, options, callback) {
      const parsed = new URL(url);
      return new Writable({
        write(bytes, encoding, done) { done(new Error('Expected a GET without a body')); },
        final(done) {
          exchange(url, parsed.pathname + parsed.search, options.headers).then(reply => {
            const response = Readable.from([reply.body]);
            callback(Object.assign(response, {statusCode: reply.status, headers: reply.headers}));
            done();
          }, done);
        },
      });
    },
  };
  return {http, getTestPort, exchange};
}

// Capture the native request using http.Client.Stub, then consume the
// upstream fixture's response bytes through the same client.
function mockApplications(call) {
  const files = new Map();
  const {http, exchange} = applicationTransport();
  const waiting = new Map();
  let nextId = 0;
  let queue;
  const fs = {
    async writeFile(name, data) { files.set(name, Buffer.from(data)); },
    async readFile(name, encoding) {
      if (!files.has(name)) throw new Error('Missing application fixture');
      return files.get(name).toString(encoding);
    },
    async unlink(name) { files.delete(name); },
    async rimraf(root) {
      for (const key of files.keys()) if (key.startsWith(root + path.sep)) files.delete(key);
    },
  };
  const tempDir = {openDir: () => path.resolve('/app-fixtures', String(++nextId))};
  function step(name, operation) {
    const result = call(name, queue, operation);
    queue = result.state;
    return result.value;
  }
  async function download(link, extensions) {
    const request = call('transfer', link, extensions, null);
    const reply = await exchange(request.url, new URL(request.url).pathname, request.headers);
    const response = {status: reply.status, body: reply.body.toString()};
    const {file, data} = call('transfer', link, extensions, response);
    const destination = path.join(tempDir.openDir(), file);
    await fs.writeFile(destination, Buffer.from(data, 'base64'));
    return destination;
  }
  async function configureApp(source, options) {
    const extensions = typeof options === 'string' ? [options] : options.supportedExtensions ?? options;
    const ticket = step('acquire', {path: source, extensions, files: [...files.keys()]});
    if (ticket.waiting) await new Promise(resolve => waiting.set(ticket.id, resolve));
    try {
      const appPath = ticket.remote ? await download(ticket.path, extensions) : ticket.path;
      await options.onPostProcess?.({appPath, isUrl: ticket.remote, originalAppLink: source});
      return appPath;
    } finally {
      const next = step('release', ticket);
      if (next) {
        waiting.get(next)();
        waiting.delete(next);
      }
    }
  }
  return {http, fs, tempDir, configureApp};
}

export default async function register({pinned, invoke}) {
  const cache = await pinned('base-driver/test/unit/basedriver/app-cache.spec.ts',
    '9b49c946ea424bb0f43c2695160ecae9173047e4f3fd260ab9bd6325a28d9d48');
  const rules = await pinned('base-driver/test/unit/basedriver/app-url-rules.spec.ts',
    'a8a5f998630ec3c7288097540beeebcdb32bdd402e494926f1174900e3af28b6');
  const proxy = await pinned('base-driver/test/unit/basedriver/env-proxy.spec.ts',
    '6b7ef82c19cc628c7420b04b85f40df84ceb305c5145b290a6c669aa0c6a401b');
  const auth = await pinned('base-driver/test/unit/basedriver/download-auth.spec.ts',
    'a0020d315a1898ade7137120cffcf58d335ee3d54f4520367bbdf9c9a1040e77');
  const name = 'hemium:unit-appcache';
  const run = await loadSuite(name, `
import assert from 'node:assert/strict';
import {AsyncLocalStorage} from 'node:async_hooks';
import path from 'node:path';
import {after, afterEach, before, beforeEach, describe, it, mock} from 'node:test';
import {promisify} from 'node:util';
export let factory;
export default function register({process, logger, createRules, EnvProxyResolver, configureApp, fs, http, tempDir}) {
  factory = createRules;
  const appUrlRules = factory();
  const setAppUrlRules = rules => appUrlRules.configure(rules);
  ${rules(12, 439)}
  {
    ${proxy(6, 64)}
  }
  ${cache(10, 44)}
  ${auth(10, 52)}
}
`);
  bindCopy(name);
  const process = {env: Object.create(null)};
  const logger = {error() {}, warn() {}, info() {}, debug() {}};
  class EnvProxyResolver {
    constructor(env) { this.env = env; }
    getProxyForUrl(url) { return invoke('proxy', url.href, this.env); }
  }
  run({process, logger, createRules: ruleFactory(invoke, process.env, logger), EnvProxyResolver, ...mockApplications(invoke)});
}
