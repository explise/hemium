import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {loadSuite} from '../suites.mjs';
import {createSandbox} from './startup.mjs';
import {replayAdapter, routeAdapter} from './protocols.mjs';

// These handles preserve the original callbacks and their call order.
// Blood decides which match, whether a body is valid and which callbacks run.
class Router {
  entries = [];
  middleware = [];
  registeringCommand = false;
  use(path, callback) {
    if (callback === undefined) { callback = path; path = ''; }
    if (callback.stage) this.middleware.push(callback);
    else this.record(callback instanceof Router ? 'MOUNT' : 'USE', path, callback);
    return this;
  }
  record(method, path, callback) {
    this.entries.push({method, path, callback, driver: this.registeringCommand});
    return this;
  }
  snapshot(callbacks) {
    return this.entries.map(({method, path, callback, driver}) => {
      if (callback instanceof Router) return {method, path, layers: callback.snapshot(callbacks)};
      const id = callbacks.push(callback) - 1;
      return {method, path, driver, id};
    });
  }
}

for (const method of ['GET', 'HEAD', 'POST', 'DELETE', 'PUT', 'PATCH', 'ALL', 'PROPFIND', 'PARAM']) {
  Router.prototype[method.toLowerCase()] = function(path, callback) { return this.record(method, path, callback); };
}

class Reply extends EventEmitter {
  headers = new Headers();
  statusCode = 200;
  status(code) { this.statusCode = code; return this; }
  set(name, value) { this.headers.set(name, value); return this; }
  setHeader(name, value) { return this.set(name, value); }
  sendStatus(status) { this.status(status).end(); }
  json(value) {
    this.set('content-type', 'application/json; charset=utf-8');
    this.send(JSON.stringify(value));
  }
  end() { this.send(''); }
  send(body) { this.body = body; }
}

export function simulatedServer(invoke, invokeFor) {
  const listeners = new Map();
  let requested = 0;
  const machine = 'appium-fixture.local';
  const network = (name, ...args) => invokeFor('network', name, ...args);
  const middleware = (name, ...args) => invokeFor('middleware', name, ...args);
  const protocol = (name, ...args) => invokeFor('protocols', name, ...args);
  const adapter = routeAdapter(protocol, invokeFor, replayAdapter(protocol));
  const getTestPort = async () => network('getTestPort', ++requested).at(-1);
  function bind(port, host, handler) {
    const bindings = Array.from(listeners, ([port, {host}]) => ({port, host}));
    const selected = network('bindFixture', bindings, {port, host});
    listeners.set(selected, {host, handler});
    return selected;
  }
  function routeConfiguringFunction(driver) {
    const configure = adapter.routeConfiguringFunction(driver);
    return (app, options) => {
      if (!(app instanceof Router)) return configure(app, options);
      app.registeringCommand = true;
      try { return configure(app, options); }
      finally { app.registeringCommand = false; }
    };
  }

  function createHostValidator(names) {
    let state = middleware('createHostValidator', names);
    return (req, res, next) => {
      const result = middleware('rejectForeignHosts', state, {headers: req.headers}, Date.now());
      state = result.validator;
      if (result.reply) res.status(result.reply.status).json(result.reply.body);
      else next();
    };
  }

  function configureServer({app, addRoutes, frontRouter, isAllowedHost, ...options}) {
    const config = invoke('configureServer', {...options, checkHost: !!isAllowedHost});
    for (const stage of config.stages) {
      if (stage === 'addRoutes') addRoutes(app, {basePath: config.base, extraMethodMap: JSON.parse(config.extra)});
      else if (stage === 'frontRouter') app.use(frontRouter);
      else if (stage === 'rejectForeignHosts') app.use(Object.assign(isAllowedHost, {stage}));
      else app.use({stage});
    }
  }

  async function dispatch(app, req) {
    const response = new Reply();
    const send = () => invoke('finish', req.method, {
      status: response.statusCode, headers: Object.fromEntries(response.headers), body: response.body,
    });
    for (const step of app.middleware) {
      if (step.stage === 'rejectForeignHosts') {
        let passed = false;
        step(req, response, () => { passed = true; });
        if (!passed) return send();
      }
      if (step.stage === 'rejectBrowserOrigin') {
        const rejected = middleware('rejectBrowserOrigin', req.method, req.headers);
        if (rejected) { response.status(rejected.status).json(rejected.body); return send(); }
      }
    }
    const callbacks = [];
    const plan = invoke('prepare', req, app.snapshot(callbacks));
    req.body = JSON.parse(plan.body);
    if (plan.parse_error) adapter.jsonParseErrors.remember(req, new Error(plan.parse_error));
    for (const call of plan.calls) {
      req.params = call.params;
      let passed = false;
      try {
        await callbacks[call.id](req, response, () => { passed = true; }, call.argument, call.name);
      } catch (error) {
        const caught = middleware('catchAllHandler', error.message, error.type, false);
        response.status(caught.status).json(caught.body);
      }
      if (!passed) return send();
    }
    return invoke('finish', req.method, plan.fallback);
  }

  async function server({port, hostname, cliArgs = {}, serverUpdaters = [], routeConfiguringFunction: addRoutes,
                         basePath, extraMethodMap, allowCors}) {
    const app = new Router(), frontRouter = new Router();
    const listener = Object.assign(new EventEmitter(), {
      frontRouter,
      address: () => listeners.has(port) ? {address: hostname, port} : null,
      async close() { assert.ok(listeners.delete(port)); },
    });
    const names = invoke('allowedHosts', {hostname, cliArgs}, machine);
    const isAllowedHost = names && createHostValidator(names);
    configureServer({app, addRoutes, frontRouter, basePath, extraMethodMap, allowCors, isAllowedHost});
    for (const update of serverUpdaters) await update(app, listener, cliArgs);
    port = bind(port, hostname, req => {
      listener.emit('request', req);
      return dispatch(app, req);
    });
    return listener;
  }

  // Fetch, node:http and the IPv6 availability probe all use the same
  // native port fixture. No listeners, DNS queries or connections are made.
  async function fetch(url, {method = 'GET', body = '', headers} = {}) {
    const {port, pathname, search, host} = new URL(url);
    const requestHeaders = new Headers(headers);
    if (!requestHeaders.has('host')) requestHeaders.set('host', host);
    const reply = await listeners.get(Number(port)).handler({
      method, originalUrl: pathname + search, body, headers: Object.fromEntries(requestHeaders),
    });
    return new Response(reply.body || null, {status: reply.status, headers: reply.headers});
  }
  const http = {
    request({port, path, headers}, callback) {
      const req = new EventEmitter();
      req.end = async () => {
        try {
          const reply = await listeners.get(port).handler({method: 'GET', originalUrl: path, headers, body: ''});
          callback(Object.assign(Readable.from([reply.body]), {statusCode: reply.status}));
        } catch (error) { req.emit('error', error); }
      };
      return req;
    },
  };
  const net = {
    createServer() {
      const probe = new EventEmitter();
      let current;
      probe.listen = (port, address, ready) => {
        try { current = bind(port, address, probe); }
        catch (error) { probe.emit('error', error); return; }
        ready();
      };
      probe.close = done => { assert.ok(listeners.delete(current)); done(); };
      return probe;
    },
  };
  class WebDriverProxy {
    proxyCommand() { throw new Error('A proxy fixture is required'); }
    async proxyReqRes(req, res) {
      let status, value;
      try {
        const [response, body] = await this.proxyCommand(req.originalUrl, req.method, req.body);
        for (const [key, header] of Object.entries(response.headers)) res.set(key, header);
        status = response.statusCode;
        value = body;
      } catch (error) {
        if (!(error instanceof adapter.errors.ProxyRequestError)) throw error;
        status = error.httpStatus;
        value = error.response;
      }
      const reply = invokeFor('proxy', 'httpReply', status, value);
      res.status(reply.status).json(reply.body);
    }
  }
  return {
    runWithProxyReq: adapter.runWithProxyReq, getProxyReq: adapter.getProxyReq, withoutProxyReq: adapter.withoutProxyReq,
    createSandbox, getTestPort, errors: adapter.errors, WebDriverProxy, routeConfiguringFunction, configureServer,
    createHostValidator, server, fetch, http, net, os: {hostname: () => machine}, express: {Router: () => new Router()},
    normalizeBasePath: value => invoke('normalizeBasePath', value), cleanup: () => assert.equal(listeners.size, 0),
  };
}

export default async function register({pinned, invoke, invokeFor}) {
  const spec = await pinned('http-server/test/unit/express/server.spec.ts',
    '522d5027e0cef2a3c37edfcd870ac271d31e17c286abfb60927bd4f89147e884');
  const run = await loadSuite('hemium:unit-httpserver', `
${spec(1, 1)}
${spec(5, 5)}
import {after} from 'node:test';
export default function run({createSandbox, getTestPort, errors, WebDriverProxy, routeConfiguringFunction,
    configureServer, createHostValidator, server, fetch, http, net, os, express, normalizeBasePath, cleanup}) {
  ${spec(16, 1107)}
  after(cleanup);
}
`);
  run(simulatedServer(invoke, invokeFor));
}
