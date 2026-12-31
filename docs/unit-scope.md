# Scope of the original unit tests

**2284 of 2533 original test declarations (90.2%) fall inside the selected source ranges.**

A declaration is a direct `it()` or `test()` call in the 170 unit specs of [Appium 4.2.0](https://github.com/appium/appium/tree/2d6de5e09b2faf968e8ff7f733388845f205b5c7). The [parser](../tools/unit-scope.mjs) counts the call once when the [unit runner](unit-results.md) loaded its entire line range, including its callback. A loop may register many cases from a single call. Skipped declarations and calls in conditional branches are included. Some specs also import external helpers.

This measures source selection only. It cannot establish a pass rate, runtime coverage or feature parity. See the [original runtime results](unit-results.md), [HTTP comparison](fake-http.md) and [BiDi comparison](fake-bidi.md) for separate measurements.

| Package | Selected | Outside selection | Total |
| --- | ---: | ---: | ---: |
| appium | 801 | 119 | 920 |
| archward | 48 | 0 | 48 |
| base-driver | 481 | 7 | 488 |
| base-plugin | 4 | 0 | 4 |
| docutils | 84 | 0 | 84 |
| driver-test-support | 8 | 0 | 8 |
| execute-driver-plugin | 22 | 61 | 83 |
| fake-driver | 57 | 0 | 57 |
| fake-plugin | 7 | 0 | 7 |
| http-server | 90 | 0 | 90 |
| images-plugin | 134 | 0 | 134 |
| logger | 51 | 0 | 51 |
| opencv | 4 | 1 | 5 |
| relaxed-caps-plugin | 9 | 0 | 9 |
| storage-plugin | 31 | 2 | 33 |
| strongbox | 39 | 0 | 39 |
| support | 358 | 59 | 417 |
| universal-xml-plugin | 56 | 0 | 56 |
| **All** | **2284** | **249** | **2533** |

## Files with remaining declarations

Each link opens the first declaration outside the selection. The count covers the entire file.

| Upstream file | Selected | Outside selection |
| --- | ---: | ---: |
| [`execute-driver-plugin/vm-host-binding.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/execute-driver-plugin/test/unit/vm-host-binding.spec.ts#L12-L16) | 0 | 34 |
| [`appium/appiumdriver.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/appiumdriver.spec.ts#L100-L120) | 35 | 33 |
| [`support/util.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/util.spec.ts#L147-L151) | 91 | 27 |
| [`appium/extension/manifest.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/manifest.spec.ts#L53-L57) | 16 | 25 |
| [`appium/extension/extension-config.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/extension-config.spec.ts#L210-L214) | 12 | 22 |
| [`execute-driver-plugin/plugin.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/execute-driver-plugin/test/unit/plugin.spec.ts#L115-L117) | 5 | 19 |
| [`appium/extension/driver-config.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/driver-config.spec.ts#L79-L82) | 17 | 14 |
| [`support/net.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/net.spec.ts#L91-L99) | 10 | 13 |
| [`appium/extension/plugin-config.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/plugin-config.spec.ts#L67-L70) | 7 | 10 |
| [`appium/utils/npm.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/utils/npm.spec.ts#L18-L28) | 48 | 8 |
| [`execute-driver-plugin/execute-child.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/execute-driver-plugin/test/unit/execute-child.spec.ts#L68-L72) | 1 | 8 |
| [`support/index.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/index.spec.ts#L17-L20) | 0 | 7 |
| [`support/internal/layering.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/internal/layering.spec.ts#L68-L72) | 0 | 5 |
| [`support/fs-mv.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/fs-mv.spec.ts#L83-L106) | 16 | 3 |
| [`appium/bootstrap/appium-initializer.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bootstrap/appium-initializer.spec.ts#L114-L139) | 15 | 2 |
| [`appium/schema/format-errors.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/schema/format-errors.spec.ts#L64-L73) | 3 | 2 |
| [`base-driver/basedriver/timeout.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/timeout.spec.ts#L247-L257) | 31 | 2 |
| [`support/fs.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/fs.spec.ts#L189-L191) | 30 | 2 |
| [`support/internal/http-upload.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/internal/http-upload.spec.ts#L251-L268) | 28 | 2 |
| [`appium/bootstrap/node-helpers.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bootstrap/node-helpers.spec.ts#L136-L154) | 9 | 1 |
| [`appium/extension/extension-command.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/extension-command.spec.ts#L68-L92) | 34 | 1 |
| [`appium/extension/import-paths.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/import-paths.spec.ts#L14-L67) | 0 | 1 |
| [`base-driver/basedriver/command-timeout.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/command-timeout.spec.ts#L57-L114) | 2 | 1 |
| [`base-driver/basedriver/device-settings.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/device-settings.spec.ts#L73-L99) | 11 | 1 |
| [`base-driver/basedriver/driver.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/driver.spec.ts#L35-L77) | 16 | 1 |
| [`base-driver/protocol/bidi-commands.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/protocol/bidi-commands.spec.ts#L12-L16) | 1 | 1 |
| [`base-driver/protocol/routes.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/protocol/routes.spec.ts#L20-L24) | 8 | 1 |
| [`opencv/opencv.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/opencv/test/unit/opencv.spec.ts#L45-L51) | 4 | 1 |
| [`storage-plugin/concurrent-upload.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/storage-plugin/test/unit/concurrent-upload.spec.ts#L43-L94) | 2 | 1 |
| [`storage-plugin/plugin.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/storage-plugin/test/unit/plugin.spec.ts#L178-L283) | 11 | 1 |

[Reproduce the report](../CONTRIBUTING.md#unit-test-scope) with TypeScript 6.0.3.
