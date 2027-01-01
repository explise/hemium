// Adapted from appium-xcuitest-driver 13.17.10 (Apache-2.0). See NOTICE.
function requireSimulator(d, operation) {
  if (!d.isSimulator()) throw Error(operation + ' requires a simulator');
  return d.device;
}
function requireRealDevice(d, operation) {
  if (!d.isRealDevice()) throw Error(operation + ' requires a physical device');
}
async function invalidArgument(load, message) {
  const {errors} = await load('npm:appium/driver.js');
  return new errors.InvalidArgumentError(message);
}
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export const sim = {
  /** Enrolls/de-enrolls biometric authentication on a simulated device. */
  async enrollBiometric(d, a, load) {
    const isEnabled = a?.isEnabled ?? true;
    await requireSimulator(d, 'Biometric enrollment').enrollBiometric(Boolean(isEnabled));
  },

  /** Emulates a biometric match/non-match event on a simulated device. */
  async sendBiometricMatch(d, a, load) {
    const type = a?.type ?? 'touchId';
    const match = a?.match ?? true;
    await requireSimulator(d, 'Sending biometric match').sendBiometricMatch(Boolean(match), type);
  },

  /** Checks whether the biometric feature is currently enrolled on a simulated device. */
  async isBiometricEnrolled(d, a, load) {
    return await requireSimulator(d, 'Checking biometric enrollment').isBiometricEnrolled();
  },

  /** Clears keychains on a simulated device. */
  async clearKeychains(d, a, load) {
    await requireSimulator(d, 'Keychain modification').clearKeychains();
  },

  /** Reads the permission state for the given service and bundle id. */
  async getPermission(d, a, load) {
    const {bundleId, service} = a ?? {};
    if (!service) {
      throw new Error("The 'service' option is expected to be present");
    }
    const simulator = requireSimulator(d, 'Getting permission');
    return await simulator.getPermission(bundleId, String(service));
  },

  /** Simulates delivery of a remote push notification to a simulated device. */
  async pushNotification(d, a, load) {
    const {bundleId, payload} = a ?? {};
    const simulator = requireSimulator(d, 'Push notification');
    if (!bundleId) {
      throw await invalidArgument(load, "'bundleId' argument must be a valid bundle identifier string");
    }
    if (!isPlainObject(payload)) {
      throw await invalidArgument(
        load,
        `The 'payload' argument value must be a valid dictionary. Got ${JSON.stringify(payload)} instead`,
      );
    }
    if (!isPlainObject(payload.aps)) {
      throw await invalidArgument(
        load,
        `The 'payload.aps' value must be a valid dictionary. Got ${JSON.stringify(payload.aps)} instead`,
      );
    }
    await simulator.pushNotification({...payload, 'Simulator Target Bundle': bundleId});
  },

  /** Presses a HID button via the HID Indigo RemoteXPC service (real devices, iOS/tvOS 26+). */
  async performIndigoHidEvent(d, a, load) {
    const {name, page, usage, durationSeconds, pressCount} = a ?? {};
    requireRealDevice(d, 'perform IO HID event with HID Indigo RemoteXPC service');
    if (name === undefined && (page === undefined || usage === undefined)) {
      throw await invalidArgument(load, `Either 'name' or both 'page' and 'usage' must be provided`);
    }

    let holdSeconds;
    if (durationSeconds !== undefined) {
      holdSeconds = parseFloat(String(durationSeconds));
      if (Number.isNaN(holdSeconds)) {
        throw await invalidArgument(load, `'durationSeconds' argument must be a valid number`);
      }
    }

    let count;
    if (pressCount !== undefined) {
      count = parseInt(String(pressCount), 10);
      if (Number.isNaN(count)) {
        throw await invalidArgument(load, `'pressCount' argument must be a valid number`);
      }
    }

    const mod = await load('device/hid-indigo-client.js');
    const HidIndigoClient = mod?.HidIndigoClient ?? mod?.default?.HidIndigoClient ?? mod?.default;
    if (typeof HidIndigoClient !== 'function') {
      throw new Error('HidIndigoClient is not available in the pinned driver build');
    }
    const client = new HidIndigoClient(d.device.udid, d.remoteXPCFacade);
    if (name !== undefined) {
      await client.pressButtonByName(name, {holdSeconds, pressCount: count});
    } else {
      await client.pressButtonByPageAndUsage(page, usage, {holdSeconds, pressCount: count});
    }
  },

  /** Changes keyboard/language/locale settings on the currently booted simulator. */
  async configureLocalization(d, a, load) {
    const {keyboard, language, locale} = a ?? {};
    const localizationOptions = {locale, keyboard};
    if (language) {
      // avoid shutting down the WDA session while applying the language
      localizationOptions.language = {...language, skipSyncUiDialogTranslation: true};
    }
    return await requireSimulator(d, 'Localization configuration').configureLocalization(localizationOptions);
  },

  /** Shakes the simulated device. */
  async shake(d, a, load) {
    await requireSimulator(d, 'Shake device').shake();
  },
};
