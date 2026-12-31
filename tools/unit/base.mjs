import {spawnSync} from 'node:child_process';
import {closeSync, mkdtempSync, openSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {loadSuite} from '../suites.mjs';
import {eventDriver} from './events.mjs';
import {createSandbox, timeoutDriver, useFakeTimers} from './timeouts.mjs';
import {native, hasRunningCommands} from './base-driver/lib/basedriver/command-timeout.js';

class UnknownCommandError extends Error {}

// The BaseDriver and FakeDriver suites share the same host callbacks, timer,
// queue and capability APIs. Driver snapshots remain owned by Blood.
export function baseDriver(invokeFor, errors, {keepAlive = false} = {}) {
  const invoke = invokeFor.bind(null, 'base');
  const Parent = eventDriver(invokeFor.bind(null, 'events'), timeoutDriver(invokeFor.bind(null, 'timeouts')));
  return class BaseDriver extends Parent {
    [native] = invokeFor;
    #updates = [];
    #wake;
    constructor(opts = {}) {
      super();
      this.state = invoke('configureDriver', this.state, opts);
      this.log = {warn: this.eventEmitter.emit.bind(this.eventEmitter, 'warn')};
    }
    get bidiProxyUrl() { return this.state.bidiProxyUrl; }
    get bidiProxyChannelKey() { return this.state.bidiProxyChannelKey; }
    get queueExemptCommands() { return new Set(this.state.queueExemptCommands); }
    async getStatus() { return invokeFor('fake', 'getStatus', this.state); }
    async createSession(caps) {
      const {state, result} = invokeFor('caps', 'createSession', this.state, caps,
        this.desiredCapConstraints ?? {}, this.state.initialOpts);
      this.state = state;
      for (const warning of state.capabilityWarnings) this.log.warn(warning);
      return result;
    }
    setNewCommandTimeout(ms) {
      super.setNewCommandTimeout(ms);
      const warning = invoke('commandTimeoutWarning', this.state);
      if (warning) this.log.warn(warning);
    }
    updateBidiCommands(modules) { this.#updates.push(structuredClone(modules)); }
    async executeBidiCommand(method, params, next, driver) {
      const refs = {next, driver};
      const {status, value} = invoke('executeBidiCommand', this.#updates, method, params, Boolean(next && driver));
      if (status !== 200) {
        const Type = value.error === 'unknown command' ? UnknownCommandError : errors.InvalidArgumentError;
        throw Object.assign(new Type(value.message), value, {w3cStatus: status});
      }
      const args = value.slots.map(slot => slot.ref ? refs[slot.ref] : slot.value);
      return await this[value.command](...args);
    }

    // Register only a host wakeup. Blood chooses the effective deadline and
    // determines whether a callback still applies after concurrent commands.
    listenForDeadline() {
      clearTimeout(this.#wake);
      const deadline = this.state.commandDeadline;
      if (deadline == null) return;
      this.#wake = setTimeout(async () => {
        const now = Date.now();
        const reason = invoke('idleTimeoutReason', this.state, now);
        if (!reason && this.state.commandDeadline > now) return this.listenForDeadline();
        if (!reason) return;
        try { await this.startUnexpectedShutdown(new Error(reason)); }
        catch (error) {
          const failure = error instanceof Error ? {message: error.message} : String(error);
          this.log.warn(invoke('cleanupWarning', failure));
        }
      }, deadline - Date.now());
      if (!keepAlive) this.#wake.unref?.();
    }
    async startNewCommandTimeout(deadline) {
      if (deadline == null) await super.startNewCommandTimeout();
      this.listenForDeadline();
    }
    async clearNewCommandTimeout() {
      clearTimeout(this.#wake);
      await super.clearNewCommandTimeout();
    }
    async deleteSession() {
      clearTimeout(this.#wake);
      await super.deleteSession();
    }
    async executeCommand(cmd, ...args) {
      this.state.queueExemptCommands = [...this.queueExemptCommands];
      try {
        if (typeof this[cmd] !== 'function') {
          const {state, error, status} = invoke('missingCommand', this.state, cmd, Date.now());
          this.state = state;
          throw Object.assign(new errors.NotImplementedError(error.message), error, {w3cStatus: status});
        }
        const task = super.executeCommand(cmd, ...args);
        this.listenForDeadline();
        return await task;
      } finally {
        // A subclass can override this hook. Never reset a deadline which
        // the native queue already computed when it settled the command.
        if (this.state.commandDeadline == null) this.listenForDeadline();
        else await this.startNewCommandTimeout(this.state.commandDeadline);
      }
    }
  };
}

// Preserve the executable, script and timeout. File-backed streams also
// work in restricted environments where Node's socket-backed stdio cannot
// carry child output. Discard both files as soon as the child exits.
function execFile(command, args, options, callback) {
  const env = {...process.env, HEMIUM_UNIT_API: resolve(process.argv[3])};
  const dir = mkdtempSync(join(tmpdir(), 'hemium-base-'));
  const handles = [];
  try {
    for (const stream of ['stdout', 'stderr']) handles.push(openSync(join(dir, stream), 'wx', 0o600));
    const result = spawnSync(command, args, {...options, env, stdio: ['ignore', ...handles]});
    const stdout = readFileSync(join(dir, 'stdout'), 'utf8');
    const stderr = readFileSync(join(dir, 'stderr'), 'utf8');
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Driver child exited with ${result.signal ?? result.status}: ${stderr}`);
    callback(null, {stdout, stderr});
  } finally {
    for (const fd of handles) closeSync(fd);
    rmSync(dir, {recursive: true, force: true});
  }
}

export default async function register({pinned, invoke, invokeFor, errors}) {
  const driver = await pinned('base-driver/test/unit/basedriver/driver.spec.ts',
    'b9a6e19f76bfe9864e142e3a1b0e2cfe44fccd2cb24ae9cb4ef0031aacdb26e6');
  const timer = await pinned('base-driver/test/unit/basedriver/command-timeout.spec.ts',
    '0307f96bd70d06221316e6f66dc3d502e3bb3fa0530c843343f1acc66f82443c');
  const core = await pinned('base-driver/test/unit/basedriver/extension-core.spec.ts',
    '81ede7dc44609643605c03a801f446fc4d554a1726948bfd140197a34f5f6252');
  const helpers = await pinned('base-driver/test/unit/basedriver/helpers.spec.ts',
    '215ebd48b02bd7e0e3e38642c9f911adb98de58b576a8f91730d5054a3748ae0');
  const utils = await pinned('base-driver/test/unit/utils.spec.ts',
    '4a966eb915135a4b38357a02ccc7d5bad71bbc2f1c5f88ec0c662b57cc1b18e1');

  // Both the subprocess and the second ESM copy resolve imports relative
  // to the original spec URL. Point them at our local driver entry points.
  const suite = new URL('./base-driver/test/unit/basedriver/driver.spec.ts', import.meta.url).href;
  const run = await loadSuite(suite, `
${driver(1, 2)}
${driver(4, 5)}
import {beforeEach} from 'node:test';
export default function register({BaseDriver, createSandbox, execFile, hasRunningCommands, sinon, isPackageOrBundle, duplicateKeys,
    parseCapsArray, filenameFromContentDisposition, mergePlainObjects, omit, omitKeys, pick, pickBy}) {
  ${driver(12, 403)}
  ${timer(55, 116)}
  ${core(8, 91)}
  ${helpers(11, 156)}
  ${utils(6, 70)}
}
`);

  const objects = invokeFor.bind(null, 'objects');
  run({
    BaseDriver: baseDriver(invokeFor, errors), createSandbox, execFile, hasRunningCommands, sinon: {useFakeTimers},
    isPackageOrBundle: invoke.bind(null, 'isPackageOrBundle'),
    duplicateKeys: (...args) => invoke('duplicateKeys', ...(args[0] === undefined ? [] : args))[0],
    parseCapsArray: invoke.bind(null, 'parseCapsArray'),
    filenameFromContentDisposition: header => invoke('filenameFromContentDisposition', header) ?? undefined,
    mergePlainObjects: (target, ...sources) => invoke('mergePlainObjects', target, sources),
    omit: invoke.bind(null, 'omit'),
    pick: invoke.bind(null, 'pick'),
    omitKeys(target, keys) {
      const copy = objects('omitKeys', target, keys);
      return copy.length ? copy[0] : target;
    },
    pickBy(source, predicate) {
      const calls = objects('pickBy', source);
      return objects('pickBy', source, calls.map(args => predicate(...args)));
    },
  });
}
