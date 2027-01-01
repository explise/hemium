# Compatibility with Appium 4.2.0

Hemium Beta targets [this Appium revision](https://github.com/appium/appium/tree/2d6de5e09b2faf968e8ff7f733388845f205b5c7). The generated registry describes 131 core HTTP routes, five additional Fake driver routes and 67 core BiDi commands. A registry entry describes a protocol operation. Execution depends on the selected driver and enabled plugins.

## Mobile driver coverage

The two pinned driver maps contain 233 mobile entries. Android and iOS count shared names independently. HTTP routes can expose the same operation as a mobile method.

- **Android** implements [111 mobile names and 49 additional routes](android-scope.md). The route count excludes eight overlaps with the Appium base map. The [emulator run](android.md#what-ran-on-the-emulator) succeeded on 109 mobile methods and all 49 routes.
- **iOS** implements [122 mobile names and 30 driver routes](ios-scope.md), including overlaps with the base map. The [Simulator run](ios.md#iphone-simulator-results) passed 43 Hemium cases and 16 upstream comparison cases. See the [configuration matrix](ios.md#enable-the-macos-device-service) for Node.js and device requirements.

Physical devices, every combination of command options and arbitrary third-party plugins remain outside the verified scope.

## Direct comparisons

The [HTTP report](fake-http.md) and [BiDi report](fake-bidi.md) compare one sample per command with the published Appium server. In default Fake mode, three HTTP samples and 13 BiDi samples differed. The reports distinguish matching successes from shared unsupported responses. Where the native simulator offers extra behavior, such as local tab creation, the report records a difference. Set `appium:strictFake` to `true` to match the published Fake driver more closely. The strict suite matched 136 normalized HTTP and 71 BiDi samples, including shared errors. These comparisons use simulated applications.

## What a session can do

| Area | Runtime behavior |
| --- | --- |
| Negotiation | W3C `alwaysMatch` and `firstMatch`, vendor prefixes, `appium:options`, default capabilities, reset constraints, initial `appium:settings` and `appium:settings[name]` values. |
| Lifecycle | Up to 128 active sessions. A new session gets a UUID and its own driver state. The default idle timeout is 60 seconds. `appium:newCommandTimeout` is in seconds and zero disables it. `--session-override` releases prior sessions. Deletion, expiry, and orderly server shutdown request downstream cleanup. |
| Fake application | XML elements, values, clicks, selection, visibility, alerts, orientation, screenshots, actions, logs, contexts, frames, settings and named execute methods. The Fake driver simulates state. It has no rendering engine. CSS and XPath cover a subset of expressions. Arbitrary scripts and asynchronous execution are unavailable. |
| Native Android | [Configure a device over ADB](android.md). Hemium owns one native Android session per listener and talks to UiAutomator2 on the device. It can launch installed apps, install named local APKs, operate native controls, process screenshots and attach to a debug-enabled WebView through a matching local ChromeDriver. |
| Native iOS | [Attach a dedicated WebDriverAgent](ios.md). The Simulator suite covers session creation, native locators, gestures, app commands and display operations. [Registration and limits](ios-scope.md) vary by simulator, app catalog and [macOS device service](ios.md#enable-the-macos-device-service) configuration. |
| External WebDriver | `--driver-ports` selects a named endpoint case-insensitively. `--driver-port` is a fallback for non-Fake sessions. `--use-drivers` restricts the allowed names. Each endpoint must serve HTTP on IPv4 loopback at `/`. Hemium maps session IDs and forwards query strings, custom commands, driver responses and errors. |
| Inspection | Use `GET /session/{id}/appium/commands` and `GET /session/{id}/appium/extensions`. Session discovery at `GET /appium/sessions` requires `--allow-insecure '*:session_discovery'` or the corresponding broader configuration. |
| Retries | Supply `X-Idempotency-Key` to replay a POST or PATCH to the same method, path and query. The in-memory cache holds 64 responses for up to 30 minutes, with a 1 MiB limit per response. Reuse the key only for the same operation. A pending image lookup can share its eventual result with a retry. |

For a single app, pass `--fixture app.xml` or a ZIP containing XML. A named catalog passed with `--fixtures` accepts up to 64 entries, 16 MiB per input, 8 MiB of XML per fixture and 32 MiB of XML in total. When the catalog is present, `appium:app` must name an entry. A client path never instructs the built-in Fake driver to read a new file. `--screenshot` accepts PNG files up to 12 MiB subject to the decoded image limit.

The [native Android check](../CONTRIBUTING.md#android-emulator) ran on Android 15, API 35, x86-64, with the UiAutomator2 11.10.10 server and test APKs. It covers Android Settings, a test form, native dialogs, emulator controls, WebView context switching, recording, MJPEG, BiDi JPEG and H.264 streaming, file transfers and cleanup. The optional npm host uses a separate driver implementation.

For additional Android or iOS features, run a compatible WebDriver with its platform tooling, then [map it to a port](../README.md#connect-to-a-platform-driver). The external driver controls app installation, device access and platform behavior. `--app-url-rules` checks literal hosts, names and schemes in `app` and `otherApps` before dispatch. Resolution, redirects and downloads belong to the driver. The proxy allows up to 240 seconds per downstream request, including session creation.

## WebDriver BiDi

Request `webSocketUrl: true` to receive `/bidi/{sessionId}` on the server's base path. A client can also connect to `/bidi` and use `session.new`. Fake supports status, session end, subscriptions, clock events, selected browsing and user-context commands and custom Fake methods. Event delivery respects connection and channel ownership.

For relay mode the downstream driver must return `ws://127.0.0.1:N/path` or `ws://localhost:N/path` on its configured port. Hemium advertises its own endpoint and opens a separate downstream connection for each client. Other driver URLs pass through in HTTP session responses. BiDi `session.new` needs a compatible endpoint. The relay supports up to 128 outstanding commands per connection. With the Fake plugin enabled, a single subscription can include both local plugin events and downstream driver events.

The default heartbeat interval is 15 seconds. `--bidi-heartbeat-interval 0` disables pings. Two missed replies close a socket. `--bidi-max-buffered-bytes` and `--bidi-max-buffered-ms` set backpressure thresholds. Each incoming message is limited to 1 MiB. The server allows up to 64 upgraded sockets.

## Built-in plugins

Enable plugins with `--use-plugins images,storage` or another comma-separated list. `all` enables the five built-ins.

| Plugin | Where it runs |
| --- | --- |
| `fake` | Provides test routes, server headers, per-session data, named execute methods, event subscriptions and Fake driver/plugin messaging. It overrides the page source. Leave it disabled for the application's XML. |
| `relaxed-caps` | Prefixes unqualified extension capabilities before W3C negotiation. |
| `images` | Compares PNG or JPEG images and finds `-image` elements on Fake or downstream screenshots, including nested searches. Uses native element bounds for a parent, checks staleness, and maps image clicks and action origins to W3C actions. Template search, similarity and basic feature matching use Blood code. Scores and visualizations can differ from OpenCV. |
| `universal-xml` | Translates native Android and iOS page source and rewrites supported XPath queries using native index paths. Web views retain their original source. `universalXml: setEnabled` and `universalXml: isEnabled` operate per session. |
| `storage` | `POST /appium/storage/add` with `name` and `sha1` returns stream and event socket paths. Send binary chunks to the stream, wait for completion, then use `list`, `read`, `delete` or `reset`. `read` returns base64 data. Storage is in memory. Reset cancels pending uploads. Set `APPIUM_STORAGE_KEEP_ALL=true` at startup to retain completed files across resets. Restarting the process discards them. |

Images are limited to 4,194,304 decoded pixels, 100 million samples per template search and 100 matches. For searches above that budget, Hemium compares sums of pixel blocks, then scores up to 4,096 candidate positions at full resolution. This can miss matches on repetitive backgrounds or after large changes in brightness. Visualizations are PNGs.

Image locators use grayscale absolute error and select non-overlapping hits by score. The `compareImages` endpoint supports the six OpenCV template method names. It defaults to normalized grayscale correlation, falls back to absolute error on a solid template and filters multiple results by distance in raster order. Feature comparison uses FAST corners, oriented binary patches and Hamming distance. The accepted detector and matcher names share this implementation. Small icons use local contrast patches. The image tests exercise representative fixtures, without guaranteeing pixel-identical results.

Each session's image cache holds up to 100 entries or 32 MiB. A missed image search uses the session's implicit timeout. The HTTP reactor can advance other connections between retries. Image retries and pending driver commands share an admission limit of 32 clients and 32 MiB of request bodies. Ordinary Fake driver lookups return immediately.

Storage accepts up to 8 MiB per upload, 16 MiB of pending socket data and 32 MiB of serialized stored data. There are 20 pending upload slots. Idle pending uploads expire after five minutes. A completed upload's notification remains available for five seconds.

## Configuration and transport

- The default address is `127.0.0.1:4723`. Keep Hemium on a trusted host. There is no client authentication. Browser-origin requests are restricted by default. `--allow-cors` and `--allow-insecure '*:cors'` enable CORS. Explicit `--deny-insecure` rules take priority.
- `--config FILE` accepts JSON or YAML. Header and body processing supports plain, gzip and deflate requests, with a 16 MiB body limit. JSON and list options can also read UTF-8 files up to 2 MiB. `--show-config` prints merged settings. A recognized setting does not imply that every upstream integration is active.
- `--log FILE --log-level warn:debug` sets separate console and file thresholds. `--log-format json` selects structured output. Request logging includes method, operation, status and elapsed time. File output stops at 16 MiB. Webhook delivery is unavailable.
- For **local TLS testing only**, supply `--ssl-cert-path chain.pem --ssl-key-path key.pem`. Blood's [TLS library](https://github.com/anomalyco/blood/tree/v0.0.28/pkg/tls) is pre-alpha and unaudited. The listener accepts TLS 1.3, an unencrypted PEM key and a matching certificate chain. It advertises WSS and passes decrypted connections to the HTTP reactor through a private Unix socket. It allows 128 total TLS connections, including up to 16 handshakes. The downstream driver still uses loopback HTTP and WS.
- With external drivers configured, two workers can run ordinary downstream commands for different sessions in parallel. Requests to the same session wait in arrival order. A retry with the same method, path, query and idempotency key shares the in-flight response. Once a request has reached the device, losing the client connection does not undo it.
- Session creation, timeout updates, image processing and plugin-specific transformations still run on the main HTTP thread. They can delay other clients. Session override and single-thread configurations use synchronous forwarding. In-memory sessions, replay entries, uploads and event history disappear on restart.

## Extension and tooling boundaries

`driver list`, `plugin list` and `driver doctor` can inspect built-ins or a supplied JSON or YAML manifest. `setup mobile --dry-run --platform=linux` previews a preset. With an explicit manifest, a command such as `driver install uia2@2.0.0 --automationName=UIA2 --manifest extensions.json --dry-run` returns proposed manifest data without writing it. Setup and changes to supplied manifests are previews.

The separate `driver install NAME --prefix NEW_DIR` command runs npm for one trusted driver and the pinned host dependencies. It requires a new directory under an existing parent. It disables install scripts, so drivers that rely on postinstall hooks may need additional setup. Use `driver list --prefix DIR` and `driver doctor --prefix DIR` to inspect package metadata and host versions. Use `driver update NAME --prefix DIR` or `driver uninstall NAME --prefix DIR` for a Hemium-managed installation. Stop the host first. Updates stage and check the replacement before swapping it into place. Uninstall removes the managed prefix. Both support `--dry-run`. No HTTP endpoint can install a driver.

The optional [driver host](../tools/driver-host.mjs) imports the operator-selected package from an npm prefix in a separate Node process. It uses the driver's published Appium metadata, the base driver and the HTTP server to expose one WebDriver endpoint on loopback. Each session gets a separate driver instance and command router. The host supports up to 128 live or starting sessions, subject to driver and hardware constraints. The published Fake package uses the route name `Reference` because Hemium reserves `Fake` for its native driver. The operator starts and stops the host. Drivers that require Appium's own extension manager or additional services may need separate setup.

The Blood library includes helpers for manifests, schemas, logging, command queues, transfers, filesystem operations, archives, settings storage and package resolution. Some functions take a supplied environment or file snapshot. Archward analyzes supplied project data. Docutils models documentation checks and commands. Neither tool is installed as a separate CLI. JavaScript VM bindings and the execute-driver script runtime are unavailable.

## What the tests establish

The [original unit results](unit-results.md) report assertions from selected Appium TypeScript suites executed against Blood functions. Each group links to its adapter and the exact upstream source ranges. The tests use injected mocks for some devices, clocks, file operations and callback interfaces. A passing group establishes the selected behavior under those inputs.

The [native test inventory](upstream-tests.md) separately links related Blood tests by upstream file. These links describe overlap. They cannot be counted as original test passes. [Client integration](../CONTRIBUTING.md#client-integration) covers additional end-to-end cases and the protocol comparisons. There is no single percentage for compatibility across drivers and plugins.
