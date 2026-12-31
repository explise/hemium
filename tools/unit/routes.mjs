// Pinned Appium assertions against the compiled Blood protocol and inspector.
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, snapshot} from 'node:test';
import {loadSuite} from '../suites.mjs';

export default async function register({pinned, invoke, packages}) {
  const session = await pinned('base-driver/test/unit/protocol/session.spec.ts',
    '8bd7929297578246295767d1694a7a889188179c5898cf6d90c6a45f9fe345ed');
  const routes = await pinned('base-driver/test/unit/protocol/routes.spec.ts',
    '10037cdf98ed62089c96d2f022bf5a274e8a62d567801590c9f788a04a754534');
  const w3c = await pinned('base-driver/test/unit/protocol/routes-w3c.spec.ts',
    'f43bce76c82d2a5a36a36cc0abd84107d5add2b1a5474f43464de1d803c9bc78');
  const bidi = await pinned('base-driver/test/unit/protocol/bidi-commands.spec.ts',
    'cd1f9bf2e4ee71e869a902ed3c0a33a83ec665d37cc1d6f3178545ae4e05b06b');
  const inspector = await pinned('appium/test/unit/inspector-commands.spec.ts',
    '68d32d1465d100328439359f2989d09b595d56edfb679eeb45905aaae8cf1f31');

  // Both route maps reference the same native rows. Restore shared references
  // after transport so the upstream strict identity assertions are meaningful.
  const catalog = invoke('catalog');
  const expand = index => Object.fromEntries(Object.entries(index).map(([path, methods]) => [
    path, Object.fromEntries(Object.entries(methods).map(([verb, id]) => [verb, catalog.specs[id]])),
  ]));
  const METHOD_MAP = expand(catalog.full);
  const W3C_ROUTES = expand(catalog.w3c);

  // Node uses one snapshot file per test runner. Both pinned files export
  // distinct test names, so combine their original bytes in a private file.
  const expectedRoutes = await pinned('base-driver/test/unit/protocol/routes.spec.ts.snapshot',
    'a1f820752e184023243f6a5fe0bc35b0537f0de4dacb55fa4521c48558d44cf4');
  const expectedBidi = await pinned('base-driver/test/unit/protocol/bidi-commands.spec.ts.snapshot',
    'a4400833bfe7cedcd59a34596c4e79bbf1a7677e970ad68fa7ded2fe96d39f90');
  const dir = mkdtempSync(join(tmpdir(), 'hemium-protocol-'));
  const path = join(dir, 'protocol.snapshot');
  after(() => rmSync(dir, {recursive: true, force: true}));
  writeFileSync(path, expectedRoutes(1) + '\n' + expectedBidi(1), {flag: 'wx', mode: 0o600});
  snapshot.setResolveSnapshotPath(() => path);

  const run = await loadSuite('hemium:unit-routes', `
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

export default function register(invoke, METHOD_MAP, W3C_ROUTES, {
  CREATE_SESSION_COMMAND, DELETE_SESSION_COMMAND, GET_STATUS_COMMAND,
  NO_SESSION_ID_COMMANDS, BIDI_COMMANDS,
}) {
  const routeToCommandName = (...args) => invoke('routeToCommandName', ...args) ?? undefined;
  class BaseDriver {
    constructor(options) { this.options = options; }
    getSessionId(params) { return invoke('getSessionId', params) ?? undefined; }
  }
  function getSessionId(driver, req) {
    req.params.sessionId = driver.getSessionId(req.params);
    return req.params.sessionId;
  }

  // The test host owns the class instances. Transport only their static
  // definitions and names in response to the native provider requests.
  function metadata(instance) {
    if (!instance) return null;
    const {name, newMethodMap, newBidiCommands, executeMethodMap} = instance.constructor;
    return {name, newMethodMap, newBidiCommands, executeMethodMap};
  }
  function inspect(host, method, sessionId) {
    const [driver, plugins] = invoke('hostQueries', sessionId).map(key => host[key](sessionId));
    return invoke(method, metadata(driver), plugins?.map(metadata));
  }
  function listCommands(sessionId) { return inspect(this, 'listCommands', sessionId); }
  function listExtensions(sessionId) { return inspect(this, 'listExtensions', sessionId); }

  ${session(10, 30)}
  ${routes(9, 13)}
  ${routes(18, 69)}
  ${w3c(16, 89)}
  ${bidi(10, 42)}
  ${inspector(9, 239)}
}
`);
  run(invoke, METHOD_MAP, W3C_ROUTES, catalog);
}
