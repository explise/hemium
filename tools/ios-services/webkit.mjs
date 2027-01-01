// Adapted from appium-xcuitest-driver 13.17.10 (Apache-2.0). See NOTICE.
import {bindings} from './bindings.mjs';

// automation-session
async function automation_session(load) {
  const {getScriptTimeoutMs} = await load('utils/index.js');
  const {WEBVIEW_BASE} = await load('commands/constants.js');
  const {requireSimulator, requireWebContext} = await load('commands/helpers/guards.js');

  async function mobileStartAutomationSession() {
    requireWebContext(this, 'Starting an automation session');
    requireSimulator(this, 'Starting an automation session');
    this._preAutomationSessionContext = this.curContext;
    const session = await this.remote.startAutomationSession();
    session.pageLoadTimeoutMs = this.pageLoadMs;
    session.scriptTimeoutMs = getScriptTimeoutMs(this.scriptTimeoutMs, this.opts.webviewAtomWaitTimeout);
    session.implicitWaitTimeoutMs = this.implicitWaitMs ?? 0;
  }
  async function mobileStopAutomationSession(closeAllWindows = true, restorePreviousContext = true) {
    if (!this._remote?.automationSession?.isStarted) {
      return;
    }
    const previousContext = this._preAutomationSessionContext;
    this._preAutomationSessionContext = null;
    await this.remote.stopAutomationSession({closeAllWindows});
    await this.stopRemote();
    if (!restorePreviousContext || !previousContext) {
      return;
    }
    try {
      const previousContextId = `${WEBVIEW_BASE}${previousContext}`;
      const stillExists = (await this.getContextsAndViews(false)).some(
        (context) => `${context.id}` === previousContextId,
      );
      if (stillExists) {
        await this.setContext(previousContext);
      }
    } catch (err) {
      this.log.info(`Could not switch back to the pre-automation-session context: ${err.message}`);
    }
  }
  return {
    startAutomationSession: (d, a) => mobileStartAutomationSession.call(d),
    stopAutomationSession: (d, a) =>
      mobileStopAutomationSession.call(d, a.closeAllWindows, a.restorePreviousContext),
  };
}

// web-native-bridge
async function web_native_bridge(load) {
  const {util} = await load('npm:appium/support.js');
  const {retryInterval} = await load('npm:asyncbox');
  const {SAFARI_BUNDLE_ID} = await load('device/safari-preferences.js');
  const {injectCalibrationOverlay, readCalibrationTaps, readViewportState, removeCalibrationOverlay} =
    await load('page-scripts/calibration.js');
  const {toProgram} = await load('page-scripts/serialize.js');
  const {isEmpty, toErrorMessage, withoutImplicitWait} = await load('utils/index.js');
  const {requireWebContext} = await load('commands/helpers/guards.js');

  const CALIBRATION_TAP_DELTA_PX = 7;
  const CALIBRATION_RETRIES = 6;
  const CALIBRATION_RETRY_INTERVAL_MS = 500;
  const CALIBRATION_TAP_READBACK_RETRIES = 10;
  const CALIBRATION_TAP_READBACK_INTERVAL_MS = 100;
  function fitAffineTransform(samples) {
    if (samples.length < 2) {
      throw new Error(
        `At least 2 calibration samples are required to fit a coordinates transform, got ${samples.length}`,
      );
    }
    const fitAxis = (nativeValues, webValues) => {
      const n = webValues.length;
      const webMean = webValues.reduce((sum, v) => sum + v, 0) / n;
      const nativeMean = nativeValues.reduce((sum, v) => sum + v, 0) / n;
      let numerator = 0;
      let denominator = 0;
      for (let i = 0; i < n; i++) {
        const webDelta = webValues[i] - webMean;
        numerator += webDelta * (nativeValues[i] - nativeMean);
        denominator += webDelta * webDelta;
      }
      if (denominator === 0) {
        throw new Error(
          'Cannot fit a coordinates transform: the calibration samples do not vary enough along this axis',
        );
      }
      const ratio = numerator / denominator;
      return {offset: nativeMean - ratio * webMean, ratio};
    };
    const xFit = fitAxis(
      samples.map((s) => s.native.x),
      samples.map((s) => s.web.x),
    );
    const yFit = fitAxis(
      samples.map((s) => s.native.y),
      samples.map((s) => s.web.y),
    );
    return {
      offsetX: xFit.offset,
      offsetY: yFit.offset,
      pixelRatioX: xFit.ratio,
      pixelRatioY: yFit.ratio,
    };
  }
  function viewportSignature(state) {
    const vv =
      `${state.visualViewportWidth}x${state.visualViewportHeight}` +
      `@${Math.round(state.visualViewportOffsetLeft)},${Math.round(state.visualViewportOffsetTop)}x${state.visualViewportScale}`;
    return `${state.orientation}:${state.innerWidth}x${state.innerHeight}:${state.isScrolledToTop ? 'top' : 'scrolled'}:${vv}`;
  }
  async function mobileCalibrateWebToRealCoordinatesTranslation() {
    requireWebContext(this, 'This API can only be called from a web context');
    const {data: result} = await getOrCreateWebviewCalibration.call(this, true);
    return {
      ...result,
      offsetX: Math.round(result.offsetX),
      offsetY: Math.round(result.offsetY),
    };
  }
  async function findWebviewRect() {
    let webview;
    try {
      webview = await this.findNativeElementOrElements('class name', 'XCUIElementTypeWebView', false);
    } catch {}
    if (!webview) {
      throw new Error(`No WebView found. Unable to calibrate web coordinates for native web tap.`);
    }
    webview = util.unwrapElement(webview);
    return await this.proxyCommand(`/element/${webview}/rect`, 'GET');
  }
  async function computeViewportSignature() {
    const state = await this.waitForAtom(this.remote.execute(toProgram(readViewportState)));
    const orientation = state.innerHeight >= state.innerWidth ? 'PORTRAIT' : 'LANDSCAPE';
    const {x, y, width, height} = await findWebviewRect.call(this);
    const {currentDisplayId} = this.settings.getSettings();
    return `${this.curContext ?? ''}::${viewportSignature({...state, orientation})}::${JSON.stringify([currentDisplayId ?? null, x, y, width, height])}`;
  }
  function isSafariContext() {
    const appId = this.curContext?.split('.')[0];
    const apps = this.remote.appDict;
    const app = apps[`PID:${appId}`];
    const owner = app?.isProxy && app.hostId ? apps[app.hostId] : app;
    return owner?.bundleId ? owner.bundleId === SAFARI_BUNDLE_ID : this.isSafari();
  }
  async function performCalibration() {
    const context = this.curContext;
    const frames = [...this.curWebFrames];
    let entry;
    let retryShift = 0;
    await retryInterval(CALIBRATION_RETRIES, CALIBRATION_RETRY_INTERVAL_MS, async () => {
      const rect = await findWebviewRect.call(this);
      const anchor = await getCalibrationAnchor.call(this, rect, retryShift);
      await this.waitForAtom(this.remote.execute(toProgram(injectCalibrationOverlay)));
      try {
        const samples = await collectCalibrationSamples.call(this, anchor);
        const data = fitAffineTransform(samples);
        const signature = await computeViewportSignature.call(this);
        entry = {signature, data};
      } catch (err) {
        if (err instanceof MissedCalibrationTap && anchor.maxShift > 0 && isSafariContext.call(this)) {
          retryShift = nextCalibrationShift(anchor.shift, anchor.maxShift, err.index);
        }
        throw err;
      } finally {
        try {
          await this.waitForAtom(this.remote.execute(toProgram(removeCalibrationOverlay)));
        } catch (err) {
          this.log.debug(`Failed to remove the calibration overlay: ${toErrorMessage(err)}`);
        }
        await restoreCalibrationFrames.call(this, context, frames);
      }
    });
    return entry;
  }
  async function getCalibrationAnchor(rect, retryShift) {
    const preferredY = await getCalibrationAnchorY.call(this, rect);
    const aboveKeyboard = preferredY < rect.y + rect.height / 2;
    const maxShift =
      aboveKeyboard && rect.width > rect.height
        ? Math.max(0, (preferredY - rect.y) / 2 - CALIBRATION_TAP_DELTA_PX)
        : 0;
    const shift = Math.min(retryShift, maxShift);
    return {x: rect.x + rect.width / 2, y: preferredY - shift, shift, maxShift};
  }
  function nextCalibrationShift(shift, maxShift, missedIndex) {
    if (shift >= maxShift) {
      return 0;
    }
    const spacing = 2 * CALIBRATION_TAP_DELTA_PX;
    return Math.min(maxShift, shift + (missedIndex === 0 ? 2 * spacing : spacing));
  }
  class MissedCalibrationTap extends Error {
    index;
    constructor(index) {
      super('The calibration overlay has not observed this tap yet');
      this.index = index;
    }
  }
  async function collectCalibrationSamples(anchor) {
    const samples = [];
    for (const [i, sign] of [-1, 1].entries()) {
      const nativeX = anchor.x + sign * CALIBRATION_TAP_DELTA_PX;
      const nativeY = anchor.y + sign * CALIBRATION_TAP_DELTA_PX;
      await this.mobileTap(nativeX, nativeY);
      const expectedCount = i + 1;
      const taps = await retryInterval(
        CALIBRATION_TAP_READBACK_RETRIES,
        CALIBRATION_TAP_READBACK_INTERVAL_MS,
        async () => {
          const result = await this.waitForAtom(this.remote.execute(toProgram(readCalibrationTaps)));
          if (!Array.isArray(result) || result.length < expectedCount) {
            throw new MissedCalibrationTap(i);
          }
          return result;
        },
      );
      const web = taps[expectedCount - 1];
      if (!web || !Number.isFinite(web.x) || !Number.isFinite(web.y)) {
        throw new Error('The calibration overlay did not observe the expected click event');
      }
      samples.push({native: {x: nativeX, y: nativeY}, web});
    }
    return samples;
  }
  async function restoreCalibrationFrames(context, frames) {
    if (frames.length && this.curContext === context && isEmpty(this.curWebFrames)) {
      try {
        await this.waitForAtom(this.remote.executeAtom('execute_script', ['return true;', []], frames));
        if (this.curContext === context && isEmpty(this.curWebFrames)) {
          this.curWebFrames = [...frames];
        }
      } catch (err) {
        this.log.debug(`Could not restore the frame after calibration: ${toErrorMessage(err)}`);
      }
    }
  }
  async function getCalibrationAnchorY(rect) {
    const centerX = rect.x + rect.width / 2;
    const centerY = rect.y + rect.height / 2;
    try {
      const keyboards = await withoutImplicitWait(this, () =>
        this.findNativeElementOrElements('class name', 'XCUIElementTypeKeyboard', true),
      );
      if (!keyboards.length) {
        return centerY;
      }
      const kb = await this.proxyCommand(`/element/${util.unwrapElement(keyboards[0])}/rect`, 'GET');
      const coversWebview =
        kb.x < centerX &&
        kb.x + kb.width > centerX &&
        kb.y > rect.y &&
        kb.y < rect.y + rect.height &&
        kb.y + kb.height / 2 > centerY;
      return coversWebview ? rect.y + (kb.y - rect.y) / 2 : centerY;
    } catch (err) {
      this.log.debug(`Could not look up the keyboard, calibrating at the center: ${toErrorMessage(err)}`);
      return centerY;
    }
  }
  async function getOrCreateWebviewCalibration(force = false) {
    return await withoutImplicitWait(this, async () => {
      if (!force) {
        const signature = await computeViewportSignature.call(this);
        if (this._webviewCalibrationCache?.signature === signature) {
          this.log.debug(`Reusing cached web-to-native calibration for signature '${signature}'`);
          return this._webviewCalibrationCache;
        }
      }
      this.log.debug('Fitting a new web-to-native coordinates calibration');
      this._webviewCalibrationCache = await performCalibration.call(this);
      return this._webviewCalibrationCache;
    });
  }
  return {
    calibrateWebToRealCoordinatesTranslation: (d, a) =>
      mobileCalibrateWebToRealCoordinatesTranslation.call(d),
  };
}

export const webkit = {
  ...bindings(automation_session, ['startAutomationSession', 'stopAutomationSession']),
  ...bindings(web_native_bridge, ['calibrateWebToRealCoordinatesTranslation']),
  async getContexts(d, {waitForWebviewMs = 0}) {
    const original = d.opts.fullContextList;
    d.opts.fullContextList = true;
    const deadline = Date.now() + (Number.parseInt(waitForWebviewMs, 10) || 0);
    try {
      let contexts;
      do {
        contexts = await d.getContexts();
        if (contexts.length >= 2) break;
      } while (Date.now() < deadline);
      return contexts;
    } finally {
      d.opts.fullContextList = original;
    }
  },
  async submit(d, {elementId}, load) {
    const {requireWebContext} = await load('commands/helpers/guards.js');
    requireWebContext(d);
    await d._webExecutionBackend.submit(elementId);
  },
  async updateSafariPreferences(d, {preferences}, load) {
    const {requireSimulator} = await load('commands/helpers/guards.js');
    await requireSimulator(d, 'Safari preferences').updateSafariSettings(preferences);
  },
};
