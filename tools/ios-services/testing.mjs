// Adapted from appium-xcuitest-driver 13.17.10 (Apache-2.0). See NOTICE.
import {bindings} from './bindings.mjs';

// xctest
async function xctest(load) {
  const {errors} = await load('npm:appium/driver.js');
  const {logger} = await load('npm:appium/support.js');
  const {XCTestClient} = await load('device/xctest-client.js');

  const XCTEST_TIMEOUT = 360000; // 6 minute timeout
  const xctestLog = logger.getLogger('XCTest');
  async function mobileRunXCTest(
    testRunnerBundleId,
    appUnderTestBundleId,
    xcTestBundleId,
    args = [],
    testType = 'ui',
    env,
    timeout = XCTEST_TIMEOUT,
  ) {
    return await XCTestClient.fromDriver(this).run({
      testRunnerBundleId,
      appUnderTestBundleId,
      xcTestBundleId,
      args,
      testType,
      env,
      timeout,
    });
  }
  async function mobileInstallXCTestBundle(xctestApp) {
    if (typeof xctestApp !== 'string') {
      throw new errors.InvalidArgumentError(
        `'xctestApp' is a required parameter for 'installXCTestBundle' and ` +
          `must be a string. Found '${String(xctestApp)}'`,
      );
    }
    xctestLog.info(`Installing bundle '${xctestApp}'`);
    XCTestClient.fromDriver(this).assertRealDeviceRemoteXpc();
    if (isBareXCTestBundle(xctestApp)) {
      throw new Error(
        'Bare .xctest bundles cannot be installed; provide the runner .app or .ipa that contains it.',
      );
    }
    await this.remoteXPCFacade.assertTunnelTier('XCTest');
    await this.installApp(xctestApp);
  }
  async function mobileListXCTestBundles() {
    return await XCTestClient.fromDriver(this).listBundles();
  }
  function isBareXCTestBundle(xctestApp) {
    let bundlePath = xctestApp;
    try {
      const url = new URL(xctestApp);
      if (['http:', 'https:'].includes(url.protocol)) {
        bundlePath = url.pathname;
      }
    } catch {}
    const trimmedPath = bundlePath.replace(/[/\\]+$/, '');
    return trimmedPath.toLowerCase().endsWith('.xctest');
  }
  return {
    runXCTest: (d, a) =>
      mobileRunXCTest.call(
        d,
        a.testRunnerBundleId,
        a.appUnderTestBundleId,
        a.xctestBundleId,
        a.args,
        a.testType,
        a.env,
        a.timeout,
      ),
    installXCTestBundle: (d, a) => mobileInstallXCTestBundle.call(d, a.xctestApp),
    listXCTestBundles: (d, a) => mobileListXCTestBundles.call(d),
  };
}

// certificate
async function certificate(load) {
  const {default: http} = await import('node:http');
  const {default: path} = await import('node:path');
  const {setTimeout: delay} = await import('node:timers/promises');
  const {fs, plist, tempDir, util, net} = await load('npm:appium/support.js');
  const {retryInterval, retry, waitForCondition} = await load('npm:asyncbox');
  const {exec} = await load('npm:teen_process');
  const {CertificateClient} = await load('device/certificate-client.js');
  const {isEmpty} = await load('utils/index.js');
  const {requireRealDevice} = await load('commands/helpers/guards.js');

  const CONFIG_EXTENSION = 'mobileconfig';
  const HOST_PORT_RANGE = [38200, 38299];
  const TMPSERVER_STARTUP_TIMEOUT = 5000;
  const Settings = /** @type {const} */ {
    General: {
      type: 'accessibility id',
      value: 'General',
    },
    Profile: {
      type: '-ios predicate string',
      value: `name BEGINSWITH 'Profile'`,
    },
    About: {
      type: 'accessibility id',
      value: 'About',
    },
    Certificate_Trust_Settings: {
      type: 'accessibility id',
      value: 'Certificate Trust Settings',
    },
  };
  const Button = /** @type {const} */ {
    Install: {
      type: 'accessibility id',
      value: 'Install',
    },
    Allow: {
      type: 'accessibility id',
      value: 'Allow',
    },
    Done: {
      type: 'accessibility id',
      value: 'Done',
    },
    Return_to_Settings: {
      type: 'accessibility id',
      value: 'Return to Settings',
    },
  };
  const Alert = /** @type {const} */ {
    Install: {
      type: '-ios class chain',
      value:
        "**/XCUIElementTypeAny[`type == 'XCUIElementTypeAlert' OR type == 'XCUIElementTypeSheet'`]/**/XCUIElementTypeButton[`label == 'Install'`]",
    },
  };
  const LIBRE_SSL_PATTERN = /\/CN=([^\/]+)/;
  const OPEN_SSL_PATTERN = /,\sCN\s=\s([^,]+)/;
  function parseCommonName(stringCertificate) {
    for (const r of [LIBRE_SSL_PATTERN, OPEN_SSL_PATTERN]) {
      const match = r.exec(stringCertificate);
      if (match?.[1]) {
        return match[1];
      }
    }
    throw new Error(`There is no common name value in '${stringCertificate}' output`);
  }
  async function mobileInstallCertificate(content, commonName, isRoot = true) {
    if (isEmpty(content)) {
      throw new Error('Certificate content should not be empty');
    }
    if (this.isSimulator()) {
      try {
        await this.device.addCertificate(Buffer.from(content, 'base64').toString(), {isRoot});
        return;
      } catch (e) {
        this.log.debug(e);
        this.log.info(
          `The certificate cannot be installed via CLI. ` + `Falling back to UI-based deployment`,
        );
      }
    } else {
      return await withCertificateClient(this, (client) =>
        client.installCertificate({payload: Buffer.from(content, 'base64')}),
      );
    }
    const tmpRoot = await tempDir.openDir();
    const tmpPort = await net.getFreePort({port: HOST_PORT_RANGE});
    const configName = `appium.${CONFIG_EXTENSION}`;
    const configPath = path.resolve(tmpRoot, configName);
    const tmpServer = http.createServer(async function (_, res) {
      const configFile = await fs.readFile(configPath);
      res.end(configFile);
    });
    try {
      const certBuffer = Buffer.from(content, 'base64');
      const cn = commonName || (await extractCommonName(certBuffer));
      const mobileConfig = toMobileConfig(certBuffer, cn);
      try {
        await plist.updatePlistFile(configPath, mobileConfig, false, false);
      } catch (err) {
        throw new Error(
          `Cannot store the generated config as '${configPath}'. ` + `Original error: ${err.message}`,
          {
            cause: err,
          },
        );
      }
      try {
        const host = '127.0.0.1';
        const certUrl = `http://${host}:${tmpPort}/${configName}`;
        tmpServer.listen(tmpPort, host);
        try {
          await waitForCondition(
            async () => {
              try {
                return (await net.checkPortStatus(tmpPort, {host})) === 'open';
              } catch {
                return false;
              }
            },
            {
              waitMs: TMPSERVER_STARTUP_TIMEOUT,
              intervalMs: 300,
            },
          );
          this.log.debug(`The temporary web server is running at http://${host}:${tmpPort}`);
        } catch {
          throw new Error(`The temporary web server cannot be started at http://${host}:${tmpPort}.`);
        }
        await this.device.openUrl(certUrl);
        let isCertAlreadyInstalled = false;
        const platformVersion = this.opts.platformVersion ?? '';
        if (util.compareVersions(platformVersion, '>=', '12.2')) {
          if (await installPost122Certificate(this, cn)) {
            await clickElement(this, Settings.Profile);
            await trustCertificateInPreferences(this, cn);
          } else {
            isCertAlreadyInstalled = true;
          }
        } else {
          if (await installPre122Certificate(this)) {
            await clickElement(this, Button.Return_to_Settings);
            await trustCertificateInPreferences(this, cn);
          } else {
            isCertAlreadyInstalled = true;
          }
        }
        if (isCertAlreadyInstalled) {
          this.log.info(`It looks like the '${cn}' certificate has been already added to the CA root`);
        }
      } finally {
        if (this.opts.bundleId) {
          try {
            await this.activateApp(this.opts.bundleId);
          } catch (e) {
            this.log.warn(
              `Cannot restore the application '${this.opts.bundleId}'. Original error: ${e.message}`,
            );
          }
        }
      }
      return (await util.toInMemoryBase64(configPath)).toString();
    } finally {
      tmpServer.close();
      await fs.rimraf(tmpRoot);
    }
  }
  async function mobileRemoveCertificate(name) {
    requireRealDevice(this, 'Removing certificate');
    return await withCertificateClient(this, async (client) => client.removeCertificate(name));
  }
  async function mobileListCertificates() {
    requireRealDevice(this, 'Listing certificates');
    return await withCertificateClient(this, async (client) => client.listCertificates());
  }
  async function withCertificateClient(driver, operation) {
    let client = null;
    try {
      if (!driver.opts.udid) {
        throw new Error('udid capability is required');
      }
      client = await CertificateClient.create(driver.opts.udid, driver.log, driver.remoteXPCFacade);
      return await operation(client);
    } finally {
      if (client) {
        await client.close();
      }
    }
  }
  async function extractCommonName(certBuffer) {
    const tempCert = await tempDir.open({
      prefix: 'cert',
      suffix: '.cer',
    });
    try {
      await fs.writeFile(tempCert.path, certBuffer);
      const {stdout} = await exec('openssl', ['x509', '-noout', '-subject', '-in', tempCert.path]);
      return parseCommonName(stdout);
    } catch (err) {
      throw new Error(
        `Cannot parse common name value from the certificate. Is it valid and base64-encoded? ` +
          `Original error: ${err.message}`,
        {cause: err},
      );
    } finally {
      await fs.rimraf(tempCert.path);
    }
  }
  function toMobileConfig(certBuffer, commonName) {
    const getUUID = () => util.uuidV4().toUpperCase();
    const contentUuid = getUUID();
    return {
      PayloadContent: [
        {
          PayloadCertificateFileName: `${commonName}.cer`,
          PayloadContent: certBuffer,
          PayloadDescription: 'Adds a CA root certificate',
          PayloadDisplayName: commonName,
          PayloadIdentifier: `com.apple.security.root.${contentUuid}`,
          PayloadType: 'com.apple.security.root',
          PayloadUUID: contentUuid,
          PayloadVersion: 1,
        },
      ],
      PayloadDisplayName: commonName,
      PayloadIdentifier: `org.hemium.${getUUID()}`,
      PayloadRemovalDisallowed: false,
      PayloadType: 'Configuration',
      PayloadUUID: getUUID(),
      PayloadVersion: 1,
    };
  }
  async function clickElement(driver, locator, options = {}) {
    const {timeout = 5000, skipIfInvisible = false} = options;
    const lookupDelay = 500;
    let element;
    try {
      element = await retryInterval(timeout < lookupDelay ? 1 : timeout / lookupDelay, lookupDelay, () =>
        driver.findNativeElementOrElements(locator.type, locator.value, false),
      );
    } catch {
      if (skipIfInvisible) {
        return false;
      }
      throw new Error(`Cannot find ${JSON.stringify(locator)} within ${timeout}ms timeout`);
    }
    if (!element) {
      if (skipIfInvisible) {
        return false;
      }
      throw new Error(`Cannot find ${JSON.stringify(locator)} within ${timeout}ms timeout`);
    }
    await driver.nativeClick(element);
    return true;
  }
  async function installPre122Certificate(driver) {
    await clickElement(driver, Button.Allow, {
      timeout: 15000,
    });
    await delay(2000);
    if (
      !(await clickElement(driver, Button.Install, {
        skipIfInvisible: true,
      }))
    ) {
      return false;
    }
    await delay(1500);
    await clickElement(driver, Button.Install);
    await clickElement(driver, Alert.Install);
    await clickElement(driver, Button.Done);
    return true;
  }
  async function trustCertificateInPreferences(driver, name) {
    await clickElement(driver, Settings.General);
    await clickElement(driver, Settings.About);
    const switchLocator = {
      type: '-ios class chain',
      value: `**/XCUIElementTypeCell[\`label == '${name}'\`]/**/XCUIElementTypeSwitch`,
    };
    await retry(5, async () => {
      const tableEl = await driver.findNativeElementOrElements('class name', 'XCUIElementTypeTable', false);
      await driver.mobileSwipe('up', undefined, tableEl);
      await clickElement(driver, Settings.Certificate_Trust_Settings, {
        timeout: 500,
      });
      await driver.findNativeElementOrElements(switchLocator.type, switchLocator.value, false);
    });
    if (
      await clickElement(
        driver,
        {
          type: switchLocator.type,
          value: `${switchLocator.value}[\`value == '0'\`]`,
        },
        {
          timeout: 1000,
          skipIfInvisible: true,
        },
      )
    ) {
      await driver.postAcceptAlert();
    }
  }
  async function installPost122Certificate(driver, name) {
    await clickElement(driver, Button.Allow, {
      timeout: 15000,
    });
    await delay(2000);
    await driver.postAcceptAlert();
    await driver.activateApp('com.apple.Preferences');
    await clickElement(driver, Settings.General);
    await clickElement(driver, Settings.Profile);
    let isCertFound = false;
    for (let swipeNum = 0; swipeNum < 5; ++swipeNum) {
      if (
        await clickElement(
          driver,
          {
            type: '-ios class chain',
            value: `**/XCUIElementTypeCell[\`label == '${name}'\`]`,
          },
          {
            timeout: 500,
            skipIfInvisible: true,
          },
        )
      ) {
        isCertFound = true;
        break;
      }
      const tableEl = await driver.findNativeElementOrElements('class name', 'XCUIElementTypeTable', false);
      await driver.mobileSwipe('up', undefined, tableEl);
    }
    if (!isCertFound) {
      throw new Error(`'${name}' cannot be found in the certificates list`);
    }
    if (
      !(await clickElement(driver, Button.Install, {
        skipIfInvisible: true,
      }))
    ) {
      return false;
    }
    await delay(1500);
    await clickElement(driver, Button.Install);
    await clickElement(driver, Alert.Install);
    await clickElement(driver, Button.Done);
    return true;
  }
  return {
    installCertificate: (d, a) => mobileInstallCertificate.call(d, a.content, a.commonName, a.isRoot),
    removeCertificate: (d, a) => mobileRemoveCertificate.call(d, a.name),
    listCertificates: (d, a) => mobileListCertificates.call(d),
  };
}

export const testing = {
  ...bindings(xctest, ['runXCTest', 'installXCTestBundle', 'listXCTestBundles']),
  ...bindings(certificate, ['installCertificate', 'removeCertificate', 'listCertificates']),
};
