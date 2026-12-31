// Exercise the wire assertions of Appium's navigation-proxy suite. Hemium
// starts real sessions instead of injecting classes into a Node driver.
// Internal plugin invocation counters and proxy avoidance lists are specific
// to the Node harness. Verify the calls the synthetic endpoint actually saw.
import {once} from 'node:events';
import {resolve} from 'node:path';
import {describe} from 'node:test';
import {launch} from './loopback.mjs';
import {http, loadSuite, pinFiles} from './suites.mjs';

const [checkout, binary] = process.argv.slice(2);
if (!binary) throw new Error('usage: node tools/upstream-navigation.mjs APPIUM_CHECKOUT HEMIUM_BINARY');
const pinned = pinFiles(resolve(checkout, 'packages'));
const spec = await pinned('appium/test/e2e/navigation-proxy.e2e.spec.ts',
  '0525711435a97b1a967a229f7ba577b4c20e28cce7e4c516080997fc8bf4dcc5');

const register = await loadSuite('hemium:navigation', `
import assert from 'node:assert/strict';
import {createServer, request} from 'node:http';
import {after, before, beforeEach, describe, it} from 'node:test';
${spec(16, 16)}
${spec(18, 25)}
export default function register({launch, http, binary, once}) {
  let downstream, upstreamPort, SESSION_ID, windowOpen, downstreamCalls;
  before(async () => {
    ${spec(75, 75)}
      if (req.method === 'POST' && req.url === '/session') {
        req.resume();
        res.writeHead(200, {'content-type': 'application/json'});
        res.end(JSON.stringify({value: {sessionId: DOWNSTREAM_SESSION_ID, capabilities: {}}}));
        return;
      }
      if (req.method === 'DELETE' && req.url === '/session/' + DOWNSTREAM_SESSION_ID) {
        res.writeHead(200, {'content-type': 'application/json'});
        res.end(JSON.stringify({value: null}));
        return;
      }
      ${spec(76, 107)}
  });
  after(async () => {
    if (downstream?.listening) {
      ${spec(163, 164)}
    }
  });
  beforeEach(() => { downstreamCalls = []; windowOpen = true; });
  function startSession(local, withPlugin) {
    let server;
    before(async () => {
      const options = ['--driver-port', String(downstream.address().port)];
      if (withPlugin) options.push('--use-plugins', 'images');
      server = await launch(binary, options);
      upstreamPort = server.port;
      SESSION_ID = null;
      const name = local ? 'Fake' : 'Browser';
      const result = await http('POST', server.base + '/session', {
        capabilities: {alwaysMatch: {platformName: name, 'appium:automationName': name}},
      });
      SESSION_ID = result.data.value.sessionId;
      assert.ok(SESSION_ID && SESSION_ID !== DOWNSTREAM_SESSION_ID);
    });
    after(async () => {
      try {
        if (server && SESSION_ID) await http('DELETE', server.base + '/session/' + SESSION_ID);
      } finally { await server?.close(); }
    });
  }
  ${spec(168, 216)}
  ${spec(308, 312)}
  for (const withPlugin of [false, true]) {
    describe(withPlugin ? 'Proxy with image plugin' : 'Proxy', () => {
      startSession(false, withPlugin);
      ${spec(224, 233)}
      ${spec(236, 252)}
      ${spec(254, 255)}
      ${spec(315, 317)}
      ${spec(319, 326)}
      ${spec(329, 333)}
      ${spec(335, 341)}
      ${spec(344, 344)}
      if (withPlugin) {
        ${spec(288, 288)}
        ${spec(290, 293)}
        ${spec(295, 297)}
        ${spec(299, 303)}
        ${spec(305, 305)}
      }
    });
  }
  describe('Native dispatch', () => {
    startSession(true, true);
    const mode = 'proxy inactive';
    ${spec(260, 261)}
    ${spec(265, 268)}
    ${spec(271, 272)}
    ${spec(348, 349)}
    ${spec(353, 356)}
    ${spec(359, 360)}
    it('stores a valid URL in the local browsing context', async () => {
      const result = await navigate({url: 'about:blank'});
      assert.equal(result.status, 200);
      assert.equal(result.body.value, null);
      const url = 'http://' + HOST + ':' + upstreamPort + '/session/' + SESSION_ID + '/url';
      assert.equal((await http('GET', url)).data.value, 'about:blank');
      assert.deepStrictEqual(downstreamCalls, []);
    });
    it('resolves a native locator without contacting the remote end', async () => {
      const result = await findElement({using: 'css selector', value: '#wv'});
      assert.equal(result.status, 200);
      assert.ok(result.body.value['element-6066-11e4-a52e-4f735466cecf']);
      assert.deepStrictEqual(downstreamCalls, []);
    });
  });
}
`);
describe('Hemium with Appium 4.2.0 navigation and find cases', {concurrency: 1, timeout: 60000}, () => {
  register({launch, http, binary, once});
});
