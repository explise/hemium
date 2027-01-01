// Adapted from appium-xcuitest-driver 13.17.10 (Apache-2.0). See NOTICE.
// Host bindings for apps
import path from 'node:path';

const CONTAINER_METADATA_FILE = '.com.apple.mobile_container_manager.metadata.plist';
const STRINGS_RESOURCE = '.strings';
const STRINGSDICT_RESOURCE = '.stringsdict';

async function readResource(resourcePath, plist) {
  const data = await plist.parsePlistFile(resourcePath);
  return Object.entries(data).reduce((result, [key, value]) => {
    result[key] = typeof value === 'string' ? value : JSON.stringify(value);
    return result;
  }, {});
}

async function parseLocalizableStrings(d, opts, deps) {
  const {plist, fs, util, tempDir, zip, isEmpty, mergeDeep, findApps, APP_EXT} = deps;
  const {app, language = 'en', localizableStringsDir, stringFile, strictMode} = opts;
  if (!app) {
    const message = `Strings extraction is not supported if 'app' capability is not set`;
    if (strictMode) {
      throw new Error(message);
    }
    d.log.info(message);
    return {};
  }

  let bundleRoot = app;
  const isArchive = (await fs.stat(app)).isFile();
  let tmpRoot;
  try {
    if (isArchive) {
      tmpRoot = await tempDir.openDir();
      d.log.info(`Extracting '${app}' into a temporary location to parse its resources`);
      await zip.extractAllTo(app, tmpRoot);
      const relativeBundleRoot = (await findApps(tmpRoot, [APP_EXT]))[0];
      d.log.info(`Selecting '${relativeBundleRoot}'`);
      bundleRoot = path.join(tmpRoot, relativeBundleRoot);
    }

    let lprojRoot;
    for (const subfolder of [`${language}.lproj`, localizableStringsDir, ''].filter(
      (x) => typeof x === 'string',
    )) {
      lprojRoot = path.resolve(bundleRoot, subfolder);
      if (await fs.exists(lprojRoot)) {
        break;
      }
      const message = `No '${lprojRoot}' resources folder has been found`;
      if (strictMode) {
        throw new Error(message);
      }
      d.log.debug(message);
    }
    if (!lprojRoot) {
      return {};
    }

    d.log.info(`Retrieving resource strings from '${lprojRoot}'`);
    const resourcePaths = [];
    if (stringFile) {
      const dstPath = path.resolve(lprojRoot, stringFile);
      if (await fs.exists(dstPath)) {
        resourcePaths.push(dstPath);
      } else {
        const message = `No '${dstPath}' resource file has been found for '${app}'`;
        if (strictMode) {
          throw new Error(message);
        }
        d.log.info(message);
      }
    }

    if (resourcePaths.length === 0 && lprojRoot && (await fs.exists(lprojRoot))) {
      const resourceFiles = (await fs.readdir(lprojRoot))
        .filter((name) => [STRINGS_RESOURCE, STRINGSDICT_RESOURCE].some((x) => name.endsWith(x)))
        .map((name) => path.resolve(lprojRoot, name));
      resourcePaths.push(...resourceFiles);
    }
    d.log.info(`Got ${util.pluralize('resource file', resourcePaths.length, true)} in '${lprojRoot}'`);

    if (isEmpty(resourcePaths)) {
      return {};
    }

    const resultStrings = {};
    const toAbsolutePath = (p) => (path.isAbsolute(p) ? p : path.resolve(process.cwd(), p));
    for (const resourcePath of resourcePaths) {
      if (!util.isSubPath(toAbsolutePath(resourcePath), toAbsolutePath(bundleRoot))) {
        throw new Error(`'${resourcePath}' is expected to be located under '${bundleRoot}'`);
      }
      try {
        const data = await readResource(resourcePath, plist);
        d.log.debug(
          `Parsed ${util.pluralize('string', Object.keys(data).length, true)} from '${resourcePath}'`,
        );
        mergeDeep(resultStrings, data);
      } catch (e) {
        d.log.warn(`Cannot parse '${resourcePath}' resource. Original error: ${e.message}`);
      }
    }

    d.log.info(
      `Retrieved ${util.pluralize('string', Object.keys(resultStrings).length, true)} from '${lprojRoot}'`,
    );
    return resultStrings;
  } finally {
    if (tmpRoot) {
      await fs.rimraf(tmpRoot);
    }
  }
}

export const apps = {
  async sendMemoryWarning(d, a, load) {
    const [guards, utils, {errors}] = await Promise.all([
      load('commands/helpers/guards.js'),
      load('utils/index.js'),
      load('npm:appium/driver.js'),
    ]);
    const {requireRealDevice} = guards;
    const {escapeRegExp, isEmpty} = utils;
    const device = requireRealDevice(d, 'Memory warning simulation');
    const appInfos = await device.devicectl.listApps(a.bundleId);
    if (isEmpty(appInfos)) {
      throw new errors.InvalidArgumentError(
        `The application identified by ${a.bundleId} cannot be found on the device. Is it installed?`,
      );
    }

    const pattern = new RegExp(`^${escapeRegExp(appInfos[0].url)}[^/]+$`);
    const pids = (await device.devicectl.listProcesses())
      .filter(({executable}) => pattern.test(executable))
      .map(({processIdentifier}) => processIdentifier);
    if (isEmpty(pids)) {
      throw new errors.InvalidArgumentError(
        `The application identified by ${a.bundleId} must be running in order to simulate the Low Memory warning`,
      );
    }
    d.log.info(`Emulating Low Memory warning for the process id ${pids[0]}, bundle id ${a.bundleId}`);
    await device.devicectl.sendMemoryWarning(pids[0]);
  },

  async getAppStrings(d, a, load) {
    const [support, utils, appHelpers, constants] = await Promise.all([
      load('npm:appium/support.js'),
      load('utils/index.js'),
      load('commands/helpers/app.js'),
      load('commands/constants.js'),
    ]);
    const {plist, fs, util, tempDir, zip} = support;
    const {isEmpty, mergeDeep} = utils;
    const {findApps} = appHelpers;
    const {APP_EXT} = constants;
    const {language, stringFile = null} = a;
    d.log.debug(`Getting strings for language '${language}' and string file '${stringFile}'`);
    return await parseLocalizableStrings(
      d,
      {
        ...d.opts,
        app:
          d.opts.app ??
          (d.isSimulator() && d.opts.bundleId
            ? await d.device.getAppContainer(d.opts.bundleId, 'app')
            : undefined),
        language,
        stringFile: stringFile ?? undefined,
        strictMode: true,
      },
      {plist, fs, util, tempDir, zip, isEmpty, mergeDeep, findApps, APP_EXT},
    );
  },

  async killApp(d, a, load) {
    const {requireRealDevice} = await load('commands/helpers/guards.js');
    return await requireRealDevice(d, 'Killing app').terminateApp(a.bundleId);
  },

  async listApps(d, a, load) {
    const [guards, proxyClient] = await Promise.all([
      load('commands/helpers/guards.js'),
      load('device/installation-proxy-client.js'),
    ]);
    const {requireRealDevice} = guards;
    const {InstallationProxyClient} = proxyClient;
    const device = requireRealDevice(d, 'Listing apps');
    const {applicationType = 'User', returnAttributes} = a;
    const client = await InstallationProxyClient.create(device.udid, {
      facade: d.remoteXPCFacade,
      logger: d.log,
    });
    try {
      return await client.listApplications({applicationType, returnAttributes});
    } finally {
      await client.close();
    }
  },

  async clearApp(d, a, load) {
    const {errors} = await load('npm:appium/driver.js');
    if (d.isRealDevice()) {
      throw new errors.NotImplementedError(
        `This extension is only supported on simulators. ` +
          `The only known way to clear app data on real devices ` +
          `would be to uninstall the app then perform a fresh install of it.`,
      );
    }
    const {fs, util} = await load('npm:appium/support.js');
    const simulator = d.device;
    const dataRoot = await simulator.getAppContainer(a.bundleId, 'data');
    d.log.debug(`Got the data container root of ${a.bundleId} at '${dataRoot}'`);
    if (!(await fs.exists(dataRoot))) {
      return false;
    }

    await d.proxyCommand('/wda/apps/terminate', 'POST', {bundleId: a.bundleId});
    const items = (await fs.readdir(dataRoot)).filter((item) => item !== CONTAINER_METADATA_FILE);
    if (!items.length) {
      return false;
    }

    await Promise.all(items.map((item) => fs.rimraf(path.join(dataRoot, item))));
    d.log.info(
      `Cleaned up ${util.pluralize('item', items.length, true)} from ${a.bundleId}'s data container`,
    );
    return true;
  },
};
