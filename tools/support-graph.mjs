// Capture dependency edges used by support/test/unit/internal/layering.spec.ts.
// The VM parser reads specifiers only. No upstream module is linked or run.
import assert from 'node:assert/strict';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {posix, resolve} from 'node:path';
import {SourceTextModule} from 'node:vm';

if (!process.argv[2]) throw new Error('usage: node --experimental-vm-modules tools/support-graph.mjs /path/to/appium [--check]');
const root = resolve(process.argv[2], 'packages/support/lib');
const files = (await readdir(root, {recursive: true}))
  .filter(p => p.endsWith('.ts') && !p.endsWith('.d.ts')).map(p => p.replaceAll('\\', '/')).sort();
const lines = [
  '// Generated from Appium 4.2.0 by tools/support-graph.mjs (Apache-2.0).',
  '// Each key is a source file. A leading ? marks an erased type-only edge.',
  'namespace hemium.support_tests', '',
  'priv const SUPPORT_GRAPH: str = """', '{',
];
const entries = [];
let declarations = 0;
for (const file of files) {
  const source = await readFile(resolve(root, file), 'utf8');
  const js = stripTypeScriptTypes(source, {mode: 'transform'});
  const runtime = new Set(new SourceTextModule(js).dependencySpecifiers.filter(s => s.startsWith('.')));
  const all = [...source.matchAll(/\b(?:from|import)\s*['"](\.{1,2}\/[^'"]+)['"]/g)].map(m => m[1]);
  declarations += all.length;
  for (const dep of runtime) assert(all.includes(dep), file + ' -> ' + dep);
  const edges = [...new Set(all)].map(dep => (runtime.has(dep) ? '' : '?') +
    posix.join(posix.dirname(file), dep.replace(/\.js$/, '.ts')));
  entries.push('  ' + JSON.stringify(file) + ': ' + JSON.stringify(edges));
}
assert.equal(files.length, 37);
assert.equal(declarations, 91);
lines.push(entries.join(',\n'), '}', '"""', '');
const output = new URL('../tests/support_graph.blood', import.meta.url);
if (process.argv.includes('--check')) assert.equal(await readFile(output, 'utf8'), lines.join('\n'));
else await writeFile(output, lines.join('\n'));
console.log('Verified ' + declarations + ' relative import/export declarations in ' + files.length + ' support files');
