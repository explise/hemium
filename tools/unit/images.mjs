// Native bindings for the original packages/images-plugin/test/unit suites.
import {createRequire, registerHooks} from 'node:module';
import {after, mock} from 'node:test';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {loadSuite} from '../suites.mjs';
import {timeoutDriver} from './timeouts.mjs';

// Preserve the original stub setup and inspection vocabulary on Node's
// recorded functions. The call history comes from node:test.
function createSandbox() {
  const methods = [];
  return {
    stub(target, name) {
      const fn = mock.fn();
      if (target) {
        const original = Object.getOwnPropertyDescriptor(target, name);
        if (typeof target[name] !== 'function') throw new TypeError(`Missing callback ${name}`);
        target[name] = fn;
        methods.push(() => {
          if (original) Object.defineProperty(target, name, original);
          else delete target[name];
        });
      }
      const change = (impl, index) => {
        if (index == null) fn.mock.mockImplementation(impl);
        else fn.mock.mockImplementationOnce(impl, index);
        return fn;
      };
      const behavior = index => ({
        callsFake: impl => change(impl, index),
        returns: value => change(() => value, index),
        resolves: value => change(async () => value, index),
        rejects: error => change(async () => { throw error; }, index),
        throws: error => change(() => { throw error; }, index),
      });
      const calls = () => fn.mock.calls.map(call => ({args: call.arguments}));
      Object.assign(fn, behavior(), {
        getCalls: calls,
        onFirstCall: () => behavior(0),
        onSecondCall: () => behavior(1),
        resetHistory: () => fn.mock.resetCalls(),
        reset() { fn.mock.resetCalls(); change(() => {}); },
      });
      return Object.defineProperties(fn, {
        args: {get: () => calls().map(call => call.args)},
        firstCall: {get: () => calls()[0]},
        secondCall: {get: () => calls()[1]},
        lastCall: {get: () => calls().at(-1)},
        called: {get: () => fn.mock.callCount() > 0},
        calledTwice: {get: () => fn.mock.callCount() === 2},
        callCount: {get: () => fn.mock.callCount()},
      });
    },
    restore() { for (const restore of methods.reverse()) restore(); },
  };
}

const base64 = value => Buffer.isBuffer(value) ? value.toString('base64') : value;
const asBuffer = value => Buffer.from(value, 'base64');
class InvalidElementStateError extends Error {}
class NoImageOccurrencesError extends Error {}

// The finder fixture API uses two operations, PNG creation and metadata.
// Both go through the native image codec, without a Sharp dependency.
function pngFixture(invoke, input) {
  return {
    png() { return this; },
    async toBuffer() { return asBuffer(invoke('createPng', input.create)); },
    async metadata() { return invoke('metadata', base64(input)); },
  };
}

function imageBindings(invoke, invokeFor, compare) {
  const timeout = (...args) => invokeFor('timeouts', ...args);
  class BaseDriver extends timeoutDriver(timeout) {
    locatorStrategies = [];
    async findElOrElsWithProcessing(strategy) { return invoke('validateLocator', strategy, this.locatorStrategies); }
    async findElementFromElement(...args) { return this.findElOrElsWithProcessing(...args); }
    async findElementsFromElement(...args) { return this.findElOrElsWithProcessing(...args); }
    settings = {
      values: timeout('newSettings', {}),
      getSettings() { return this.values; },
      async update(updates) { this.values = timeout('updateSettings', this.values, updates).settings; },
    };
  }
  const util = {
    wrapElement: id => invoke('wrapElement', id),
    unwrapElement: obj => invoke('unwrapElement', obj),
  };

  class ImageElement {
    constructor({template, score, match, finder, rect, containerRect, pixelScale, rectInPixels, getContainerRect}) {
      this.finder = finder;
      this.getContainerRect = getContainerRect;
      this.data = invoke('newElement', {
        template: base64(template), score, match: base64(match), ...rect,
        cx: containerRect?.x, cy: containerRect?.y, cw: containerRect?.width, ch: containerRect?.height,
        sx: pixelScale?.xScale, sy: pixelScale?.yScale, pixels: rectInPixels,
      });
    }
    static from(data, finder, getContainerRect) {
      return Object.assign(Object.create(this.prototype), {data, finder, getContainerRect});
    }
    get id() { return this.data.id; }
    get rect() { const {x, y, width, height} = this.data; return {x, y, width, height}; }
    get containerRect() {
      const {cx: x, cy: y, cw: width, ch: height} = this.data;
      return width ? {x, y, width, height} : null;
    }
    get pixelScale() {
      const {sx: xScale, sy: yScale} = this.data;
      return xScale ? {xScale, yScale} : null;
    }
    get rectInPixels() { return this.data.pixels; }
    get originalImage() { return invoke('element', this.data, 'getElementScreenshot'); }
    get matchedImage() { return invoke('element', this.data, 'getAttribute', 'visual'); }
    get score() { return invoke('element', this.data, 'getAttribute', 'score'); }
    get deviceRect() { return invoke('element', this.data, 'getElementRect'); }
    get size() { return invoke('element', this.data, 'getSize'); }
    get location() { return invoke('element', this.data, 'getLocation'); }
    get center() { return invoke('element', this.data, 'click'); }
    asElement() { return invoke('asElement', this.data); }
    equals(other) { return invoke('equals', this.data, other.data); }
    static async execute(driver, el, cmd, ...args) {
      const result = invoke('element', el.data, cmd, args[0]);
      return cmd === 'click' ? el.click(driver) : result;
    }
    async find(multiple, driver, strategy, selector) {
      return this.finder.findByImage(asBuffer(selector), driver, {
        multiple, strategy, containerRect: this.rect, pixelScale: this.pixelScale, containerRectInPixels: this.rectInPixels,
      });
    }
    async click(driver) {
      const settings = driver.settings.getSettings();
      let updated;
      if (invoke('requiresRefresh', settings)) {
        try {
          updated = await this.finder?.findByImage(asBuffer(this.originalImage), driver, {
            shouldCheckStaleness: true, ignoreDefaultImageTemplateScale: true,
            containerRect: this.containerRect, containerRectInPixels: this.rectInPixels,
            getContainerRect: this.getContainerRect, pixelScale: this.pixelScale,
          });
        } catch (error) {
          if (error && !error.error) throw error;
        }
      }
      const {element, tap} = invoke('click', this.data, settings, updated?.data, {
        performActions: typeof driver.performActions === 'function',
        performTouch: typeof driver.performTouch === 'function',
      });
      this.data = element;
      return tap.touch ? driver.performTouch(tap.touch) : driver.performActions(tap.actions);
    }
  }

  class ImageElementFinder {
    containers = new Map();
    constructor(max, {maxSizeBytes, log} = {}) {
      this.state = {imageCacheItems: max, imageCacheDataBytes: maxSizeBytes};
      this.log = log;
    }
    commit({state, value, warning}) {
      this.state = state;
      if (warning) this.log?.warn(warning);
      return value;
    }
    registerImageElement(el) { return this.registerImageElements([el])[0]; }
    registerImageElements(els, policy) {
      return this.commit(invoke('registerElements', this.state, els.map(el => el.data), policy));
    }
    getImageElement(id) {
      const data = this.commit(invoke('getImageElement', this.state, id));
      if (data) return ImageElement.from(data, this, this.containers.get(id));
    }
    async ensureTemplateSize(template, size) {
      return asBuffer(invoke('ensureTemplateSize', base64(template), size));
    }
    async fixImageTemplateScale(template, options) {
      return asBuffer(invoke('fixImageTemplateScale', base64(template), options));
    }
    async getScreenshotForImageFind(driver, size, containerRect, native, opts = {}) {
      const image = await driver.getScreenshot?.();
      try {
        const frame = invoke('screen', image, size, driver.settings.getSettings(),
          {containerRect, native, pixelScale: opts.pixelScale, containerRectInPixels: opts.containerRectInPixels});
        if (frame.screenshot) frame.screenshot = asBuffer(frame.screenshot);
        return frame;
      } catch (error) {
        if (error.error === 'invalid element state') throw new InvalidElementStateError(error.message);
        throw error;
      }
    }

    // finder.spec.ts injects the comparator and selected driver methods. Feed
    // those callbacks real PNGs produced by Blood and return the local matches
    // to its cache, coordinate conversion and staleness handling.
    async findWithComparator(template, driver, opts) {
      const settings = driver.settings.getSettings();
      const window = await driver.getWindowRect?.();
      const plan = invoke('plan', settings, window, opts);
      let prepared = template;
      let frame;
      let matches = [];
      try {
        await driver.implicitWaitForCondition(async () => {
          const native = await opts.getContainerRect?.();
          const container = native ?? opts.containerRect;
          frame = await this.getScreenshotForImageFind(driver, window, container, Boolean(native), opts);
          if (frame.crop === null) return false;
          prepared = plan.fit ? await this.ensureTemplateSize(template, frame.crop ?? window) : template;
          prepared = await this.fixImageTemplateScale(prepared, {...plan.scale, ...frame.scale});
          try {
            const result = await compare(plan.mode, frame.screenshot, prepared, plan.options);
            matches = Array.isArray(result) ? result : [result];
            return matches.length > 0;
          } catch (error) {
            if (error instanceof NoImageOccurrencesError) return false;
            throw error;
          }
        });
      } catch (error) {
        if (error.error !== 'timeout') throw error;
      }
      const request = {...opts, settings, crop: frame?.crop, pixelScale: frame?.pixelScale ?? opts.pixelScale};
      const result = this.commit(invoke('matches', this.state, request, base64(prepared), matches));
      if (opts.shouldCheckStaleness) return ImageElement.from(result, this, opts.getContainerRect);
      if (opts.getContainerRect) {
        for (const el of [result].flat()) this.containers.set(util.unwrapElement(el), opts.getContainerRect);
      }
      return result;
    }
    async findByImage(template, driver, opts = {}) {
      if (compare) return this.findWithComparator(template, driver, opts);
      const {command, elementId} = opts;
      const settings = driver.settings.getSettings();
      const screenshot = await driver.getScreenshot();
      const window = await driver.getWindowRect();
      const rect = opts.native && await driver.getElementRect?.(opts.native);
      return this.commit(invoke('handle', this.state, command, {settings, screenshot, window, rect, elementId},
        {using: opts.strategy, value: base64(template)}));
    }
  }

  class ImageElementPlugin {
    finder = new ImageElementFinder();
    async compareImages(next, driver, mode, first, second, options) {
      return invoke('compareImages', {mode, firstImage: base64(first), secondImage: base64(second), options});
    }
    async find(command, next, driver, strategy, selector, elementId) {
      const route = invoke('route', command, [strategy, selector, elementId], this.finder.state);
      if (!route) return next();
      return this.finder.findByImage(selector, driver, {command, strategy, ...route});
    }
    findElement(...args) { return this.find('findElement', ...args); }
    findElements(...args) { return this.find('findElements', ...args); }
    findElementFromElement(...args) { return this.find('findElementFromElement', ...args); }
    findElementsFromElement(...args) { return this.find('findElementsFromElement', ...args); }
    async handle(next, driver, cmd, ...args) {
      const route = invoke('route', cmd, args, this.finder.state);
      if (!route) return next();
      const params = {...route, name: args[0], settings: driver.settings.getSettings()};
      if (cmd === 'click' && invoke('requiresRefresh', params.settings)) {
        params.screenshot = await driver.getScreenshot();
        params.window = await driver.getWindowRect();
        if (route.native) params.rect = await driver.getElementRect?.(route.native);
      }
      const result = this.finder.commit(invoke('handle', this.finder.state, cmd, params, {}));
      if (cmd === 'click') return result.touch ? driver.performTouch(result.touch) : driver.performActions(result.actions);
      return result;
    }
    async performActions(next, driver, sequences) {
      const {actions} = this.finder.commit(invoke('handle', this.finder.state, 'performActions', {}, {actions: sequences}));
      sequences.splice(0, sequences.length, ...actions);
      return next();
    }
  }
  return {BaseDriver, ImageElement, ImageElementFinder, ImageElementPlugin, util};
}

// Resolve both imports to the same real binding. Only the synthetic suite
// needs a resolver because it has no filesystem parent for Node's lookup.
function openCvHost(invoke, packages) {
  const require = createRequire(resolve(process.env.OPENCV_PREFIX ?? packages, 'package.json'));
  return async function initOpenCv() {
    let cv;
    let step = invoke('initOpenCv', false, false);
    const name = step.module_name;
    const url = pathToFileURL(require.resolve(name)).href;
    const hooks = registerHooks({
      resolve(specifier, context, next) {
        if (specifier === name && context.parentURL === 'hemium:unit-images') return {shortCircuit: true, url};
        return next(specifier, context);
      },
    });
    after(() => hooks.deregister());
    const before = new Map(['unhandledRejection', 'uncaughtException'].map(event => [event, process.listeners(event)]));
    ({default: cv} = await import(url));
    const added = new Map([...before].map(([event, prior]) =>
      [event, process.listeners(event).filter(fn => !prior.includes(fn))]));
    const cleanup = event => {
      for (const fn of added.get(event) ?? []) process.removeListener(event, fn);
    };
    after(() => { for (const event of added.keys()) cleanup(event); });
    while (!step.ready) {
      if (step.wait_ms) await delay(step.wait_ms);
      step = invoke('initOpenCv', true, typeof cv[step.probe] === 'function');
    }
    cleanup(step.remove_abort_event);
  };
}

export default async function register({pinned, invoke, packages, invokeFor, errors}) {
  const opencv = await pinned('opencv/test/unit/opencv.spec.ts',
    '86d20ef2b0a50fc3ab7ea05cb2622cd054a1f1891c1a862b754ca4c1f9f650f2');
  const finder = await pinned('images-plugin/test/unit/finder.spec.ts',
    'c9f2a824711e7965d6a822f2eaf8cec71fe19a9735ba236f9e25fa0a56c76e1d');
  const element = await pinned('images-plugin/test/unit/image-element.spec.ts',
    '7099a1aabb1b5cfa8b492a6bf1b87f470d2d104ca71fbb187d6d6813b1c6dab0');
  const plugin = await pinned('images-plugin/test/unit/plugin.spec.ts',
    '4379004a9712848895947c1dd494bf9b297c53dcdafea15849a61bf87d89a1fd');
  const fixtures = resolve(packages, 'images-plugin/test/fixtures');
  await pinned('images-plugin/test/fixtures/img1.png', 'b6084f54d71a1d6992bf79af21cac2dbbf58c00dbf6cb849ae3873a8dd10aab4');
  await pinned('images-plugin/test/fixtures/img2.png', '5274c3c5780380fa311fb4a9e8f2f68332b5040e68f5cf77facd9ba288d75e12');
  await pinned('images-plugin/test/fixtures/img2_part.png', '08926cb9c215488131f4e5a7b012137dc181f53ba2f59f7e461c08ff8d3420de');
  const run = await loadSuite('hemium:unit-images', `
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import {afterEach, before, beforeEach, describe, it} from 'node:test';

export default function run({invoke, initOpenCv, createSandbox, bindings, FIXTURES_DIR, sharp, errors, NoImageOccurrencesError}) {
  ${opencv(44, 52)}
  const {IMAGE_STRATEGY, IMAGE_ELEMENT_PREFIX, GET_SIMILARITY_MODE, MATCH_FEATURES_MODE, MATCH_TEMPLATE_MODE} = invoke('constants');
  const {BaseDriver, ImageElement, ImageElementFinder, ImageElementPlugin, util} = bindings();
  const getImgElFromArgs = args => invoke('getImgElFromArgs', args) ?? undefined;
  ${element(14, 510)}
  ${plugin(15, 378)}
  {
    // The upstream module mock is injected as a callback instead of loading
    // the original TypeScript implementation.
    ${finder(18, 18)}
    const {BaseDriver, ImageElement, ImageElementFinder, ImageElementPlugin, util} = bindings(compareStub);
    ${finder(23, 928)}
  }
}
`);
  run({
    initOpenCv: openCvHost(invoke, packages),
    invoke, createSandbox, bindings: compare => imageBindings(invoke, invokeFor, compare), FIXTURES_DIR: fixtures,
    sharp: input => pngFixture(invoke, input), errors: {...errors, InvalidElementStateError}, NoImageOccurrencesError,
  });
}
