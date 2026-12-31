import {resolve} from 'node:path';
import {mock} from 'node:test';
import {loadSuite} from '../suites.mjs';
import {eventDriver} from './events.mjs';
import {createSandbox, timeoutDriver} from './timeouts.mjs';

// Blood records absolute deadlines. Advance the timestamp and Node's timer
// callbacks together, including the Promise jobs triggered by each callback.
function useFakeTimers() {
  mock.timers.enable({apis: ['Date', 'setTimeout'], now: Date.now()});
  return {
    async tickAsync(ms) {
      mock.timers.tick(ms);
      await new Promise(resolve => setImmediate(resolve));
    },
    restore() { mock.timers.reset(); },
  };
}

export default async function register({pinned, invoke, invokeFor, packages}) {
  const driver = await pinned('fake-driver/test/unit/driver.spec.ts',
    'a4e70b0b76c09dc12221dbb565d79de739427f20cd6f02dc1c92bf4fd776aaa5');
  const timeout = await pinned('fake-driver/test/unit/command-timeout.spec.ts',
    '269bf03f8396a24e6be430ea2f2cb63b09273f6494e3ae0327facdb3765eb460');
  const helpers = await pinned('fake-driver/test/helpers.ts',
    '33fc41100ce8061767e3d7408f1899f6c14db59315ea3dc01eb207f031bf5954');
  const constants = await pinned('base-driver/lib/constants.ts',
    'af441b9fe4afaa7aeba14c904c6b98ce9af91aafb2ebc99e64c129729ab768ec');

  const BaseDriver = eventDriver(invokeFor.bind(null, 'events'), timeoutDriver(invokeFor.bind(null, 'timeouts')));
  class FakeDriver extends BaseDriver {
    static baseVersion = invoke('baseVersion');
    get protocol() { return this.state.protocol; }
    async createSession(caps) {
      const created = invoke('createSession', this.state, caps, this.shouldValidateCaps);
      this.state = created.state;
      return created.result;
    }
    driverForSession(id) {
      const selected = invoke('driverForSession', this.state, id);
      if (!selected) return null;
      this.state = selected;
      return this;
    }
    async getAppiumSessionCapabilities() { return invoke('getAppiumSessionCapabilities', this.state); }
    async getStatus() { return invoke('getStatus', this.state); }
    async getWindowHandle() { return invoke('getWindowHandle', this.state); }
    proxyActive(id) { return invoke('proxyActive', this.state, id); }
    canProxy(id) { return invoke('canProxy', this.state, id); }
    getProxyAvoidList(id) { return invoke('getProxyAvoidList', this.state, id); }
    proxyRouteIsAvoided(id, method, url) {
      // Preserve RegExp identity on a JSON-only transport. Non-regex objects
      // must not acquire the type by containing a property named "source".
      const rules = JSON.stringify(this.getProxyAvoidList(id), (key, value) => {
        if (value instanceof RegExp) return {source: value.source, flags: value.flags};
        return value && typeof value === 'object' && !Array.isArray(value) ? null : value;
      });
      return invoke('proxyRouteIsAvoided', JSON.parse(rules), {method, url, basePath: this.basePath});
    }
    isFeatureEnabled(name) {
      const {allowInsecure, denyInsecure, relaxedSecurityEnabled} = this;
      return invoke('isFeatureEnabled', {
        automationName: this.opts.automationName, allowInsecure, denyInsecure, relaxedSecurityEnabled,
      }, name);
    }

    // Only register the host wakeup here. The native timer and queue decide
    // whether the deadline is active, expired or superseded by another call.
    #wake;
    #listen() {
      clearTimeout(this.#wake);
      const deadline = this.state.commandDeadline;
      if (deadline == null) return;
      this.#wake = setTimeout(() => {
        if (this.commandTimeoutExpired()) void this.startUnexpectedShutdown();
      }, deadline - Date.now());
      this.#wake.unref?.();
    }
    async startNewCommandTimeout() {
      await super.startNewCommandTimeout();
      this.#listen();
    }
    async clearNewCommandTimeout() {
      clearTimeout(this.#wake);
      await super.clearNewCommandTimeout();
    }
    async deleteSession() {
      clearTimeout(this.#wake);
      await super.deleteSession();
    }
    executeCommand(...args) {
      const command = super.executeCommand(...args);
      this.#listen();
      return command.finally(() => this.#listen());
    }
    async getWindowHandleWithPostProcessing(postProcess) {
      const pending = invoke('beginWindowPostProcessing', this.state);
      this.state = pending.state;
      this.#listen();
      try {
        const handle = await this.executeCommand(pending.command);
        await postProcess(handle);
        return handle;
      } finally {
        this.state = invoke('finishWindowPostProcessing', this.state, Date.now());
        this.#listen();
      }
    }
  }

  const run = await loadSuite('hemium:unit-fake', `
${driver(1, 2)}
${constants(27, 36)}
export default function register({FakeDriver, createSandbox, TEST_APP, sinon}) {
  ${helpers(15, 30)}
  ${driver(11, 580)}
  ${timeout(8, 57)}
}
`);
  run({FakeDriver, createSandbox, TEST_APP: resolve(packages, 'fake-driver/test/fixtures/app.xml'),
    sinon: {useFakeTimers}});
}
