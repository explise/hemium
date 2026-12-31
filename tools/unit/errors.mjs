import {loadSuite} from '../suites.mjs';

export default async function register({pinned, invoke}) {
  const spec = await pinned('base-driver/test/unit/protocol/errors.spec.ts',
    'f2bb3e746f6f402c30dcff863bd3ef16f91a463c3ae4f1e6c31353611c7ad251');

  // Error.message and Error.stack are non-enumerable in Node. Transport
  // these fields as plain values, keeping the actual exception local.
  function record(exception) {
    if (exception == null) return exception;
    const {name, message, stack, error, w3cStatus, stacktrace, data, response, httpStatus} = exception;
    return {name, message, stack, error, w3cStatus, stacktrace, data, response, httpStatus};
  }
  class ProtocolError extends Error {
    constructor(value) {
      super(value.message);
      Object.assign(this, value);
    }
    bidiErrObject(id) { return invoke('bidi', record(this), id); }
  }
  class BadParametersError extends ProtocolError {
    constructor(...args) { super(invoke('badParameters', ...args)); }
  }
  class ProxyRequestError extends Error {
    constructor(message, response, httpStatus) {
      super(message);
      this.name = this.constructor.name;
      this.response = response;
      this.httpStatus = httpStatus;
    }
    getActualError() { return new ProtocolError(invoke('actual', record(this))); }
  }

  // Resolve every constructor from the native catalog, independently of
  // the expected error names, signatures and messages in the original suite.
  const errors = new Proxy({ProxyRequestError}, {
    get(types, key) {
      if (typeof key !== 'string' || Object.hasOwn(types, key)) return types[key];
      const type = invoke('named', key);
      if (!type) return undefined;
      types[key] = class extends ProtocolError {
        static get name() { return type.name; }
        static error() { return type.error; }
        constructor(...args) { super(invoke('named', key, ...args)); }
      };
      return types[key];
    },
  });

  const run = await loadSuite('hemium:unit-errors', `
${spec(1, 3)}
// The in-memory module has a URL but no filesystem-backed import.meta.filename.
const basename = path.basename(import.meta.url, path.extname(import.meta.url));
${spec(11, 203)}
export default function register({HTTPStatusCodes, BadParametersError, errors,
    errorFromW3CJsonCode, getResponseForW3CError, isErrorType}) {
  ${spec(205, 430)}
}
`);
  run({
    HTTPStatusCodes: invoke('httpStatusCodes'), BadParametersError, errors,
    errorFromW3CJsonCode: (...args) => new ProtocolError(invoke('fromW3C', ...args)),
    getResponseForW3CError: error => invoke('response', record(error)),
    isErrorType: (error, type) => invoke('isType', record(error), type.name),
  });
}
