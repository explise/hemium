import {EventEmitter} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {loadSuite} from '../suites.mjs';

// The display suite uses asyncbox only for a bounded wait on its own
// predicate. Preserve timeout failures without pulling in a Node dependency.
async function waitForCondition(predicate, {waitMs, intervalMs}) {
  const deadline = performance.now() + waitMs;
  while (!(await predicate())) {
    const left = deadline - performance.now();
    if (left <= 0) throw new Error('Logger display condition timed out');
    await delay(Math.min(intervalMs, left));
  }
}

export default async function register({pinned, invoke}) {
  const utils = await pinned('logger/test/unit/utils.spec.ts',
    '62cea5d24eb659b65afafd78c3eeeea30a0adbd8123d9abddfc68f14eca5a03c');
  const preprocessor = await pinned('logger/test/unit/preprocessor.spec.ts',
    '314bd93e26981afda80dd495fc0bc95dc86205363130b3b516c164af57932df6');
  const basic = await pinned('logger/test/unit/basic.spec.ts',
    '6de53023847f4898d2db95757769c12638d2d13a520c54707c4e6139357cac7d');
  const display = await pinned('logger/test/unit/display.spec.ts',
    '406611093a05ca669220939b9fb5aaace1cfd55dbc37ac76a59f31905ba12ef0');

  // Node handles, errors and callback identities cannot cross the JSON boundary.
  function setBlocking(value, streams) {
    for (const stream of streams) {
      const mode = invoke('setBlocking', value, stream.isTTY, typeof stream._handle?.setBlocking === 'function');
      if (mode !== null) stream._handle.setBlocking(mode);
    }
  }

  class SecureValuesPreprocessor {
    rules = [];
    async loadRules(input) {
      const {rules, issues} = invoke('loadRules', input);
      this.rules = rules;
      return issues;
    }
    preprocess(text) { return invoke('preprocess', this.rules, text); }
  }

  class Sensitive {
    constructor(value) { this.value = value; }
  }
  function argument(input) {
    const sensitive = input instanceof Sensitive;
    const value = sensitive ? input.value : input;
    return {sensitive, value: JSON.stringify(value) ?? '', stack: value instanceof Error ? value.stack : ''};
  }
  function message({id, timestamp, level, prefix, message}) {
    return {id, timestamp, level, prefix, message};
  }
  function writeMock(stream, text) {
    if (stream === process.stderr || stream === process.stdout) {
      throw new Error('Unexpected write to a real stream in the logger suite');
    }
    stream.write(text);
  }

  // Each call round-trips the native sink, including its history and buffered
  // records. Only JS references to the mock streams and listeners stay here.
  class Log extends EventEmitter {
    #sink = invoke('newLog');
    #streams = {stderr: process.stderr};
    get stream() { return this.#streams[this.#sink.stream_name] ?? null; }
    set stream(value) {
      this.#streams.out = value;
      this.#sink.stream_name = value ? 'out' : '';
      this.#sink.stream_tty = Boolean(value?.isTTY);
    }
    get errorStream() { return this.#streams[this.#sink.error_stream_name] ?? null; }
    set errorStream(value) {
      this.#streams.err = value;
      this.#sink.error_stream_name = value ? 'err' : '';
      this.#sink.error_stream_tty = Boolean(value?.isTTY);
    }
    get stderrLevel() { return this.#sink.stderr_level; }
    set stderrLevel(value) { this.#sink.stderr_level = value; }
    get level() { return this.#sink.level; }
    set level(value) { this.#sink.level = value; }
    set heading(value) { this.#sink.heading = value; }
    set maxRecordSize(value) { this.#apply('maxRecordSize', value); }
    get record() { return this.#sink.history.map(message); }
    get _buffer() { return this.#sink.buffer.map(message); }

    #apply(method, ...args) {
      const {sink, events, writes, issues} = invoke(method, this.#sink, ...args);
      this.#sink = sink;
      if (events.length) {
        const entry = message(sink.history.at(-1));
        for (const name of events) {
          if (this.listenerCount(name)) this.emit(name, entry);
        }
      }
      for (const {stream, text} of writes) this.write(this.#streams[stream], text, undefined, true);
      return {issues, rules: sink.rules};
    }
    enableColor() { this.#apply('enableColor'); }
    disableColor() { this.#apply('disableColor'); }
    pause() { this.#apply('pause'); }
    resume() { this.#apply('resume'); }
    updateAsyncStorage(...args) { this.#apply('updateAsyncStorage', ...args); }
    loadSecureValuesPreprocessingRules(rules) { return this.#apply('loadSecureValuesPreprocessingRules', rules); }
    addLevel(level, severity, style = {}, display) {
      this.#apply('addLevel', level, severity, style, display);
      if (!(level in this)) this[level] = (...args) => this.log(level, ...args);
    }
    log(level, prefix, ...values) {
      try {
        this.#apply('log', level, prefix, values.map(argument), Date.now());
      } catch (error) {
        if (error.error !== 'invalid argument') throw error;
        this.emit('error', error);
      }
    }
    emitLog(record) { this.#apply('emitLog', record); }
    _format(stream, text, style = {}) {
      return invoke('format', this.#sink, stream && Boolean(stream.isTTY), text, style) ?? undefined;
    }
    write(stream, text, style, alreadyFormatted = false) {
      const formatted = alreadyFormatted ? text : this._format(stream, text, style);
      if (formatted !== undefined) writeMock(stream, formatted);
    }
  }
  for (const level of ['silly', 'verbose', 'debug', 'info', 'timing', 'http', 'notice', 'warn', 'error', 'silent']) {
    Log.prototype[level] = function (...args) { this.log(level, ...args); };
  }

  const run = await loadSuite('hemium:unit-logger', `
import assert from 'node:assert/strict';
import {Stream} from 'node:stream';
import {describe, it, beforeEach} from 'node:test';
export default function register({invoke, setBlocking, SecureValuesPreprocessor, Log, markSensitive, waitForCondition}) {
  const ansiColor = (...styles) => invoke('ansiColor', styles);
  const ansiBeep = () => invoke('ansiBeep');
  const isPlainObject = value => invoke('isPlainObject', value);
  const escapeRegExp = value => invoke('escapeRegExp', value);
  const unleakString = value => value === undefined ? invoke('unleakString') : invoke('unleakString', value);
  const maskSecureValues = (...args) => invoke('maskSecureValues', ...args);
  const log = new Log();
  ${utils(6, 111)}
  ${preprocessor(7, 120)}
  ${basic(9, 397)}
  ${display(7, 37)}
}
`);
  run({invoke, setBlocking, SecureValuesPreprocessor, Log, markSensitive: value => new Sensitive(value), waitForCondition});
}
