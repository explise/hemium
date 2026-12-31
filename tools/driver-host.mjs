// Optional interop for an already-installed Appium 4 driver. All dispatch
// decisions stay with Hemium. Only the operator chooses which npm code runs.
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

export async function startDriver(prefix, name, port = 0) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Expected a port from 0 to 65535');
  const {manifest, url} = await installed(prefix, name);
  const {mainClass, automationName, driverName} = manifest.appium ?? {};
  if (!mainClass || !automationName || !driverName) throw new Error(`${name} is missing Appium driver metadata`);
  const base = await installed(prefix, '@appium/base-driver');
  const transport = await installed(prefix, '@appium/http-server');
  const {routeConfiguringFunction} = await import(base.url);
  const {server} = await import(transport.url);
  const Driver = (await import(url))[mainClass];
  if (typeof Driver !== 'function') throw new Error(`${name} does not export ${mainClass}`);
  const driver = new Driver();
  const listener = await server({
    routeConfiguringFunction: routeConfiguringFunction(driver),
    hostname: host, port, extraMethodMap: Driver.newMethodMap,
    cliArgs: {denyForeignHosts: true, shutdownTimeout: 5000},
  });
  const address = listener.address();
  try {
    driver.assignServer(listener, host, address.port, '');
  } catch (error) {
    await listener.close();
    throw error;
  }
  let closing;
  async function shutdown() {
    try { await listener.close(); }
    finally {
      if (driver.sessionId) await driver.deleteSession(driver.sessionId);
    }
  }
  return {
    automationName, version: manifest.version, address: () => address,
    close: () => (closing ??= shutdown()),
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
    const ports = {[service.automationName]: service.address().port};
    console.log(`Hemium driver ports ${JSON.stringify(ports)}`);
  }
}
