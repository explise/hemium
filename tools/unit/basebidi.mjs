import {EventEmitter} from 'node:events';
import {loadSuite} from '../suites.mjs';

// The snapshot belongs to a single driver. JS only holds callback identities,
// including overrides of bidiSubscribe supplied by the upstream tests.
export function baseBidiDriver(invokeFor) {
  const invoke = invokeFor.bind(null, 'basebidi');
  return class BaseDriver extends EventEmitter {
    #state = {};
    eventEmitter = this;
    get bidiEventSubs() { return invoke('eventSubscriptions', this.#state); }
    async deleteSession() { this.#state = invoke('clearSubscriptions', this.#state); }
    async executeBidiCommand(method, params) {
      const call = invoke('subscriptionCall', method, params);
      return this[call.command](...call.keys.map(key => call.params[key]));
    }
    async bidiSubscribe(events, contexts, userContexts) {
      return this.#request('bidiSubscribe', {events, contexts, userContexts});
    }
    async bidiUnsubscribe(events, contexts, subscriptions) {
      return this.#request('bidiUnsubscribe', {events, contexts, subscriptions});
    }
    #request(name, params) {
      const {state, response} = invoke(name, this.#state, params);
      // Preserve the actual post-command snapshot even on a rejected request.
      this.#state = state;
      if (response.type === 'error') throw Object.assign(new Error(response.message), response);
      return response.result;
    }
  };
}

export default async function register({pinned, invoke, invokeFor}) {
  const directory = 'base-driver/test/unit/basedriver/commands/';
  const commands = await pinned(directory + 'bidi.spec.ts',
    '8edb9bbcb845612d4b0e9fc8ca1206e51d4622c430665734e430bceb16a33c26');
  const contexts = await pinned(directory + 'bidi-user-contexts.spec.ts',
    '12a3f5a3362ccb78f26ff687ec4af4796e1e5fe8872170a4059ecfc537747426');
  const run = await loadSuite('hemium:unit-basebidi', `
    import assert from 'node:assert/strict';
    import {beforeEach, describe, it} from 'node:test';
    export default function run(BaseDriver, {
      MAX_BIDI_NAME_LENGTH, MAX_BIDI_SUBSCRIPTION_ENTRIES, MAX_BIDI_SUBSCRIPTIONS,
    }) {
      ${commands(13, 300)}
      ${contexts(6, 59)}
    }
  `);
  run(baseBidiDriver(invokeFor), invoke('limits'));
}
