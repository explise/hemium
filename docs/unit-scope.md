# Scope of the original unit tests

**2499 of 2533 original test declarations (98.7%) fall inside the selected source ranges.**

A declaration is a direct `it()` or `test()` call in the 170 unit specs of [Appium 4.2.0](https://github.com/appium/appium/tree/2d6de5e09b2faf968e8ff7f733388845f205b5c7). The [parser](../tools/unit-scope.mjs) counts the call once when the [unit runner](unit-results.md) loaded its entire line range, including its callback. A loop may register many cases from a single call. Skipped declarations and calls in conditional branches are included. Some specs also import external helpers.

This measures source selection only. It cannot establish a pass rate, runtime coverage or feature parity. See the [original runtime results](unit-results.md), [HTTP comparison](fake-http.md) and [BiDi comparison](fake-bidi.md) for separate measurements.

| Package | Selected | Outside selection | Total |
| --- | ---: | ---: | ---: |
| appium | 920 | 0 | 920 |
| archward | 48 | 0 | 48 |
| base-driver | 488 | 0 | 488 |
| base-plugin | 4 | 0 | 4 |
| docutils | 84 | 0 | 84 |
| driver-test-support | 8 | 0 | 8 |
| execute-driver-plugin | 49 | 34 | 83 |
| fake-driver | 57 | 0 | 57 |
| fake-plugin | 7 | 0 | 7 |
| http-server | 90 | 0 | 90 |
| images-plugin | 134 | 0 | 134 |
| logger | 51 | 0 | 51 |
| opencv | 5 | 0 | 5 |
| relaxed-caps-plugin | 9 | 0 | 9 |
| storage-plugin | 33 | 0 | 33 |
| strongbox | 39 | 0 | 39 |
| support | 417 | 0 | 417 |
| universal-xml-plugin | 56 | 0 | 56 |
| **All** | **2499** | **34** | **2533** |

## Files with remaining declarations

Each link opens the first declaration outside the selection. The count covers the entire file.

| Upstream file | Selected | Outside selection |
| --- | ---: | ---: |
| [`execute-driver-plugin/vm-host-binding.spec.ts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/execute-driver-plugin/test/unit/vm-host-binding.spec.ts#L12-L16) | 0 | 34 |

[Reproduce the report](../CONTRIBUTING.md#unit-test-scope) with TypeScript 6.0.3.
