import {AsyncLocalStorage} from 'node:async_hooks';
import {EventEmitter} from 'node:events';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {loadSuite} from '../suites.mjs';
import {createSandbox, timeoutDriver} from './timeouts.mjs';

// Callback and Promise identities stay with the JS driver. The portable
// command tickets, queue, activity counts and history belong to Blood.
export function eventDriver(invoke, Parent) {
  return class BaseDriver extends Parent {
    #pending = new Map();
    eventEmitter = new EventEmitter();

    get sessionId() { return this.state.sessionId ?? null; }
    set sessionId(id) { this.state.sessionId = id; }
    get opts() { return this.state.opts ??= {}; }
    get shutdownUnexpectedly() { return this.state.shutdownUnexpectedly; }
    get _eventHistory() { return this.state.events ??= invoke('getLogEvents', this.state, {}); }
    get eventHistory() { return invoke('getLogEvents', this.state, {}); }
    logEvent(name) { this.state = invoke('logEvent', this.state, name, Date.now()); }
    async logCustomEvent(vendor, event) {
      this.state = invoke('logCustomEvent', this.state, {vendor, event}, Date.now());
    }
    async getLogEvents(type) { return invoke('getLogEvents', this.state, {type}); }
    async getLogTypes() { return invoke('getLogTypes', this.supportedLogTypes ?? {}); }
    async getLog(type) {
      const key = invoke('getLog', this.supportedLogTypes ?? {}, type);
      return this.supportedLogTypes[key].getter(this);
    }

    validateLocatorStrategy(strategy, web = false) {
      const supported = web ? this.locatorStrategies.concat(this.webLocatorStrategies ?? []) : this.locatorStrategies;
      return invoke('validateLocatorStrategy', strategy, supported);
    }
    findElement(strategy, selector) { return this.#find(strategy, selector, false); }
    findElements(strategy, selector) { return this.#find(strategy, selector, true); }
    async #find(strategy, selector, multiple) {
      this.validateLocatorStrategy(strategy);
      const errors = [];
      const call = async callback => {
        try { return {status: 200, value: await callback() ?? null}; }
        catch (error) {
          const index = errors.push(error) - 1;
          return {status: error.w3cStatus ?? 500, value: {index, message: error.message}};
        }
      };
      const lookup = await call(() => this.findElOrEls(strategy, selector, multiple));
      const flags = {multiple, printSource: this.opts.printPageSourceOnFindFailure};
      let step = invoke('findResult', lookup, flags);
      if (step.requestSource) step = invoke('findResult', lookup, flags, await call(() => this.getPageSource()));
      for (const line of step.debug) this._log?.debug(line);
      if (step.warning) this._log?.warn(step.warning);
      if (step.status !== 200) throw errors[step.value.index];
      return step.value;
    }

    async clearNewCommandTimeout() { this.state = invoke('clearNewCommandTimeout', this.state); }
    async startNewCommandTimeout() { this.state = invoke('startNewCommandTimeout', this.state, Date.now()); }
    commandTimeoutExpired() { return invoke('commandTimeoutExpired', this.state, Date.now()); }
    onUnexpectedShutdown(callback) { this.eventEmitter.on('onUnexpectedShutdown', callback); }
    async startUnexpectedShutdown(error) {
      const deleting = this.#advance({action: 'shutdown', reason: error?.message});
      try {
        this.eventEmitter.emit('onUnexpectedShutdown', error);
        if (deleting) await this.deleteSession();
      } finally { this.#advance({action: 'resume'}); }
    }
    async deleteSession() { this.#advance({action: 'delete'}); }
    executeCommand(cmd, ...args) {
      return new Promise((resolve, reject) => {
        // A suspended callback belongs to its originating request, even if
        // another request's completion is what allows Blood to schedule it.
        const context = AsyncLocalStorage.snapshot();
        this.#advance({action: 'schedule', cmd}, {cmd, args, resolve, reject, context});
      });
    }
    #advance(step, scheduled) {
      const tickets = Array.from(this.#pending.values(), task => task.ticket);
      const result = invoke('queue', this.state, {...step, now: Date.now()}, tickets);
      this.state = result.state;
      if (scheduled) this.#pending.set(result.ticket.id, {...scheduled, ticket: result.ticket});
      for (const outcome of result.actions) {
        const task = this.#pending.get(outcome.id);
        if (outcome.run) {
          task.context(() => this.#invoke(outcome.id, task)).catch(task.reject);
          continue;
        }
        this.#pending.delete(outcome.id);
        if (task.interrupt) this.eventEmitter.off('onUnexpectedShutdown', task.interrupt);
        if (outcome.status === 200) {
          task.resolve(task.value);
        } else {
          const error = outcome.value;
          task.reject(task.error ?? Object.assign(new Error(error.message), error, {w3cStatus: outcome.status}));
        }
      }
      return result.deleting;
    }
    async #invoke(id, task) {
      // Only active callbacks observe an in-command shutdown event. Each
      // completion is reported to the native scheduler with its original ID.
      task.interrupt = error => {
        task.error = error;
        this.#complete(id, task, true);
      };
      this.eventEmitter.once('onUnexpectedShutdown', task.interrupt);
      try { task.value = await this[task.cmd](...task.args); }
      catch (error) { task.error = error; }
      this.#complete(id, task, false);
    }
    #complete(id, task, interrupted) {
      if (!this.#pending.has(id)) return;
      const error = task.error && {error: task.error.error ?? 'unknown error', message: task.error.message};
      this.#advance({action: 'settle', id, value: task.value ?? null, error, interrupted});
    }
  };
}

// Array references need explicit IDs because JSON alone cannot represent a cycle.
function ipcPayload(data) {
  if (!Array.isArray(data)) return {data};
  const indices = new Map();
  const arrays = [];
  function encode(input) {
    if (indices.has(input)) return indices.get(input);
    const index = arrays.length;
    indices.set(input, index);
    arrays.push([]);
    for (const item of input) arrays[index].push(Array.isArray(item)
      ? {array_ref: encode(item), value: ''}
      : {array_ref: null, value: JSON.stringify(item)});
    return index;
  }
  return {graph: {root: encode(data), arrays}};
}

function ipcMessage(message) {
  if (!message?.graph) return message ?? undefined;
  const {graph, ...fields} = message;
  const arrays = graph.arrays.map(() => []);
  graph.arrays.forEach((items, index) => {
    for (const item of items) {
      arrays[index].push(item.array_ref == null ? JSON.parse(item.value) : arrays[item.array_ref]);
    }
  });
  return {...fields, data: arrays[graph.root]};
}

export function appiumIpc(invoke) {
  class Subscription extends EventEmitter {
    constructor(bus, id) { super(); this.bus = bus; this.id = id; }
    get isActive() { return this.bus.request({action: 'active', id: this.id}); }
    getMessage() { return ipcMessage(this.bus.request({action: 'get', id: this.id})); }
    unsubscribe() { return this.bus.request({action: 'unsubscribe', id: this.id}); }
    async publish(data) {
      this.bus.request({action: 'publish', id: this.id, ...ipcPayload(data)});
      await nextTurn();
    }
    async *[Symbol.asyncIterator]() {
      for (;;) {
        const message = await this.bus.wait(this.id);
        if (!message) return;
        yield message;
      }
    }
  }
  return class AppiumIpc {
    #snapshot = null;
    #subscriptions = new Map();
    #waits = new Map();
    #token = 0;
    constructor(options) { this.request({...options, action: 'new'}); }
    request(step) {
      const waits = Array.from(this.#waits, ([token, {id}]) => ({token, id}));
      const result = invoke('ipc', this.#snapshot, {...step, now: Date.now()}, waits);
      this.#snapshot = result.snapshot;
      for (const {token, id, message} of result.deliveries) {
        if (token) {
          this.#waits.get(token).resolve(ipcMessage(message));
          this.#waits.delete(token);
          continue;
        }
        const sub = this.#subscriptions.get(id);
        if (message) sub.emit('message', ipcMessage(message));
        else {
          this.#subscriptions.delete(id);
          try { sub.emit('unsubscribed'); }
          finally { sub.removeAllListeners('message'); }
        }
      }
      return result.value;
    }
    wait(id) {
      return new Promise(resolve => {
        this.#waits.set(++this.#token, {id, resolve});
        this.request({action: 'wait'});
      });
    }
    subscribe(topic, subscriber) {
      const id = this.request({action: 'subscribe', topic, subscriber});
      const subscription = new Subscription(this, id);
      this.#subscriptions.set(id, subscription);
      return subscription;
    }
    subscriptionExists(topic, subscriber) { return this.request({action: 'exists', topic, subscriber}); }
    unsubscribe(topic, subscriber) { return this.request({action: 'unsubscribe', topic, subscriber}); }
    getMessage(topic) { return ipcMessage(this.request({action: 'get', topic})); }
    async publish(topic, publisher, data) {
      this.request({action: 'publish', topic, publisher, ...ipcPayload(data)});
      await nextTurn();
    }
  };
}

export default async function register({pinned, invoke, invokeFor, errors}) {
  const event = await pinned('base-driver/test/unit/basedriver/commands/event.spec.ts',
    '37a00a73b77579e74cc46678b917259aac9724351f85c811d0297a8d81b7eb15');
  const log = await pinned('base-driver/test/unit/basedriver/commands/log.spec.ts',
    'eac13e75a49464535f3c78e1d260f60c4da5471dc0dca7ed38f2ee9202188094');
  const find = await pinned('base-driver/test/unit/basedriver/commands/find.spec.ts',
    'e3be668803ae694f3d51b4efe9b93cea18fa6108e4af53d7bd7cce4430913863');
  const queue = await pinned('base-driver/test/unit/basedriver/queue-cancellation.spec.ts',
    '2d9b073deb3910d6188e790102e6530f3e0a5df91cbff282592bdb386d1768d4');
  const ipc = await pinned('base-driver/test/unit/basedriver/ipc.spec.ts',
    'bb8479c76e6a1e04e06e3b3affbaa1222049aac68f30289e6b0ab83350644213');
  const timer = await pinned('base-driver/test/unit/basedriver/command-timeout.spec.ts',
    '0307f96bd70d06221316e6f66dc3d502e3bb3fa0530c843343f1acc66f82443c');

  // The test driver may be a plain object. Keep native activity snapshots
  // separate from its JS methods, including read-only properties.
  const active = new WeakMap();
  const stateOf = driver => active.get(driver) ?? driver.state ?? invokeFor('timeouts', 'newDriver');
  const hasRunningCommands = driver => invoke('hasRunningCommands', stateOf(driver));
  async function runWithCommandTimeout(driver, command) {
    const initial = {...stateOf(driver), sessionId: driver.sessionId,
      commandsQueueEnabled: driver.isCommandsQueueEnabled, shutdownUnexpectedly: driver.shutdownUnexpectedly};
    const hooks = {clear: () => driver.clearNewCommandTimeout(), command};
    const answers = {};
    let value, failure;
    for (;;) {
      const {state, next, restart, failed} = invoke('commandHooks', initial, answers);
      active.set(driver, state);
      if (!next) {
        if (restart) await driver.startNewCommandTimeout();
        if (failed) throw failure;
        return value;
      }
      if (Object.hasOwn(answers, next)) throw new Error('Repeated timeout hook ' + next);
      try { value = await hooks[next](); answers[next] = true; }
      catch (error) { failure = error; answers[next] = false; }
    }
  }
  const sinon = {
    stub: () => createSandbox().stub(),
    spy(object, key) {
      const sandbox = createSandbox();
      return Object.assign(sandbox.spy(object, key), {restore: sandbox.restore});
    },
  };
  const run = await loadSuite('hemium:unit-events', `
${log(1, 2)}
export default function register({BaseDriver, createSandbox, errors, AppiumIpc, hasRunningCommands, runWithCommandTimeout, sinon}) {
  ${event(8, 78)}
  ${log(9, 89)}
  ${find(8, 39)}
  ${queue(8, 64)}
  const EVT_MESSAGE = 'message', EVT_UNSUBSCRIBED = 'unsubscribed';
  ${ipc(8, 442)}
  ${timer(9, 53)}
}
`);
  const BaseDriver = eventDriver(invoke, timeoutDriver(invokeFor.bind(null, 'timeouts')));
  run({BaseDriver, createSandbox, errors, AppiumIpc: appiumIpc(invoke), hasRunningCommands, runWithCommandTimeout, sinon});
}
