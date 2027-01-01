// Adapted from appium-xcuitest-driver 13.17.10 (Apache-2.0). See NOTICE.
import path from 'node:path';

const CONTAINER_PATH_MARKER = '@';
// https://regex101.com/r/PLdB0G/2
const CONTAINER_PATH_PATTERN = new RegExp(`^${CONTAINER_PATH_MARKER}([^/]+)/(.*)`);
const CONTAINER_TYPE_SEPARATOR = ':';
const CONTAINER_DOCUMENTS_PATH = 'Documents';
const OBJECT_NOT_FOUND_ERROR_MESSAGE = 'OBJECT_NOT_FOUND';
// A link to the log folder of a Simulator, relative to its data root
const SIMULATOR_LOGS_PATH = 'Library/Logs';
const APP_BUNDLE_CONTAINER_TYPE = 'app';
// Identifies a data or a group container to the system
const CONTAINER_METADATA_NAME = '.com.apple.mobile_container_manager.metadata.plist';
// Apps expect these to exist, and the system does not recreate them on launch
const CONTAINER_STANDARD_FOLDERS = [
  'Documents',
  'Library',
  'Library/Caches',
  'Library/Preferences',
  'SystemData',
  'tmp',
];

const depsCache = new WeakMap();

async function getDeps(load) {
  let deps = depsCache.get(load);
  if (!deps) {
    deps = (async () => {
      const [driverMod, supportMod, afcMod, realDeviceMod, utilsMod] = await Promise.all([
        load('npm:appium/driver.js'),
        load('npm:appium/support.js'),
        load('device/afc-client.js'),
        load('device/real-device-management.js'),
        load('utils/index.js'),
      ]);
      const errors = driverMod.errors ?? driverMod.default?.errors;
      const support = supportMod.fs ? supportMod : (supportMod.default ?? supportMod);
      const afc = afcMod.AfcClient ? afcMod : (afcMod.default ?? afcMod);
      const realDevice =
        realDeviceMod.pullFile || realDeviceMod.pushFile
          ? realDeviceMod
          : (realDeviceMod.default ?? realDeviceMod);
      const utils = utilsMod.emptyFolder ? utilsMod : (utilsMod.default ?? utilsMod);
      return {
        errors,
        fs: support.fs,
        tempDir: support.tempDir,
        zip: support.zip,
        util: support.util,
        AfcClient: afc.AfcClient,
        realDevicePullFile: realDevice.pullFile,
        realDevicePullFolder: realDevice.pullFolder,
        realDevicePushFile: realDevice.pushFile,
        emptyFolder: utils.emptyFolder,
        isFolder: utils.isFolder,
        isLinkTo: utils.isLinkTo,
        isSameItem: utils.isSameItem,
        isSymlink: utils.isSymlink,
        resolveRealPath: utils.resolveRealPath,
        resolveWithinRoot: utils.resolveWithinRoot,
      };
    })();
    depsCache.set(load, deps);
  }
  return await deps;
}

async function parseContainerPath(d, deps, remotePath, containerRootSupplier, options = {}) {
  const match = CONTAINER_PATH_PATTERN.exec(remotePath);
  if (!match) {
    throw new Error(
      `It is expected that package identifier ` +
        `starts with '${CONTAINER_PATH_MARKER}' and is separated from the ` +
        `relative path with a single slash. '${remotePath}' is given instead`,
    );
  }
  const [, bundleIdMatch, relativePath] = match;
  let bundleId = bundleIdMatch;
  let containerType = null;
  const typeSeparatorPos = bundleId.indexOf(CONTAINER_TYPE_SEPARATOR);
  // We only consider container type exists if its length is greater than zero
  // not counting the colon
  if (typeSeparatorPos > 0) {
    if (typeSeparatorPos < bundleId.length - 1) {
      containerType = bundleId.substring(typeSeparatorPos + 1);
      d.log.debug(`Parsed container type: ${containerType}`);
    }
    // Always strip the colon and everything after it
    bundleId = bundleId.substring(0, typeSeparatorPos);
  }
  if (containerRootSupplier == null) {
    const pathInContainer = relativePath;
    return {bundleId, pathInContainer, containerType};
  }
  const containerRoot =
    typeof containerRootSupplier === 'function'
      ? await containerRootSupplier(bundleId, containerType)
      : containerRootSupplier;
  const pathInContainer = await deps.resolveWithinRoot(
    path.posix.resolve(containerRoot, relativePath),
    containerRoot,
    options,
  );
  return {bundleId, pathInContainer, containerType};
}

async function resetContainer(deps, containerRoot) {
  const folders = CONTAINER_STANDARD_FOLDERS.map((name) => path.join(containerRoot, name));
  const existence = await Promise.all(folders.map(deps.isFolder));
  await deps.emptyFolder(containerRoot, [CONTAINER_METADATA_NAME]);
  await Promise.all(folders.filter((_, idx) => existence[idx]).map((folder) => deps.fs.mkdirp(folder)));
}

function isDocumentsContainer(containerType) {
  return String(containerType ?? '').toLowerCase() === CONTAINER_DOCUMENTS_PATH.toLowerCase();
}

async function createAfcClient(d, deps, opts = {}) {
  const {bundleId, containerType} = opts;
  const udid = d.device.udid;
  const facade = d.remoteXPCFacade;
  if (bundleId) {
    const skipDocumentsCheck = d.settings.getSettings().skipDocumentsContainerCheck ?? false;
    return await deps.AfcClient.createForApp(udid, bundleId, facade, {
      containerType: containerType ?? null,
      skipDocumentsCheck,
    });
  }
  return await deps.AfcClient.createForDevice(udid, facade);
}

async function createService(d, deps, remotePath) {
  if (CONTAINER_PATH_PATTERN.test(remotePath)) {
    const {bundleId, pathInContainer, containerType} = await parseContainerPath(d, deps, remotePath);
    const client = await createAfcClient(d, deps, {bundleId, containerType});
    let relativePath = isDocumentsContainer(containerType)
      ? path.join(CONTAINER_DOCUMENTS_PATH, pathInContainer)
      : pathInContainer;
    // Ensure path starts with / for AFC operations
    if (!relativePath.startsWith('/')) {
      relativePath = `/${relativePath}`;
    }
    return {client, relativePath};
  }
  const client = await createAfcClient(d, deps, {});
  return {client, relativePath: remotePath};
}

async function pushFileToSimulator(d, deps, remotePath, base64Data) {
  const {fs, tempDir} = deps;
  const buffer = Buffer.from(base64Data, 'base64');
  const device = d.device;
  if (CONTAINER_PATH_PATTERN.test(remotePath)) {
    const {bundleId, pathInContainer: dstPath} = await parseContainerPath(
      d,
      deps,
      remotePath,
      async (appBundle, containerType) => await device.getAppContainer(appBundle, containerType ?? undefined),
    );
    d.log.info(
      `Parsed bundle identifier '${bundleId}' from '${remotePath}'. ` + `Will put the data into '${dstPath}'`,
    );
    if (!(await fs.exists(path.dirname(dstPath)))) {
      d.log.debug(`The destination folder '${path.dirname(dstPath)}' does not exist. Creating...`);
      await fs.mkdirp(path.dirname(dstPath));
    }
    await fs.writeFile(dstPath, buffer);
    return;
  }
  const dstFolder = await tempDir.openDir();
  const dstPath = path.resolve(dstFolder, path.basename(remotePath));
  try {
    await fs.writeFile(dstPath, buffer);
    await device.addMedia([dstPath]);
  } finally {
    await fs.rimraf(dstFolder);
  }
}

async function pushFileToRealDevice(d, deps, remotePath, base64Data) {
  const {client, relativePath} = await createService(d, deps, remotePath);
  try {
    await deps.realDevicePushFile(client, Buffer.from(base64Data, 'base64'), relativePath, {log: d.log});
  } catch (e) {
    d.log.debug(e instanceof Error ? e.stack : e);
    throw new Error(`Could not push the file to '${remotePath}'. Original error: ${e?.message}`, {cause: e});
  } finally {
    await client.close();
  }
}

async function pullFromSimulator(d, deps, remotePath, isFile) {
  const {fs, util, zip} = deps;
  let pathOnServer;
  const device = d.device;
  if (CONTAINER_PATH_PATTERN.test(remotePath)) {
    const {bundleId, pathInContainer: dstPath} = await parseContainerPath(
      d,
      deps,
      remotePath,
      async (appBundle, containerType) => await device.getAppContainer(appBundle, containerType ?? undefined),
    );
    d.log.info(
      `Parsed bundle identifier '${bundleId}' from '${remotePath}'. ` + `Will get the data from '${dstPath}'`,
    );
    pathOnServer = dstPath;
  } else {
    const simRoot = device.getDir();
    pathOnServer = await deps.resolveWithinRoot(path.posix.join(simRoot, remotePath), simRoot, {
      // Library/Logs of a Simulator is a link to its log folder
      linkedRoots: [device.getLogDir()],
    });
    if (pathOnServer === (await deps.resolveRealPath(simRoot))) {
      throw new deps.errors.InvalidArgumentError(`Refusing to pull the Simulator root '${simRoot}'`);
    }
    d.log.info(`Got the full item path: ${pathOnServer}`);
  }
  const found = isFile ? await fs.exists(pathOnServer) : await deps.isFolder(pathOnServer);
  if (!found) {
    throw d.log.errorWithException(
      `The remote ${isFile ? 'file' : 'folder'} at '${pathOnServer}' does not exist`,
    );
  }
  const buffer = isFile
    ? await util.toInMemoryBase64(pathOnServer)
    : await zip.toInMemoryZip(pathOnServer, {encodeToBase64: true});
  return buffer.toString();
}

async function pullFromRealDevice(d, deps, remotePath, isFile) {
  const {client, relativePath} = await createService(d, deps, remotePath);
  try {
    // Check if path is a directory
    const isDirectory = await client.isDirectory(relativePath);
    if (isFile && isDirectory) {
      throw new Error(`The requested path is not a file. Path: '${remotePath}'`);
    }
    if (!isFile && !isDirectory) {
      throw new Error(`The requested path is not a folder. Path: '${remotePath}'`);
    }
    return isDirectory
      ? (await deps.realDevicePullFolder(client, relativePath, {log: d.log})).toString()
      : (await deps.realDevicePullFile(client, relativePath, {log: d.log})).toString('base64');
  } finally {
    await client.close();
  }
}

async function deleteFromSimulator(d, deps, remotePath) {
  const {fs} = deps;
  let pathOnServer;
  // Path resolution drops the trailing slash, which limits the match to folders
  const isFolderRequired = remotePath.endsWith('/');
  const device = d.device;
  if (CONTAINER_PATH_PATTERN.test(remotePath)) {
    let containerRoot = '';
    const {
      bundleId,
      pathInContainer: dstPath,
      containerType,
    } = await parseContainerPath(
      d,
      deps,
      remotePath,
      async (appBundle, containerType) => {
        containerRoot = await device.getAppContainer(appBundle, containerType ?? undefined);
        return containerRoot;
      },
      {keepLink: true},
    );
    if (dstPath === (await deps.resolveRealPath(containerRoot))) {
      // Emptying the application bundle would only break the application
      const isAppBundle =
        (containerType ?? APP_BUNDLE_CONTAINER_TYPE).toLowerCase() === APP_BUNDLE_CONTAINER_TYPE;
      if (isAppBundle || !isFolderRequired) {
        throw new deps.errors.InvalidArgumentError(
          `Refusing to delete the application container root '${containerRoot}'`,
        );
      }
      d.log.info(`Deleting the content of the '${containerType}' container of '${bundleId}' at '${dstPath}'`);
      await resetContainer(deps, dstPath);
      return;
    }
    d.log.info(`Parsed bundle identifier '${bundleId}' from '${remotePath}'. '${dstPath}' will be deleted`);
    pathOnServer = dstPath;
  } else {
    const simRoot = device.getDir();
    const logDir = device.getLogDir();
    pathOnServer = await deps.resolveWithinRoot(path.posix.join(simRoot, remotePath), simRoot, {
      keepLink: true,
      linkedRoots: [logDir],
    });
    const realSimRoot = await deps.resolveRealPath(simRoot);
    if (pathOnServer === realSimRoot) {
      throw new deps.errors.InvalidArgumentError(`Refusing to delete the Simulator root '${simRoot}'`);
    }
    // Not compared as strings, because the file system may ignore the letter case
    const isLogsLink =
      (await deps.isSameItem(pathOnServer, path.posix.join(realSimRoot, SIMULATOR_LOGS_PATH))) &&
      (await deps.isLinkTo(pathOnServer, logDir));
    if (isFolderRequired && isLogsLink) {
      // Empty the log folder, so neither it nor the link to it gets lost
      d.log.info(`Deleting the content of '${logDir}'`);
      await deps.emptyFolder(logDir);
      return;
    }
    d.log.info(`Got the full path: ${pathOnServer}`);
  }
  // `exists` follows links, while a dangling link must still be deletable
  const isFound = isFolderRequired
    ? await deps.isFolder(pathOnServer)
    : (await fs.exists(pathOnServer)) || (await deps.isSymlink(pathOnServer));
  if (!isFound) {
    throw new deps.errors.InvalidArgumentError(`The remote path at '${pathOnServer}' does not exist`);
  }
  await fs.rimraf(pathOnServer);
}

async function deleteFromRealDevice(d, deps, remotePath) {
  const {client, relativePath} = await createService(d, deps, remotePath);
  try {
    await client.deleteDirectory(relativePath);
  } catch (e) {
    if ((e?.message ?? '').includes(OBJECT_NOT_FOUND_ERROR_MESSAGE)) {
      throw new Error(`Path '${remotePath}' does not exist on the device`, {cause: e});
    }
    throw e;
  } finally {
    await client.close();
  }
}

async function deleteFileOrFolder(d, deps, remotePath) {
  return d.isSimulator()
    ? await deleteFromSimulator(d, deps, remotePath)
    : await deleteFromRealDevice(d, deps, remotePath);
}

async function pushFile(d, a, load) {
  const deps = await getDeps(load);
  const remotePath = a.remotePath;
  if (remotePath.endsWith('/')) {
    throw new deps.errors.InvalidArgumentError(
      `It is expected that remote path points to a file and not to a folder. ` +
        `'${remotePath}' is given instead`,
    );
  }
  let b64StringData;
  if (Array.isArray(a.payload)) {
    // Some clients send a byte array encoding UTF-8 characters instead of a string
    b64StringData = Buffer.from(a.payload).toString('utf8');
  } else if (Buffer.isBuffer(a.payload)) {
    b64StringData = a.payload.toString('utf8');
  } else {
    b64StringData = a.payload;
  }
  return d.isSimulator()
    ? await pushFileToSimulator(d, deps, remotePath, b64StringData)
    : await pushFileToRealDevice(d, deps, remotePath, b64StringData);
}

async function pullFile(d, a, load) {
  const deps = await getDeps(load);
  const remotePath = a.remotePath;
  if (remotePath.endsWith('/')) {
    throw new deps.errors.InvalidArgumentError(
      `It is expected that remote path points to a file and not to a folder. ` +
        `'${remotePath}' is given instead`,
    );
  }
  return d.isSimulator()
    ? await pullFromSimulator(d, deps, remotePath, true)
    : await pullFromRealDevice(d, deps, remotePath, true);
}

async function pullFolder(d, a, load) {
  const deps = await getDeps(load);
  let remotePath = a.remotePath;
  if (!remotePath.endsWith('/')) {
    remotePath = `${remotePath}/`;
  }
  return d.isSimulator()
    ? await pullFromSimulator(d, deps, remotePath, false)
    : await pullFromRealDevice(d, deps, remotePath, false);
}

async function deleteFile(d, a, load) {
  const deps = await getDeps(load);
  const remotePath = a.remotePath;
  if (remotePath.endsWith('/')) {
    throw new deps.errors.InvalidArgumentError(
      `It is expected that remote path points to a file and not to a folder. ` +
        `'${remotePath}' is given instead`,
    );
  }
  await deleteFileOrFolder(d, deps, remotePath);
}

async function deleteFolder(d, a, load) {
  const deps = await getDeps(load);
  let remotePath = a.remotePath;
  if (!remotePath.endsWith('/')) {
    remotePath = `${remotePath}/`;
  }
  await deleteFileOrFolder(d, deps, remotePath);
}

export const files = {pushFile, pullFile, pullFolder, deleteFile, deleteFolder};
