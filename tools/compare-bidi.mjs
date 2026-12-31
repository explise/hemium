// One request per pinned BiDi command, sent only to isolated Fake sessions.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {once} from 'node:events';
import {compare, report} from './reference.mjs';
import {http} from './suites.mjs';

const tables = (await readFile(new URL('../src/command_table.blood', import.meta.url), 'utf8')).split('"""');
function commands(raw) {
  return Object.entries(JSON.parse(raw)).flatMap(([domain, entries]) =>
    Object.entries(entries).map(([name, spec]) => ({method: domain + '.' + name, spec})));
}
const core = commands(tables[1]), fake = commands(tables[3]);
assert.equal(core.length, 67);
assert.equal(fake.length, 4);
const samples = {
  context: 'main', userContext: 'default', clientWindow: 'window-0', state: 'normal',
  downloadBehavior: {type: 'denied'}, type: 'tab', url: 'about:blank', delta: 0, bypass: false,
  locator: {type: 'css', value: '#input'}, screencast: 'example', theme: null, locale: null,
  features: [], networkConditions: null, screenArea: null, screenOrientation: null, userAgent: null,
  viewportMeta: null, enabled: null, scrollbarType: null, timezone: null, maxTouchPoints: null,
  dataTypes: ['response'], maxEncodedDataSize: 4096, phases: ['beforeRequestSent'], request: 'missing',
  action: 'cancel', dataType: 'response', collector: 'missing', intercept: 'missing', cacheBehavior: 'default',
  headers: [], functionDeclaration: '() => 0', awaitPromise: false, target: {context: 'main'},
  handles: [], expression: '1+1', script: 'missing',
  cookie: {name: 'test', value: {type: 'string', value: 'value'}, domain: 'example.test'},
  actions: [], element: {sharedId: 'missing'}, files: [], extensionData: {}, extension: 'missing',
  events: ['appium:clock.currentTime'], thing: {message: 'example'}, num1: 9, num2: 4,
};

function paramsFor({method, spec}, ids) {
  if (method === 'session.unsubscribe') return {subscriptions: [ids.subscription ?? 'missing']};
  if (method === 'browser.removeUserContext') return {userContext: ids.userContext ?? 'missing'};
  if (method === 'browsingContext.close') return {context: ids.context ?? 'missing'};
  if (method === 'browsingContext.setViewport') return {context: 'main', viewport: {width: 400, height: 852}};
  const params = {};
  for (const name of spec.params?.required ?? []) {
    assert.ok(Object.hasOwn(samples, name), 'Missing sample for ' + method + '.' + name);
    params[name] = samples[name];
  }
  return params;
}

async function socket(url, work) {
  const ws = new WebSocket(url);
  const timeout = () => ({signal: AbortSignal.timeout(5000)});
  try {
    await once(ws, 'open', timeout());
    let id = 0;
    return await work(async (method, params) => {
      ws.send(JSON.stringify({id: ++id, method, params}));
      for (;;) {
        const [message] = await once(ws, 'message', timeout());
        const data = JSON.parse(message.data);
        if (data.type === 'event') continue;
        assert.equal(data.id, id, method);
        if (data.type === 'error') {
          assert.equal(typeof data.error, 'string');
          return {error: data.error};
        }
        assert.equal(data.type, 'success', method);
        return {result: data.result};
      }
    });
  } finally {
    if (ws.readyState !== WebSocket.CLOSED) {
      const closed = once(ws, 'close', timeout());
      ws.close();
      await closed;
    }
  }
}

async function exercise(base, caps) {
  const results = new Map();
  const bidi = base.replace('http:', 'ws:') + '/bidi';
  await socket(bidi, async send => {
    const created = await send('session.new', {capabilities: {alwaysMatch: caps}});
    if (!created.error) {
      assert.ok(created.result.sessionId);
      await http('DELETE', base + '/session/' + created.result.sessionId);
      created.result.sessionId = 'session';
    }
    results.set('session.new', created);
  });
  const created = await http('POST', base + '/session', {
    capabilities: {alwaysMatch: {...caps, webSocketUrl: true}},
  });
  const {sessionId, capabilities} = created.data.value;
  assert.equal(capabilities.webSocketUrl, bidi + '/' + sessionId);
  try {
    await socket(capabilities.webSocketUrl, async send => {
      const ids = {};
      const commands = [...core, ...fake].filter(x => !['session.new', 'session.end'].includes(x.method));
      // Use each created ID for the matching cleanup command.
      const deferred = ['browser.removeUserContext', 'browsingContext.close', 'browser.close'];
      commands.sort((a, b) => deferred.indexOf(a.method) - deferred.indexOf(b.method));
      for (const command of commands) {
        const {method} = command;
        const data = await send(method, paramsFor(command, ids));
        const idKey = {
          'session.subscribe': 'subscription', 'browser.createUserContext': 'userContext',
          'browsingContext.create': 'context',
        }[method];
        if (idKey && !data.error) {
          assert.ok(data.result[idKey]);
          ids[idKey] = data.result[idKey];
          data.result[idKey] = idKey;
        }
        if (method === 'session.status' && !data.error) {
          assert.equal(typeof data.result.message, 'string');
          data.result = {ready: data.result.ready};
        }
        if (method === 'browser.getUserContexts' && !data.error) {
          for (const item of data.result.userContexts) {
            if (item.userContext === ids.userContext) item.userContext = 'userContext';
          }
        }
        results.set(method, data);
      }
      results.set('session.end', await send('session.end', {}));
    });
  } finally {
    const closed = await http('DELETE', base + '/session/' + sessionId, undefined, {throwOnError: false});
    assert.ok([200, 404].includes(closed.status));
  }
  assert.equal(results.size, core.length + fake.length);
  return results;
}

const args = process.argv.slice(2);
const strict = args.includes('--strict-fake');
// Keep inputs symmetric. Appium passes this extension capability through
// while Hemium selects its compatibility profile for just this session.
const {expected, actual} = await compare(args.filter(arg => arg !== '--strict-fake'),
  (base, caps) => exercise(base, strict ? {...caps, 'appium:strictFake': true} : caps));
const entries = [
  ...core.map(({method}) => ({key: method, scope: 'core'})),
  ...fake.map(({method}) => ({key: method, scope: 'fake'})),
];
if (strict) {
  for (const {key} of entries) assert.deepEqual(actual.get(key), expected.get(key), key);
  console.log('BiDi strict Fake', entries.length, 'matching responses');
} else {
  await report('BiDi', entries, expected, actual);
}
