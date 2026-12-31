// Original Universal XML unit suites. All translation and queries run in Blood.
import {loadSuite} from '../suites.mjs';

const xmlFiles = {
  'android-hidden-siblings.xml': '1ac3b447e3aa90f8f11bf9f695e1cdd3d93da1f157dc36f7aa7e7eeb474166b9',
  'android-nested-transformed.xml': '9a0b5b37f7bc533ae9cbdd0c5e704ae5cee1a3063ecb1afef29f851c86b3c38b',
  'android-nested.xml': '2828ba4646fbca3df08aec68e9811655544c18b7817fe5f4a4016beb7a02ec90',
  'android-siblings-transformed.xml': '5974a805142a2a126b94498417946c74f9d113941ffd2f40043859b471a9c469',
  'android-siblings.xml': 'e8e78ab5cf80655e7a0840b6a32653bc2548f253595cf2eda6499a13c04ac692',
  'ios-edge.xml': 'dcbcc6668450724c8d5269a548a829c8ba73b02f6a230d23aa655b6c3c8d481d',
  'ios-siblings-transformed.xml': '178e0c49de2896d5be9980a046282fe598ccc54e2043941c6806a05683a29656',
  'ios-siblings.xml': '82c1cdabc458c4919fb8e5fd7dc29590a849c80122e787dce989f79e580a36ad',
  'ios-transformed-edge.xml': '120bbe2864d1f45812485aa06a65e558d3624e0530fe71cd73c9af01ede7bd02',
  'ios-transformed-path.xml': '4c2f25d8165fdb2cd403a10e2af30e9df237ef4f94a4d2fbe4f9353fd2f5eafd',
  'ios-transformed.xml': 'd979cb48a2a0d2d000803e5bda9a0aaedb4b3677dea9786f6f5c5c191e24d986',
  'ios.xml': '7ecd1f94ca0b2e137c058939037d0353770b86bfa3a8f07e068496f8bda8e668',
  'web-view.xml': '69abfc031c7d7b4da82646dd271c8894c3df6c49d0dbd8e69cb145c872761e6f',
  'android.xml': 'a0d35203fc12c8b697b597c3700a993b55c89804c20e4a68151d4561ceda293f',
  'android-transformed.xml': '031f0c4c5e2e50bd762720d0a1c017b5014243cc51c96b45aca8f865a0427084',
};

export default async function register({pinned, invoke, errors}) {
  const pin = (file, hash) => pinned(`universal-xml-plugin/${file}`, hash);
  const plugin = await pin('test/unit/plugin.spec.ts',
    '1f62848c7b0823883a184b71b6fcbc56f3f2009812344700080780ebf85da580');
  const source = await pin('test/unit/source.spec.ts',
    'cfa05c870fcd08640f78c079669acf838886d2dbd5bc6d73ea2a0b3ca6364a80');
  const xpath = await pin('test/unit/xpath.spec.ts',
    '3a13cd23a140a91bf80f61a0c7d08ec6739ee3f310dd77db8fb00e25961508c3');
  const nodeMap = await pin('test/unit/node-map.spec.ts',
    '7e2225944a064012a2cd1ac125a52cd94785ce9a783f7c0b8398288a8b6dfce2');
  const attrMap = await pin('test/unit/attr-map.spec.ts',
    '9e67b2f14877d1bd14f4deb7839a6cbb7c9e01284528c0c74dfb1527d650720f');
  const entries = await pin('test/unit/name-map-entries.ts',
    '87d8c2506708e22d1c4af637c71728243da8d169a91ea4a9a2256ef21f752146');
  const nodes = await pin('lib/node-map.ts',
    '16bbf534176e6d739caec195b37774031edbedba9cb536eed6314731fcf51aee');
  const attrs = await pin('lib/attr-map.ts',
    'f2f51f40f93b846e9bb193cad357b320c93cfe775ba87789fd34773e291bc8e1');
  const fixtures = await pin('test/fixtures/index.ts',
    '3c6f9ef8d865220bdd77ca9f31989f189a1767a1ce74c1e3f0fcf912a2e9ddd5');
  const documents = new Map();
  for (const [file, hash] of Object.entries(xmlFiles)) {
    const read = await pin(`test/fixtures/${file}`, hash);
    documents.set(file, read(1).trim());
  }
  const readFixture = async name => {
    if (!documents.has(name)) throw new Error(`Unpinned XML fixture: ${name}`);
    return documents.get(name);
  };

  const run = await loadSuite('hemium:unit-xml', `
import assert from 'node:assert/strict';
import {beforeEach, describe, it} from 'node:test';

${fixtures(11, 28)}
${entries(3, 28)}
${nodes(11, 218)}
${attrs(4, 15)}

export default function run({invoke, readFixture, errors}) {
  const REMOVE_ATTRS = invoke('removedAttributes');
  const getUniversalNodeName = (...args) => invoke('getUniversalNodeName', ...args);
  const getUniversalAttrName = (...args) => invoke('getUniversalAttrName', ...args);
  const transformSourceXml = (...args) => invoke('transformSourceXml', ...args);
  const transformQuery = (...args) => invoke('transformQuery', ...args);
  const getNodeAttrVal = (...args) => invoke('getNodeAttrVal', ...args);

  function transformAttrs(obj, keys, platform) {
    const result = invoke('transformAttrs', obj, keys, platform);
    for (const key of Object.keys(obj)) delete obj[key];
    Object.assign(obj, result.attrs);
    return result.unknowns;
  }
  function transformChildNodes(children, platform, options) {
    const result = invoke('transformChildNodes', children, platform, options);
    children.length = 0;
    for (const node of result.children) children.push(node);
    return {nodes: new Set(result.unknowns.nodes), attrs: new Set(result.unknowns.attrs)};
  }
  function runQuery(...args) {
    try {
      return invoke('runQuery', ...args).map(node => ({
        ...node, getAttribute: name => invoke('getAttribute', node, name),
      }));
    } catch (error) {
      if (error.error === 'invalid selector') error.name = 'InvalidSelectorError';
      throw error;
    }
  }

  // The original suite assigns every driver callback. Provide a plain object
  // for those mocks and forward the callbacks selected by the native plugin.
  const BaseDriver = Object;
  class UniversalXMLPlugin {
    state = {};

    async execute(next, driver, script, args) {
      const result = invoke('execute', this.state, script, args);
      if (result === null) return next();
      this.state = result.state;
      return result.value ?? undefined;
    }

    async shouldTranslate(driver, request) {
      if (!invoke('shouldTranslate', this.state, request, null)) return false;
      const context = await driver.getCurrentContext?.();
      return invoke('shouldTranslate', this.state, request, context ?? '');
    }

    async getPageSource(next, driver) {
      const source = await next();
      const request = {command: 'getPageSource', platform: driver.caps?.platformName};
      if (!await this.shouldTranslate(driver, request)) return source;
      return transformSourceXml(source, request.platform, {metadata: driver.opts}).xml;
    }

    async find(command, next, driver, using, value) {
      const request = {command, body: {using, value}, platform: driver.caps?.platformName};
      if (!await this.shouldTranslate(driver, request)) return next();
      const body = invoke('translateFind', request, await driver.getPageSource(), driver.opts?.appPackage);
      if (Array.isArray(body)) return body;
      return driver[command](body.using, body.value);
    }

    findElement(...args) { return this.find('findElement', ...args); }
    findElements(...args) { return this.find('findElements', ...args); }
  }

  ${source(7, 146)}
  ${xpath(8, 142)}
  ${nodeMap(8, 27)}
  ${attrMap(8, 37)}
  ${plugin(11, 197)}
}
`);
  run({invoke, readFixture, errors});
}
