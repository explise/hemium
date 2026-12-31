// The original command assertions drive native selection, compatibility, path
// and update decisions. Every external operation ends at a node:test mock.
import {resolve} from 'node:path';
import {loadSuite} from '../suites.mjs';
import {createSandbox} from './timeouts.mjs';

export default async function register({pinned, invoke, packages}) {
  const spec = await pinned('appium/test/unit/extension/extension-command.spec.ts',
    '0f622f2086e7f7e8fe084f8e5fca17864491a66ec103349dbc85d5455e1229ac');
  const run = await loadSuite('hemium:unit-extension', `
import assert from 'node:assert/strict';
import path from 'node:path';
import {describe, it, beforeEach, afterEach} from 'node:test';

export default function register(native, createSandbox, appiumPackageRoot) {
  const unavailable = () => { throw new Error('External operations must be mocked'); };
  const npm = {getPackageInfo: unavailable, uninstallPackage: unavailable};
  const fs = {exists: unavailable, readFile: unavailable, symlink: unavailable};
  const semver = {maxSatisfying(versions, range) {
    assert.equal(range, '*');
    return native('stableMajors', versions)[0] ?? null;
  }};
  const sinon = {
    createSandbox,
    assert: {
      notCalled: stub => assert.equal(stub.callCount, 0),
      calledOnce: stub => assert.equal(stub.callCount, 1),
      calledOnceWithExactly: (stub, ...args) => assert.deepStrictEqual(stub.args, [args]),
      neverCalledWith: (stub, ...args) => assert.equal(stub.calledWith(...args), false),
    },
  };

  class ExtensionCommand {
    constructor(type, config) { this.type = type; this.config = config; }
    checkForExtensionUpdate = unavailable;
    updateExtension = unavailable;
    async execute(input) {
      const command = input[this.type + 'Command'];
      const {installedExtensions, appiumHome} = this.config;
      const selection = native('select', this.type, installedExtensions, command, input[this.type]);
      const {name} = selection;
      if (command === 'uninstall') {
        if (selection.uninstall) {
          await npm.uninstallPackage(appiumHome, selection.uninstall);
          await this.config.removeExtension(name);
        }
        return installedExtensions;
      }
      if (command === 'update') {
        const updates = {}, errors = selection.errors;
        for (const key of selection.checks) {
          const info = await this.checkForExtensionUpdate(key);
          const plan = native('update', this.type, key, info, input.unsafe);
          if (plan.warning) this.log.warn(plan.warning);
          if (plan.error) errors[key] = plan.error;
          if (plan.update) {
            await this.updateExtension(key, plan.update.to);
            updates[key] = plan.update;
          }
        }
        return {updates, errors: Object.fromEntries(Object.entries(errors).map(([key, text]) => [key, new Error(text)]))};
      }
      const root = this.config.getInstallPath(name);
      if (command === 'run') {
        const candidates = native('scripts', this.type, name, installedExtensions[name], root);
        const found = {};
        for (const [label, file] of Object.entries(candidates)) found[label] = await fs.exists(file);
        const list = native('scriptList', found);
        for (const script of list.names) this.log.info(script);
        return list.output;
      }
      const file = native('doctorFile', root);
      return native('doctor', root, await fs.exists(file) ? await fs.readFile(file, 'utf8') : undefined);
    }
    async _findCompatibleExtVersion(request) {
      const answers = {};
      for (;;) {
        const step = native('compatible', request, answers);
        if (!step.key) return step.version || undefined;
        if (Object.hasOwn(answers, step.key)) throw new Error('Repeated compatibility request');
        answers[step.key] = await npm.getPackageInfo(step.spec, step.fields);
      }
    }
    _warnIfServerIncompatible(spec, pkg) {
      const warning = native('warning', this.type, spec, pkg);
      if (warning) this.log.warn(warning);
    }
  }

  ${spec(36, 39)}
  ${spec(96, 163)}
        installedExtensions = {};
        config = {
          installedExtensions, appiumHome,
          getInstallPath(key) { return this.installedExtensions[key].installPath; },
          removeExtension: unavailable,
        };
        ec = new ExtensionCommand(type, config);
  ${spec(175, 308)}
        ec = new ExtensionCommand(type);
  ${spec(315, 401)}
        ec = new ExtensionCommand(type);
  ${spec(403, 403)}
  ${spec(409, 458)}

  ${spec(460, 465)}
  ${spec(487, 488)}
      // Support argument-specific return values while retaining actual call records.
      const exists = sandbox.stub(fs, 'exists');
      const responses = new Map();
      let fallback;
      exists.callsFake(async file => responses.has(file) ? responses.get(file) : fallback);
      fsExistsStub = {
        calledWith: exists.calledWith,
        resolves: value => { fallback = value; },
        withArgs: file => ({resolves: value => responses.set(file, value)}),
      };
      fsSymlinkStub = sandbox.stub(fs, 'symlink');
      Object.defineProperty(fsSymlinkStub, 'calledTwice', {get: () => fsSymlinkStub.callCount === 2});
      isWindowsStub = sandbox.stub();
  ${spec(492, 498)}
      injectAppiumSymlinks = async (drivers, plugins, logger) => {
        const links = native('moduleLinks', drivers.installedExtensions, plugins.installedExtensions,
          appiumPackageRoot, isWindowsStub());
        for (const link of links) {
          const existing = [];
          for (const file of [link.folder, link.destination]) {
            if (await fs.exists(file)) existing.push(file);
            else break;
          }
          if (native('requireLink', link, existing)) {
            try { await fs.symlink(link.source, link.destination, link.kind); }
            catch (err) { logger.info(native('linkFailure', link, err.message)); }
          }
        }
      };
  ${spec(502, 504)}
  ${spec(506, 764)}
}
`);
  run(invoke, createSandbox, resolve(packages, 'appium'));
}
