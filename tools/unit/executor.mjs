import {once} from 'node:events';
import {loadSuite} from '../suites.mjs';
import {objectTable} from './environment.mjs';

export default async function register({pinned, invoke}) {
  const host = await pinned('execute-driver-plugin/test/unit/host.spec.ts',
    '67e0dfd139fceda58c68c96e5f1d7945cee1a6e32783dedaaad35462315688b6');
  const options = await pinned('execute-driver-plugin/test/unit/child-env.spec.ts',
    '58c04647ddde579726ffcd5c3c5c17d3a3963755b22ad316688cfe6358e3face');
  const child = await pinned('execute-driver-plugin/test/unit/execute-child.spec.ts',
    'f096d10cd97d38badab8f8f23919b5ec3b236920f3ff9487b506e9e5adba0d87');
  const plugin = await pinned('execute-driver-plugin/test/unit/plugin.spec.ts',
    '2d1244076f50fd20ba832c9eadf055d979d2f05bb2dece699c5c58d8d5710cb7');

  // Local parameters shadow the Node globals. The options suite changes only
  // this empty, ordinary object, including when simulating the Windows host.
  const sample = {env: Object.create(null), execArgv: [], platform: 'linux'};
  const channels = Object.create(null);
  const run = await loadSuite('hemium:unit-executor', `
${options(1, 2)}
${plugin(3, 3)}
export default function register({process, cp, ExecuteDriverPlugin, isLocalServerHost,
    connectHost, childForkOptions, coerceScriptResult}) {
  ${host(6, 50)}
  ${options(6, 116)}
  ${child(12, 18)}
  ${plugin(10, 73)}
  ${plugin(97, 114)}
    ${plugin(119, 139)}
    ${plugin(270, 278)}
  ${plugin(334, 334)}
}
`);

  // Only the upstream EventEmitter fixture can provide a channel. No
  // process module is imported. No script is inspected, sent or evaluated.
  class ExecuteDriverPlugin {
    async executeDriverScript(_next, driver) {
      const options = invoke('listenerOptions', driver.serverHost, driver.serverPort,
        driver.serverPath, driver.server?.isSecure());
      const events = channels.fork();
      const controller = new AbortController();
      const listen = {signal: controller.signal};
      try {
        const result = Promise.race([
          once(events, 'message', listen).then(([value]) => value),
          once(events, 'exit', listen).then(([code, signal]) => invoke('exitWithoutResult', code, signal)),
        ]);
        events.send({driverOpts: {options}});
        return (await result).success;
      } finally {
        controller.abort();
      }
    }
  }

  run({
    process: sample, cp: channels, ExecuteDriverPlugin,
    isLocalServerHost: invoke.bind(null, 'isLocalServerHost'),
    connectHost(name, server) {
      let result = invoke('connectHost', name);
      if (result.requestAddress) result = invoke('connectHost', name, server?.address());
      return result.host;
    },
    childForkOptions(name) {
      return invoke('childForkOptions', name, sample.env, sample.execArgv, sample.platform);
    },
    coerceScriptResult(value) {
      // Preserve reference identities rather than serializing a cyclic
      // input directly. Scalar payloads are needed beyond object sizing.
      const {nodes, values} = objectTable(value);
      for (const [index, node] of nodes.entries()) {
        if (node.kind === 'number' || node.kind === 'boolean') node.text = JSON.stringify(values[index]);
      }
      return invoke('coerceScriptResult', nodes);
    },
  });
}
