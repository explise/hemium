import {EventEmitter} from 'node:events';
import {loadSuite} from '../suites.mjs';
import {createSandbox, timeoutDriver} from './timeouts.mjs';

export default async function register({pinned, invoke, invokeFor, errors}) {
  const spec = await pinned('base-driver/test/unit/basedriver/capabilities.spec.ts',
    '81d1057bf72110210a2de09fb85a44fc647bcf963178a7a65194386ab217408d');
  const driver = await pinned('base-driver/test/unit/basedriver/capability.spec.ts',
    'f50c10e15abbf79039dc4fd918b5ade93abb04a05ba7ed12a5ad2ca60b44bc69');
  const timeouts = await pinned('base-driver/test/unit/basedriver/capability-timeouts.spec.ts',
    'c83ca2703a902bcb9f35864eefcc239ca231a91027c2a917482a5746a0b1ff64');
  const relaxed = await pinned('relaxed-caps-plugin/test/unit/plugin.spec.ts',
    '744db28e3af12b931b18629d06cff6ddf48c0a0daa9bf223a7c25b5cad4d200e');
  // Use only constant declarations from the upstream library as inputs.
  const definitions = await pinned('base-driver/lib/basedriver/capabilities.ts',
    'e8a37957e4d45684c9b7e44f81e707d6f700def82f2a8350a05463459a682c55');
  const constraints = await pinned('types/lib/constraints.ts',
    '174363638f50e2fc56e7b8041175cf966688d492999f62a891feaa7f7b7d1b4d');

  // Publish native diagnostics through the logger and validator hooks that
  // the original test sandbox observes. All session data comes from Blood.
  const events = new EventEmitter();
  const validator = {_validators: {deprecated: events.emit.bind(events, 'deprecated')}};
  class BaseDriver extends timeoutDriver(invokeFor.bind(null, 'timeouts')) {
    log = {warn: events.emit.bind(events, 'warning')};
    desiredCapConstraints = {};
    constructor(initial = {}) {
      super();
      this.initialOpts = initial;
    }
    get sessionId() { return this.state.sessionId ?? null; }
    set sessionId(id) { this.state.sessionId = id; }
    get opts() { return this.state.opts ?? this.initialOpts; }
    get caps() { return this.state.caps; }
    async getAppiumSessionCapabilities() { return {capabilities: this.caps}; }
    async createSession(request) {
      const {state, result} = invoke('createSession', this.state, request, this.desiredCapConstraints, this.initialOpts);
      this.state = state;
      for (const line of state.capabilityWarnings) this.log.warn(line);
      for (const name of state.deprecatedCapabilities) {
        validator._validators.deprecated(this.caps[name], this.desiredCapConstraints[name]?.deprecated, name);
      }
      return result;
    }
    deleteSession() { this.state = invoke('deleteSession', this.state); }
  }
  const run = await loadSuite('hemium:unit-caps', `
${driver(1, 3)}
${definitions(18, 19)}
${definitions(126, 141)}
${constraints(20, 49)}
export default function register({invoke, errors, BaseDriver, validator, createSandbox}) {
  const asyncmap = (values, fn) => Promise.all(values.map(fn));
  const getResponseForW3CError = error => [error.w3cStatus, {value: error}];
  const findNonPrefixedCaps = invoke.bind(null, 'findNonPrefixedCaps');
  const isStandardCap = invoke.bind(null, 'isStandardCap');
  const mergeCaps = invoke.bind(null, 'mergeCaps');
  const parseCaps = invoke.bind(null, 'parseCaps');
  const processCapabilities = invoke.bind(null, 'processCapabilities');
  const promoteAppiumOptions = invoke.bind(null, 'promoteAppiumOptions');
  const stripAppiumPrefixes = invoke.bind(null, 'stripAppiumPrefixes');
  const validateCaps = invoke.bind(null, 'validateCaps');
  const isW3cCaps = invoke.bind(null, 'isW3cCaps');
  ${spec(23, 962)}
  ${timeouts(9, 118)}
  ${driver(15, 538)}
  ${relaxed(8, 44)}
    const rcp = {fixCapsIfW3C: invoke.bind(null, 'fixCapsIfW3C')};
    ${relaxed(61, 82)}
  });
}
`);
  run({invoke, errors, BaseDriver, validator, createSandbox});
}
