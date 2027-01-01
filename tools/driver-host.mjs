// Optional interop for an already-installed Appium 4 driver. All dispatch
// decisions stay with Hemium. Only the operator chooses which npm code runs.
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const host = '127.0.0.1';

async function installed(prefix, name) {
  if (!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name)) {
    throw new Error('Expected the name of a package installed in the supplied prefix');
  }
  const dir = resolve(prefix, 'node_modules', name);
  const manifest = JSON.parse(await readFile(resolve(dir, 'package.json'), 'utf8'));
  if (manifest.name !== name) throw new Error(`Unexpected package in ${dir}`);
  const root = manifest.exports?.['.'] ?? manifest.exports;
  const target = typeof root === 'string' ? root : root?.import ?? root?.default ?? manifest.main;
  if (typeof target !== 'string') throw new Error(`No JavaScript entry point for ${name}`);
  const path = resolve(dir, target);
  if (!path.startsWith(dir + sep)) throw new Error(`Invalid package entry point for ${name}`);
  return {manifest, url: pathToFileURL(path).href};
}

// Appium extensions keep device, element, timeout and context state on a
// driver instance. Reusing one after DELETE leaks state across clients.
// Keep the published driver's own command router and queue per session.
function driverRouters(Driver, Router, configure, errors) {
  const sessions = new Map();
  const starting = new Set();
  let listener;
  let stopping = false;
  let fallback;

  function addRoutes(app, options) {
    const create = () => {
      const driver = new Driver();
      driver.assignServer(listener, host, listener.address().port, '');
      const router = Router();
      configure(driver)(router, options);
      return {driver, router};
    };
    // Keep package-specific sessionless commands and base-driver's response
    // for unknown sessions without ever sharing a live automation session.
    app.use((req, res, next) => {
      if (stopping || !listener) {
        return res.status(503).json({value: {error: 'unknown error', message: 'Driver host unavailable', stacktrace: ''}});
      }
      if (req.method === 'POST' && /^\/session\/?$/i.test(req.path)) {
        const entry = create();
        const {driver, router} = entry;
        const execute = driver.executeCommand.bind(driver);
        driver.executeCommand = async (command, ...args) => {
          const id = driver.sessionId;
          if (command !== 'createSession') {
            try { return await execute(command, ...args); }
            finally {
              if (command === 'deleteSession' && !driver.sessionId) sessions.delete(id);
            }
          }
          if (id || stopping || sessions.size + starting.size >= 128) {
            throw new errors.SessionNotCreatedError('No free driver session slot');
          }
          const start = (async () => {
            try {
              const result = await execute(command, ...args);
              const assigned = driver.sessionId;
              if (!assigned || sessions.has(assigned)) {
                throw new errors.SessionNotCreatedError('Expected a unique driver session id');
              }
              sessions.set(assigned, entry);
              driver.onUnexpectedShutdown?.(() => sessions.delete(assigned));
              // Forward the installed class maps once per session. Hemium
              // removes this private field before returning capabilities.
              if (Array.isArray(result) && result[1] && Driver.executeMethodMap) {
                const {executeMethodMap, newMethodMap, newBidiCommands} = Driver;
                const metadata = {executeMethodMap, newMethodMap, newBidiCommands};
                return [result[0], {...result[1], 'hemium:driverMetadata': metadata}, ...result.slice(2)];
              }
              return result;
            } catch (error) {
              // A driver can fail after BaseDriver allocated its session.
              if (driver.sessionId) await driver.deleteSession(driver.sessionId);
              throw error;
            }
          })();
          starting.add(start);
          try { return await start; }
          finally { starting.delete(start); }
        };
        return router(req, res, next);
      }
      const match = /^\/session\/([^/]+)/i.exec(req.path);
      let entry;
      if (match) {
        try { entry = sessions.get(decodeURIComponent(match[1])); }
        catch { /* Let the original router handle malformed parameters. */ }
      }
      const target = entry ?? (fallback ??= create());
      return target.router(req, res, next);
    });
  }

  async function close() {
    stopping = true;
    const failures = [];
    try { await listener.close(); } catch (error) { failures.push(error); }
    await Promise.allSettled(starting);
    await fallback?.driver.clearNewCommandTimeout?.();
    for (const {driver} of sessions.values()) {
      try {
        if (driver.sessionId) await driver.executeCommand('deleteSession', driver.sessionId);
      } catch (error) { failures.push(error); }
    }
    sessions.clear();
    if (failures.length) throw new AggregateError(failures, 'Could not close driver host cleanly');
  }
  return {addRoutes, attach(server) { listener = server; }, close};
}

export async function startDriver(prefix, name, port = 0, adapt = Driver => Driver) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Expected a port from 0 to 65535');
  const {manifest, url} = await installed(prefix, name);
  const {mainClass, automationName, driverName} = manifest.appium ?? {};
  if (!mainClass || !automationName || !driverName) throw new Error(`${name} is missing Appium driver metadata`);
  const base = await installed(prefix, '@appium/base-driver');
  const transport = await installed(prefix, '@appium/http-server');
  const {routeConfiguringFunction, errors} = await import(base.url);
  const {server} = await import(transport.url);
  const Driver = adapt((await import(url))[mainClass], manifest, url, errors);
  if (typeof Driver !== 'function') throw new Error(`${name} does not export ${mainClass}`);
  const {Router} = createRequire(transport.url)('express');
  const instances = driverRouters(Driver, Router, routeConfiguringFunction, errors);
  const listener = await server({
    routeConfiguringFunction: instances.addRoutes,
    hostname: host, port, extraMethodMap: Driver.newMethodMap,
    cliArgs: {denyForeignHosts: true, shutdownTimeout: 5000},
  });
  instances.attach(listener);
  const address = listener.address();
  // The server reserves Fake for its built-in driver.
  const routeName = automationName.toLowerCase() === 'fake' ? 'Reference' : automationName;
  let closing;
  return {
    automationName, routeName, version: manifest.version, address: () => address,
    close: () => (closing ??= instances.close()),
  };
}

if (import.meta.main) {
  const [prefix, name, port = '4724', ...rest] = process.argv.slice(2);
  if (!prefix || !name || rest.length || !/^\d+$/.test(port)) {
    console.error('usage: node tools/driver-host.mjs NPM_PREFIX INSTALLED_DRIVER [PORT]');
    process.exitCode = 2;
  } else {
    const service = await startDriver(prefix, name, Number(port));
    const stop = async () => {
      try { await service.close(); }
      catch (error) { console.error(error.message); process.exitCode = 1; }
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    const ports = {[service.routeName]: service.address().port};
    console.log(`Hemium driver ports ${JSON.stringify(ports)}`);
  }
}
