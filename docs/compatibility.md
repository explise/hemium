# What runs today

The target is the server in [Appium 4.2.0](https://github.com/appium/appium/tree/2d6de5e09b2faf968e8ff7f733388845f205b5c7). Hemium builds a local Blood executable. The [upstream unit-test inventory](upstream-tests.md) tracks gaps separately from the protocol tables.

## Session paths

| Area | Current behavior |
| --- | --- |
| HTTP | The core registry has 131 method and path pairs. Five additional pairs come from the Fake driver. The server validates the request, resolves the driver, and wraps results in a W3C `value` envelope. |
| Capabilities | `alwaysMatch`, `firstMatch`, vendor prefixes, `appium:options`, configured defaults, base constraints, reset conflicts, and driver selection. Fake sessions also accept `appium:settings` and individual `appium:settings[name]` values. |
| Sessions | Up to 128 active sessions. The default new-command timeout is 60 seconds. Zero disables idle expiry. `--session-override` releases existing sessions before starting the next one. |
| Fake driver | XML-backed element lookup, values, clicks, selection and visibility, contexts, alerts, orientation, screenshots, actions, settings, events, and named execute methods. CSS and XPath support a subset of expressions. There is no browser rendering engine. |
| External driver | `--driver-port N` forwards non-Fake sessions to an already-running WebDriver at the root of IPv4 loopback port N. Hemium maps session IDs, forwards custom commands and requests deletion on timeout. A slow downstream request can delay other sessions. |
| BiDi | `webSocketUrl: true` advertises `/bidi/{sessionId}` for Fake sessions. Connect to `/bidi` for `session.new`. Status, end, subscriptions, fake commands, clock events, and a subset of browsing and user-context operations are implemented. The registry also describes commands that need another driver. |
| Discovery | `GET /appium/sessions` requires explicit enablement, e.g. `--allow-insecure '*:session_discovery'`. Inspect commands and execute methods with `GET /session/{id}/appium/commands` and `GET /session/{id}/appium/extensions`. |
| Retry handling | A supplied `X-Idempotency-Key` can replay a POST or PATCH response for the same method and path. The process keeps up to 64 entries, with a 30-minute lifetime and a 1 MiB limit per saved response. |

## Plugins

Use `--use-plugins` with a comma-separated list. `driver list`, `plugin list`, and `doctor` operate on built-in extensions.

| Name | Implemented behavior |
| --- | --- |
| `fake` | Adds session data routes and test hooks for element, source, window, BiDi and execute commands. Leave it disabled to see the original XML source. |
| `relaxed-caps` | Promotes unprefixed extension capabilities before W3C negotiation. |
| `images` | Accepts PNG input, provides template and similarity scores, a basic feature matcher, and `-image` element lookup against the Fake screenshot. Limits include 4,194,304 decoded pixels, 100 million sample comparisons per template search, and 100 requested matches. Results may differ from OpenCV. |
| `universal-xml` | Maps native Android and iOS source tags and attributes. Rewrites a subset of XPath for external drivers in `NATIVE_APP`. `universalXml: setEnabled` and `universalXml: isEnabled` are per-session. Complex index-path queries may differ from Appium. |
| `storage` | `POST /appium/storage/add` with `name` and `sha1` returns stream and events socket paths. Upload binary chunks to the stream. Listen for a completion event, then use `list`, `read`, `delete` or `reset`. Uploads expire after five idle minutes. Items stay in memory, with an 8 MiB per-upload limit. Paths are logical names. `read` returns base64. |

## Operational limits

- The default listener is `127.0.0.1:4723`. Keep it on a trusted host. There is no HTTP authentication or TLS termination. Cross-origin browser requests are restricted unless `--allow-cors` is passed.
- Use `--base-path /wd/hub` for clients expecting the legacy prefix. Configuration files are JSON with an optional `server` object. Use `--show-config` to inspect the merged values. The CLI validates the server and Fake extension settings against 42 pinned schema properties. The defaults listen on loopback. Some parsed values only describe upstream settings, including npm import controls, TLS, file and webhook logging. The executable rejects TLS settings at startup.
- `--app-url-rules` accepts a JSON object. Hemium checks literal hosts, names and schemes of `app` and `otherApps` before contacting the driver. The driver remains responsible for DNS, download and redirect policies.
- BiDi sockets receive a ping every 15 seconds by default. Set `--bidi-heartbeat-interval 0` to disable pings. Hemium closes after two unanswered pings. The send queue also respects `--bidi-max-buffered-bytes` and `--bidi-max-buffered-ms` within its own fixed memory limits.
- A server accepts HTTP bodies up to 16 MiB and up to 64 upgraded sockets. Each inbound WebSocket message is limited to 1 MiB. Restarting the process clears sessions, replay entries and uploads.
- Android and iOS device automation still requires the external driver and its native toolchain. No physical-device or simulator compatibility claim is made.
- For external BiDi, the driver must return a `ws://127.0.0.1:N/path` or `ws://localhost:N/path` URL on the configured driver port. Hemium advertises a local socket and relays each client's commands and events over a separate connection, with up to 128 outstanding commands. The driver owns the subscriptions. Mixed local and remote event subscriptions on a shared socket remain incomplete. URLs on other hosts or ports pass through in HTTP session responses. BiDi `session.new` requires a compatible local endpoint.
- Extension manifest updates, application URL rules, command queues, IPC, and some logging utilities have standalone Blood APIs. Runtime integration is partial. The executable does not load npm extensions, evaluate JavaScript, execute shell scripts supplied by clients, or download applications.
- The [test inventory](upstream-tests.md) includes packaging, documentation and developer-tool suites outside this executable. The original TypeScript suite and end-to-end mobile suites have not been run against Hemium.
