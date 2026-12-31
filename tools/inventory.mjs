// Keep an explicit index of upstream suites. Each link names relevant tests, not a parity score.
import assert from 'node:assert/strict';
import {access, readFile, readdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const revision = '2d6de5e09b2faf968e8ff7f733388845f205b5c7';
if (!process.argv[2]) throw new Error('usage: node tools/inventory.mjs /path/to/appium [--check]');
const root = resolve(process.argv[2], 'packages');
const pkg = JSON.parse(await readFile(resolve(root, 'appium/package.json')));
assert.equal(pkg.version, '4.2.0', 'Unexpected Appium version');
const related = new Map();
function map(pkg, paths, modules) {
  for (const file of paths.split(' ')) {
    const key = pkg + '/' + file;
    assert(!related.has(key), key);
    related.set(key, modules.split(' '));
  }
}
map('appium', 'appiumdriver', 'umbrella engine sessions driver_lifecycle driver_lane features backend android');
map('appium', 'bidi/commands', 'bidi plugins plugin_hooks command_history strict_fake');
map('appium', 'bidi/event-delivery bidi/event-routing bidi/events', 'websocket bidi subscriptions relay_subscriptions event_delivery');
map('appium', 'bidi/flow-control', 'subscriptions subscription_groups websocket relay_subscriptions event_delivery');
map('appium', 'bidi/forwarded-subscriptions', 'subscriptions subscription_groups relay_subscriptions event_delivery');
map('appium', 'bootstrap/config-file bootstrap/startup-config parser', 'config cli_parser startup yml');
map('appium', 'extension/driver-config extension/extension-config extension/manifest-migrations extension/manifest-validator extension/manifest extension/plugin-config', 'extensions manifest extension_cli extension_config');
map('appium', 'cli/cli cli/extension doctor', 'startup extensions extension_cli');
map('appium', 'extension/extension-command', 'extension_commands extension_cli driver_prefix');
map('appium', 'helpers/capability', 'caps cap_validation');
map('appium', 'insecure-features', 'policy features');
map('appium', 'inspector-commands', 'inspector android_inspector');
map('appium', 'logger logsink', 'logging file_log server');
map('base-driver', 'basedriver/app-cache basedriver/app-url-rules basedriver/env-proxy', 'policy appcache');
map('base-driver', 'basedriver/capabilities basedriver/capability', 'caps cap_validation');
map('base-driver', 'basedriver/capability-timeouts basedriver/device-settings basedriver/timeout', 'timeouts settings cap_validation');
map('base-driver', 'basedriver/command-timeout', 'timeouts sessions plugins plugin_hooks');
map('base-driver', 'basedriver/commands/bidi-user-contexts basedriver/commands/bidi', 'bidi contexts');
map('base-driver', 'basedriver/commands/find', 'elements android_commands');
map('base-driver', 'basedriver/commands/event basedriver/commands/log basedriver/queue-cancellation', 'events command_queue command_history');
map('base-driver', 'basedriver/driver', 'base_driver sessions engine');
map('base-driver', 'protocol/session', 'sessions engine');
map('base-driver', 'basedriver/extension-core basedriver/ipc', 'events plugins plugin_hooks');
map('base-driver', 'protocol/bidi-commands', 'inspector bidi');
map('base-driver', 'protocol/errors', 'errors');
map('base-driver', 'protocol/helpers protocol/params protocol/validators', 'payload');
map('base-driver', 'protocol/idempotency', 'middleware protocols driver_lane');
map('base-driver', 'protocol/route-handler', 'engine routes protocols');
map('base-driver', 'protocol/routes-w3c protocol/routes', 'routes');
map('base-driver', 'wd-proxy/proxy wd-proxy/url', 'proxy proxy_response backend');
map('base-plugin', 'plugin', 'plugins plugin_hooks');
map('execute-driver-plugin', 'plugin', 'plugins execute');
map('execute-driver-plugin', 'host child-env execute-child', 'execute');
map('fake-driver', 'driver', 'fake fake_commands elements selectors contexts fixture strict_fake');
map('fake-driver', 'command-timeout', 'sessions plugins');
map('fake-plugin', 'plugin command-timeout', 'plugins plugin_hooks engine sessions');
map('http-server', 'express/middleware express/reject-foreign-host host-upgrade', 'middleware server express_middleware');
map('http-server', 'express/websocket-upgrade', 'websocket middleware express_middleware');
map('images-plugin', 'finder plugin', 'images image_finder image_search image_compare image_features driver_images image_wait');
map('images-plugin', 'image-element', 'images image_finder driver_images');
map('logger', 'basic display preprocessor utils', 'logging');
map('opencv', 'opencv', 'opencv images image_compare image_features image_search');
map('relaxed-caps-plugin', 'plugin', 'caps cap_validation');
map('storage-plugin', 'concurrent-upload first-upload plugin storage', 'uploads storage');
map('support', 'internal/plist-values plist', 'plist support');
map('support', 'timing', 'support');
map('support', 'util', 'support support_util');
map('universal-xml-plugin', 'attr-map node-map source xpath', 'xml xpath');
map('universal-xml-plugin', 'plugin', 'xml xpath sessions');

map('appium', 'utils/object', 'objects object_paths');
map('appium', 'bidi/upstream', 'upstream');
map('base-driver', 'utils', 'objects object_paths');
map('base-driver', 'basedriver/helpers', 'helpers');
map('driver-test-support', 'index', 'network');
map('http-server', 'network', 'network');
map('support', 'net', 'network');
map('appium', 'bootstrap/appium-initializer', 'startup schema config');
map('appium', 'bootstrap/main-helpers helpers/build', 'startup');
map('appium', 'bootstrap/config-file-fixtures', 'config cli_parser yml');
map('appium', 'cli/schema-args schema/arg-spec schema/cli-args schema/cli-transformers schema/format-errors schema/schema', 'schema schema_args');
map('http-server', 'express/server', 'http_server server wire config');
map('appium', 'utils/hash', 'logging');
map('appium', 'utils/env utils/env-resolution bootstrap/node-helpers', 'environment');
map('appium', 'utils/package-json utils/read-package utils/manifest-lock extension/import-paths extension/package-changed', 'packages');
map('appium', 'cli/setup-command', 'packages extension_cli');
map('appium', 'utils/npm utils/npm-registry', 'registry npm_plan');
map('support', 'internal/base64-encode-stream', 'base64_stream');
map('support', 'index internal/layering', 'support_api');
map('support', 'internal/http-upload', 'transfer');
map('base-driver', 'basedriver/download-auth', 'transfer');
map('support', 'logger/logger-force logger/logger-normal logger/logger-test', 'logging');
map('support', 'console', 'console');
map('support', 'system node tempdir', 'system');
map('support', 'fs fs-move fs-mv internal/move-operation internal/walker', 'filesystem');
map('support', 'internal/write-queue util-lock-guard', 'file_queue');
map('base-driver', 'basedriver/configure-app', 'archive archive_stream appcache startup');
map('support', 'internal/zip-entry-sink internal/zip-entry-writer internal/zip-extractor internal/zip-stream-parser-folders internal/zip-stream-parser', 'archive archive_stream archive_writer');
map('strongbox', 'base-item strongbox-windows strongbox', 'strongbox');
map('archward', 'analysis/boundaries analysis/model workspaces', 'archward_model');
map('archward', 'analysis/exports analysis/package-imports', 'archward_imports');
map('archward', 'analysis/cycles analysis/graph config', 'archward');
map('archward', 'baseline report', 'archward_report');
map('archward', 'init/derive', 'archward_init');
map('docutils', 'builder deploy find-python init mkdocs-installed site util', 'docutils');
map('docutils', 'fs scaffold', 'docutils_config');
map('docutils', 'validate', 'docutils_validate');
const groups = new Map();
const keys = new Set();
for (const file of (await readdir(root, {recursive: true})).sort()) {
  const path = file.replaceAll('\\', '/');
  const parts = path.match(/^([^/]+)\/test\/unit\/(.+)\.spec\.ts$/);
  if (!parts) continue;
  const [, name, suite] = parts;
  const key = name + '/' + suite;
  keys.add(key);
  if (!groups.has(name)) groups.set(name, []);
  const links = (related.get(key) || []).map(mod => '[' + mod + '](../tests/' + mod + '_tests.blood)');
  const upstream = '[`' + suite + '`](https://github.com/appium/appium/blob/' + revision + '/packages/' + path + ')';
  groups.get(name).push('| ' + upstream + ' | ' + (links.join(', ') || 'Open') + ' |');
}
assert.equal(keys.size, 170);
for (const [key, targets] of related) {
  assert(keys.has(key), key);
  for (const target of targets) await access(new URL('../tests/' + target + '_tests.blood', import.meta.url));
}
const lines = [
  '# Upstream unit-test inventory', '',
  'Appium 4.2.0 has ' + keys.size + ' TypeScript unit-test files under `packages/*/test/unit`. ' +
  related.size + ' have related Hemium tests. ' +
  (keys.size - related.size === 1 ? 'One suite is marked **Open**.' :
    (keys.size - related.size) + ' suites are marked **Open**.'), '',
  'A link identifies the closest Blood tests for a behavior in the upstream suite. ' +
  'It makes no claim about complete case coverage or passing the original TypeScript suite. ' +
  'One Blood test can exercise several cases, and several upstream files can share the same Blood test.', '',
  'The [original unit results](unit-results.md) list selected TypeScript tests run against Blood. ' +
  'The [compatibility notes](compatibility.md) distinguish server features, library code and gaps. ' +
  'Regenerate this index with `tools/inventory.mjs` as described in [CONTRIBUTING.md](../CONTRIBUTING.md).', '',
];
for (const [name, suites] of groups) {
  lines.push('## ' + name, '', '| Appium suite | Related Blood tests |', '| --- | --- |', ...suites, '');
}
const output = new URL('../docs/upstream-tests.md', import.meta.url);
const expected = lines.join('\n');
if (process.argv.includes('--check')) assert.equal(await readFile(output, 'utf8'), expected);
else await writeFile(output, expected);
console.log(lines[2]);
