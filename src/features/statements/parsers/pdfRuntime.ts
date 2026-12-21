import * as ExpoCrypto from 'expo-crypto';

/**
 * PDF.js (bundled by unpdf) expects a few browser globals that Hermes does not
 * provide. Install them before the PDF.js module is evaluated.
 */

type SupportedEncoding = 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252';

const ENCODING_ALIASES: Record<string, SupportedEncoding> = {
  ascii: 'windows-1252',
  cp1252: 'windows-1252',
  'iso-8859-1': 'windows-1252',
  'iso8859-1': 'windows-1252',
  'latin-1': 'windows-1252',
  'latin1': 'windows-1252',
  'unicode-1-1-utf-8': 'utf-8',
  'us-ascii': 'windows-1252',
  'utf-16': 'utf-16le',
  'utf-16be': 'utf-16be',
  'utf-16le': 'utf-16le',
  'utf-8': 'utf-8',
  'utf16be': 'utf-16be',
  'utf16le': 'utf-16le',
  'utf8': 'utf-8',
  'windows-1252': 'windows-1252',
};

// Polyfill structuredClone for environments where it is unavailable or
// called with null options (e.g. unpdf's bundled PDF.js in bare Node).
// PDF.js uses structuredClone for its fake-worker LoopbackPort messaging,
// so a shallow identity return corrupts state — we must deep-clone.
function deepCloneValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(deepCloneValue);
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
    return new (value.constructor as new (
      ...args: unknown[]
    ) => unknown)(value);
  }
  if (value instanceof Map) {
    return new Map(
      Array.from(value, ([k, v]): [unknown, unknown] => [
        deepCloneValue(k),
        deepCloneValue(v),
      ]),
    );
  }
  if (value instanceof Set) {
    return new Set(Array.from(value, deepCloneValue));
  }
  const proto = Object.getPrototypeOf(value);
  if (proto === null || proto === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value)) {
      out[k] = deepCloneValue((value as Record<string, unknown>)[k]);
    }
    return out;
  }
  // Class instances / other exotic objects: return as-is.
  return value;
}

if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = (value, options) => {
    if (options == null) {
      return deepCloneValue(value);
    }
    // Handle JSON/lossy serialization directly to avoid recursion
    if (
      typeof options === 'object' &&
      options !== null &&
      ('json' in options || 'lossy' in options)
    ) {
      return JSON.parse(JSON.stringify(value));
    }
    return deepCloneValue(value);
  };
}

const WINDOWS_1252_CHARS: Record<number, string> = {
  0x80: '€',
  0x82: '‚',
  0x83: 'ƒ',
  0x84: '„',
  0x85: '…',
  0x86: '†',
  0x87: '‡',
  0x88: 'ˆ',
  0x89: '‰',
  0x8a: 'Š',
  0x8b: '‹',
  0x8c: 'Œ',
  0x8e: 'Ž',
  0x91: '‘',
  0x92: '’',
  0x93: '“',
  0x94: '”',
  0x95: '•',
  0x96: '–',
  0x97: '—',
  0x98: '˜',
  0x99: '™',
  0x9a: 'š',
  0x9b: '›',
  0x9c: 'œ',
  0x9e: 'ž',
  0x9f: 'Ÿ',
};

interface TextDecoderOptions {
  fatal?: boolean;
  ignoreBOM?: boolean;
}

function toBytes(input?: ArrayBuffer | ArrayBufferView | null): Uint8Array {
  if (input == null) {
    return new Uint8Array(0);
  }
  if (input instanceof Uint8Array) {
    return input;
  }
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  return new Uint8Array(input);
}

function decodeUtf8(
  bytes: Uint8Array,
  fatal: boolean,
  ignoreBOM: boolean,
): string {
  let index =
    !ignoreBOM &&
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
      ? 3
      : 0;
  let result = '';

  while (index < bytes.length) {
    const first = bytes[index];
    if (first < 0x80) {
      result += String.fromCharCode(first);
      index += 1;
      continue;
    }

    let continuationCount: number;
    let codePoint: number;
    let minimum: number;

    if (first >= 0xc2 && first <= 0xdf) {
      continuationCount = 1;
      codePoint = first & 0x1f;
      minimum = 0x80;
    } else if (first >= 0xe0 && first <= 0xef) {
      continuationCount = 2;
      codePoint = first & 0x0f;
      minimum = 0x800;
    } else if (first >= 0xf0 && first <= 0xf4) {
      continuationCount = 3;
      codePoint = first & 0x07;
      minimum = 0x10000;
    } else {
      if (fatal) {
        throw new TypeError('The encoded data was not valid UTF-8.');
      }
      result += '\uFFFD';
      index += 1;
      continue;
    }

    if (index + continuationCount >= bytes.length) {
      if (fatal) {
        throw new TypeError('The encoded data was not valid UTF-8.');
      }
      result += '\uFFFD';
      break;
    }

    let valid = true;
    for (let offset = 1; offset <= continuationCount; offset += 1) {
      const next = bytes[index + offset];
      if ((next & 0xc0) !== 0x80) {
        valid = false;
        break;
      }
      codePoint = (codePoint << 6) | (next & 0x3f);
    }

    if (
      !valid ||
      codePoint < minimum ||
      codePoint > 0x10ffff ||
      (codePoint >= 0xd800 && codePoint <= 0xdfff)
    ) {
      if (fatal) {
        throw new TypeError('The encoded data was not valid UTF-8.');
      }
      result += '\uFFFD';
      index += 1;
      continue;
    }

    result += String.fromCodePoint(codePoint);
    index += continuationCount + 1;
  }

  return result;
}

function decodeUtf16(
  bytes: Uint8Array,
  littleEndian: boolean,
  fatal: boolean,
  ignoreBOM: boolean,
): string {
  let index = 0;
  if (!ignoreBOM && bytes.length >= 2) {
    if (littleEndian && bytes[0] === 0xff && bytes[1] === 0xfe) {
      index = 2;
    } else if (!littleEndian && bytes[0] === 0xfe && bytes[1] === 0xff) {
      index = 2;
    }
  }

  if ((bytes.length - index) % 2 !== 0) {
    if (fatal) {
      throw new TypeError('The encoded data was not valid UTF-16.');
    }
  }

  let result = '';
  for (; index + 1 < bytes.length; index += 2) {
    const codeUnit = littleEndian
      ? bytes[index] | (bytes[index + 1] << 8)
      : (bytes[index] << 8) | bytes[index + 1];
    result += String.fromCharCode(codeUnit);
  }
  return result;
}

function decodeWindows1252(bytes: Uint8Array): string {
  let result = '';
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = bytes[index];
    result += WINDOWS_1252_CHARS[byte] ?? String.fromCharCode(byte);
  }
  return result;
}

class TextDecoderPolyfill {
  readonly encoding: SupportedEncoding;
  readonly fatal: boolean;
  readonly ignoreBOM: boolean;

  constructor(label = 'utf-8', options: TextDecoderOptions = {}) {
    const normalized = String(label).trim().toLowerCase();
    const encoding = ENCODING_ALIASES[normalized];
    if (!encoding) {
      throw new RangeError(`Unsupported text encoding: ${label}`);
    }
    this.encoding = encoding;
    this.fatal = options.fatal === true;
    this.ignoreBOM = options.ignoreBOM === true;
  }

  decode(input?: ArrayBuffer | ArrayBufferView | null): string {
    const bytes = toBytes(input);
    if (this.encoding === 'utf-8') {
      return decodeUtf8(bytes, this.fatal, this.ignoreBOM);
    }
    if (this.encoding === 'utf-16le') {
      return decodeUtf16(bytes, true, this.fatal, this.ignoreBOM);
    }
    if (this.encoding === 'utf-16be') {
      return decodeUtf16(bytes, false, this.fatal, this.ignoreBOM);
    }
    return decodeWindows1252(bytes);
  }
}

function encodeUtf8(input: string): Uint8Array {
  const bytes: number[] = [];
  for (const character of input) {
    let codePoint = character.codePointAt(0) ?? 0xfffd;
    if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
      codePoint = 0xfffd;
    }

    if (codePoint < 0x80) {
      bytes.push(codePoint);
    } else if (codePoint < 0x800) {
      bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint < 0x10000) {
      bytes.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

class TextEncoderPolyfill {
  readonly encoding = 'utf-8';

  encode(input = ''): Uint8Array {
    return encodeUtf8(String(input));
  }
}

function installTextEncoding() {
  const scope = globalThis as typeof globalThis & {
    TextDecoder?: typeof TextDecoder;
    TextEncoder?: typeof TextEncoder;
  };

  if (typeof scope.TextDecoder === 'undefined') {
    scope.TextDecoder = TextDecoderPolyfill as unknown as typeof TextDecoder;
  }
  if (typeof scope.TextEncoder === 'undefined') {
    scope.TextEncoder = TextEncoderPolyfill as unknown as typeof TextEncoder;
  }
}

function installCrypto() {
  const scope = globalThis as typeof globalThis & { crypto?: Crypto };
  const getRandomValues = <T extends ArrayBufferView>(array: T): T => {
    ExpoCrypto.getRandomValues(
      array as unknown as Parameters<typeof ExpoCrypto.getRandomValues>[0],
    );
    return array;
  };
  const randomUUID = () => ExpoCrypto.randomUUID();

  let cryptoObject =
    scope.crypto && typeof scope.crypto === 'object'
      ? scope.crypto
      : ({} as Crypto);

  try {
    if (typeof cryptoObject.getRandomValues !== 'function') {
      Object.defineProperty(cryptoObject, 'getRandomValues', {
        configurable: true,
        value: getRandomValues,
        writable: true,
      });
    }
    if (typeof cryptoObject.randomUUID !== 'function') {
      Object.defineProperty(cryptoObject, 'randomUUID', {
        configurable: true,
        value: randomUUID,
        writable: true,
      });
    }
  } catch {
    cryptoObject = { getRandomValues, randomUUID } as unknown as Crypto;
  }

  if (scope.crypto !== cryptoObject) {
    try {
      Object.defineProperty(scope, 'crypto', {
        configurable: true,
        value: cryptoObject,
        writable: true,
      });
    } catch {
      // Some JS engines expose a frozen global object; PDF.js will report a
      // clear error later if it actually needs crypto.
    }
  }
}

function installUrlParse() {
  if (typeof URL === 'undefined') {
    return;
  }

  const urlConstructor = URL as typeof URL & {
    parse?: (url: string, base?: string | URL) => URL | null;
  };
  if (typeof urlConstructor.parse === 'function') {
    return;
  }

  try {
    Object.defineProperty(urlConstructor, 'parse', {
      configurable: true,
      value: (url: string, base?: string | URL) => {
        try {
          return new URL(url, base);
        } catch {
          return null;
        }
      },
      writable: true,
    });
  } catch {
    // URL.parse is only needed for URL-based PDFs; file bytes still work.
  }
}

installTextEncoding();
installCrypto();
installUrlParse();
