import {loadSuite} from '../suites.mjs';

export default async function register({pinned, invoke}) {
  const urls = await pinned('base-driver/test/unit/wd-proxy/url.spec.ts',
    'd7d2b3968a5e4a0756444f62d441ff751c02dad87859591dd9efc54e0863910f');
  const proxy = await pinned('base-driver/test/unit/wd-proxy/proxy.spec.ts',
    '9494aefe08d1496b2e52c7de23f9bb2cf851ff853cd35c66ad477363be41c270');
  const mock = await pinned('base-driver/test/unit/wd-proxy/mock-request.ts',
    '72b63fd1aa4301fa08069c1ddfea08b9c3701bdc116270d5ae1de52da24dae1d');
  const helpers = await pinned('base-driver/test/helpers.ts',
    'd9529bf6f4a3c2ab8c738d25f9f3815a9a555638192a7ec960a2ce0e44b4cd56');
  const support = await pinned('driver-test-support/lib/helpers.ts',
    'a5719c79ed459a1d803c71aff83c918056e1ae27763d1234f39623e023fd3060');

  function errorResponse(exception) {
    if (!exception.w3cStatus) throw exception;
    const {w3cStatus, error, message, stacktrace, data} = exception;
    return invoke('httpReply', w3cStatus, {error, message, stacktrace, data});
  }

  class WebDriverProxy {
    constructor(options) {
      this.options = {...options, ...invoke('endpoint', options)};
    }
    get server() { return this.options.server; }
    get port() { return this.options.port; }
    get sessionId() { return this.options.sessionId; }
    getUrlForProxy(url, method) {
      return invoke('getUrlForProxy', this.options, url, method);
    }

    // The suite supplies request() and can replace proxyCommand() independently.
    // Pass the original fixture's reply to the in-memory Blood HTTP client.
    async proxy(url, method, body) {
      const args = [this.options, url, method, body];
      const config = invoke('prepare', ...args);
      let response;
      try {
        response = await this.request(config);
      } catch (error) {
        if (error.constructor !== Error || error.w3cStatus) throw error;
        response = {transportError: error.message};
      }
      const reply = invoke('forward', ...args, response);
      this.options.sessionId = reply.sessionId;
      return [{statusCode: reply.status, headers: response.headers, body: reply.body}, reply.body];
    }
    proxyCommand(...args) { return this.proxy(...args); }
    async command(...args) {
      const [{statusCode}, body] = await this.proxyCommand(...args);
      return invoke('commandReply', statusCode, body);
    }
    async proxyReqRes(req, res) {
      let reply;
      try {
        const [{statusCode}, body] = await this.proxyCommand(req.originalUrl, req.method, req.body);
        reply = invoke('httpReply', statusCode, body);
      } catch (error) {
        reply = errorResponse(error);
      }
      res.setHeader('content-type', reply.contentType);
      res.status(reply.status).json(reply.body);
    }
  }

  const run = await loadSuite('hemium:unit-proxy', `
import assert from 'node:assert/strict';
import {before, describe, it} from 'node:test';
${support(7, 7)}
${helpers(42, 67)}
${mock(1, 46)}
export default function register({WebDriverProxy, getTestPort, getResponseForW3CError}) {
  ${urls(9, 137)}
  ${proxy(9, 270)}
}
`);
  // The suites only format these ports. Assign distinct numbers without
  // binding sockets or calling the upstream free-port finder.
  let port = 49152;
  run({
    WebDriverProxy,
    getTestPort: async () => port++,
    getResponseForW3CError(error) {
      const {status, body} = errorResponse(error);
      return [status, body];
    },
  });
}
