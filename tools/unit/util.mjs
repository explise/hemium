import {types} from 'node:util';
import {loadSuite} from '../suites.mjs';
import {bindings} from './fs.mjs';

// Preserve values that JSON.stringify would conflate or discard. Functions
// cross the wire as their enumerable data, never as executable source.
function fragment(value) {
  if (Object.is(value, -0)) return '-0';
  if (Number.isNaN(value)) return 'NaN';
  if (typeof value === 'function') return JSON.stringify({...value});
  if (value instanceof Map || value instanceof Set) return JSON.stringify([...value]);
  return JSON.stringify(value) ?? '';
}

// Preserve reference handles across calls, without reading functions or
// assimilating thenables. Numeric and string keys occupy separate domains.
function handles() {
  const objects = new WeakMap();
  const symbols = new Map();
  let sequence = 0;
  return value => {
    if (value === undefined) return 'undefined';
    if (value === null) return 'null';
    const type = typeof value;
    if (type !== 'object' && type !== 'function' && type !== 'symbol') return type + ':' + String(value);
    const ids = type === 'symbol' ? symbols : objects;
    if (!ids.has(value)) ids.set(value, type + ':' + ++sequence);
    return ids.get(value);
  };
}

function memoize(invoke, fn, resolver) {
  const token = handles();
  const references = new Map();
  let last = invoke('memo.new');
  let sequence = 0;
  function call(action, request) {
    last = invoke('memo.' + action, last.state, request);
    if (last.prior !== null && last.prior !== last.value) references.delete(last.prior);
    return last;
  }
  function remember(key, value) {
    const handle = ++sequence;
    references.set(handle, value);
    const {observe} = call('store', {key, handle, promise: types.isPromise(value)});
    if (observe) value.catch(() => { call('reject', {key, handle}); });
    return value;
  }
  function wrapped(...args) {
    const request = resolver ? {key: token(resolver.apply(this, args))} : {args: args.map(token)};
    const {key, value} = call('lookup', request);
    if (value !== null) return references.get(value);
    return remember(key, fn.apply(this, args));
  }
  wrapped.cache = {
    get size() { return last.size; },
    has(key) { return call('lookup', {key: token(key)}).value !== null; },
    get(key) { return references.get(call('lookup', {key: token(key)}).value); },
    set(key, value) { remember(token(key), value); return this; },
    delete(key) { return call('delete', {key: token(key)}).prior !== null; },
    clear() { call('clear'); references.clear(); },
  };
  return wrapped;
}

// A graph carries typed data, own properties and prototype identity. Blood
// compares the nodes, including unordered Map and Set contents.
export function valueGraph(left, right) {
  const token = handles();
  const seen = new Map();
  const nodes = [];
  function visit(value) {
    const type = typeof value;
    const identity = value !== null && ['function', 'symbol', 'object'].includes(type);
    if (identity && seen.has(value)) return seen.get(value);
    const node = {tag: type, value: '', prototype: '', fields: Object.create(null), items: []};
    const id = nodes.push(node) - 1;
    if (identity) seen.set(value, id);
    if (value === null) node.tag = 'null';
    else if (type === 'function' || type === 'symbol') return id;
    else if (type !== 'object') node.value = Object.is(value, -0) ? '-0' : String(value);
    else {
      node.prototype = token(Object.getPrototypeOf(value));
      if (Array.isArray(value)) {
        node.tag = 'array';
        node.value = String(value.length);
      } else if (types.isMap(value)) {
        node.tag = 'map';
        node.items = [...value].map(pair => visit(pair));
      } else if (types.isSet(value)) {
        node.tag = 'set';
        node.items = [...value].map(visit);
      } else if (types.isDate(value)) {
        node.tag = 'date';
        node.value = String(value.getTime());
      } else if (types.isRegExp(value)) {
        node.tag = 'regexp';
        node.value = JSON.stringify([value.source, value.flags, value.lastIndex]);
      } else if (types.isNativeError(value)) {
        node.tag = 'error';
        node.value = JSON.stringify([value.name, value.message]);
        if ('cause' in value) node.items.push(visit(value.cause));
      } else if (types.isBoxedPrimitive(value)) {
        node.tag = 'boxed';
        node.items.push(visit(value.valueOf()));
      } else if (types.isPromise(value)) {
        node.tag = 'promise';
      } else if (ArrayBuffer.isView(value)) {
        node.tag = 'view';
        node.value = Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('base64');
      } else if (types.isAnyArrayBuffer(value)) {
        node.tag = 'bytes';
        node.value = Buffer.from(value).toString('base64');
      }
      for (const key of Reflect.ownKeys(value)) {
        if (!Object.prototype.propertyIsEnumerable.call(value, key)) continue;
        if (node.tag === 'view' && typeof key === 'string' && /^\d+$/.test(key)) continue;
        node.fields[token(key)] = visit(value[key]);
      }
    }
    return id;
  }
  return [nodes, visit(left), visit(right)];
}

export default async function register({pinned, invoke, invokeFor}) {
  const mount = bindings(invokeFor.bind(null, 'fs'), [{path: '/tmp', kind: 'dir', data: ''}]);
  const {fs} = mount;
  const spec = await pinned('support/test/unit/util.spec.ts',
    '3ed992c994525af4ccc46fb8949f3b10643de6d026b179f8f5bae583b52748eb');

  // Preserve object identity when Blood reports that no replacement was made.
  function replacement(name, input) {
    const result = invoke(name, input);
    return result.length ? result[0] : input;
  }

  // Blood controls traversal. Only the actual callback supplied by the
  // pinned test runs here, once per requested call.
  function relay(name, input, callback) {
    const answers = [];
    for (;;) {
      const {call, result} = invoke(name, input, answers);
      if (!call) return result;
      answers.push(fragment(callback(...call)));
    }
  }

  const util = {
    W3C_WEB_ELEMENT_IDENTIFIER: invoke('W3C_WEB_ELEMENT_IDENTIFIER'),
    hasValue: value => invoke('hasValue', fragment(value)),
    hasContent: value => invoke('hasContent', fragment(value)),
    safeJsonParse: value => replacement('safeJsonParse', value),
    unwrapElement: value => replacement('unwrapElement', value),
    jsonStringify: (value, replace) => replace
      ? relay('jsonStringify', value, replace) : invoke('jsonStringify', value),
    filterObject(value, predicate) {
      const fields = Object.fromEntries(Object.entries(value).map(([key, v]) => [key, fragment(v)]));
      if (typeof predicate === 'function') return relay('filterObject', fields, v => predicate(v, value));
      if (predicate === undefined) return invoke('filterObject', fields);
      return invoke('filterObject', fields, fragment(predicate));
    },
    quote: args => invoke('quote', (Array.isArray(args) ? args : [args]).map(fragment)),
    memoize: (fn, resolver) => memoize(invoke, fn, resolver),
    isEqual: (left, right) => invoke('isEqual', ...valueGraph(left, right)),
    isPlainObject(value) {
      const proto = value == null ? null : Object.getPrototypeOf(value);
      return invoke('isPlainObject', value === null ? 'null' : typeof value,
        proto === null ? 'null' : proto === Object.prototype ? 'Object' : 'other');
    },
    async isSameDestination(...paths) {
      const records = Object.create(null);
      for (const file of paths) {
        if (!(await fs.exists(file))) continue;
        const {kind, ino, inoHi, dev} = await fs.stat(file, {bigint: true});
        records[file] = {kind, ino: String(ino), dev: String(dev), inoHi};
      }
      return invoke('isSameDestination', paths, records);
    },
    isEmpty: value => invoke('isEmpty', fragment(value)),
    truncateString: (value, options) => invoke('truncateString', fragment(value), options),
  };
  for (const name of ['escapeSpace', 'wrapElement', 'toReadableSizeString', 'isSubPath',
                      'compareVersions', 'pluralize', 'escapeRegExp', 'uniq']) {
    util[name] = (...args) => invoke(name, ...args);
  }

  const run = await loadSuite('hemium:unit-util', `
    ${spec(1, 2)}
    ${spec(4, 6)}
    export default function register({util, fs, tempDir, createSandbox, link}) {
      ${spec(12, 840)}
    }
  `);
  run({...mount, util, link: fs.link});
}
