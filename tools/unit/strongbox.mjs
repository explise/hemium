import {loadSuite} from '../suites.mjs';
import {createSandbox} from './timeouts.mjs';

// Supply the upstream test's own async fs stubs to the Blood Fs layer. Each
// native step either completes or asks for the next filesystem result. Replay
// uses the same handle snapshot and never repeats the observed mock calls.
async function withFs(step, fs) {
  const replies = Object.create(null);
  for (;;) {
    const result = step(replies);
    if (!result?.call) return result;
    const {call, key, args} = result;
    if (Object.hasOwn(replies, key) || typeof fs[call] !== 'function') {
      throw new Error('Invalid Strongbox filesystem request ' + key);
    }
    if (call === 'writeFile') {
      const data = Buffer.from(args[1], 'hex');
      args[1] = args[2] ? data.toString(args[2]) : data;
    }
    try {
      let value = await fs[call](...args);
      if (call === 'readFile' && value !== undefined) {
        value = Buffer.from(value, args[1].encoding).toString('hex');
      }
      if (call === 'opendir') {
        const entries = [];
        for await (const entry of value) entries.push({name: entry.name, file: entry.isFile()});
        value = entries;
      }
      replies[key] = {value};
    } catch (error) {
      replies[key] = {error: error.message ?? '', code: error.code};
    }
  }
}

function adapters(invoke, fs, envPaths, windows = false) {
  function native(...args) {
    try { return invoke(...args); }
    catch (error) {
      if (error.error === 'invalid argument') throw new TypeError(error.message);
      throw error;
    }
  }

  class BaseItem {
    #owner;
    constructor(name, owner, encoding) {
      if (typeof name === 'string') {
        owner = new Strongbox('', {container: owner.container});
        this.#load(owner.request('new', {name, encoding}));
        owner.attach(this);
      } else {
        this.#load(name);
      }
      this.#owner = owner;
    }
    #load({bytes, ...record}) {
      Object.assign(this, record);
      this.value = bytes === undefined ? record.value : Buffer.from(bytes, 'hex');
    }
    async #update(method, value) {
      this.#load(await this.#owner.perform(method, {id: this.id, encoding: this.encoding, value}));
    }
    async read() { await this.#update('read'); return this.value; }
    async write(value) { await this.#update('write', value); }
    async clear() { await this.#update('clear'); }
  }

  class Strongbox {
    #config;
    #handles = new Map();
    constructor(name, {container, suffix} = {}) {
      const data = container ? undefined : envPaths(native('slug', name)).data;
      this.#config = {name, container, suffix, data, windows};
      Object.assign(this, this.request('box'));
    }
    request(method, args) {
      return native(method, this.#config, {...args, items: [...this.#handles.values()]});
    }
    perform(method, args, callbacks = fs) {
      const snapshot = {...args, items: [...this.#handles.values()].map(item => ({...item}))};
      return withFs(replies => native(method, this.#config, snapshot, replies), callbacks);
    }
    attach(item) { this.#handles.set(item.id, item); return item; }
    #handle(record) {
      return this.#handles.get(record.id) ?? this.attach(new BaseItem(record, this));
    }
    async createItem(name, encoding) {
      return this.#handle(await this.perform('create', {name, encoding}));
    }
    async createItemWithValue(name, value, encoding) {
      return this.#handle(await this.perform('createWithValue', {name, value, encoding}));
    }
    getItem(id) { return this.#handles.get(this.request('get', {id})); }
    async clearAll(force = false) {
      // The spec replaces individual clear methods. Route the files selected
      // by native clear_all back through those JS handles for this callback.
      await this.perform('clearAll', {force}, {...fs, unlink: id => this.#handles.get(id).clear()});
    }
    async listItems() {
      return (await this.perform('list')).map(record => this.#handle(record));
    }
    async *[Symbol.asyncIterator]() {
      for (const record of await this.perform('iterate')) yield this.#handle(record);
    }
  }
  return {BaseItem, Strongbox, strongbox: (...args) => new Strongbox(...args)};
}

export default async function register({pinned, invoke}) {
  const base = await pinned('strongbox/test/unit/base-item.spec.ts',
    '8638fb4994015bd91190474319eca1b1a1c38b63be4d73cc4b7fd673711692a0');
  const win = await pinned('strongbox/test/unit/strongbox-windows.spec.ts',
    '983895e7ce0912ffd122d2855b75111d95ccf260db8738c84b55b50b26607ffd');
  const box = await pinned('strongbox/test/unit/strongbox.spec.ts',
    '2438345019b07ba3357f2bc1d5e687ad941efe4dd34f14e421007caf83478b03');

  // Recreate the stubs before each test instead of replacing Node modules.
  // The original declarations, setup for each behavior, and assertions run intact.
  const run = await loadSuite('hemium:unit-strongbox', `
${base(1, 1)}
${base(3, 4)}
import {afterEach} from 'node:test';
export default function register({adapters, createSandbox, invoke}) {
  ${base(17, 21)}
    beforeEach(function () {
      ${base(24, 30)}
      ${base(39, 41)}
      ({BaseItem} = adapters(invoke, MockFs));
    });
    afterEach(() => sandbox.restore());
  ${base(44, 112)}

  ${win(7, 8)}
    before(() => { ({strongbox} = adapters(invoke, undefined, undefined, true)); });
  ${win(16, 33)}

  ${box(17, 25)}
    beforeEach(function () {
      ${box(28, 37)}
      ${box(48, 51)}
      ({strongbox, Strongbox} = adapters(invoke, MockFs, envPathsStub));
      DEFAULT_SUFFIX = invoke('suffix');
    });
    afterEach(() => sandbox.restore());
  ${box(54, 376)}
}
`);
  run({adapters, createSandbox, invoke});
}
