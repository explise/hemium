import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {loadSuite} from '../suites.mjs';

// Marshal object identity along with the data. Keep one original JS object per
// index so the native conversion can explicitly elect to reuse unchanged nodes.
function encode(input, original = []) {
  const nodes = [];
  const seen = new Map();
  function visit(value) {
    if (seen.has(value)) return seen.get(value);
    const id = nodes.length;
    nodes.push(null);
    original.push(value);
    if (value !== null && typeof value === 'object') seen.set(value, id);
    if (value === null) nodes[id] = {kind: 'null'};
    else if (typeof value === 'boolean') nodes[id] = {kind: 'bool', value};
    else if (typeof value === 'string' || typeof value === 'number') nodes[id] = {kind: typeof value, value};
    else if (value instanceof Date) nodes[id] = {kind: 'date', value: value.getTime()};
    else if (value instanceof Uint8Array || value instanceof ArrayBuffer) {
      nodes[id] = {kind: 'data', value: Buffer.from(value).toString('base64')};
    } else if (Array.isArray(value)) nodes[id] = {kind: 'array', value: value.map(visit)};
    else nodes[id] = {kind: 'dict', keys: Object.keys(value), value: Object.values(value).map(visit)};
    return id;
  }
  return {root: visit(input), nodes};
}

export function decode({root, nodes}, original, changed) {
  const seen = new Map();
  function visit(id) {
    if (changed && !changed[id]) return original[id];
    if (seen.has(id)) return seen.get(id);
    const {kind, keys, value} = nodes[id];
    let result;
    switch (kind) {
      case 'array': result = value.map(visit); break;
      case 'dict': result = Object.fromEntries(keys.map((key, i) => [key, visit(value[i])])); break;
      case 'date': result = new Date(value); break;
      case 'data': result = Buffer.from(value, 'base64'); break;
      case 'null': result = null; break;
      default: result = value;
    }
    seen.set(id, result);
    return result;
  }
  return visit(root);
}

const fixtureRoot = '/support';
async function fixtures(packages) {
  // Only the two digest-pinned test assets are read during registration.
  // The test suite itself receives an in-memory copy, including all writes.
  const files = new Map();
  for (const [file, sha256] of [
    ['sample_binary.plist', 'fa80fd75c344a02bf470d1d934261358d3eddfeb795282c665a3119493795ced'],
    ['sample_text.plist', 'b759eb54139b4b0fc96f461858be85c97888cb981733d6b0f165f60beecad23f'],
  ]) {
    const path = join('test', 'unit', 'assets', file);
    const data = await readFile(join(packages, 'support', path));
    if (createHash('sha256').update(data).digest('hex') !== sha256) throw new Error('Unpinned fixture ' + path);
    files.set(join(fixtureRoot, path), data);
  }
  return files;
}

export default async function register({pinned, invoke, packages}) {
  const spec = await pinned('support/test/unit/plist.spec.ts',
    '765561435bb0931eda732cbdbd57b2a8c4f1c9b851a7c8e33f568027aff18e24');
  const internal = await pinned('support/test/unit/internal/plist-values.spec.ts',
    'c23a28bcc1104ce035ba3345388c3f4fd8be283588770145f21b40c6e9bcdb53');
  const files = await fixtures(packages);
  let serial = 0;
  const tempDir = {async openDir() { return '/temporary-' + ++serial; }};
  const fs = {
    async readFile(path) { return Buffer.from(files.get(path)); },
    async writeFile(path, data) { files.set(path, Buffer.from(data)); },
    async copyFile(from, to) { await fs.writeFile(to, await fs.readFile(from)); },
  };
  const base64 = data => Buffer.from(data).toString('base64');
  const parseBinary = data => decode(invoke('parseBinary', base64(data)));
  const plist = {
    parsePlist(data) { return decode(invoke('parsePlist', base64(data))); },
    parseBinaryPlist(data) { return invoke('parseBinaryPlist', base64(data)).map(doc => decode(doc)); },
    createBinaryPlist(value) { return Buffer.from(invoke('createBinaryPlist', encode(value)), 'base64'); },
    createPlist(value, binary = false) {
      const result = Buffer.from(invoke('createPlist', encode(value), binary), 'base64');
      return binary ? result : result.toString('utf8');
    },
    async parsePlistFile(path, mustExist = true) {
      return decode(invoke('parsePlistFile', {data: files.get(path)?.toString('base64'), mustExist}));
    },
    async updatePlistFile(path, fields, binary = true, mustExist = true) {
      const source = {data: files.get(path)?.toString('base64'), binary, mustExist};
      files.set(path, Buffer.from(invoke('updatePlistFile', source, encode(fields)), 'base64'));
    },
  };
  const convert = method => value => {
    const original = [];
    const {doc, changed} = invoke(method, encode(value, original));
    return decode(doc, original, changed);
  };
  const run = await loadSuite('hemium:unit-plist', `
${spec(1, 3)}
export default function register({SUPPORT_ROOT, fs, tempDir, plist, parseBinary, fromCfUidDeep, toCfUidDeep}) {
  ${spec(10, 193)}
  ${internal(6, 18)}
}
`);
  run({SUPPORT_ROOT: fixtureRoot, fs, tempDir, plist, parseBinary,
    fromCfUidDeep: convert('fromCfUidDeep'), toCfUidDeep: convert('toCfUidDeep')});
}
