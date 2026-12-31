import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {loadSuite} from '../suites.mjs';
import {createSandbox as nodeSandbox} from './timeouts.mjs';

// Translate the original expectations into assertions on Node's recorded calls.
function createSandbox() {
  const sandbox = nodeSandbox();
  sandbox.mock = target => {
    const checks = [];
    return {
      expects(method) {
        const spy = sandbox.spy(target, method);
        return {
          once() {
            checks.push(() => assert.equal(spy.callCount, 1));
            return this;
          },
          withExactArgs(...args) {
            checks.push(() => assert.deepStrictEqual(spy.firstCall.args, args));
            return this;
          },
        };
      },
      verify() { for (const check of checks) check(); },
    };
  };
  return sandbox;
}

function useFakeTimers({toFake}) {
  // Node automatically mocks clearTimeout with setTimeout.
  mock.timers.enable({apis: toFake.filter(name => !name.startsWith('clear'))});
  return {
    async tickAsync(ms) { mock.timers.tick(ms); },
    restore() { mock.timers.reset(); },
  };
}

export default async function register({pinned, invoke}) {
  const base = await pinned('base-plugin/test/unit/plugin.spec.ts',
    'd770286a0a49e4deaa1bb617a39d6edf2104d2d166513510204d9835184af8a8');
  const fake = await pinned('fake-plugin/test/unit/plugin.spec.ts',
    'db05a78de9b3b8d5d5e03e5c4e03a87b0ee367f380fe0a76467b83cd7c392866');
  const timeout = await pinned('fake-plugin/test/unit/command-timeout.spec.ts',
    '986f268ec2cc7b2ba5037f17459603c12f8056d97c0960e0bfcc2906e893b74e');
  const relaxed = await pinned('relaxed-caps-plugin/test/unit/plugin.spec.ts',
    '744db28e3af12b931b18629d06cff6ddf48c0a0daa9bf223a7c25b5cad4d200e');

  class BasePlugin {
    static factory = 'newBasePlugin';
    static get newMethodMap() { return invoke(this.factory, '', {}).newMethodMap; }
    constructor(name, cliArgs = {}, driverId = null) {
      Object.assign(this, invoke(this.constructor.factory, name, cliArgs, driverId));
    }
  }

  // Only the host timer handle lives in JS. Native plugin and driver code
  // supplies the next delay, including cancellation during overlapping work.
  class BaseDriver {
    #state = invoke('newDriver');
    #timer;
    get sessionId() { return this.#state.sessionId; }
    set sessionId(value) { this.#state.sessionId = value; }
    set newCommandTimeoutMs(value) { this.#state.timeout.timeout_ms = value; }
    get fakeSessionData() { return this.#state.data; }
    set fakeSessionData(value) { this.#state.data = value; }

    dispatch(name, arg) {
      this.#state = invoke(name, this.#state, arg);
      clearTimeout(this.#timer);
      const {delay, value} = this.#state;
      if (delay !== null) this.#timer = setTimeout(() => this.dispatch('advanceIdle', delay), delay);
      return value;
    }
    async startNewCommandTimeout() { this.dispatch('startNewCommandTimeout'); }
    async executeCommand(command) { return this.dispatch('executeCommand', command); }
    async deleteSession() { return this.executeCommand('deleteSession'); }
  }

  class FakePlugin extends BasePlugin {
    static factory = 'newFakePlugin';
    static async updateServer(app, server, options) {
      const {routes, headers} = invoke('updateServer', options);
      for (const {method, path} of routes) {
        app[method.toLowerCase()](path, (_req, res) => res.send(invoke('serveStatic', options, path)));
      }
      server.frontRouter.use((_req, res, next) => {
        for (const [name, value] of Object.entries(headers)) res.set(name, value);
        next();
      });
    }

    #call(method, driver, args, nextResult) {
      const {updates, value} = invoke(method, this.name, driver.fakeSessionData, args, nextResult);
      Object.assign(driver, updates);
      return value;
    }
    async findElement(next, driver, ...args) {
      const original = await next();
      return Object.assign(original, this.#call('findElement', driver, args, original));
    }
    async getPageSource(_next, driver, ...args) { return this.#call('getPageSource', driver, args); }
    async getFakeSessionData(_next, driver) { return this.#call('getFakeSessionData', driver, []); }
    async setFakeSessionData(_next, driver, ...args) { return this.#call('setFakeSessionData', driver, args); }

    async refreshSessionData(driver, fetchData) {
      const plugin = this.name;
      const pending = driver.dispatch('beginRefresh', {plugin});
      let value;
      try {
        value = await fetchData();
      } catch (error) {
        driver.dispatch('finishRefresh', {plugin, pending, error: String(error)});
        throw error;
      }
      driver.dispatch('finishRefresh', {plugin, pending, value});
    }
  }

  class RelaxedCapsPlugin extends BasePlugin {
    async createSession(_next, driver, caps) {
      let value;
      for (const args of invoke('relaxedCreateSession', caps)) value = await driver.createSession(...args);
      return value;
    }
  }

  // The caps group owns the fixCapsIfW3C block of the relaxed-caps suite.
  const run = await loadSuite('hemium:unit-plugins', `
import assert from 'node:assert/strict';
import {describe, it, beforeEach, afterEach} from 'node:test';
export default function register({BasePlugin, _FakePlugin, BaseDriver, RelaxedCapsPlugin, sinon}) {
  ${base(6, 24)}
  {
    ${fake(6, 78)}
  }
  {
    const FakePlugin = _FakePlugin;
    ${timeout(9, 66)}
  }
  ${relaxed(8, 28)}
  ${relaxed(44, 60)}
  ${relaxed(84, 129)}
}
`);
  run({BasePlugin, _FakePlugin: FakePlugin, BaseDriver, RelaxedCapsPlugin, sinon: {createSandbox, useFakeTimers}});
}
