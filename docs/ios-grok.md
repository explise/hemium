# Single-pass iOS review for Grok Build

Review the checked-out Hemium revision without editing, committing or publishing changes. Return one consolidated report. Use an Apple Silicon macOS worker with full Xcode selected, an installed iOS Simulator runtime, Python 3, Node 24.19+ within 24.x, npm 10+ and network access for packages. Record the commit, host architecture, Xcode, runtime and Node versions.

Run once from the repository root and capture stdout, stderr and exit status.

```sh
bash tools/ios-batch.sh
```

The script downloads a checksum-pinned Blood compiler and installs reference packages in temporary storage. It builds a UIKit fixture and starts WDA on a newly created simulator. It runs the same groups sequentially through direct WDA mode, Hemium with device services, upstream XCUITest via the Node host, and Hemium forwarding to that host. Additional file, WebKit discovery, biometric, log and media groups run in the last three modes. Review the [mode requirements](ios.md) and treat hardware-only checks as unavailable on the simulator. Inspector counts can differ. The script removes its temporary directory and disposable simulator on normal completion. Verify cleanup and report any leftover resources. Leave existing simulators untouched.

If prerequisites or setup fail, record the exact blocker, mark dependent checks unrun and continue static review. Do not claim a device pass from the loopback suite. Review all rows of the [command inventory](ios-scope.md) against [the pinned source](https://github.com/appium/appium-xcuitest-driver/tree/e309045b410be795bdf242442509bf24d074a85d/lib) and [upstream test index](ios-reference.md). Check argument validation, defaults, routes, session isolation, error mapping and cleanup. Group findings by lifecycle, selectors and input, gestures, apps, display and device, simulator, and proxy. Flag missing behavior in the Blood adapter and JavaScript service separately. Compare all 122 mobile entries and 30 HTTP routes, including options and negative cases. Do not infer successful device execution from dispatch coverage.

Return a pass/fail/skipped matrix, followed by deduplicated bugs sorted by impact. For each bug include an ID, affected modes, file and line, minimal request or reproduction, expected behavior with upstream link, actual response or exception, and whether reproduced or inferred. Separate infrastructure failures from product bugs. Preserve relevant errors with credentials and private data redacted. Finish the whole review before replying.
