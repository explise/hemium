import {AsyncLocalStorage} from 'node:async_hooks';
import {loadSuite} from '../suites.mjs';

// Node owns the callbacks and socket handles. Blood receives their current
// writable/destroyed flags on every event and chooses whom to notify.
export function replayAdapter(invoke) {
  const clients = new Map();
  const handles = new WeakMap();
  let serial = 0;
  let state = null;
  function update(kind, id, data = {}) {
    const flags = Object.fromEntries(Array.from(clients, ([peer, {res}]) => [peer, {
      hasSocket: !!res.socket, writable: res.socket?.writable, destroyed: res.destroyed,
    }]));
    const result = invoke('replay', state, {kind, id, now: Date.now(), ...data}, flags);
    state = result.state;
    const {pass, wait, capture, release, recipients, response} = result.actions;
    for (const peer of release) clients.get(peer).detach?.();
    for (const peer of recipients) {
      const {res} = clients.get(peer);
      if (response.socket) res.socket.write(Buffer.from(response.body, 'base64'));
      else res.status(response.status).set(JSON.parse(response.headers)).send(response.body);
    }
    for (const peer of release) clients.delete(peer);
    if (wait != null) {
      const client = clients.get(wait);
      const close = () => update('close', wait);
      client.res.once('close', close);
      client.detach = () => client.res.off('close', close);
    }
    if (capture != null) {
      const client = clients.get(capture);
      client.detach?.();
      const {res} = client;
      const socket = res.socket;
      const original = socket.write;
      const write = (chunk, encoding, ...rest) => {
        const bytes = Buffer.from(chunk, typeof encoding === 'string' ? encoding : undefined);
        update('write', capture, {chunk: bytes.toString('base64')});
        return original.call(socket, chunk, encoding, ...rest);
      };
      socket.write = write;
      const finish = () => update('finish', capture);
      const close = () => update('close', capture);
      const error = () => update('error', capture);
      res.once('finish', finish).once('close', close).once('error', error);
      client.detach = () => {
        res.off('finish', finish).off('close', close).off('error', error);
        if (socket.write === write) socket.write = original;
      };
      client.next();
    }
    if (pass != null) {
      const client = clients.get(pass);
      clients.delete(pass);
      client.next();
    }
    return result.actions;
  }
  async function handleIdempotency(req, res, next) {
    const id = ++serial;
    handles.set(res, id);
    clients.set(id, {res, next});
    const {method, path} = req;
    const headers = {'x-idempotency-key': req.headers?.['x-idempotency-key']};
    update('begin', id, {req: {method, path, headers}});
  }
  function preserveIdempotentSessionResponse(res) {
    const id = handles.get(res);
    if (!update('preserve', id).preserved) return;
    const client = clients.get(id);
    client.detach();
    const send = res.send;
    const close = () => update('close', id);
    res.once('close', close);
    client.detach = () => { res.off('close', close); res.send = send; };
    res.send = body => {
      client.detach();
      const result = send.call(res, body);
      update('send', id, {body, status: res.statusCode, headers: res.getHeaders()});
      return result;
    };
    return () => update('abandon', id).abandoned;
  }
  return {handleIdempotency, preserveIdempotentSessionResponse};
}

// Error properties and callback identities are not enumerable JSON values.
function record(value) {
  if (value instanceof Error) return {...value, name: value.name, message: value.message, stack: value.stack};
  if (value?.error instanceof Error) return {...value, error: record(value.error)};
  return value;
}

export function routeAdapter(invoke, invokeFor, {preserveIdempotentSessionResponse}) {
  const deprecatedCommandsLogged = new Set();
  const parseErrors = new WeakMap();
  const proxyRequest = new AsyncLocalStorage();
  const jsonParseErrors = {remember: (req, error) => parseErrors.set(req, error)};
  class NoSuchElementError extends Error {
    constructor(...args) {
      const fields = invokeFor('errors', 'named', 'NoSuchElementError', ...args);
      super(fields.message);
      Object.assign(this, fields);
    }
  }
  class ProxyRequestError extends Error {
    constructor(message, response, httpStatus) {
      super(message);
      this.name = 'ProxyRequestError';
      this.response = response;
      this.httpStatus = httpStatus;
    }
  }
  function proxyOptions(driver, req, command, sessionId = req.params.sessionId) {
    return {
      active: driver.proxyActive?.(sessionId),
      avoided: driver.proxyRouteIsAvoided?.(sessionId, req.method, req.originalUrl, req.body),
      canProxy: driver.canProxy?.(sessionId),
      plugin: !!driver.pluginsToHandleCmd?.(command, sessionId)?.length,
    };
  }
  function driverShouldDoWdProxy(driver, req, command) {
    return invoke('shouldProxy', command, proxyOptions(driver, req, command));
  }
  async function proxy(driver, command, req, res, sessionId) {
    try { await driver.executeCommand(command, req, res, sessionId); }
    catch (error) { return invoke('proxyFailure', record(error)); }
  }
  async function tryWdProxy(driver, req, res, spec, session, sessionId) {
    const kind = invoke('tryProxy', spec, session, proxyOptions(driver, req, spec.command, sessionId));
    if (kind === 'handled') await proxy(driver, 'proxyReqRes', req, res, sessionId);
    return kind;
  }
  function send(res, reply) {
    res.status(reply.status).json({value: JSON.parse(reply.body)});
  }
  async function execute(driver, plan, req) {
    const args = plan.args.map(raw => raw === '' ? undefined : JSON.parse(raw));
    const callback = () => (driver.executeCommand ?? driver.execute).call(driver, plan.command, ...args);
    try {
      const value = await (plan.proxy_context ? proxyRequest.run(req, callback) : callback());
      return [record(value), false];
    } catch (error) { return [record(error), true]; }
  }
  async function handle(driver, route, req, res) {
    const sessionId = req.params.sessionId;
    const {method, params, body} = req;
    const headers = {'content-length': req.headers?.['content-length']};
    const {plan, warned} = invoke('prepare', route, {method, params, body, headers}, {
      exists: route.session && driver.sessionExists(sessionId),
      proxy: route.session ? proxyOptions(driver, req, route.command) : {},
      parseError: parseErrors.get(req)?.message, warned: Array.from(deprecatedCommandsLogged),
    });
    for (const command of warned) deprecatedCommandsLogged.add(command);
    if (plan.warning) driver.log.warn(plan.warning);
    if (plan.allow) {
      res.status(plan.reply.status).set('Allow', plan.allow).set('Content-Type', 'application/json; charset=utf-8').end();
      return;
    }
    if (plan.reply) return send(res, plan.reply);
    if (plan.proxy) {
      try { await proxy(driver, plan.command, req, res, sessionId); }
      catch (error) {
        if (!error.w3cStatus) throw error;
        send(res, invoke('finish', plan.command, record(error), true).reply);
      }
      return;
    }
    let abandon;
    let disconnected;
    if (plan.create_session) {
      abandon = preserveIdempotentSessionResponse(res);
      if (!abandon) {
        const snapshot = closed => invoke('responseClosed', {
          closed, finished: res.writableFinished, destroyed: res.destroyed,
          hasSocket: !!res.socket, writable: res.socket?.writable, socketDestroyed: res.socket?.destroyed,
        });
        disconnected = snapshot(res.closed);
        if (disconnected == null) res.once('close', () => { disconnected = snapshot(true); });
      }
    }
    const result = invoke('finish', plan.command, ...await execute(driver, plan, req));
    if (result.warning) driver.log.warn(result.warning);
    if (result.session_id) {
      const cleanup = invoke('abandoned', result.session_id, disconnected, abandon?.());
      if (cleanup.command) {
        const warning = invoke('cleanupWarning', result.session_id, ...await execute(driver, cleanup, req));
        if (warning) driver.log.warn(warning);
        return;
      }
    }
    send(res, result.reply);
  }
  function routeConfiguringFunction(driver) {
    invoke('validateDriver', !!driver.sessionExists, !!driver.executeCommand, !!driver.execute);
    return (app, options = {}) => {
      const {basePath, handlers} = invoke('configure', options);
      driver.basePath = basePath;
      for (const route of handlers) {
        app[route.method.toLowerCase()](route.path, (req, res) => handle(driver, route, req, res));
      }
    };
  }
  return {
    jsonParseErrors, deprecatedCommandsLogged, routeConfiguringFunction, driverShouldDoWdProxy, tryWdProxy,
    runWithProxyReq: (req, callback) => proxyRequest.run(req, callback),
    getProxyReq: () => proxyRequest.getStore(), withoutProxyReq: callback => proxyRequest.run(undefined, callback),
    markResponseEnvelope: value => invokeFor('core', 'markResponseEnvelope', record(value)),
    errors: {NoSuchElementError, ProxyRequestError},
  };
}

export default async function register({pinned, invoke, invokeFor}) {
  const helpers = await pinned('base-driver/test/helpers.ts',
    'd9529bf6f4a3c2ab8c738d25f9f3815a9a555638192a7ec960a2ce0e44b4cd56');
  const idem = await pinned('base-driver/test/unit/protocol/idempotency.spec.ts',
    '2abadabfad7bf9fbec6573d0cc1affe4eda2056d3154ccd9aed8357174a0e376');
  const route = await pinned('base-driver/test/unit/protocol/route-handler.spec.ts',
    '204eecd2395dd4ead7571949ce0a3866b1003ecb5370c0edf131423ba22cc668');
  const run = await loadSuite('hemium:unit-protocols', `
    import assert from 'node:assert/strict';
    import {afterEach, describe, it} from 'node:test';
    import {EventEmitter} from 'node:events';
    ${helpers(69, 221)}
    export default function register({handleIdempotency, preserveIdempotentSessionResponse, errors, getProxyReq,
      withoutProxyReq, jsonParseErrors, markResponseEnvelope, routeConfiguringFunction, deprecatedCommandsLogged,
      driverShouldDoWdProxy, tryWdProxy}) {
      ${route(20, 862)}
      ${idem(9, 307)}
    }
  `);
  const replay = replayAdapter(invoke);
  run({...replay, ...routeAdapter(invoke, invokeFor, replay)});
}
