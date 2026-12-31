# BiDi comparison with Appium 4.2.0

The [comparison runner](../tools/compare-bidi.mjs) sends one scenario per entry to each server in order, using the same [Fake application](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/fake-driver/test/fixtures/app.xml). Both servers run locally, one at a time. The reference uses Appium 4.2.0 with @appium/fake-driver 7.1.1. Hemium runs its native Fake driver. [Reproduce this comparison](../CONTRIBUTING.md#client-integration).

| Scope | Cases | Matching successes | Both unsupported | Other matching errors | Different |
| --- | ---: | ---: | ---: | ---: | ---: |
| core | 67 | 3 | 51 | 0 | 13 |
| fake | 4 | 4 | 0 | 0 | 0 |

A matching result applies to the sampled input and session state only. A shared unsupported response does not demonstrate a working command. No device driver, plugin or other configuration is measured here.

The runner validates reply IDs and success or error envelopes. It compares normalized success values or the WebDriver error code. It checks readiness and the presence of a status message, maps dynamic IDs and reuses each server’s IDs for cleanup. Event timing, error messages and stack traces are outside this comparison.

Hemium supports additional session, user context and tab operations. On navigation it returns a navigation identifier and URL. The Appium Fake driver updates the URL and returns an empty object.

## Core BiDi

| Request | Appium | Hemium | Comparison |
| --- | --- | --- | --- |
| `session.status` | success | success | Same value |
| `session.new` | unknown method | success | **Different** |
| `session.end` | unknown method | success | **Different** |
| `session.subscribe` | success | success | Same value |
| `session.unsubscribe` | success | success | Same value |
| `browser.close` | unknown method | unknown method | Both unsupported |
| `browser.createUserContext` | unknown method | success | **Different** |
| `browser.getClientWindows` | unknown method | unknown method | Both unsupported |
| `browser.getUserContexts` | unknown method | success | **Different** |
| `browser.removeUserContext` | unknown method | success | **Different** |
| `browser.setClientWindowState` | unknown method | unknown method | Both unsupported |
| `browser.setDownloadBehavior` | unknown method | unknown method | Both unsupported |
| `browsingContext.activate` | unknown method | success | **Different** |
| `browsingContext.captureScreenshot` | unknown method | unknown method | Both unsupported |
| `browsingContext.close` | unknown method | success | **Different** |
| `browsingContext.create` | unknown method | success | **Different** |
| `browsingContext.getTree` | unknown method | success | **Different** |
| `browsingContext.handleUserPrompt` | unknown method | unknown method | Both unsupported |
| `browsingContext.locateNodes` | unknown method | unknown method | Both unsupported |
| `browsingContext.navigate` | success | success | **Different** |
| `browsingContext.print` | unknown method | unknown method | Both unsupported |
| `browsingContext.reload` | unknown method | success | **Different** |
| `browsingContext.setBypassCSP` | unknown method | unknown method | Both unsupported |
| `browsingContext.setViewport` | unknown method | success | **Different** |
| `browsingContext.startScreencast` | unknown method | unknown method | Both unsupported |
| `browsingContext.stopScreencast` | unknown method | unknown method | Both unsupported |
| `browsingContext.traverseHistory` | unknown method | success | **Different** |
| `emulation.setForcedColorsModeThemeOverride` | unknown method | unknown method | Both unsupported |
| `emulation.setGeolocationOverride` | unknown method | unknown method | Both unsupported |
| `emulation.setLocaleOverride` | unknown method | unknown method | Both unsupported |
| `emulation.setMediaFeaturesOverride` | unknown method | unknown method | Both unsupported |
| `emulation.setNetworkConditions` | unknown method | unknown method | Both unsupported |
| `emulation.setScreenSettingsOverride` | unknown method | unknown method | Both unsupported |
| `emulation.setScreenOrientationOverride` | unknown method | unknown method | Both unsupported |
| `emulation.setUserAgentOverride` | unknown method | unknown method | Both unsupported |
| `emulation.setViewportMetaOverride` | unknown method | unknown method | Both unsupported |
| `emulation.setScriptingEnabled` | unknown method | unknown method | Both unsupported |
| `emulation.setScrollbarTypeOverride` | unknown method | unknown method | Both unsupported |
| `emulation.setTimezoneOverride` | unknown method | unknown method | Both unsupported |
| `emulation.setTouchOverride` | unknown method | unknown method | Both unsupported |
| `network.addDataCollector` | unknown method | unknown method | Both unsupported |
| `network.addIntercept` | unknown method | unknown method | Both unsupported |
| `network.continueRequest` | unknown method | unknown method | Both unsupported |
| `network.continueResponse` | unknown method | unknown method | Both unsupported |
| `network.continueWithAuth` | unknown method | unknown method | Both unsupported |
| `network.disownData` | unknown method | unknown method | Both unsupported |
| `network.failRequest` | unknown method | unknown method | Both unsupported |
| `network.getData` | unknown method | unknown method | Both unsupported |
| `network.provideResponse` | unknown method | unknown method | Both unsupported |
| `network.removeDataCollector` | unknown method | unknown method | Both unsupported |
| `network.removeIntercept` | unknown method | unknown method | Both unsupported |
| `network.setCacheBehavior` | unknown method | unknown method | Both unsupported |
| `network.setExtraHeaders` | unknown method | unknown method | Both unsupported |
| `script.addPreloadScript` | unknown method | unknown method | Both unsupported |
| `script.callFunction` | unknown method | unknown method | Both unsupported |
| `script.disown` | unknown method | unknown method | Both unsupported |
| `script.evaluate` | unknown method | unknown method | Both unsupported |
| `script.getRealms` | unknown method | unknown method | Both unsupported |
| `script.removePreloadScript` | unknown method | unknown method | Both unsupported |
| `storage.getCookies` | unknown method | unknown method | Both unsupported |
| `storage.setCookie` | unknown method | unknown method | Both unsupported |
| `storage.deleteCookies` | unknown method | unknown method | Both unsupported |
| `input.performActions` | unknown method | unknown method | Both unsupported |
| `input.releaseActions` | unknown method | unknown method | Both unsupported |
| `input.setFiles` | unknown method | unknown method | Both unsupported |
| `webExtension.install` | unknown method | unknown method | Both unsupported |
| `webExtension.uninstall` | unknown method | unknown method | Both unsupported |

## Fake driver BiDi

| Request | Appium | Hemium | Comparison |
| --- | --- | --- | --- |
| `appium:fake.getFakeThing` | success | success | Same value |
| `appium:fake.setFakeThing` | success | success | Same value |
| `appium:fake.doSomeMath` | success | success | Same value |
| `appium:fake.doSomeMath2` | success | success | Same value |
