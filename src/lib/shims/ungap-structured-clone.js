'use strict';

/**
 * Metro shim for @ungap/structured-clone@1.3.1.
 *
 * The upstream `serialize` destructures `{json, lossy} = {}` which throws
 * when options is `null` (which PDF.js' fake-worker LoopbackPort passes).
 * This shim provides a null-safe `structuredClone` implementation.
 */
function deepClone(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(deepClone);
  }
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags);
  }
  if (value instanceof ArrayBuffer) {
    return value.slice(0);
  }
  if (ArrayBuffer.isView(value)) {
    return new value.constructor(value);
  }
  if (value instanceof Map) {
    return new Map(Array.from(value, ([k, v]) => [deepClone(k), deepClone(v)]));
  }
  if (value instanceof Set) {
    return new Set(Array.from(value, deepClone));
  }
  const proto = Object.getPrototypeOf(value);
  if (proto === null || proto === Object.prototype) {
    const out = {};
    for (const k of Object.keys(value)) {
      out[k] = deepClone(value[k]);
    }
    return out;
  }
  // Class instances / other exotic objects: return as-is.
  return value;
}

function structuredClonePolyfill(value, options) {
  if (options == null) {
    return deepClone(value);
  }
  // json/lossy path: go through JSON round-trip (matches native behaviour)
  if (typeof options === 'object' && ('json' in options || 'lossy' in options)) {
    try {
      return JSON.parse(JSON.stringify(value));
    } catch {
      return deepClone(value);
    }
  }
  return deepClone(value);
}

module.exports = structuredClonePolyfill;
module.exports.default = structuredClonePolyfill;

// Named exports used by some bundlers; keep them null-safe.
module.exports.serialize = function serialize(value, options) {
  const opts = options == null ? {} : options;
  if (opts.json || opts.lossy) {
    return [JSON.stringify(value)];
  }
  return [value];
};

module.exports.deserialize = function deserialize(value) {
  if (Array.isArray(value) && value.length === 1 && typeof value[0] === 'string') {
    try {
      return JSON.parse(value[0]);
    } catch {
      return value[0];
    }
  }
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
};
