import {mock} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {isDeepStrictEqual} from 'node:util';
import {loadSuite} from '../suites.mjs';

// Translate Node's real call records to the spy accessors used in the specs.
function recorded(fn) {
  const calls = () => fn.mock.calls;
  const view = (...args) => fn(...args);
  const replace = implementation => {
    fn.mock.mockImplementation(implementation);
    return view;
  };
  return Object.defineProperties(view, {
    called: {get: () => calls().length > 0},
    calledOnce: {get: () => calls().length === 1},
    callCount: {get: () => calls().length},
    args: {get: () => calls().map(call => call.arguments)},
    firstCall: {get: () => ({args: calls()[0].arguments})},
    calledWith: {
      value: (...args) => calls().some(call => isDeepStrictEqual(call.arguments.slice(0, args.length), args)),
    },
    calledOnceWithExactly: {
      value: (...args) => calls().length === 1 && isDeepStrictEqual(calls()[0].arguments, args),
    },
    callsFake: {value: replace},
    returns: {value: value => replace(() => value)},
    resolves: {value: value => replace(async () => value)},
    rejects: {value: error => replace(async () => { throw error; })},
    throws: {value: error => replace(() => { throw error; })},
  });
}

// Blood records absolute deadlines. Advance the timestamp and Node's timer
// callbacks together, including the Promise jobs triggered by each callback.
export function useFakeTimers({toFake = ['setTimeout']} = {}) {
  const apis = [...new Set(['Date', ...toFake.filter(api => !api.startsWith('clear'))])];
  mock.timers.enable({apis, now: Date.now()});
  return {
    async tickAsync(ms) {
      mock.timers.tick(ms);
      await new Promise(resolve => setImmediate(resolve));
    },
    restore() { mock.timers.reset(); },
  };
}

export function createSandbox() {
  const methods = [];
  let clock;
  function track(wrapped) {
    methods.push(wrapped);
    return recorded(wrapped);
  }
  return {
    spy: (target, method) => track(mock.method(target, method)),
    stub: (target, method) => target ? track(mock.method(target, method, () => {})) : recorded(mock.fn()),
    useFakeTimers(options) { return clock = useFakeTimers(options); },
    restore() {
      clock?.restore();
      clock = undefined;
      for (const method of methods.splice(0)) method.mock.restore();
    },
  };
}

const fields = {
  implicit: ['implicitWaitMs', 'setImplicitWait'],
  script: ['scriptTimeoutMs', 'setScriptTimeout'],
  pageLoad: ['pageLoadTimeoutMs', 'setPageLoadTimeout'],
  command: ['newCommandTimeoutMs', 'setNewCommandTimeout'],
};

export function timeoutDriver(invoke) {
  class BaseDriver {
    state = invoke('newDriver');
    managedDrivers = [];
    addManagedDriver(child) { this.managedDrivers.push(child); }
    parseTimeoutArgument(value) { return invoke('parseTimeoutArgument', value); }
    async getTimeouts() { return invoke('getTimeouts', this.state); }
    async implicitWaitForCondition(condition) {
      const start = performance.now();
      for (;;) {
        const value = await condition();
        const elapsed = Math.floor(performance.now() - start);
        const result = invoke('pollImplicitWait', this.state, elapsed, Boolean(value));
        if (result === true) return value;
        await delay(result.retryInMs);
      }
    }
    async timeouts(type, ms, script, pageLoad, implicit, command) {
      // JSON normally collapses NaN and Infinity into null. Preserve the numeric
      // spelling and omit undefined arguments before invoking Blood validation.
      const raw = {};
      for (const [key, value] of Object.entries({type, ms, script, pageLoad, implicit, command})) {
        if (value !== undefined) raw[key] = typeof value === 'number' ? String(value) : JSON.stringify(value);
      }
      for (const [name, value] of invoke('timeoutSetters', raw)) this[fields[name][1]](value);
    }
  }

  for (const [name, [property, setter]] of Object.entries(fields)) {
    const key = name === 'command' ? property : name;
    Object.defineProperty(BaseDriver.prototype, property, {
      get() { return this.state[key]; },
      set(value) { this.state[key] = value; },
    });
    BaseDriver.prototype[setter] = function(value) {
      const children = this.managedDrivers.map(child => child.state);
      const [state, ...managed] = invoke('applyTimeout', this.state, children, {[name]: value});
      this.state = state;
      managed.forEach((snapshot, i) => { this.managedDrivers[i].state = snapshot; });
    };
  }
  return BaseDriver;
}

function deviceSettings(invoke) {
  return class DeviceSettings {
    constructor(defaults, listener) {
      this.values = invoke('newSettings', defaults);
      this.listener = listener;
    }
    getSettings() { return this.values; }
    async update(updates) {
      const result = invoke('updateSettings', this.values, updates);
      for (const [name, value, previous] of result.calls) await this.listener?.(name, value, previous);
      this.values = result.settings;
    }
  };
}

export default async function register({pinned, invoke, errors}) {
  const timeout = await pinned('base-driver/test/unit/basedriver/timeout.spec.ts',
    'cc674f870ec48419fa4d8a0694ef38a25adc9e2053464a45b40386f5a479081b');
  const settings = await pinned('base-driver/test/unit/basedriver/device-settings.spec.ts',
    '9c2715a875e56841123855741a015db4c038f2fc637188764432c886ff1ec3a4');

  // The two fake-clock polling cases use explicit time in native tests.
  // The settings size case requires replacing the @appium/support module.
  const run = await loadSuite('hemium:unit-timeouts', `
${timeout(1, 3)}
export default function register({BaseDriver, DeviceSettings, createSandbox, errors}) {
  const sinon = {createSandbox};
  ${timeout(10, 246)}
  ${timeout(259, 264)}
  ${timeout(276, 378)}
  ${settings(12, 71)}
  ${settings(102, 176)}
}
`);
  run({BaseDriver: timeoutDriver(invoke), DeviceSettings: deviceSettings(invoke), createSandbox, errors});
}
