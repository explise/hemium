import {loadSuite} from '../suites.mjs';

export default async function register({pinned, invoke, packages}) {
  const network = await pinned('http-server/test/unit/network.spec.ts',
    'f7a426f633eae9916d6ad1e36f4f398baeb819706745d6de763b55c8d25be364');
  const net = await pinned('support/test/unit/net.spec.ts',
    'b034686d81604dbf62df8618ec34c8672a727125da40d82baa7019d02249d9e1');
  const helpers = await pinned('driver-test-support/test/unit/index.spec.ts',
    'dc05dcb9b33c6e4719cd2c8af0ad5fbf6b0a978dd53ba5fd9ebab5ebf4de8a05');

  // Let the original node:test mocks replace the snapshot and observe each
  // log call without exposing any real OS or logger singleton.
  const os = {networkInterfaces: () => ({
    loopback: [
      {address: '127.0.0.1', family: 'IPv4', internal: true},
      {address: '::1', family: 'IPv6', internal: true},
    ],
    example: [{address: '192.0.2.7', family: 4, internal: false}],
  })};
  const log = {info() {}};
  const snapshot = () => Object.values(os.networkInterfaces()).flat();
  const fetchInterfaces = family => invoke('fetchInterfaces', snapshot(), family);
  function logServerAddress(url) {
    for (const line of invoke('logServerAddress', snapshot(), url)) log.info(line);
  }

  // The injected listen helper only carries the current binding snapshot.
  // Blood handles assignment, conflicts, range selection and status checks.
  const bound = new Set();
  class NoFreePortError extends Error { name = 'NoFreePortError'; }
  async function portCall(name, options) {
    try { return invoke(name, [...bound], options); }
    catch (error) {
      if (error.error === 'invalid argument') throw new RangeError(error.message);
      if (error.error === 'no free port') throw Object.assign(new NoFreePortError(error.message), error);
      throw error;
    }
  }
  async function listen(preferred = 0) {
    const port = await portCall('bindFixture', {port: preferred});
    bound.add(port);
    return {port, close: async () => { bound.delete(port); }};
  }

  // Batch concurrent requests and replay the cumulative reservations in a
  // single Blood process, preserving the pool across the two helper tests.
  let requested = 0;
  let batch;
  async function getTestPort() {
    const index = requested++;
    batch ??= Promise.resolve().then(() => {
      batch = undefined;
      return invoke('getTestPort', requested);
    });
    return (await batch)[index];
  }

  function createAppiumURL(address, port, ...args) {
    const build = (session, path) => invoke('createAppiumURL', address, port, session, path);
    return args.length ? build(...args) : build;
  }

  // Omit file transfer, environment mutations and the case that directly
  // constructs a TCP server. The remaining suites need only these fixtures.
  const run = await loadSuite('hemium:unit-network', `
import assert from 'node:assert/strict';
import {before, describe, it} from 'node:test';
export default function run({os, log, fetchInterfaces, logServerAddress, formatHostnameForUrl,
    listen, checkPortStatus, getFreePort, NoFreePortError, TEST_HOST, getTestPort, createAppiumURL}) {
  ${network(8, 37)}
  ${net(70, 88)}
  ${net(308, 310)}
  ${net(323, 426)}
  ${net(438, 443)}
  ${helpers(6, 54)}
}
`);
  run({
    os, log, fetchInterfaces, logServerAddress, listen, NoFreePortError, getTestPort, createAppiumURL,
    formatHostnameForUrl: host => invoke('formatHostnameForUrl', host),
    checkPortStatus: (port, options) => portCall('checkPortStatus', {...options, port}),
    getFreePort: (options = {}) => portCall('getFreePort', options),
    TEST_HOST: invoke('TEST_HOST'),
  });
}
