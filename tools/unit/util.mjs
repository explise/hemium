import {loadSuite} from '../suites.mjs';

// Preserve values that JSON.stringify would conflate or discard. Functions
// cross the wire as their enumerable data, never as executable source.
function fragment(value) {
  if (Object.is(value, -0)) return '-0';
  if (Number.isNaN(value)) return 'NaN';
  if (typeof value === 'function') return JSON.stringify({...value});
  if (value instanceof Map || value instanceof Set) return JSON.stringify([...value]);
  return JSON.stringify(value) ?? '';
}

export default async function register({pinned, invoke, packages}) {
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
    isEmpty: value => invoke('isEmpty', fragment(value)),
    truncateString: (value, options) => invoke('truncateString', fragment(value), options),
  };
  for (const name of ['escapeSpace', 'wrapElement', 'toReadableSizeString', 'isSubPath',
                      'compareVersions', 'pluralize', 'isPlainObject', 'isEqual', 'escapeRegExp', 'uniq']) {
    util[name] = (...args) => invoke(name, ...args);
  }

  // Exclude Sinon, the real filesystem and shell, stateful promises and
  // JS-only prototype, identity and typed-object comparisons.
  const run = await loadSuite('hemium:unit-util', `
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
export default function run(util) {
  ${spec(12, 14)}
  ${spec(25, 146)}
  ${spec(152, 337)}
  ${spec(404, 445)}
  ${spec(455, 488)}
  ${spec(686, 697)}
  ${spec(708, 743)}
  ${spec(771, 778)}
  ${spec(785, 840)}
}
`);
  run(util);
}
