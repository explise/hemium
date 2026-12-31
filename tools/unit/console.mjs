import {mock} from 'node:test';
import {loadSuite} from '../suites.mjs';

// The original fixtures mutate process.env and install spies on both stream
// methods. Give each collection a private process object for those operations.
function fixtureProcess() {
  const stream = () => ({chunks: [], write(text) { this.chunks.push(text); return true; }});
  return {env: {}, stdout: stream(), stderr: stream()};
}

function createSandbox() {
  const methods = [];
  return {
    spy(stream, key) {
      const fn = mock.method(stream, key);
      methods.push(fn);
      return {
        get callCount() { return fn.mock.callCount(); },
        get args() { return fn.mock.calls.map(call => call.arguments); },
        calledWithMatch(match) { return fn.mock.calls.some(call => match(...call.arguments)); },
      };
    },
    restore() { for (const fn of methods) fn.mock.restore(); },
  };
}

function deliver(host, writes) {
  for (const {stream, text} of writes) host[stream].write(text);
}

function consoleFixture(invoke) {
  const host = fixtureProcess();
  class CliConsole {
    static symbolToColor = invoke('symbolToColor');
    constructor(opts = {}) { this.state = invoke('newConsole', opts, host.env); }
    decorate(value, symbol) { return invoke('decorate', this.state, value, symbol) ?? undefined; }
  }
  for (const method of ['log', 'ok', 'debug', 'info', 'warn', 'error', 'json']) {
    CliConsole.prototype[method] = function (value) { deliver(host, invoke(method, this.state, value)); };
  }
  const consoleModule = {
    CliConsole,
    stripColors: invoke.bind(null, 'stripColors'),
    styleText: invoke.bind(null, 'styleText'),
  };
  return {process: host, consoleModule};
}

function loggingFixture(invoke) {
  const host = fixtureProcess();
  let transport;
  function getLogger(prefix = null) {
    const env = {...host.env};
    const local = invoke('getLogger', env, null, {prefix});
    const sink = () => transport ?? local.sink;
    function call(method, input) {
      const result = invoke(method, env, sink(), input);
      if (transport) transport = result.sink;
      else local.sink = result.sink;
      deliver(host, result.writes);
      return result.exception;
    }
    function entry(value) {
      const label = typeof prefix === 'function' ? prefix() : prefix;
      if (value instanceof Error) return {prefix: label, message: value.message, stack: value.stack};
      return {prefix: label, message: value};
    }
    const log = {
      levels: local.levels,
      unwrap() { return invoke('unwrap', env, sink()); },
      get level() { return sink().level; },
      set level(level) { call('setLevel', {level}); },
      errorWithException(value) {
        const problem = call('errorWithException', entry(value));
        return value instanceof Error ? value : new Error(problem.message);
      },
    };
    for (const level of local.levels) log[level] = value => call('writeLog', {level, ...entry(value)});
    return log;
  }
  return {
    process: host,
    logger: {getLogger},
    logsinkInit(options) { transport = invoke('logsinkInit', options); },
    logsinkClear() { transport = invoke('logsinkClear'); },
  };
}

export default async function register({pinned, invoke}) {
  const cli = await pinned('support/test/unit/console.spec.ts',
    '6932d4ac7cb2e63d4aea702d167995526bc53158044eb9c2992184029e898929');
  const helpers = await pinned('support/test/unit/logger/helpers.ts',
    '5d795b72e126a67a3da21fcffb0cbc4cf9cc91edabddfa372006fa134806272e');
  const force = await pinned('support/test/unit/logger/logger-force.spec.ts',
    '196ec376b8e43631e71db719dac9213f29df5872662d93edec2c14bf04e4b4ce');
  const normal = await pinned('support/test/unit/logger/logger-normal.spec.ts',
    '87fe9c18ec6873f1c5e5bc3fcc4397f58baa5a5ad9eb9fad3c81bc2d0ad29529');
  const testing = await pinned('support/test/unit/logger/logger-test.spec.ts',
    '3e1a73e9b01fe5f76025fdbec9e2d4d315c58c186fd29b6fb4bd445228852d88');
  const appium = await pinned('appium/test/unit/logger.spec.ts',
    'e2dec0caa3722408d1ddf5175bc480ae70884fcf011285328ef3de20da11acfb');
  const sink = await pinned('appium/test/unit/logsink.spec.ts',
    '6714b1c84fd5d8be70f485a4319b937bdbbc18cbf1f933caecfd23872a95bb06');
  const hash = await pinned('appium/test/unit/utils/hash.spec.ts',
    '1c79e1d96957d6c3e132dc7b7c9cf1f7fe7c87c522816e4dd72bffb9f7f3a89c');

  const run = await loadSuite('hemium:unit-console', `
import assert from 'node:assert/strict';
import {describe, it, before, beforeEach, after, afterEach} from 'node:test';
let process, logger, sinon;
${helpers(5, 58)}
export default function register({cliHost, supportHost, appiumHost, spies, parseWebhookUri, adler32}) {
  ({process, logger} = supportHost);
  sinon = spies;
  {
    const {process, consoleModule} = cliHost;
    ${cli(6, 182)}
  }
  ${force(6, 41)}
  ${normal(12, 130)}
  ${testing(6, 42)}
  {
    const {process, logger, logsinkClear, logsinkInit} = appiumHost;
    const {createSandbox} = spies;
    ${appium(9, 90)}
  }
  ${sink(6, 88)}
  ${hash(6, 23)}
}
`);
  run({
    cliHost: consoleFixture(invoke), supportHost: loggingFixture(invoke), appiumHost: loggingFixture(invoke),
    spies: {createSandbox, match: predicate => predicate}, parseWebhookUri: invoke.bind(null, 'parseWebhookUri'),
    adler32: invoke.bind(null, 'adler32'),
  });
}
