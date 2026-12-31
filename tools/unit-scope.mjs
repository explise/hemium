// Compare the original TypeScript declarations with the exact source ranges
// loaded by tools/unit-report.mjs. Parsing the source never executes a test.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';

const [upstream, prefix, action = '--check'] = process.argv.slice(2);
if (!prefix || !['--write', '--check', '--print'].includes(action)) {
  throw new Error('usage: node tools/unit-scope.mjs APPIUM_CHECKOUT TYPESCRIPT_PREFIX [--write|--check|--print]');
}
const ts = createRequire(import.meta.url)(resolve(prefix, 'node_modules/typescript'));
assert.equal(ts.version, '6.0.3');
const revision = '2d6de5e09b2faf968e8ff7f733388845f205b5c7';
const root = resolve(upstream, 'packages');
const base = 'https://github.com/appium/appium/blob/' + revision + '/packages/';
const selected = new Map();
const report = await readFile(new URL('../docs/unit-results.md', import.meta.url), 'utf8');
for (const match of report.matchAll(/\/packages\/([\w./-]+\.spec\.ts)#L(\d+)-L(\d+)\)/g)) {
  const [, file, first, last] = match;
  if (!selected.has(file)) selected.set(file, []);
  selected.get(file).push([Number(first), Number(last)]);
}
const expectedCount = Number(report.match(/sections of (\d+) of the 170 upstream unit files/)[1]);
assert.equal(selected.size, expectedCount);
const paths = (await readdir(root, {recursive: true})).map(path => path.replaceAll('\\', '/'))
  .filter(path => /^[^/]+\/test\/unit\/.*\.spec\.ts$/.test(path)).sort();
assert.equal(paths.length, 170);
const hash = createHash('sha256');
const rows = [];
for (const path of paths) {
  const text = await readFile(resolve(root, path), 'utf8');
  hash.update(path + '\0' + text + '\0');
  const ast = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0, path);
  const ranges = selected.get(path) ?? [];
  const declarations = [];
  function walk(node) {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(ast);
      if (/^(it|test)(\.(skip|only|todo))?$/.test(callee)) {
        const first = ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1;
        const last = ast.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
        declarations.push({first, last, included: ranges.some(([a, b]) => a <= first && b >= last)});
      }
    }
    ts.forEachChild(node, walk);
  }
  walk(ast);
  const absent = declarations.filter(d => !d.included);
  rows.push({path, pkg: path.split('/')[0], size: declarations.length, misses: absent.length, first: absent[0]});
}
const digest = hash.digest('hex');
assert.equal(digest, '2f03d24e2acb88b9c6a5e33a12f25802610a034932ecb3b63e490a474ad5af78', 'Upstream test corpus changed');
function counts(items) {
  const total = items.reduce((n, x) => n + x.size, 0);
  const missing = items.reduce((n, x) => n + x.misses, 0);
  return {total, missing, used: total - missing};
}
const {total, missing, used} = counts(rows);
const title = '**' + used + ' of ' + total + ' original test declarations (' +
  (100 * used / total).toFixed(1) + '%) fall inside the selected source ranges.**';
const lines = [
  '# Scope of the original unit tests', '', title, '',
  'A declaration is a direct `it()` or `test()` call in the 170 unit specs of ' +
    '[Appium 4.2.0](https://github.com/appium/appium/tree/' + revision + '). ' +
    'The [parser](../tools/unit-scope.mjs) counts the call once when the [unit runner](unit-results.md) ' +
    'loaded its entire line range, including its callback. A loop may register many cases from a single call. ' +
    'Skipped declarations and calls in conditional branches are included. Some specs also import external helpers.', '',
  'This measures source selection only. It cannot establish a pass rate, runtime coverage or feature parity. ' +
    'See the [original runtime results](unit-results.md), [HTTP comparison](fake-http.md) and ' +
    '[BiDi comparison](fake-bidi.md) for separate measurements.', '',
  '| Package | Selected | Outside selection | Total |', '| --- | ---: | ---: | ---: |',
];
for (const pkg of [...new Set(rows.map(r => r.pkg))]) {
  const c = counts(rows.filter(row => row.pkg === pkg));
  lines.push('| ' + pkg + ' | ' + c.used + ' | ' + c.missing + ' | ' + c.total + ' |');
}
lines.push('| **All** | **' + used + '** | **' + missing + '** | **' + total + '** |', '',
  '## Files with remaining declarations', '',
  'Each link opens the first declaration outside the selection. The count covers the entire file.', '',
  '| Upstream file | Selected | Outside selection |', '| --- | ---: | ---: |');
for (const row of rows.filter(r => r.misses).sort((a, b) => b.misses - a.misses || a.path.localeCompare(b.path, 'en'))) {
  const link = base + row.path + '#L' + row.first.first + '-L' + row.first.last;
  lines.push('| [`' + row.path.replace('/test/unit/', '/') + '`](' + link + ') | ' +
    (row.size - row.misses) + ' | ' + row.misses + ' |');
}
lines.push('', '[Reproduce the report](../CONTRIBUTING.md#unit-test-scope) with TypeScript 6.0.3.', '');
const data = lines.join('\n');
const output = new URL('../docs/unit-scope.md', import.meta.url);
if (action === '--print') process.stdout.write(data);
else if (action === '--write') await writeFile(output, data);
else assert.equal(await readFile(output, 'utf8'), data);
console.log(title);
