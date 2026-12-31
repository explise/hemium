import {loadSuite} from '../suites.mjs';

export default async function register({pinned, invoke}) {
  const spec = await pinned('appium/test/unit/utils/object.spec.ts',
    '07286c14d84749a889aa143f3936a17ddc50985eab1756ae78bff901453dc273');
  const run = await loadSuite('hemium:unit-objects', `
    ${spec(1, 2)}
    export default function register({${spec(5, 19)}}) {
      ${spec(22, 298)}
    }
  `);

  // The native iterator supplies each callback's arguments. Only the original
  // JavaScript function runs here, then Blood consumes its return values.
  const callbacks = name => (source, fn) => {
    const calls = invoke(name, source);
    return invoke(name, source, calls.map(args => fn(...args)));
  };
  const methods = source => Object.entries(source ?? {}).filter(([, value]) => typeof value === 'function');

  run({
    kebabCase: invoke.bind(null, 'kebabCase'),
    camelCase: invoke.bind(null, 'camelCase'),
    capitalize: invoke.bind(null, 'capitalize'),
    compact: invoke.bind(null, 'compact'),
    difference: invoke.bind(null, 'difference'),
    pickBy: callbacks('pickBy'),
    mapKeys: callbacks('mapKeys'),
    mapValues: callbacks('mapValues'),
    omitKeys(target, keys) {
      const copy = invoke('omitKeys', target, keys);
      return copy.length ? copy[0] : target;
    },
    getPath(...args) {
      return invoke('getPath', ...args)[0];
    },
    setPath(target, path, value) {
      const result = invoke('setPath', target, path, value);
      Object.defineProperties(target, Object.getOwnPropertyDescriptors(result));
    },
    bindAll(target, names) {
      const receivers = invoke('bindAll', target, names, methods(target).map(([name]) => name));
      for (const [key, receiver] of Object.entries(receivers)) target[key] = target[key].bind(receiver);
      return target;
    },
    pull(target, ...values) {
      target.splice(0, target.length, ...invoke('pull', target, values));
      return target;
    },
    zip(left, right) {
      // A missing second element crosses JSON as a one-element tuple.
      return invoke('zip', left, right).map(([a, b]) => [a, b]);
    },
    defaultsDeep(...sources) {
      // Functions cannot cross JSON. Pass opaque references alongside each
      // source and restore the handles selected by the native dictionary.
      const functions = [];
      const ids = sources.map(source => Object.fromEntries(
        methods(source).map(([name, fn]) => [name, functions.push(fn) - 1]),
      ));
      const [result, retained] = invoke('defaultsDeep', sources, ids);
      for (const [key, id] of Object.entries(retained)) result[key] = functions[id];
      return result;
    },
  });
}
