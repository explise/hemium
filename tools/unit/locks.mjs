import {type as hostType} from 'node:os';
import {loadSuite} from '../suites.mjs';
import {createSandbox} from './timeouts.mjs';
import {bindings} from './fs.mjs';

// The exclusive open, release, file contents and ownership all live in the
// shared MemFs transport. Expose Node's two I/O conventions to the test stubs.
function exclusiveProvider(call) {
  function openSync(file, flags) {
    if (flags !== 'wx') throw new TypeError('only exclusive creates are supported');
    return call('lockOpen', {path: file});
  }
  function open(file, flags, callback) {
    process.nextTick(() => {
      try { callback(null, openSync(file, flags)); }
      catch (error) { callback(error); }
    });
  }
  return {openSync, open};
}

function guards(invoke, call, nodeFs, os) {
  async function acquire(path, opts) {
    let command = invoke('start', {now: Date.now(), platform: os.type(), ...opts});
    let cause, observed;
    const advance = name => invoke(name, {
      path, now: Date.now(), state: command.state, code: cause?.code, message: cause?.message,
    });
    for (;;) {
      switch (command.op) {
        case 'fail': throw new Error(command.message, {cause});
        case 'wait':
          await new Promise(resolve => setTimeout(resolve, command.ms));
          command = advance('wake');
          break;
        case 'recover':
          call('lockRelease', {path, version: observed});
          command = advance('recovered');
          break;
        case 'open':
        case 'openSync':
          try {
            if (command.op === 'openSync') return nodeFs.openSync(path, 'wx');
            return await new Promise((resolve, reject) => {
              nodeFs.open(path, 'wx', (error, id) => error ? reject(error) : resolve(id));
            });
          } catch (error) {
            cause = error;
            observed ??= error.version;
            command = advance('failed');
          }
          break;
        default: throw new Error('Unrecognized native lock operation');
      }
    }
  }

  return {
    toInMemoryBase64: async path => call('readFile', {path}),
    getLockFileGuard(path, opts) {
      async function guard(behavior) {
        const version = await acquire(path, opts);
        try { return await behavior(); }
        finally { call('lockRelease', {path, version}); }
      }
      guard.check = async () => call('lockCheck', {path});
      return guard;
    },
  };
}

function manifestEnvironment(invoke, call) {
  return (home, util) => ({
    resolveManifestLockfilePath: async path => call('manifestPath', {path, home}),
    async withManifestLock(appiumHome, behavior) {
      const path = call('manifestPath', {path: appiumHome, home, prepare: true});
      let acquired = false;
      try {
        return await util.getLockFileGuard(path)(() => {
          acquired = true;
          return behavior();
        });
      } catch (error) {
        const guidance = invoke('manifestError', {
          home: appiumHome, path, code: error.cause?.code, message: error.message, acquired,
        });
        if (!guidance) throw error;
        throw new Error(guidance, {cause: error});
      }
    },
  });
}

export default async function register({pinned, invoke, invokeFor}) {
  const lock = await pinned('support/test/unit/util-lock-guard.spec.ts',
    '19fe9809a14c13a7009a14b115cbf4470be5b919dbe13f99c994c57eb670c718');
  const manifest = await pinned('appium/test/unit/utils/manifest-lock.spec.ts',
    'cc8c585c231536dbbb4421a0049951df0a99a12f88b57a8694d2a29eaba1d680');
  const provider = bindings(invokeFor.bind(null, 'fs'), [{path: '/tmp', kind: 'dir', data: ''}]);
  const {call, fs} = provider;
  const os = {...provider.os, type: hostType};
  const nodeFs = exclusiveProvider(call);
  const util = guards(invoke, call, nodeFs, os);

  // Inject the original setup's named exports directly. This avoids installing
  // loader mocks for node:os or importing an implementation from the checkout.
  const run = await loadSuite('hemium:unit-locks', `
    ${lock(1, 1)}
    ${manifest(4, 5)}
    export default function register({
      os, fs, tempDir, nodeFs, util, createSandbox, support, bindEnvironment,
      LOCK_EPERM_RETRIES, LOCK_EPERM_RETRY_DELAY_MS,
      mkdtemp, mkdir, readFile, rm, writeFile,
    }) {
      ${lock(14, 342)}
      ${manifest(11, 23)}
        const dependencies = {
          ${manifest(26, 41)}
        };
        env = bindEnvironment(root, dependencies.namedExports.util);
      ${manifest(44, 104)}
    }
  `);
  run({
    ...provider, ...invoke('constants'), os, nodeFs, util, createSandbox, support: {util},
    readFile: fs.readFile, bindEnvironment: manifestEnvironment(invoke, call),
  });
}
