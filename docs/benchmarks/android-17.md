# Hemium Beta vs Appium on Android 17

## Results

Medians for the same installed Android form. Times are in milliseconds. A negative change means Hemium used less memory or took less time.

| Metric | Hemium | Appium | Change |
| --- | ---: | ---: | ---: |
| Server RSS (MiB) | 9.58 | 187.85 | -94.90% |
| Launch to ready | 56.34 | 1,264.55 | -95.54% |
| Create session | 3,696.97 | 5,058.33 | -26.91% |
| Ten-command form | 2,239.57 | 2,158.10 | +3.78% |
| Find element | 23.25 | 15.63 | +48.81% |
| Click | 537.44 | 534.84 | +0.49% |
| Type | 24.92 | 39.35 | -36.66% |
| Read text | 503.42 | 38.00 | +1224.95% |
| Clear | 33.14 | 17.06 | +94.23% |
| Page source | 23.73 | 32.08 | -26.01% |
| PNG screenshot | 207.42 | 183.81 | +12.84% |
| Delete session | 277.12 | 668.58 | -58.55% |

## Individual launches

| Order | Stack | Ready (ms) | Session (ms) | Form median (ms) | RSS (MiB) |
| ---: | --- | ---: | ---: | ---: |
| 1 | Appium | 1,292.37 | 8,027.50 | 2,153.55 | 187.94 |
| 2 | Hemium | 63.52 | 3,648.71 | 2,143.21 | 9.53 |
| 3 | Hemium | 49.16 | 3,745.23 | 2,239.57 | 9.64 |
| 4 | Appium | 1,236.74 | 2,089.16 | 2,158.10 | 187.75 |

## Scope

Each server started twice. Each launch used one new session, one warmup workflow and four timed workflows. The eight measured workflows per stack each found the input, tapped it, typed and checked a unique per-loop value, found and tapped Submit, found and checked the result, cleared the input and verified it was empty. Source and screenshot were separate. Assertions checked package, values, source and PNG signature.

Server RSS is Linux VmRSS for the desktop server process after the workflows and before session deletion. It excludes the emulator, device instrumentation, ADB, client and any other processes. It does not measure peak or whole-system memory. Launch timing includes readiness polling at 5 ms intervals. The emulator and fixture were already installed. Both servers skipped optional initialization, helper installation, unlocking and logcat capture. Appium ran first after boot. Session timings are sensitive to that order. Command medians are pooled independently and do not sum to the workflow median. Read timings were highly variable. Appium’s per-launch read medians went from 33.48 to 507.29 ms, and Hemium’s went from 253.23 to 505.51 ms. Prefer the full workflow for interaction comparisons.

## Reproduce

Use the [Android benchmark instructions](https://github.com/explise/hemium/blob/4b6011b/CONTRIBUTING.md#android-benchmark) and [unmodified benchmark](https://github.com/explise/hemium/blob/4b6011b/tools/android_benchmark.py) with the following environment.

- Linux x86-64, Ryzen 7 6800H, KVM. Android Emulator 37.2.12.0, Android 17 API 37, Google APIs 16 KiB x86_64 image, build CP41.260828.004.A7. Two emulator cores, 2048 MiB, software graphics, 720 × 1280 at 320 dpi, headless, no snapshot.
- Hemium 0.1.0 Linux release built from db0b200. The 4b6011b checkout differs only in documentation and the iOS fixture. Binary SHA-256 a396123aeab33b4c7366850806ecd145288eb97405319c4566072c1382b6ff15.
- Appium 4.2.0 CLI on Node 24.22.1, UiAutomator2 driver 10.13.4, Android driver 17.0.24. Both stacks used UiAutomator2 server APKs 11.10.10, Python 3.12.14, Appium Python Client 6.8.8, Selenium 4.55.0.
- Disposable emulator-5576, ADB port 5043, system port 8266, four loops and two rounds.

[Raw timing and memory samples](android-17.json)
