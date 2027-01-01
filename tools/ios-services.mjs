// Device-service bridge for the Blood adapter. The runtime owns exactly one
// downstream session and all Apple connections attached to that session.
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve, isAbsolute} from 'node:path';
import {startDriver} from './driver-host.mjs';
import {attachEvents} from './ios-services/events.mjs';
import {apps} from './ios-services/apps.mjs';
import {sim} from './ios-services/sim.mjs';
import {files} from './ios-services/files.mjs';
import {webkit} from './ios-services/webkit.mjs';
import {monitor} from './ios-services/monitor.mjs';
import {media} from './ios-services/media.mjs';
import {capture} from './ios-services/capture.mjs';
import {testing} from './ios-services/testing.mjs';

export const handlers = Object.freeze({
  ...apps,
  ...sim,
  ...files,
  ...webkit,
  ...monitor,
  ...media,
  ...capture,
  ...testing,
});
const allowed = new Set(
  (
    'bundleId processArguments language locale appTimeZone shouldTerminateApp forceAppLaunch ' +
    'autoAcceptAlerts autoDismissAlerts waitForIdleTimeout eventloopIdleDelaySec reduceMotion initialDeeplinkUrl ' +
    'connectHardwareKeyboard forceSimulatorSoftwareKeyboardPresence includeSafariInWebviews platformVersion'
  ).split(' '),
);

export function runtimeLoader(root) {
  const require = createRequire(resolve(root, 'package.json'));
  return (name) => {
    if (name === 'npm:ws') return require('ws');
    if (name.startsWith('npm:')) return import(pathToFileURL(require.resolve(name.slice(4))).href);
    if (!/^[a-zA-Z0-9_/-]+\.js$/.test(name)) throw Error('Invalid device module');
    return import(pathToFileURL(resolve(root, 'build/lib', name)).href);
  };
}

export function adapter({udid, wda, load, bundles = {}, features = []}) {
  if (!/^[a-fA-F\d-]{12,48}$/.test(udid) || !Number.isInteger(wda) || wda < 1 || wda > 65535) {
    throw Error('Supply the operator-selected device UDID and WDA port');
  }
  if (
    !bundles ||
    Array.isArray(bundles) ||
    typeof bundles !== 'object' ||
    Object.values(bundles).some(
      (file) => typeof file !== 'string' || !isAbsolute(file) || !/\.(app|ipa)$/.test(file),
    )
  ) {
    throw Error('Expected a catalog of absolute XCTest runner paths');
  }
  const permitted = new Set(['audio_record', 'perf_record', 'xctest_screen_record', 'get_server_logs']);
  if (features.some((name) => !permitted.has(name))) throw Error('Unrecognized device service feature');
  let owner;
  return (Driver, manifest, url, errors) => {
    if (manifest.version !== '13.17.10') throw Error('Expected appium-xcuitest-driver 13.17.10');
    return class DeviceSession extends Driver {
      async createSession(caps) {
        const input = caps.alwaysMatch ?? {};
        if (
          owner ||
          input['hemium:wdaPort'] !== wda ||
          (input['appium:udid'] && input['appium:udid'].toLowerCase() !== udid.toLowerCase())
        ) {
          throw new errors.SessionNotCreatedError('Device is busy or device selection does not match');
        }
        const selected = {
          platformName: 'iOS',
          'appium:automationName': 'XCUITest',
          'appium:udid': udid,
          'appium:webDriverAgentUrl': 'http://127.0.0.1:' + wda,
          'appium:noReset': true,
          'appium:newCommandTimeout': 0,
        };
        for (const name of allowed) {
          const key = 'appium:' + name;
          if (Object.hasOwn(input, key)) selected[key] = input[key];
        }
        this.allowInsecure = features.map((name) => 'xcuitest:' + name);
        owner = this;
        try {
          const [id, actual] = await super.createSession({alwaysMatch: selected, firstMatch: [{}]});
          const wdaId = this.wda.jwproxy?.sessionId;
          if (!wdaId) throw new errors.SessionNotCreatedError('Missing WDA session ID');
          const result = {...actual, 'hemium:wdaId': wdaId};
          if (input.webSocketUrl === true) {
            this.closeEvents = await attachEvents(this, load);
            result.webSocketUrl = 'ws://127.0.0.1:' + this.server.address().port + '/session/' + id;
          }
          return [id, result];
        } catch (error) {
          if (this.sessionId) await this.deleteSession(this.sessionId);
          if (owner === this) owner = undefined;
          throw error;
        }
      }
      async deleteSession(id) {
        try {
          if (this.closeEvents) {
            const cleanup = this.closeEvents;
            this.closeEvents = undefined;
            await cleanup().catch((e) => this.log.warn(e.message));
          }
          return await super.deleteSession(id);
        } finally {
          if (owner === this) owner = undefined;
        }
      }
      async execute(script, args) {
        if (!script.startsWith('hemium: ')) return super.execute(script, args);
        const name = script.slice(8);
        const options = args?.[0];
        if (
          this !== owner ||
          !Object.hasOwn(handlers, name) ||
          args?.length !== 1 ||
          !options ||
          Array.isArray(options) ||
          typeof options !== 'object'
        ) {
          throw new errors.InvalidArgumentError('Invalid device request');
        }
        if ((name.startsWith('stop') || name === 'startScreenRecording') && options.remotePath)
          throw new errors.InvalidArgumentError('Remote uploads disabled');
        if (name === 'installXCTestBundle') {
          if (!Object.hasOwn(bundles, options.xctestApp))
            throw new errors.InvalidArgumentError('Unknown XCTest bundle');
          options.xctestApp = bundles[options.xctestApp];
        }
        return (await handlers[name](this, options, load)) ?? null;
      }
    };
  };
}

if (import.meta.main) {
  const [prefix, port, udid, wda, catalog = '{}'] = process.argv.slice(2);
  if (!prefix || !port || !udid || !wda)
    throw Error('Usage: node tools/ios-services.mjs PREFIX PORT UDID WDA_PORT [XCTEST_JSON]');
  const load = runtimeLoader(resolve(prefix, 'node_modules/appium-xcuitest-driver'));
  const service = await startDriver(
    prefix,
    'appium-xcuitest-driver',
    Number(port),
    adapter({
      udid,
      wda: Number(wda),
      load,
      bundles: JSON.parse(catalog),
      features: (process.env.HEMIUM_IOS_FEATURES ?? '').split(',').filter(Boolean),
    }),
  );
  const close = async () => {
    await service.close();
  };
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
  console.log('Hemium device service on loopback port', service.address().port);
}
