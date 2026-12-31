import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Readable, Writable} from 'node:stream';
import {mock} from 'node:test';
import {isDeepStrictEqual} from 'node:util';
import {loadSuite} from '../suites.mjs';

// The original response doubles inspect Sinon call records. Keep the actual
// recording, method restoration and Date control in Node's mock tracker.
function spy(target, key) {
  const fn = target ? mock.method(target, key, () => {}) : mock.fn();
  function view(...args) { return fn.apply(this, args); }
  Object.defineProperties(view, {
    called: {get: () => fn.mock.callCount() !== 0},
    calledOnce: {get: () => fn.mock.callCount() === 1},
    callCount: {get: () => fn.mock.callCount()},
    args: {get: () => fn.mock.calls.map(call => call.arguments)},
    firstCall: {get: () => ({args: view.args[0]})},
    secondCall: {get: () => ({args: view.args[1]})},
  });
  view.calledWith = (...args) => view.args.some(call => call.length >= args.length &&
    args.every((arg, i) => arg instanceof RegExp ? arg.test(call[i]) : isDeepStrictEqual(arg, call[i])));
  view.returnsThis = () => { fn.mock.mockImplementation(function () { return this; }); return view; };
  view.throws = error => { fn.mock.mockImplementation(() => { throw error; }); return view; };
  view.restore = () => fn.mock.restore();
  return view;
}
const sinon = {
  spy, stub: spy, match: pattern => pattern,
  assert: {
    calledOnce: fn => assert.equal(fn.callCount, 1),
    notCalled: fn => assert.equal(fn.callCount, 0),
    calledWith: (fn, ...args) => assert.ok(fn.calledWith(...args)),
    calledOnceWithExactly: (fn, ...args) => assert.deepStrictEqual(fn.args, [args]),
  },
  useFakeTimers({now, toFake}) {
    mock.timers.enable({now, apis: toFake});
    return {tick: ms => mock.timers.tick(ms), restore: () => mock.timers.reset()};
  },
};

function middlewareFixture(invoke) {
  const log = {warn() {}, error() {}, updateAsyncContext() {}};
  const invalid = new WeakMap();
  function respond(reply, res, next) {
    if (reply) return res.status(reply.status).json(reply.body);
    next();
  }
  function createHostValidator(names) {
    return {state: invoke('createHostValidator', names)};
  }
  function validate(validator, operation, snapshot) {
    const result = invoke(operation, validator.state, snapshot, Date.now());
    validator.state = result.validator;
    const warning = result.plan?.warning ?? result.warning;
    if (warning) log.warn(warning);
    return result;
  }
  function tryHandleWebSocketUpgrade({req, socket, head, webSocketsMapping, allowCors = false,
    isAllowedHost = createHostValidator([])}) {
    const {plan} = validate(isAllowedHost, 'prepareUpgrade', {
      headers: req.headers, url: req.url, routes: Object.keys(webSocketsMapping), allowCors,
    });
    if (plan.response) socket.end(plan.response);
    if (plan.route) {
      const server = webSocketsMapping[plan.route];
      let failure = null;
      try {
        server.handleUpgrade(req, socket, head, ws => server.emit('connection', ws, req));
      } catch (error) {
        failure = String(error);
      }
      if (invoke('completeUpgrade', failure)) socket.destroy();
    }
    return plan.handled;
  }
  return {
    log, sinon, createHostValidator, tryHandleWebSocketUpgrade,
    snapshotHttp: opts => snapshotHttp(tryHandleWebSocketUpgrade, opts),
    match: pattern => path => invoke('match', pattern, path),
    rejectForeignHosts: validator => (req, res, next) => {
      const {reply} = validate(validator, 'rejectForeignHosts', {headers: req.headers});
      respond(reply, res, next);
    },
    rejectBrowserOrigin(req, res, next) {
      respond(invoke('rejectBrowserOrigin', req.method, req.headers), res, next);
    },
    handleLogContext(req, _res, next) {
      log.updateAsyncContext(invoke('handleLogContext', req.path, req.headers), true);
      next();
    },
    allowCrossDomain(req, res, next) {
      const {headers, preflight} = invoke('allowCrossDomain', req.method);
      for (const [name, value] of Object.entries(headers)) res.header(name, value);
      if (preflight) return res.sendStatus(preflight.status);
      next();
    },
    defaultToJSONContentType(req, _res, next) {
      req.headers['content-type'] = invoke('defaultToJSONContentType', req.headers['content-type']);
      next();
    },
    catchAllHandler(error, _req, res, next) {
      const reply = invoke('catchAllHandler', error.message, error.type, res.headersSent);
      if (!reply) return next(error);
      log.error(error.message);
      respond(reply, res, next);
    },
    jsonParseErrors: {getInvalidArgument: req => invalid.get(req)},
    async parseJsonBody(req, _res, next) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const parsed = invoke('parseJsonBody', [...Buffer.concat(chunks)], req.headers['content-encoding']);
      req.body = parsed.body;
      if (parsed.deferred) invalid.set(req, parsed.deferred);
      if (parsed.error) return next(Object.assign(new Error(parsed.error.message), parsed.error));
      next();
    },
  };
}

// In-memory transport for the host-upgrade assertions. Only a response emitted
// by Blood reaches 'response'. An accepted stream belongs to the original fake
// WebSocket server. The fixture never imports the HTTP or network modules.
function snapshotHttp(handleUpgrade, options) {
  return {
    request({headers, path}) {
      const client = new EventEmitter();
      const socket = new Writable({
        write(chunk, _encoding, done) {
          const raw = chunk.toString('utf8');
          const response = Readable.from([raw.slice(raw.indexOf('\r\n\r\n') + 4)]);
          response.statusCode = Number(raw.split(' ')[1]);
          client.emit('response', response);
          done();
        },
      });
      client.end = () => queueMicrotask(() => {
        try {
          const handled = handleUpgrade({...options, req: {headers, url: path}, socket, head: Buffer.alloc(0)});
          if (!handled) client.emit('error', new Error('No matching upgrade handler'));
          else if (!socket.writableEnded && !socket.destroyed) client.emit('upgrade');
        } catch (error) {
          client.emit('error', error);
        }
      });
      client.destroy = () => socket.destroy();
      return client;
    },
  };
}

export default async function register({pinned, invoke}) {
  const middleware = await pinned('http-server/test/unit/express/middleware.spec.ts',
    'c4098d936fac1d27ef665efa83651a511e7f20e92c69f618b340321dec0b98b2');
  const foreign = await pinned('http-server/test/unit/express/reject-foreign-host.spec.ts',
    '503c80aa0e39d4ab4bb4e419dd741b0c27e29938db8600a7bb9bb23c82fc72d6');
  const websocket = await pinned('http-server/test/unit/express/websocket-upgrade.spec.ts',
    'e91c7e919467d806cf574e34a3bbd62eec400bcbea06ce6677a696db6e27a83e');
  const host = await pinned('http-server/test/unit/host-upgrade.spec.ts',
    'ea8f4dc8574d92fb82cbeb837983143e334d1fbda9509335d69d0b545f8d51b4');
  const run = await loadSuite('hemium:unit-middleware', `
    import assert from 'node:assert/strict';
    import {Readable} from 'node:stream';
    import {after, afterEach, beforeEach, describe, it} from 'node:test';
    export default function ({sinon, log, createHostValidator, rejectForeignHosts, tryHandleWebSocketUpgrade,
      rejectBrowserOrigin, match, handleLogContext, allowCrossDomain, defaultToJSONContentType,
      catchAllHandler, parseJsonBody, jsonParseErrors, snapshotHttp}) {
      { ${middleware(20, 320)} }
      { ${foreign(9, 181)} }
      { ${websocket(6, 88)} }
      {
        ${host(9, 36)}
        wsServer = makeFakeWSServer();
        const http = snapshotHttp({
          webSocketsMapping: {[WS_PATH]: wsServer}, isAllowedHost: createHostValidator([]), allowCors: true,
        });
        after(() => { wsServer.rawSocket?.destroy(); });
        ${host(79, 140)}
      }
    }
  `);
  run(middlewareFixture(invoke));
}
