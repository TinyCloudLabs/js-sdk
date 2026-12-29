import {
  external_exports
} from "./chunk-DPEB6NTC.js";
import {
  Field,
  _abool2,
  _abytes2,
  _createCurveFields,
  _validateObject,
  aInRange,
  bitLen,
  bitMask,
  bytesToNumberBE,
  createHmacDrbg,
  ed25519,
  ensureBytes,
  getMinHashLength,
  mapHashToField,
  memoized,
  mulEndoUnsafe,
  nLength,
  negateCt,
  normalizeZ,
  numberToHexUnpadded,
  pippenger,
  wNAF
} from "./chunk-CW7E22B3.js";
import {
  sha256 as sha2562
} from "./chunk-ZCNPPHH7.js";
import {
  Hash,
  abytes,
  aexists,
  ahash,
  bytesToHex,
  clean,
  concatBytes,
  hexToBytes,
  isBytes,
  randomBytes,
  sha256,
  sha384,
  sha512,
  toBytes
} from "./chunk-TG5UCNGZ.js";

// ../../node_modules/multiformats/dist/src/bytes.js
var empty = new Uint8Array(0);
function equals(aa, bb) {
  if (aa === bb) {
    return true;
  }
  if (aa.byteLength !== bb.byteLength) {
    return false;
  }
  for (let ii = 0; ii < aa.byteLength; ii++) {
    if (aa[ii] !== bb[ii]) {
      return false;
    }
  }
  return true;
}
function coerce(o) {
  if (o instanceof Uint8Array && o.constructor.name === "Uint8Array") {
    return o;
  }
  if (o instanceof ArrayBuffer) {
    return new Uint8Array(o);
  }
  if (ArrayBuffer.isView(o)) {
    return new Uint8Array(o.buffer, o.byteOffset, o.byteLength);
  }
  throw new Error("Unknown type, must be binary type");
}

// ../../node_modules/multiformats/dist/src/vendor/base-x.js
function base(ALPHABET, name) {
  if (ALPHABET.length >= 255) {
    throw new TypeError("Alphabet too long");
  }
  var BASE_MAP = new Uint8Array(256);
  for (var j = 0; j < BASE_MAP.length; j++) {
    BASE_MAP[j] = 255;
  }
  for (var i = 0; i < ALPHABET.length; i++) {
    var x = ALPHABET.charAt(i);
    var xc = x.charCodeAt(0);
    if (BASE_MAP[xc] !== 255) {
      throw new TypeError(x + " is ambiguous");
    }
    BASE_MAP[xc] = i;
  }
  var BASE = ALPHABET.length;
  var LEADER = ALPHABET.charAt(0);
  var FACTOR = Math.log(BASE) / Math.log(256);
  var iFACTOR = Math.log(256) / Math.log(BASE);
  function encode3(source) {
    if (source instanceof Uint8Array)
      ;
    else if (ArrayBuffer.isView(source)) {
      source = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    } else if (Array.isArray(source)) {
      source = Uint8Array.from(source);
    }
    if (!(source instanceof Uint8Array)) {
      throw new TypeError("Expected Uint8Array");
    }
    if (source.length === 0) {
      return "";
    }
    var zeroes = 0;
    var length2 = 0;
    var pbegin = 0;
    var pend = source.length;
    while (pbegin !== pend && source[pbegin] === 0) {
      pbegin++;
      zeroes++;
    }
    var size = (pend - pbegin) * iFACTOR + 1 >>> 0;
    var b58 = new Uint8Array(size);
    while (pbegin !== pend) {
      var carry = source[pbegin];
      var i2 = 0;
      for (var it1 = size - 1; (carry !== 0 || i2 < length2) && it1 !== -1; it1--, i2++) {
        carry += 256 * b58[it1] >>> 0;
        b58[it1] = carry % BASE >>> 0;
        carry = carry / BASE >>> 0;
      }
      if (carry !== 0) {
        throw new Error("Non-zero carry");
      }
      length2 = i2;
      pbegin++;
    }
    var it2 = size - length2;
    while (it2 !== size && b58[it2] === 0) {
      it2++;
    }
    var str = LEADER.repeat(zeroes);
    for (; it2 < size; ++it2) {
      str += ALPHABET.charAt(b58[it2]);
    }
    return str;
  }
  function decodeUnsafe(source) {
    if (typeof source !== "string") {
      throw new TypeError("Expected String");
    }
    if (source.length === 0) {
      return new Uint8Array();
    }
    var psz = 0;
    if (source[psz] === " ") {
      return;
    }
    var zeroes = 0;
    var length2 = 0;
    while (source[psz] === LEADER) {
      zeroes++;
      psz++;
    }
    var size = (source.length - psz) * FACTOR + 1 >>> 0;
    var b256 = new Uint8Array(size);
    while (source[psz]) {
      var carry = BASE_MAP[source.charCodeAt(psz)];
      if (carry === 255) {
        return;
      }
      var i2 = 0;
      for (var it3 = size - 1; (carry !== 0 || i2 < length2) && it3 !== -1; it3--, i2++) {
        carry += BASE * b256[it3] >>> 0;
        b256[it3] = carry % 256 >>> 0;
        carry = carry / 256 >>> 0;
      }
      if (carry !== 0) {
        throw new Error("Non-zero carry");
      }
      length2 = i2;
      psz++;
    }
    if (source[psz] === " ") {
      return;
    }
    var it4 = size - length2;
    while (it4 !== size && b256[it4] === 0) {
      it4++;
    }
    var vch = new Uint8Array(zeroes + (size - it4));
    var j2 = zeroes;
    while (it4 !== size) {
      vch[j2++] = b256[it4++];
    }
    return vch;
  }
  function decode5(string) {
    var buffer = decodeUnsafe(string);
    if (buffer) {
      return buffer;
    }
    throw new Error(`Non-${name} character`);
  }
  return {
    encode: encode3,
    decodeUnsafe,
    decode: decode5
  };
}
var src = base;
var _brrp__multiformats_scope_baseX = src;
var base_x_default = _brrp__multiformats_scope_baseX;

// ../../node_modules/multiformats/dist/src/bases/base.js
var Encoder = class {
  name;
  prefix;
  baseEncode;
  constructor(name, prefix, baseEncode) {
    this.name = name;
    this.prefix = prefix;
    this.baseEncode = baseEncode;
  }
  encode(bytes) {
    if (bytes instanceof Uint8Array) {
      return `${this.prefix}${this.baseEncode(bytes)}`;
    } else {
      throw Error("Unknown type, must be binary type");
    }
  }
};
var Decoder = class {
  name;
  prefix;
  baseDecode;
  prefixCodePoint;
  constructor(name, prefix, baseDecode) {
    this.name = name;
    this.prefix = prefix;
    const prefixCodePoint = prefix.codePointAt(0);
    if (prefixCodePoint === void 0) {
      throw new Error("Invalid prefix character");
    }
    this.prefixCodePoint = prefixCodePoint;
    this.baseDecode = baseDecode;
  }
  decode(text) {
    if (typeof text === "string") {
      if (text.codePointAt(0) !== this.prefixCodePoint) {
        throw Error(`Unable to decode multibase string ${JSON.stringify(text)}, ${this.name} decoder only supports inputs prefixed with ${this.prefix}`);
      }
      return this.baseDecode(text.slice(this.prefix.length));
    } else {
      throw Error("Can only multibase decode strings");
    }
  }
  or(decoder) {
    return or(this, decoder);
  }
};
var ComposedDecoder = class {
  decoders;
  constructor(decoders) {
    this.decoders = decoders;
  }
  or(decoder) {
    return or(this, decoder);
  }
  decode(input) {
    const prefix = input[0];
    const decoder = this.decoders[prefix];
    if (decoder != null) {
      return decoder.decode(input);
    } else {
      throw RangeError(`Unable to decode multibase string ${JSON.stringify(input)}, only inputs prefixed with ${Object.keys(this.decoders)} are supported`);
    }
  }
};
function or(left, right) {
  return new ComposedDecoder({
    ...left.decoders ?? { [left.prefix]: left },
    ...right.decoders ?? { [right.prefix]: right }
  });
}
var Codec = class {
  name;
  prefix;
  baseEncode;
  baseDecode;
  encoder;
  decoder;
  constructor(name, prefix, baseEncode, baseDecode) {
    this.name = name;
    this.prefix = prefix;
    this.baseEncode = baseEncode;
    this.baseDecode = baseDecode;
    this.encoder = new Encoder(name, prefix, baseEncode);
    this.decoder = new Decoder(name, prefix, baseDecode);
  }
  encode(input) {
    return this.encoder.encode(input);
  }
  decode(input) {
    return this.decoder.decode(input);
  }
};
function from({ name, prefix, encode: encode3, decode: decode5 }) {
  return new Codec(name, prefix, encode3, decode5);
}
function baseX({ name, prefix, alphabet }) {
  const { encode: encode3, decode: decode5 } = base_x_default(alphabet, name);
  return from({
    prefix,
    name,
    encode: encode3,
    decode: (text) => coerce(decode5(text))
  });
}
function decode(string, alphabetIdx, bitsPerChar, name) {
  let end = string.length;
  while (string[end - 1] === "=") {
    --end;
  }
  const out = new Uint8Array(end * bitsPerChar / 8 | 0);
  let bits = 0;
  let buffer = 0;
  let written = 0;
  for (let i = 0; i < end; ++i) {
    const value = alphabetIdx[string[i]];
    if (value === void 0) {
      throw new SyntaxError(`Non-${name} character`);
    }
    buffer = buffer << bitsPerChar | value;
    bits += bitsPerChar;
    if (bits >= 8) {
      bits -= 8;
      out[written++] = 255 & buffer >> bits;
    }
  }
  if (bits >= bitsPerChar || (255 & buffer << 8 - bits) !== 0) {
    throw new SyntaxError("Unexpected end of data");
  }
  return out;
}
function encode(data, alphabet, bitsPerChar) {
  const pad = alphabet[alphabet.length - 1] === "=";
  const mask = (1 << bitsPerChar) - 1;
  let out = "";
  let bits = 0;
  let buffer = 0;
  for (let i = 0; i < data.length; ++i) {
    buffer = buffer << 8 | data[i];
    bits += 8;
    while (bits > bitsPerChar) {
      bits -= bitsPerChar;
      out += alphabet[mask & buffer >> bits];
    }
  }
  if (bits !== 0) {
    out += alphabet[mask & buffer << bitsPerChar - bits];
  }
  if (pad) {
    while ((out.length * bitsPerChar & 7) !== 0) {
      out += "=";
    }
  }
  return out;
}
function createAlphabetIdx(alphabet) {
  const alphabetIdx = {};
  for (let i = 0; i < alphabet.length; ++i) {
    alphabetIdx[alphabet[i]] = i;
  }
  return alphabetIdx;
}
function rfc4648({ name, prefix, bitsPerChar, alphabet }) {
  const alphabetIdx = createAlphabetIdx(alphabet);
  return from({
    prefix,
    name,
    encode(input) {
      return encode(input, alphabet, bitsPerChar);
    },
    decode(input) {
      return decode(input, alphabetIdx, bitsPerChar, name);
    }
  });
}

// ../../node_modules/multiformats/dist/src/bases/base64.js
var base64 = rfc4648({
  prefix: "m",
  name: "base64",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",
  bitsPerChar: 6
});
var base64pad = rfc4648({
  prefix: "M",
  name: "base64pad",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=",
  bitsPerChar: 6
});
var base64url = rfc4648({
  prefix: "u",
  name: "base64url",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_",
  bitsPerChar: 6
});
var base64urlpad = rfc4648({
  prefix: "U",
  name: "base64urlpad",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_=",
  bitsPerChar: 6
});

// ../../node_modules/multiformats/dist/src/bases/base32.js
var base32 = rfc4648({
  prefix: "b",
  name: "base32",
  alphabet: "abcdefghijklmnopqrstuvwxyz234567",
  bitsPerChar: 5
});
var base32upper = rfc4648({
  prefix: "B",
  name: "base32upper",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567",
  bitsPerChar: 5
});
var base32pad = rfc4648({
  prefix: "c",
  name: "base32pad",
  alphabet: "abcdefghijklmnopqrstuvwxyz234567=",
  bitsPerChar: 5
});
var base32padupper = rfc4648({
  prefix: "C",
  name: "base32padupper",
  alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567=",
  bitsPerChar: 5
});
var base32hex = rfc4648({
  prefix: "v",
  name: "base32hex",
  alphabet: "0123456789abcdefghijklmnopqrstuv",
  bitsPerChar: 5
});
var base32hexupper = rfc4648({
  prefix: "V",
  name: "base32hexupper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUV",
  bitsPerChar: 5
});
var base32hexpad = rfc4648({
  prefix: "t",
  name: "base32hexpad",
  alphabet: "0123456789abcdefghijklmnopqrstuv=",
  bitsPerChar: 5
});
var base32hexpadupper = rfc4648({
  prefix: "T",
  name: "base32hexpadupper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUV=",
  bitsPerChar: 5
});
var base32z = rfc4648({
  prefix: "h",
  name: "base32z",
  alphabet: "ybndrfg8ejkmcpqxot1uwisza345h769",
  bitsPerChar: 5
});

// ../../node_modules/multiformats/dist/src/bases/base36.js
var base36 = baseX({
  prefix: "k",
  name: "base36",
  alphabet: "0123456789abcdefghijklmnopqrstuvwxyz"
});
var base36upper = baseX({
  prefix: "K",
  name: "base36upper",
  alphabet: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
});

// ../../node_modules/multiformats/dist/src/bases/base58.js
var base58btc = baseX({
  name: "base58btc",
  prefix: "z",
  alphabet: "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
});
var base58flickr = baseX({
  name: "base58flickr",
  prefix: "Z",
  alphabet: "123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ"
});

// ../../node_modules/multiformats/dist/src/vendor/varint.js
var encode_1 = encode2;
var MSB = 128;
var REST = 127;
var MSBALL = ~REST;
var INT = Math.pow(2, 31);
function encode2(num, out, offset) {
  out = out || [];
  offset = offset || 0;
  var oldOffset = offset;
  while (num >= INT) {
    out[offset++] = num & 255 | MSB;
    num /= 128;
  }
  while (num & MSBALL) {
    out[offset++] = num & 255 | MSB;
    num >>>= 7;
  }
  out[offset] = num | 0;
  encode2.bytes = offset - oldOffset + 1;
  return out;
}
var decode2 = read;
var MSB$1 = 128;
var REST$1 = 127;
function read(buf, offset) {
  var res = 0, offset = offset || 0, shift = 0, counter = offset, b, l = buf.length;
  do {
    if (counter >= l) {
      read.bytes = 0;
      throw new RangeError("Could not decode varint");
    }
    b = buf[counter++];
    res += shift < 28 ? (b & REST$1) << shift : (b & REST$1) * Math.pow(2, shift);
    shift += 7;
  } while (b >= MSB$1);
  read.bytes = counter - offset;
  return res;
}
var N1 = Math.pow(2, 7);
var N2 = Math.pow(2, 14);
var N3 = Math.pow(2, 21);
var N4 = Math.pow(2, 28);
var N5 = Math.pow(2, 35);
var N6 = Math.pow(2, 42);
var N7 = Math.pow(2, 49);
var N8 = Math.pow(2, 56);
var N9 = Math.pow(2, 63);
var length = function(value) {
  return value < N1 ? 1 : value < N2 ? 2 : value < N3 ? 3 : value < N4 ? 4 : value < N5 ? 5 : value < N6 ? 6 : value < N7 ? 7 : value < N8 ? 8 : value < N9 ? 9 : 10;
};
var varint = {
  encode: encode_1,
  decode: decode2,
  encodingLength: length
};
var _brrp_varint = varint;
var varint_default = _brrp_varint;

// ../../node_modules/multiformats/dist/src/varint.js
function decode3(data, offset = 0) {
  const code2 = varint_default.decode(data, offset);
  return [code2, varint_default.decode.bytes];
}
function encodeTo(int, target, offset = 0) {
  varint_default.encode(int, target, offset);
  return target;
}
function encodingLength(int) {
  return varint_default.encodingLength(int);
}

// ../../node_modules/multiformats/dist/src/hashes/digest.js
function create(code2, digest) {
  const size = digest.byteLength;
  const sizeOffset = encodingLength(code2);
  const digestOffset = sizeOffset + encodingLength(size);
  const bytes = new Uint8Array(digestOffset + size);
  encodeTo(code2, bytes, 0);
  encodeTo(size, bytes, sizeOffset);
  bytes.set(digest, digestOffset);
  return new Digest(code2, size, digest, bytes);
}
function decode4(multihash) {
  const bytes = coerce(multihash);
  const [code2, sizeOffset] = decode3(bytes);
  const [size, digestOffset] = decode3(bytes.subarray(sizeOffset));
  const digest = bytes.subarray(sizeOffset + digestOffset);
  if (digest.byteLength !== size) {
    throw new Error("Incorrect length");
  }
  return new Digest(code2, size, digest, bytes);
}
function equals2(a, b) {
  if (a === b) {
    return true;
  } else {
    const data = b;
    return a.code === data.code && a.size === data.size && data.bytes instanceof Uint8Array && equals(a.bytes, data.bytes);
  }
}
var Digest = class {
  code;
  size;
  digest;
  bytes;
  /**
   * Creates a multihash digest.
   */
  constructor(code2, size, digest, bytes) {
    this.code = code2;
    this.size = size;
    this.digest = digest;
    this.bytes = bytes;
  }
};

// ../../node_modules/multiformats/dist/src/cid.js
function format(link, base2) {
  const { bytes, version } = link;
  switch (version) {
    case 0:
      return toStringV0(bytes, baseCache(link), base2 ?? base58btc.encoder);
    default:
      return toStringV1(bytes, baseCache(link), base2 ?? base32.encoder);
  }
}
var cache = /* @__PURE__ */ new WeakMap();
function baseCache(cid) {
  const baseCache2 = cache.get(cid);
  if (baseCache2 == null) {
    const baseCache3 = /* @__PURE__ */ new Map();
    cache.set(cid, baseCache3);
    return baseCache3;
  }
  return baseCache2;
}
var CID = class _CID {
  code;
  version;
  multihash;
  bytes;
  "/";
  /**
   * @param version - Version of the CID
   * @param code - Code of the codec content is encoded in, see https://github.com/multiformats/multicodec/blob/master/table.csv
   * @param multihash - (Multi)hash of the of the content.
   */
  constructor(version, code2, multihash, bytes) {
    this.code = code2;
    this.version = version;
    this.multihash = multihash;
    this.bytes = bytes;
    this["/"] = bytes;
  }
  /**
   * Signalling `cid.asCID === cid` has been replaced with `cid['/'] === cid.bytes`
   * please either use `CID.asCID(cid)` or switch to new signalling mechanism
   *
   * @deprecated
   */
  get asCID() {
    return this;
  }
  // ArrayBufferView
  get byteOffset() {
    return this.bytes.byteOffset;
  }
  // ArrayBufferView
  get byteLength() {
    return this.bytes.byteLength;
  }
  toV0() {
    switch (this.version) {
      case 0: {
        return this;
      }
      case 1: {
        const { code: code2, multihash } = this;
        if (code2 !== DAG_PB_CODE) {
          throw new Error("Cannot convert a non dag-pb CID to CIDv0");
        }
        if (multihash.code !== SHA_256_CODE) {
          throw new Error("Cannot convert non sha2-256 multihash CID to CIDv0");
        }
        return _CID.createV0(multihash);
      }
      default: {
        throw Error(`Can not convert CID version ${this.version} to version 0. This is a bug please report`);
      }
    }
  }
  toV1() {
    switch (this.version) {
      case 0: {
        const { code: code2, digest } = this.multihash;
        const multihash = create(code2, digest);
        return _CID.createV1(this.code, multihash);
      }
      case 1: {
        return this;
      }
      default: {
        throw Error(`Can not convert CID version ${this.version} to version 1. This is a bug please report`);
      }
    }
  }
  equals(other) {
    return _CID.equals(this, other);
  }
  static equals(self, other) {
    const unknown = other;
    return unknown != null && self.code === unknown.code && self.version === unknown.version && equals2(self.multihash, unknown.multihash);
  }
  toString(base2) {
    return format(this, base2);
  }
  toJSON() {
    return { "/": format(this) };
  }
  link() {
    return this;
  }
  [Symbol.toStringTag] = "CID";
  // Legacy
  [/* @__PURE__ */ Symbol.for("nodejs.util.inspect.custom")]() {
    return `CID(${this.toString()})`;
  }
  /**
   * Takes any input `value` and returns a `CID` instance if it was
   * a `CID` otherwise returns `null`. If `value` is instanceof `CID`
   * it will return value back. If `value` is not instance of this CID
   * class, but is compatible CID it will return new instance of this
   * `CID` class. Otherwise returns null.
   *
   * This allows two different incompatible versions of CID library to
   * co-exist and interop as long as binary interface is compatible.
   */
  static asCID(input) {
    if (input == null) {
      return null;
    }
    const value = input;
    if (value instanceof _CID) {
      return value;
    } else if (value["/"] != null && value["/"] === value.bytes || value.asCID === value) {
      const { version, code: code2, multihash, bytes } = value;
      return new _CID(version, code2, multihash, bytes ?? encodeCID(version, code2, multihash.bytes));
    } else if (value[cidSymbol] === true) {
      const { version, multihash, code: code2 } = value;
      const digest = decode4(multihash);
      return _CID.create(version, code2, digest);
    } else {
      return null;
    }
  }
  /**
   * @param version - Version of the CID
   * @param code - Code of the codec content is encoded in, see https://github.com/multiformats/multicodec/blob/master/table.csv
   * @param digest - (Multi)hash of the of the content.
   */
  static create(version, code2, digest) {
    if (typeof code2 !== "number") {
      throw new Error("String codecs are no longer supported");
    }
    if (!(digest.bytes instanceof Uint8Array)) {
      throw new Error("Invalid digest");
    }
    switch (version) {
      case 0: {
        if (code2 !== DAG_PB_CODE) {
          throw new Error(`Version 0 CID must use dag-pb (code: ${DAG_PB_CODE}) block encoding`);
        } else {
          return new _CID(version, code2, digest, digest.bytes);
        }
      }
      case 1: {
        const bytes = encodeCID(version, code2, digest.bytes);
        return new _CID(version, code2, digest, bytes);
      }
      default: {
        throw new Error("Invalid version");
      }
    }
  }
  /**
   * Simplified version of `create` for CIDv0.
   */
  static createV0(digest) {
    return _CID.create(0, DAG_PB_CODE, digest);
  }
  /**
   * Simplified version of `create` for CIDv1.
   *
   * @param code - Content encoding format code.
   * @param digest - Multihash of the content.
   */
  static createV1(code2, digest) {
    return _CID.create(1, code2, digest);
  }
  /**
   * Decoded a CID from its binary representation. The byte array must contain
   * only the CID with no additional bytes.
   *
   * An error will be thrown if the bytes provided do not contain a valid
   * binary representation of a CID.
   */
  static decode(bytes) {
    const [cid, remainder] = _CID.decodeFirst(bytes);
    if (remainder.length !== 0) {
      throw new Error("Incorrect length");
    }
    return cid;
  }
  /**
   * Decoded a CID from its binary representation at the beginning of a byte
   * array.
   *
   * Returns an array with the first element containing the CID and the second
   * element containing the remainder of the original byte array. The remainder
   * will be a zero-length byte array if the provided bytes only contained a
   * binary CID representation.
   */
  static decodeFirst(bytes) {
    const specs = _CID.inspectBytes(bytes);
    const prefixSize = specs.size - specs.multihashSize;
    const multihashBytes = coerce(bytes.subarray(prefixSize, prefixSize + specs.multihashSize));
    if (multihashBytes.byteLength !== specs.multihashSize) {
      throw new Error("Incorrect length");
    }
    const digestBytes = multihashBytes.subarray(specs.multihashSize - specs.digestSize);
    const digest = new Digest(specs.multihashCode, specs.digestSize, digestBytes, multihashBytes);
    const cid = specs.version === 0 ? _CID.createV0(digest) : _CID.createV1(specs.codec, digest);
    return [cid, bytes.subarray(specs.size)];
  }
  /**
   * Inspect the initial bytes of a CID to determine its properties.
   *
   * Involves decoding up to 4 varints. Typically this will require only 4 to 6
   * bytes but for larger multicodec code values and larger multihash digest
   * lengths these varints can be quite large. It is recommended that at least
   * 10 bytes be made available in the `initialBytes` argument for a complete
   * inspection.
   */
  static inspectBytes(initialBytes) {
    let offset = 0;
    const next = () => {
      const [i, length2] = decode3(initialBytes.subarray(offset));
      offset += length2;
      return i;
    };
    let version = next();
    let codec = DAG_PB_CODE;
    if (version === 18) {
      version = 0;
      offset = 0;
    } else {
      codec = next();
    }
    if (version !== 0 && version !== 1) {
      throw new RangeError(`Invalid CID version ${version}`);
    }
    const prefixSize = offset;
    const multihashCode = next();
    const digestSize = next();
    const size = offset + digestSize;
    const multihashSize = size - prefixSize;
    return { version, codec, multihashCode, digestSize, multihashSize, size };
  }
  /**
   * Takes cid in a string representation and creates an instance. If `base`
   * decoder is not provided will use a default from the configuration. It will
   * throw an error if encoding of the CID is not compatible with supplied (or
   * a default decoder).
   */
  static parse(source, base2) {
    const [prefix, bytes] = parseCIDtoBytes(source, base2);
    const cid = _CID.decode(bytes);
    if (cid.version === 0 && source[0] !== "Q") {
      throw Error("Version 0 CID string must not include multibase prefix");
    }
    baseCache(cid).set(prefix, source);
    return cid;
  }
};
function parseCIDtoBytes(source, base2) {
  switch (source[0]) {
    // CIDv0 is parsed differently
    case "Q": {
      const decoder = base2 ?? base58btc;
      return [
        base58btc.prefix,
        decoder.decode(`${base58btc.prefix}${source}`)
      ];
    }
    case base58btc.prefix: {
      const decoder = base2 ?? base58btc;
      return [base58btc.prefix, decoder.decode(source)];
    }
    case base32.prefix: {
      const decoder = base2 ?? base32;
      return [base32.prefix, decoder.decode(source)];
    }
    case base36.prefix: {
      const decoder = base2 ?? base36;
      return [base36.prefix, decoder.decode(source)];
    }
    default: {
      if (base2 == null) {
        throw Error("To parse non base32, base36 or base58btc encoded CID multibase decoder must be provided");
      }
      return [source[0], base2.decode(source)];
    }
  }
}
function toStringV0(bytes, cache2, base2) {
  const { prefix } = base2;
  if (prefix !== base58btc.prefix) {
    throw Error(`Cannot string encode V0 in ${base2.name} encoding`);
  }
  const cid = cache2.get(prefix);
  if (cid == null) {
    const cid2 = base2.encode(bytes).slice(1);
    cache2.set(prefix, cid2);
    return cid2;
  } else {
    return cid;
  }
}
function toStringV1(bytes, cache2, base2) {
  const { prefix } = base2;
  const cid = cache2.get(prefix);
  if (cid == null) {
    const cid2 = base2.encode(bytes);
    cache2.set(prefix, cid2);
    return cid2;
  } else {
    return cid;
  }
}
var DAG_PB_CODE = 112;
var SHA_256_CODE = 18;
function encodeCID(version, code2, multihash) {
  const codeOffset = encodingLength(version);
  const hashOffset = codeOffset + encodingLength(code2);
  const bytes = new Uint8Array(hashOffset + multihash.byteLength);
  encodeTo(version, bytes, 0);
  encodeTo(code2, bytes, codeOffset);
  bytes.set(multihash, hashOffset);
  return bytes;
}
var cidSymbol = /* @__PURE__ */ Symbol.for("@ipld/js-cid/CID");

// ../../node_modules/multiformats/dist/src/codecs/raw.js
var code = 85;

// ../../node_modules/@noble/hashes/esm/hmac.js
var HMAC = class extends Hash {
  constructor(hash, _key) {
    super();
    this.finished = false;
    this.destroyed = false;
    ahash(hash);
    const key = toBytes(_key);
    this.iHash = hash.create();
    if (typeof this.iHash.update !== "function")
      throw new Error("Expected instance of class which extends utils.Hash");
    this.blockLen = this.iHash.blockLen;
    this.outputLen = this.iHash.outputLen;
    const blockLen = this.blockLen;
    const pad = new Uint8Array(blockLen);
    pad.set(key.length > blockLen ? hash.create().update(key).digest() : key);
    for (let i = 0; i < pad.length; i++)
      pad[i] ^= 54;
    this.iHash.update(pad);
    this.oHash = hash.create();
    for (let i = 0; i < pad.length; i++)
      pad[i] ^= 54 ^ 92;
    this.oHash.update(pad);
    clean(pad);
  }
  update(buf) {
    aexists(this);
    this.iHash.update(buf);
    return this;
  }
  digestInto(out) {
    aexists(this);
    abytes(out, this.outputLen);
    this.finished = true;
    this.iHash.digestInto(out);
    this.oHash.update(out);
    this.oHash.digestInto(out);
    this.destroy();
  }
  digest() {
    const out = new Uint8Array(this.oHash.outputLen);
    this.digestInto(out);
    return out;
  }
  _cloneInto(to) {
    to || (to = Object.create(Object.getPrototypeOf(this), {}));
    const { oHash, iHash, finished, destroyed, blockLen, outputLen } = this;
    to = to;
    to.finished = finished;
    to.destroyed = destroyed;
    to.blockLen = blockLen;
    to.outputLen = outputLen;
    to.oHash = oHash._cloneInto(to.oHash);
    to.iHash = iHash._cloneInto(to.iHash);
    return to;
  }
  clone() {
    return this._cloneInto();
  }
  destroy() {
    this.destroyed = true;
    this.oHash.destroy();
    this.iHash.destroy();
  }
};
var hmac = (hash, key, message) => new HMAC(hash, key).update(message).digest();
hmac.create = (hash, key) => new HMAC(hash, key);

// ../../node_modules/@noble/curves/esm/abstract/weierstrass.js
var divNearest = (num, den) => (num + (num >= 0 ? den : -den) / _2n) / den;
function _splitEndoScalar(k, basis, n) {
  const [[a1, b1], [a2, b2]] = basis;
  const c1 = divNearest(b2 * k, n);
  const c2 = divNearest(-b1 * k, n);
  let k1 = k - c1 * a1 - c2 * a2;
  let k2 = -c1 * b1 - c2 * b2;
  const k1neg = k1 < _0n;
  const k2neg = k2 < _0n;
  if (k1neg)
    k1 = -k1;
  if (k2neg)
    k2 = -k2;
  const MAX_NUM = bitMask(Math.ceil(bitLen(n) / 2)) + _1n;
  if (k1 < _0n || k1 >= MAX_NUM || k2 < _0n || k2 >= MAX_NUM) {
    throw new Error("splitScalar (endomorphism): failed, k=" + k);
  }
  return { k1neg, k1, k2neg, k2 };
}
function validateSigFormat(format2) {
  if (!["compact", "recovered", "der"].includes(format2))
    throw new Error('Signature format must be "compact", "recovered", or "der"');
  return format2;
}
function validateSigOpts(opts, def) {
  const optsn = {};
  for (let optName of Object.keys(def)) {
    optsn[optName] = opts[optName] === void 0 ? def[optName] : opts[optName];
  }
  _abool2(optsn.lowS, "lowS");
  _abool2(optsn.prehash, "prehash");
  if (optsn.format !== void 0)
    validateSigFormat(optsn.format);
  return optsn;
}
var DERErr = class extends Error {
  constructor(m = "") {
    super(m);
  }
};
var DER = {
  // asn.1 DER encoding utils
  Err: DERErr,
  // Basic building block is TLV (Tag-Length-Value)
  _tlv: {
    encode: (tag, data) => {
      const { Err: E } = DER;
      if (tag < 0 || tag > 256)
        throw new E("tlv.encode: wrong tag");
      if (data.length & 1)
        throw new E("tlv.encode: unpadded data");
      const dataLen = data.length / 2;
      const len = numberToHexUnpadded(dataLen);
      if (len.length / 2 & 128)
        throw new E("tlv.encode: long form length too big");
      const lenLen = dataLen > 127 ? numberToHexUnpadded(len.length / 2 | 128) : "";
      const t = numberToHexUnpadded(tag);
      return t + lenLen + len + data;
    },
    // v - value, l - left bytes (unparsed)
    decode(tag, data) {
      const { Err: E } = DER;
      let pos = 0;
      if (tag < 0 || tag > 256)
        throw new E("tlv.encode: wrong tag");
      if (data.length < 2 || data[pos++] !== tag)
        throw new E("tlv.decode: wrong tlv");
      const first = data[pos++];
      const isLong = !!(first & 128);
      let length2 = 0;
      if (!isLong)
        length2 = first;
      else {
        const lenLen = first & 127;
        if (!lenLen)
          throw new E("tlv.decode(long): indefinite length not supported");
        if (lenLen > 4)
          throw new E("tlv.decode(long): byte length is too big");
        const lengthBytes = data.subarray(pos, pos + lenLen);
        if (lengthBytes.length !== lenLen)
          throw new E("tlv.decode: length bytes not complete");
        if (lengthBytes[0] === 0)
          throw new E("tlv.decode(long): zero leftmost byte");
        for (const b of lengthBytes)
          length2 = length2 << 8 | b;
        pos += lenLen;
        if (length2 < 128)
          throw new E("tlv.decode(long): not minimal encoding");
      }
      const v = data.subarray(pos, pos + length2);
      if (v.length !== length2)
        throw new E("tlv.decode: wrong value length");
      return { v, l: data.subarray(pos + length2) };
    }
  },
  // https://crypto.stackexchange.com/a/57734 Leftmost bit of first byte is 'negative' flag,
  // since we always use positive integers here. It must always be empty:
  // - add zero byte if exists
  // - if next byte doesn't have a flag, leading zero is not allowed (minimal encoding)
  _int: {
    encode(num) {
      const { Err: E } = DER;
      if (num < _0n)
        throw new E("integer: negative integers are not allowed");
      let hex = numberToHexUnpadded(num);
      if (Number.parseInt(hex[0], 16) & 8)
        hex = "00" + hex;
      if (hex.length & 1)
        throw new E("unexpected DER parsing assertion: unpadded hex");
      return hex;
    },
    decode(data) {
      const { Err: E } = DER;
      if (data[0] & 128)
        throw new E("invalid signature integer: negative");
      if (data[0] === 0 && !(data[1] & 128))
        throw new E("invalid signature integer: unnecessary leading zero");
      return bytesToNumberBE(data);
    }
  },
  toSig(hex) {
    const { Err: E, _int: int, _tlv: tlv } = DER;
    const data = ensureBytes("signature", hex);
    const { v: seqBytes, l: seqLeftBytes } = tlv.decode(48, data);
    if (seqLeftBytes.length)
      throw new E("invalid signature: left bytes after parsing");
    const { v: rBytes, l: rLeftBytes } = tlv.decode(2, seqBytes);
    const { v: sBytes, l: sLeftBytes } = tlv.decode(2, rLeftBytes);
    if (sLeftBytes.length)
      throw new E("invalid signature: left bytes after parsing");
    return { r: int.decode(rBytes), s: int.decode(sBytes) };
  },
  hexFromSig(sig) {
    const { _tlv: tlv, _int: int } = DER;
    const rs = tlv.encode(2, int.encode(sig.r));
    const ss = tlv.encode(2, int.encode(sig.s));
    const seq = rs + ss;
    return tlv.encode(48, seq);
  }
};
var _0n = BigInt(0);
var _1n = BigInt(1);
var _2n = BigInt(2);
var _3n = BigInt(3);
var _4n = BigInt(4);
function _normFnElement(Fn, key) {
  const { BYTES: expected } = Fn;
  let num;
  if (typeof key === "bigint") {
    num = key;
  } else {
    let bytes = ensureBytes("private key", key);
    try {
      num = Fn.fromBytes(bytes);
    } catch (error) {
      throw new Error(`invalid private key: expected ui8a of size ${expected}, got ${typeof key}`);
    }
  }
  if (!Fn.isValidNot0(num))
    throw new Error("invalid private key: out of range [1..N-1]");
  return num;
}
function weierstrassN(params, extraOpts = {}) {
  const validated = _createCurveFields("weierstrass", params, extraOpts);
  const { Fp, Fn } = validated;
  let CURVE = validated.CURVE;
  const { h: cofactor, n: CURVE_ORDER } = CURVE;
  _validateObject(extraOpts, {}, {
    allowInfinityPoint: "boolean",
    clearCofactor: "function",
    isTorsionFree: "function",
    fromBytes: "function",
    toBytes: "function",
    endo: "object",
    wrapPrivateKey: "boolean"
  });
  const { endo } = extraOpts;
  if (endo) {
    if (!Fp.is0(CURVE.a) || typeof endo.beta !== "bigint" || !Array.isArray(endo.basises)) {
      throw new Error('invalid endo: expected "beta": bigint and "basises": array');
    }
  }
  const lengths = getWLengths(Fp, Fn);
  function assertCompressionIsSupported() {
    if (!Fp.isOdd)
      throw new Error("compression is not supported: Field does not have .isOdd()");
  }
  function pointToBytes(_c, point, isCompressed) {
    const { x, y } = point.toAffine();
    const bx = Fp.toBytes(x);
    _abool2(isCompressed, "isCompressed");
    if (isCompressed) {
      assertCompressionIsSupported();
      const hasEvenY = !Fp.isOdd(y);
      return concatBytes(pprefix(hasEvenY), bx);
    } else {
      return concatBytes(Uint8Array.of(4), bx, Fp.toBytes(y));
    }
  }
  function pointFromBytes(bytes) {
    _abytes2(bytes, void 0, "Point");
    const { publicKey: comp, publicKeyUncompressed: uncomp } = lengths;
    const length2 = bytes.length;
    const head = bytes[0];
    const tail = bytes.subarray(1);
    if (length2 === comp && (head === 2 || head === 3)) {
      const x = Fp.fromBytes(tail);
      if (!Fp.isValid(x))
        throw new Error("bad point: is not on curve, wrong x");
      const y2 = weierstrassEquation(x);
      let y;
      try {
        y = Fp.sqrt(y2);
      } catch (sqrtError) {
        const err = sqrtError instanceof Error ? ": " + sqrtError.message : "";
        throw new Error("bad point: is not on curve, sqrt error" + err);
      }
      assertCompressionIsSupported();
      const isYOdd = Fp.isOdd(y);
      const isHeadOdd = (head & 1) === 1;
      if (isHeadOdd !== isYOdd)
        y = Fp.neg(y);
      return { x, y };
    } else if (length2 === uncomp && head === 4) {
      const L = Fp.BYTES;
      const x = Fp.fromBytes(tail.subarray(0, L));
      const y = Fp.fromBytes(tail.subarray(L, L * 2));
      if (!isValidXY(x, y))
        throw new Error("bad point: is not on curve");
      return { x, y };
    } else {
      throw new Error(`bad point: got length ${length2}, expected compressed=${comp} or uncompressed=${uncomp}`);
    }
  }
  const encodePoint = extraOpts.toBytes || pointToBytes;
  const decodePoint2 = extraOpts.fromBytes || pointFromBytes;
  function weierstrassEquation(x) {
    const x2 = Fp.sqr(x);
    const x3 = Fp.mul(x2, x);
    return Fp.add(Fp.add(x3, Fp.mul(x, CURVE.a)), CURVE.b);
  }
  function isValidXY(x, y) {
    const left = Fp.sqr(y);
    const right = weierstrassEquation(x);
    return Fp.eql(left, right);
  }
  if (!isValidXY(CURVE.Gx, CURVE.Gy))
    throw new Error("bad curve params: generator point");
  const _4a3 = Fp.mul(Fp.pow(CURVE.a, _3n), _4n);
  const _27b2 = Fp.mul(Fp.sqr(CURVE.b), BigInt(27));
  if (Fp.is0(Fp.add(_4a3, _27b2)))
    throw new Error("bad curve params: a or b");
  function acoord(title, n, banZero = false) {
    if (!Fp.isValid(n) || banZero && Fp.is0(n))
      throw new Error(`bad point coordinate ${title}`);
    return n;
  }
  function aprjpoint(other) {
    if (!(other instanceof Point))
      throw new Error("ProjectivePoint expected");
  }
  function splitEndoScalarN(k) {
    if (!endo || !endo.basises)
      throw new Error("no endo");
    return _splitEndoScalar(k, endo.basises, Fn.ORDER);
  }
  const toAffineMemo = memoized((p, iz) => {
    const { X, Y, Z } = p;
    if (Fp.eql(Z, Fp.ONE))
      return { x: X, y: Y };
    const is0 = p.is0();
    if (iz == null)
      iz = is0 ? Fp.ONE : Fp.inv(Z);
    const x = Fp.mul(X, iz);
    const y = Fp.mul(Y, iz);
    const zz = Fp.mul(Z, iz);
    if (is0)
      return { x: Fp.ZERO, y: Fp.ZERO };
    if (!Fp.eql(zz, Fp.ONE))
      throw new Error("invZ was invalid");
    return { x, y };
  });
  const assertValidMemo = memoized((p) => {
    if (p.is0()) {
      if (extraOpts.allowInfinityPoint && !Fp.is0(p.Y))
        return;
      throw new Error("bad point: ZERO");
    }
    const { x, y } = p.toAffine();
    if (!Fp.isValid(x) || !Fp.isValid(y))
      throw new Error("bad point: x or y not field elements");
    if (!isValidXY(x, y))
      throw new Error("bad point: equation left != right");
    if (!p.isTorsionFree())
      throw new Error("bad point: not in prime-order subgroup");
    return true;
  });
  function finishEndo(endoBeta, k1p, k2p, k1neg, k2neg) {
    k2p = new Point(Fp.mul(k2p.X, endoBeta), k2p.Y, k2p.Z);
    k1p = negateCt(k1neg, k1p);
    k2p = negateCt(k2neg, k2p);
    return k1p.add(k2p);
  }
  class Point {
    /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
    constructor(X, Y, Z) {
      this.X = acoord("x", X);
      this.Y = acoord("y", Y, true);
      this.Z = acoord("z", Z);
      Object.freeze(this);
    }
    static CURVE() {
      return CURVE;
    }
    /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
    static fromAffine(p) {
      const { x, y } = p || {};
      if (!p || !Fp.isValid(x) || !Fp.isValid(y))
        throw new Error("invalid affine point");
      if (p instanceof Point)
        throw new Error("projective point not allowed");
      if (Fp.is0(x) && Fp.is0(y))
        return Point.ZERO;
      return new Point(x, y, Fp.ONE);
    }
    static fromBytes(bytes) {
      const P = Point.fromAffine(decodePoint2(_abytes2(bytes, void 0, "point")));
      P.assertValidity();
      return P;
    }
    static fromHex(hex) {
      return Point.fromBytes(ensureBytes("pointHex", hex));
    }
    get x() {
      return this.toAffine().x;
    }
    get y() {
      return this.toAffine().y;
    }
    /**
     *
     * @param windowSize
     * @param isLazy true will defer table computation until the first multiplication
     * @returns
     */
    precompute(windowSize = 8, isLazy = true) {
      wnaf.createCache(this, windowSize);
      if (!isLazy)
        this.multiply(_3n);
      return this;
    }
    // TODO: return `this`
    /** A point on curve is valid if it conforms to equation. */
    assertValidity() {
      assertValidMemo(this);
    }
    hasEvenY() {
      const { y } = this.toAffine();
      if (!Fp.isOdd)
        throw new Error("Field doesn't support isOdd");
      return !Fp.isOdd(y);
    }
    /** Compare one point to another. */
    equals(other) {
      aprjpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      const U1 = Fp.eql(Fp.mul(X1, Z2), Fp.mul(X2, Z1));
      const U2 = Fp.eql(Fp.mul(Y1, Z2), Fp.mul(Y2, Z1));
      return U1 && U2;
    }
    /** Flips point to one corresponding to (x, -y) in Affine coordinates. */
    negate() {
      return new Point(this.X, Fp.neg(this.Y), this.Z);
    }
    // Renes-Costello-Batina exception-free doubling formula.
    // There is 30% faster Jacobian formula, but it is not complete.
    // https://eprint.iacr.org/2015/1060, algorithm 3
    // Cost: 8M + 3S + 3*a + 2*b3 + 15add.
    double() {
      const { a, b } = CURVE;
      const b3 = Fp.mul(b, _3n);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      let X3 = Fp.ZERO, Y3 = Fp.ZERO, Z3 = Fp.ZERO;
      let t0 = Fp.mul(X1, X1);
      let t1 = Fp.mul(Y1, Y1);
      let t2 = Fp.mul(Z1, Z1);
      let t3 = Fp.mul(X1, Y1);
      t3 = Fp.add(t3, t3);
      Z3 = Fp.mul(X1, Z1);
      Z3 = Fp.add(Z3, Z3);
      X3 = Fp.mul(a, Z3);
      Y3 = Fp.mul(b3, t2);
      Y3 = Fp.add(X3, Y3);
      X3 = Fp.sub(t1, Y3);
      Y3 = Fp.add(t1, Y3);
      Y3 = Fp.mul(X3, Y3);
      X3 = Fp.mul(t3, X3);
      Z3 = Fp.mul(b3, Z3);
      t2 = Fp.mul(a, t2);
      t3 = Fp.sub(t0, t2);
      t3 = Fp.mul(a, t3);
      t3 = Fp.add(t3, Z3);
      Z3 = Fp.add(t0, t0);
      t0 = Fp.add(Z3, t0);
      t0 = Fp.add(t0, t2);
      t0 = Fp.mul(t0, t3);
      Y3 = Fp.add(Y3, t0);
      t2 = Fp.mul(Y1, Z1);
      t2 = Fp.add(t2, t2);
      t0 = Fp.mul(t2, t3);
      X3 = Fp.sub(X3, t0);
      Z3 = Fp.mul(t2, t1);
      Z3 = Fp.add(Z3, Z3);
      Z3 = Fp.add(Z3, Z3);
      return new Point(X3, Y3, Z3);
    }
    // Renes-Costello-Batina exception-free addition formula.
    // There is 30% faster Jacobian formula, but it is not complete.
    // https://eprint.iacr.org/2015/1060, algorithm 1
    // Cost: 12M + 0S + 3*a + 3*b3 + 23add.
    add(other) {
      aprjpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      let X3 = Fp.ZERO, Y3 = Fp.ZERO, Z3 = Fp.ZERO;
      const a = CURVE.a;
      const b3 = Fp.mul(CURVE.b, _3n);
      let t0 = Fp.mul(X1, X2);
      let t1 = Fp.mul(Y1, Y2);
      let t2 = Fp.mul(Z1, Z2);
      let t3 = Fp.add(X1, Y1);
      let t4 = Fp.add(X2, Y2);
      t3 = Fp.mul(t3, t4);
      t4 = Fp.add(t0, t1);
      t3 = Fp.sub(t3, t4);
      t4 = Fp.add(X1, Z1);
      let t5 = Fp.add(X2, Z2);
      t4 = Fp.mul(t4, t5);
      t5 = Fp.add(t0, t2);
      t4 = Fp.sub(t4, t5);
      t5 = Fp.add(Y1, Z1);
      X3 = Fp.add(Y2, Z2);
      t5 = Fp.mul(t5, X3);
      X3 = Fp.add(t1, t2);
      t5 = Fp.sub(t5, X3);
      Z3 = Fp.mul(a, t4);
      X3 = Fp.mul(b3, t2);
      Z3 = Fp.add(X3, Z3);
      X3 = Fp.sub(t1, Z3);
      Z3 = Fp.add(t1, Z3);
      Y3 = Fp.mul(X3, Z3);
      t1 = Fp.add(t0, t0);
      t1 = Fp.add(t1, t0);
      t2 = Fp.mul(a, t2);
      t4 = Fp.mul(b3, t4);
      t1 = Fp.add(t1, t2);
      t2 = Fp.sub(t0, t2);
      t2 = Fp.mul(a, t2);
      t4 = Fp.add(t4, t2);
      t0 = Fp.mul(t1, t4);
      Y3 = Fp.add(Y3, t0);
      t0 = Fp.mul(t5, t4);
      X3 = Fp.mul(t3, X3);
      X3 = Fp.sub(X3, t0);
      t0 = Fp.mul(t3, t1);
      Z3 = Fp.mul(t5, Z3);
      Z3 = Fp.add(Z3, t0);
      return new Point(X3, Y3, Z3);
    }
    subtract(other) {
      return this.add(other.negate());
    }
    is0() {
      return this.equals(Point.ZERO);
    }
    /**
     * Constant time multiplication.
     * Uses wNAF method. Windowed method may be 10% faster,
     * but takes 2x longer to generate and consumes 2x memory.
     * Uses precomputes when available.
     * Uses endomorphism for Koblitz curves.
     * @param scalar by which the point would be multiplied
     * @returns New point
     */
    multiply(scalar) {
      const { endo: endo2 } = extraOpts;
      if (!Fn.isValidNot0(scalar))
        throw new Error("invalid scalar: out of range");
      let point, fake;
      const mul = (n) => wnaf.cached(this, n, (p) => normalizeZ(Point, p));
      if (endo2) {
        const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(scalar);
        const { p: k1p, f: k1f } = mul(k1);
        const { p: k2p, f: k2f } = mul(k2);
        fake = k1f.add(k2f);
        point = finishEndo(endo2.beta, k1p, k2p, k1neg, k2neg);
      } else {
        const { p, f } = mul(scalar);
        point = p;
        fake = f;
      }
      return normalizeZ(Point, [point, fake])[0];
    }
    /**
     * Non-constant-time multiplication. Uses double-and-add algorithm.
     * It's faster, but should only be used when you don't care about
     * an exposed secret key e.g. sig verification, which works over *public* keys.
     */
    multiplyUnsafe(sc) {
      const { endo: endo2 } = extraOpts;
      const p = this;
      if (!Fn.isValid(sc))
        throw new Error("invalid scalar: out of range");
      if (sc === _0n || p.is0())
        return Point.ZERO;
      if (sc === _1n)
        return p;
      if (wnaf.hasCache(this))
        return this.multiply(sc);
      if (endo2) {
        const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(sc);
        const { p1, p2 } = mulEndoUnsafe(Point, p, k1, k2);
        return finishEndo(endo2.beta, p1, p2, k1neg, k2neg);
      } else {
        return wnaf.unsafe(p, sc);
      }
    }
    multiplyAndAddUnsafe(Q, a, b) {
      const sum = this.multiplyUnsafe(a).add(Q.multiplyUnsafe(b));
      return sum.is0() ? void 0 : sum;
    }
    /**
     * Converts Projective point to affine (x, y) coordinates.
     * @param invertedZ Z^-1 (inverted zero) - optional, precomputation is useful for invertBatch
     */
    toAffine(invertedZ) {
      return toAffineMemo(this, invertedZ);
    }
    /**
     * Checks whether Point is free of torsion elements (is in prime subgroup).
     * Always torsion-free for cofactor=1 curves.
     */
    isTorsionFree() {
      const { isTorsionFree } = extraOpts;
      if (cofactor === _1n)
        return true;
      if (isTorsionFree)
        return isTorsionFree(Point, this);
      return wnaf.unsafe(this, CURVE_ORDER).is0();
    }
    clearCofactor() {
      const { clearCofactor } = extraOpts;
      if (cofactor === _1n)
        return this;
      if (clearCofactor)
        return clearCofactor(Point, this);
      return this.multiplyUnsafe(cofactor);
    }
    isSmallOrder() {
      return this.multiplyUnsafe(cofactor).is0();
    }
    toBytes(isCompressed = true) {
      _abool2(isCompressed, "isCompressed");
      this.assertValidity();
      return encodePoint(Point, this, isCompressed);
    }
    toHex(isCompressed = true) {
      return bytesToHex(this.toBytes(isCompressed));
    }
    toString() {
      return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
    }
    // TODO: remove
    get px() {
      return this.X;
    }
    get py() {
      return this.X;
    }
    get pz() {
      return this.Z;
    }
    toRawBytes(isCompressed = true) {
      return this.toBytes(isCompressed);
    }
    _setWindowSize(windowSize) {
      this.precompute(windowSize);
    }
    static normalizeZ(points) {
      return normalizeZ(Point, points);
    }
    static msm(points, scalars) {
      return pippenger(Point, Fn, points, scalars);
    }
    static fromPrivateKey(privateKey) {
      return Point.BASE.multiply(_normFnElement(Fn, privateKey));
    }
  }
  Point.BASE = new Point(CURVE.Gx, CURVE.Gy, Fp.ONE);
  Point.ZERO = new Point(Fp.ZERO, Fp.ONE, Fp.ZERO);
  Point.Fp = Fp;
  Point.Fn = Fn;
  const bits = Fn.BITS;
  const wnaf = new wNAF(Point, extraOpts.endo ? Math.ceil(bits / 2) : bits);
  Point.BASE.precompute(8);
  return Point;
}
function pprefix(hasEvenY) {
  return Uint8Array.of(hasEvenY ? 2 : 3);
}
function getWLengths(Fp, Fn) {
  return {
    secretKey: Fn.BYTES,
    publicKey: 1 + Fp.BYTES,
    publicKeyUncompressed: 1 + 2 * Fp.BYTES,
    publicKeyHasPrefix: true,
    signature: 2 * Fn.BYTES
  };
}
function ecdh(Point, ecdhOpts = {}) {
  const { Fn } = Point;
  const randomBytes_ = ecdhOpts.randomBytes || randomBytes;
  const lengths = Object.assign(getWLengths(Point.Fp, Fn), { seed: getMinHashLength(Fn.ORDER) });
  function isValidSecretKey(secretKey) {
    try {
      return !!_normFnElement(Fn, secretKey);
    } catch (error) {
      return false;
    }
  }
  function isValidPublicKey(publicKey, isCompressed) {
    const { publicKey: comp, publicKeyUncompressed } = lengths;
    try {
      const l = publicKey.length;
      if (isCompressed === true && l !== comp)
        return false;
      if (isCompressed === false && l !== publicKeyUncompressed)
        return false;
      return !!Point.fromBytes(publicKey);
    } catch (error) {
      return false;
    }
  }
  function randomSecretKey(seed = randomBytes_(lengths.seed)) {
    return mapHashToField(_abytes2(seed, lengths.seed, "seed"), Fn.ORDER);
  }
  function getPublicKey(secretKey, isCompressed = true) {
    return Point.BASE.multiply(_normFnElement(Fn, secretKey)).toBytes(isCompressed);
  }
  function keygen(seed) {
    const secretKey = randomSecretKey(seed);
    return { secretKey, publicKey: getPublicKey(secretKey) };
  }
  function isProbPub(item) {
    if (typeof item === "bigint")
      return false;
    if (item instanceof Point)
      return true;
    const { secretKey, publicKey, publicKeyUncompressed } = lengths;
    if (Fn.allowedLengths || secretKey === publicKey)
      return void 0;
    const l = ensureBytes("key", item).length;
    return l === publicKey || l === publicKeyUncompressed;
  }
  function getSharedSecret(secretKeyA, publicKeyB, isCompressed = true) {
    if (isProbPub(secretKeyA) === true)
      throw new Error("first arg must be private key");
    if (isProbPub(publicKeyB) === false)
      throw new Error("second arg must be public key");
    const s = _normFnElement(Fn, secretKeyA);
    const b = Point.fromHex(publicKeyB);
    return b.multiply(s).toBytes(isCompressed);
  }
  const utils = {
    isValidSecretKey,
    isValidPublicKey,
    randomSecretKey,
    // TODO: remove
    isValidPrivateKey: isValidSecretKey,
    randomPrivateKey: randomSecretKey,
    normPrivateKeyToScalar: (key) => _normFnElement(Fn, key),
    precompute(windowSize = 8, point = Point.BASE) {
      return point.precompute(windowSize, false);
    }
  };
  return Object.freeze({ getPublicKey, getSharedSecret, keygen, Point, utils, lengths });
}
function ecdsa(Point, hash, ecdsaOpts = {}) {
  ahash(hash);
  _validateObject(ecdsaOpts, {}, {
    hmac: "function",
    lowS: "boolean",
    randomBytes: "function",
    bits2int: "function",
    bits2int_modN: "function"
  });
  const randomBytes2 = ecdsaOpts.randomBytes || randomBytes;
  const hmac2 = ecdsaOpts.hmac || ((key, ...msgs) => hmac(hash, key, concatBytes(...msgs)));
  const { Fp, Fn } = Point;
  const { ORDER: CURVE_ORDER, BITS: fnBits } = Fn;
  const { keygen, getPublicKey, getSharedSecret, utils, lengths } = ecdh(Point, ecdsaOpts);
  const defaultSigOpts = {
    prehash: false,
    lowS: typeof ecdsaOpts.lowS === "boolean" ? ecdsaOpts.lowS : false,
    format: void 0,
    //'compact' as ECDSASigFormat,
    extraEntropy: false
  };
  const defaultSigOpts_format = "compact";
  function isBiggerThanHalfOrder(number) {
    const HALF = CURVE_ORDER >> _1n;
    return number > HALF;
  }
  function validateRS(title, num) {
    if (!Fn.isValidNot0(num))
      throw new Error(`invalid signature ${title}: out of range 1..Point.Fn.ORDER`);
    return num;
  }
  function validateSigLength(bytes, format2) {
    validateSigFormat(format2);
    const size = lengths.signature;
    const sizer = format2 === "compact" ? size : format2 === "recovered" ? size + 1 : void 0;
    return _abytes2(bytes, sizer, `${format2} signature`);
  }
  class Signature {
    constructor(r, s, recovery) {
      this.r = validateRS("r", r);
      this.s = validateRS("s", s);
      if (recovery != null)
        this.recovery = recovery;
      Object.freeze(this);
    }
    static fromBytes(bytes, format2 = defaultSigOpts_format) {
      validateSigLength(bytes, format2);
      let recid;
      if (format2 === "der") {
        const { r: r2, s: s2 } = DER.toSig(_abytes2(bytes));
        return new Signature(r2, s2);
      }
      if (format2 === "recovered") {
        recid = bytes[0];
        format2 = "compact";
        bytes = bytes.subarray(1);
      }
      const L = Fn.BYTES;
      const r = bytes.subarray(0, L);
      const s = bytes.subarray(L, L * 2);
      return new Signature(Fn.fromBytes(r), Fn.fromBytes(s), recid);
    }
    static fromHex(hex, format2) {
      return this.fromBytes(hexToBytes(hex), format2);
    }
    addRecoveryBit(recovery) {
      return new Signature(this.r, this.s, recovery);
    }
    recoverPublicKey(messageHash) {
      const FIELD_ORDER = Fp.ORDER;
      const { r, s, recovery: rec } = this;
      if (rec == null || ![0, 1, 2, 3].includes(rec))
        throw new Error("recovery id invalid");
      const hasCofactor = CURVE_ORDER * _2n < FIELD_ORDER;
      if (hasCofactor && rec > 1)
        throw new Error("recovery id is ambiguous for h>1 curve");
      const radj = rec === 2 || rec === 3 ? r + CURVE_ORDER : r;
      if (!Fp.isValid(radj))
        throw new Error("recovery id 2 or 3 invalid");
      const x = Fp.toBytes(radj);
      const R = Point.fromBytes(concatBytes(pprefix((rec & 1) === 0), x));
      const ir = Fn.inv(radj);
      const h = bits2int_modN(ensureBytes("msgHash", messageHash));
      const u1 = Fn.create(-h * ir);
      const u2 = Fn.create(s * ir);
      const Q = Point.BASE.multiplyUnsafe(u1).add(R.multiplyUnsafe(u2));
      if (Q.is0())
        throw new Error("point at infinify");
      Q.assertValidity();
      return Q;
    }
    // Signatures should be low-s, to prevent malleability.
    hasHighS() {
      return isBiggerThanHalfOrder(this.s);
    }
    toBytes(format2 = defaultSigOpts_format) {
      validateSigFormat(format2);
      if (format2 === "der")
        return hexToBytes(DER.hexFromSig(this));
      const r = Fn.toBytes(this.r);
      const s = Fn.toBytes(this.s);
      if (format2 === "recovered") {
        if (this.recovery == null)
          throw new Error("recovery bit must be present");
        return concatBytes(Uint8Array.of(this.recovery), r, s);
      }
      return concatBytes(r, s);
    }
    toHex(format2) {
      return bytesToHex(this.toBytes(format2));
    }
    // TODO: remove
    assertValidity() {
    }
    static fromCompact(hex) {
      return Signature.fromBytes(ensureBytes("sig", hex), "compact");
    }
    static fromDER(hex) {
      return Signature.fromBytes(ensureBytes("sig", hex), "der");
    }
    normalizeS() {
      return this.hasHighS() ? new Signature(this.r, Fn.neg(this.s), this.recovery) : this;
    }
    toDERRawBytes() {
      return this.toBytes("der");
    }
    toDERHex() {
      return bytesToHex(this.toBytes("der"));
    }
    toCompactRawBytes() {
      return this.toBytes("compact");
    }
    toCompactHex() {
      return bytesToHex(this.toBytes("compact"));
    }
  }
  const bits2int = ecdsaOpts.bits2int || function bits2int_def(bytes) {
    if (bytes.length > 8192)
      throw new Error("input is too large");
    const num = bytesToNumberBE(bytes);
    const delta = bytes.length * 8 - fnBits;
    return delta > 0 ? num >> BigInt(delta) : num;
  };
  const bits2int_modN = ecdsaOpts.bits2int_modN || function bits2int_modN_def(bytes) {
    return Fn.create(bits2int(bytes));
  };
  const ORDER_MASK = bitMask(fnBits);
  function int2octets(num) {
    aInRange("num < 2^" + fnBits, num, _0n, ORDER_MASK);
    return Fn.toBytes(num);
  }
  function validateMsgAndHash(message, prehash) {
    _abytes2(message, void 0, "message");
    return prehash ? _abytes2(hash(message), void 0, "prehashed message") : message;
  }
  function prepSig(message, privateKey, opts) {
    if (["recovered", "canonical"].some((k) => k in opts))
      throw new Error("sign() legacy options not supported");
    const { lowS, prehash, extraEntropy } = validateSigOpts(opts, defaultSigOpts);
    message = validateMsgAndHash(message, prehash);
    const h1int = bits2int_modN(message);
    const d = _normFnElement(Fn, privateKey);
    const seedArgs = [int2octets(d), int2octets(h1int)];
    if (extraEntropy != null && extraEntropy !== false) {
      const e = extraEntropy === true ? randomBytes2(lengths.secretKey) : extraEntropy;
      seedArgs.push(ensureBytes("extraEntropy", e));
    }
    const seed = concatBytes(...seedArgs);
    const m = h1int;
    function k2sig(kBytes) {
      const k = bits2int(kBytes);
      if (!Fn.isValidNot0(k))
        return;
      const ik = Fn.inv(k);
      const q = Point.BASE.multiply(k).toAffine();
      const r = Fn.create(q.x);
      if (r === _0n)
        return;
      const s = Fn.create(ik * Fn.create(m + r * d));
      if (s === _0n)
        return;
      let recovery = (q.x === r ? 0 : 2) | Number(q.y & _1n);
      let normS = s;
      if (lowS && isBiggerThanHalfOrder(s)) {
        normS = Fn.neg(s);
        recovery ^= 1;
      }
      return new Signature(r, normS, recovery);
    }
    return { seed, k2sig };
  }
  function sign(message, secretKey, opts = {}) {
    message = ensureBytes("message", message);
    const { seed, k2sig } = prepSig(message, secretKey, opts);
    const drbg = createHmacDrbg(hash.outputLen, Fn.BYTES, hmac2);
    const sig = drbg(seed, k2sig);
    return sig;
  }
  function tryParsingSig(sg) {
    let sig = void 0;
    const isHex = typeof sg === "string" || isBytes(sg);
    const isObj = !isHex && sg !== null && typeof sg === "object" && typeof sg.r === "bigint" && typeof sg.s === "bigint";
    if (!isHex && !isObj)
      throw new Error("invalid signature, expected Uint8Array, hex string or Signature instance");
    if (isObj) {
      sig = new Signature(sg.r, sg.s);
    } else if (isHex) {
      try {
        sig = Signature.fromBytes(ensureBytes("sig", sg), "der");
      } catch (derError) {
        if (!(derError instanceof DER.Err))
          throw derError;
      }
      if (!sig) {
        try {
          sig = Signature.fromBytes(ensureBytes("sig", sg), "compact");
        } catch (error) {
          return false;
        }
      }
    }
    if (!sig)
      return false;
    return sig;
  }
  function verify(signature, message, publicKey, opts = {}) {
    const { lowS, prehash, format: format2 } = validateSigOpts(opts, defaultSigOpts);
    publicKey = ensureBytes("publicKey", publicKey);
    message = validateMsgAndHash(ensureBytes("message", message), prehash);
    if ("strict" in opts)
      throw new Error("options.strict was renamed to lowS");
    const sig = format2 === void 0 ? tryParsingSig(signature) : Signature.fromBytes(ensureBytes("sig", signature), format2);
    if (sig === false)
      return false;
    try {
      const P = Point.fromBytes(publicKey);
      if (lowS && sig.hasHighS())
        return false;
      const { r, s } = sig;
      const h = bits2int_modN(message);
      const is = Fn.inv(s);
      const u1 = Fn.create(h * is);
      const u2 = Fn.create(r * is);
      const R = Point.BASE.multiplyUnsafe(u1).add(P.multiplyUnsafe(u2));
      if (R.is0())
        return false;
      const v = Fn.create(R.x);
      return v === r;
    } catch (e) {
      return false;
    }
  }
  function recoverPublicKey(signature, message, opts = {}) {
    const { prehash } = validateSigOpts(opts, defaultSigOpts);
    message = validateMsgAndHash(message, prehash);
    return Signature.fromBytes(signature, "recovered").recoverPublicKey(message).toBytes();
  }
  return Object.freeze({
    keygen,
    getPublicKey,
    getSharedSecret,
    utils,
    lengths,
    Point,
    sign,
    verify,
    recoverPublicKey,
    Signature,
    hash
  });
}
function _weierstrass_legacy_opts_to_new(c) {
  const CURVE = {
    a: c.a,
    b: c.b,
    p: c.Fp.ORDER,
    n: c.n,
    h: c.h,
    Gx: c.Gx,
    Gy: c.Gy
  };
  const Fp = c.Fp;
  let allowedLengths = c.allowedPrivateKeyLengths ? Array.from(new Set(c.allowedPrivateKeyLengths.map((l) => Math.ceil(l / 2)))) : void 0;
  const Fn = Field(CURVE.n, {
    BITS: c.nBitLength,
    allowedLengths,
    modFromBytes: c.wrapPrivateKey
  });
  const curveOpts = {
    Fp,
    Fn,
    allowInfinityPoint: c.allowInfinityPoint,
    endo: c.endo,
    isTorsionFree: c.isTorsionFree,
    clearCofactor: c.clearCofactor,
    fromBytes: c.fromBytes,
    toBytes: c.toBytes
  };
  return { CURVE, curveOpts };
}
function _ecdsa_legacy_opts_to_new(c) {
  const { CURVE, curveOpts } = _weierstrass_legacy_opts_to_new(c);
  const ecdsaOpts = {
    hmac: c.hmac,
    randomBytes: c.randomBytes,
    lowS: c.lowS,
    bits2int: c.bits2int,
    bits2int_modN: c.bits2int_modN
  };
  return { CURVE, curveOpts, hash: c.hash, ecdsaOpts };
}
function _ecdsa_new_output_to_legacy(c, _ecdsa) {
  const Point = _ecdsa.Point;
  return Object.assign({}, _ecdsa, {
    ProjectivePoint: Point,
    CURVE: Object.assign({}, c, nLength(Point.Fn.ORDER, Point.Fn.BITS))
  });
}
function weierstrass(c) {
  const { CURVE, curveOpts, hash, ecdsaOpts } = _ecdsa_legacy_opts_to_new(c);
  const Point = weierstrassN(CURVE, curveOpts);
  const signs = ecdsa(Point, hash, ecdsaOpts);
  return _ecdsa_new_output_to_legacy(c, signs);
}

// ../../node_modules/@noble/curves/esm/_shortw_utils.js
function createCurve(curveDef, defHash) {
  const create2 = (hash) => weierstrass({ ...curveDef, hash });
  return { ...create2(defHash), create: create2 };
}

// ../../node_modules/@noble/curves/esm/nist.js
var p256_CURVE = {
  p: BigInt("0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff"),
  n: BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551"),
  h: BigInt(1),
  a: BigInt("0xffffffff00000001000000000000000000000000fffffffffffffffffffffffc"),
  b: BigInt("0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b"),
  Gx: BigInt("0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296"),
  Gy: BigInt("0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5")
};
var p384_CURVE = {
  p: BigInt("0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffff0000000000000000ffffffff"),
  n: BigInt("0xffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf581a0db248b0a77aecec196accc52973"),
  h: BigInt(1),
  a: BigInt("0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffff0000000000000000fffffffc"),
  b: BigInt("0xb3312fa7e23ee7e4988e056be3f82d19181d9c6efe8141120314088f5013875ac656398d8a2ed19d2a85c8edd3ec2aef"),
  Gx: BigInt("0xaa87ca22be8b05378eb1c71ef320ad746e1d3b628ba79b9859f741e082542a385502f25dbf55296c3a545e3872760ab7"),
  Gy: BigInt("0x3617de4a96262c6f5d9e98bf9292dc29f8f41dbd289a147ce9da3113b5f0b8c00a60b1ce1d7e819d7a431d7c90ea0e5f")
};
var p521_CURVE = {
  p: BigInt("0x1ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"),
  n: BigInt("0x01fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffa51868783bf2f966b7fcc0148f709a5d03bb5c9b8899c47aebb6fb71e91386409"),
  h: BigInt(1),
  a: BigInt("0x1fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffc"),
  b: BigInt("0x0051953eb9618e1c9a1f929a21a0b68540eea2da725b99b315f3b8b489918ef109e156193951ec7e937b1652c0bd3bb1bf073573df883d2c34f1ef451fd46b503f00"),
  Gx: BigInt("0x00c6858e06b70404e9cd9e3ecb662395b4429c648139053fb521f828af606b4d3dbaa14b5e77efe75928fe1dc127a2ffa8de3348b3c1856a429bf97e7e31c2e5bd66"),
  Gy: BigInt("0x011839296a789a3bc0045c8a5fb42c7d1bd998f54449579b446817afbd17273e662c97ee72995ef42640c550b9013fad0761353c7086a272c24088be94769fd16650")
};
var Fp256 = Field(p256_CURVE.p);
var Fp384 = Field(p384_CURVE.p);
var Fp521 = Field(p521_CURVE.p);
var p256 = createCurve({ ...p256_CURVE, Fp: Fp256, lowS: false }, sha256);
var p384 = createCurve({ ...p384_CURVE, Fp: Fp384, lowS: false }, sha384);
var p521 = createCurve({ ...p521_CURVE, Fp: Fp521, lowS: false, allowedPrivateKeyLengths: [130, 131, 132] }, sha512);

// ../../node_modules/@noble/curves/esm/p256.js
var p2562 = p256;

// ../share-envelope/dist/links.js
function toBase64Url(bytes) {
  return base64url.baseEncode(bytes);
}
function fromBase64Url(text) {
  const bytes = base64url.baseDecode(text);
  if (base64url.baseEncode(bytes) !== text) {
    throw new TypeError("non-canonical base64url input");
  }
  return bytes;
}
function utf8Bytes(text) {
  return new TextEncoder().encode(text);
}
var SHA256_CODE = 18;
async function computeCid(bytes) {
  const digest = create(SHA256_CODE, sha256(new Uint8Array(bytes)));
  return CID.create(1, code, digest).toString();
}
function isCanonicalRawCid(cidString) {
  let cid;
  try {
    cid = CID.parse(cidString);
  } catch {
    return false;
  }
  return cid.version === 1 && cid.code === code && cid.multihash.code === SHA256_CODE && // `toString` of a parsed CID gives back the string it was parsed from; a fresh CID is encoded again.
  CID.createV1(cid.code, cid.multihash).toString() === cidString;
}
var ENVELOPE_AAD_LABEL = "tinycloud-share-envelope-v1";
var SEALED_BLOB_VERSION = 1;
var AAD = utf8Bytes(ENVELOPE_AAD_LABEL);
var KEY_LENGTH = 32;
var NONCE_LENGTH = 12;
var TAG_LENGTH = 16;
var HEADER_LENGTH = 1;
function assertKey(key32) {
  if (key32.length !== KEY_LENGTH) {
    throw new TypeError(`key must be ${KEY_LENGTH} bytes, got ${key32.length}`);
  }
}
async function importAesKey(key32, usage) {
  assertKey(key32);
  return globalThis.crypto.subtle.importKey(
    "raw",
    key32,
    "AES-GCM",
    false,
    [usage]
  );
}
function generateKey() {
  return globalThis.crypto.getRandomValues(new Uint8Array(KEY_LENGTH));
}
async function seal(plaintextBytes, key32) {
  const { nonce, ciphertext } = await encryptEnvelope(plaintextBytes, key32);
  const blob = new Uint8Array(HEADER_LENGTH + nonce.length + ciphertext.length);
  blob[0] = SEALED_BLOB_VERSION;
  blob.set(nonce, HEADER_LENGTH);
  blob.set(ciphertext, HEADER_LENGTH + nonce.length);
  return { blob, cid: await computeCid(blob) };
}
async function open(blob, key32) {
  if (blob.length < HEADER_LENGTH + NONCE_LENGTH + TAG_LENGTH) {
    throw new TypeError(`sealed blob too short: ${blob.length} bytes`);
  }
  if (blob[0] !== SEALED_BLOB_VERSION) {
    throw new TypeError(`unknown sealed blob version: ${blob[0]}`);
  }
  const nonce = blob.subarray(HEADER_LENGTH, HEADER_LENGTH + NONCE_LENGTH);
  const ciphertext = blob.subarray(HEADER_LENGTH + NONCE_LENGTH);
  return decryptEnvelope(nonce, ciphertext, key32);
}
async function encryptEnvelope(plaintextBytes, key32) {
  const key = await importAesKey(key32, "encrypt");
  const nonce = globalThis.crypto.getRandomValues(new Uint8Array(NONCE_LENGTH));
  const ciphertext = new Uint8Array(
    await globalThis.crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce, additionalData: AAD },
      key,
      plaintextBytes
    )
  );
  return { nonce, ciphertext };
}
async function decryptEnvelope(nonce, ciphertext, key32) {
  if (nonce.length !== NONCE_LENGTH) {
    throw new TypeError(`nonce must be ${NONCE_LENGTH} bytes, got ${nonce.length}`);
  }
  const key = await importAesKey(key32, "decrypt");
  return new Uint8Array(
    await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: nonce, additionalData: AAD },
      key,
      ciphertext
    )
  );
}
function isPlainRecord(value) {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function assertNoLoneSurrogates(text) {
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit >= 56320 && unit <= 57343) {
      throw new TypeError(
        `cannot canonicalize string with unpaired low surrogate at index ${i}`
      );
    }
    if (unit >= 55296 && unit <= 56319) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 56320 && next <= 57343)) {
        throw new TypeError(
          `cannot canonicalize string with unpaired high surrogate at index ${i}`
        );
      }
      i++;
    }
  }
}
function serializeString(text) {
  assertNoLoneSurrogates(text);
  return JSON.stringify(text);
}
function serialize(value) {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return JSON.stringify(value);
    case "string":
      return serializeString(value);
    case "number":
      if (!Number.isFinite(value)) {
        throw new TypeError(`cannot canonicalize non-finite number: ${value}`);
      }
      return JSON.stringify(value);
    case "object":
      break;
    default:
      throw new TypeError(`cannot canonicalize value of type ${typeof value}`);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => serialize(item)).join(",")}]`;
  }
  if (!isPlainRecord(value)) {
    throw new TypeError("cannot canonicalize non-plain object");
  }
  const keys = Object.keys(value).sort();
  const members = [];
  for (const key of keys) {
    const member = value[key];
    if (member === void 0) continue;
    members.push(`${serializeString(key)}:${serialize(member)}`);
  }
  return `{${members.join(",")}}`;
}
function canonicalize(value) {
  return serialize(value);
}
var LINK_TYPES = ["openkey-login", "openkey-approval-request", "courier", "share"];
var MAX_LINK_BODY_BYTES = 65536;
var MAX_LINK_REQUEST_BYTES = Math.ceil(MAX_LINK_BODY_BYTES * 4 / 3) + 3072;
var LINK_TYPE_SPECS = {
  "openkey-login": { maxLifeSeconds: 600, defaultLifeSeconds: 600, pathLetter: "l", readOnce: true },
  "openkey-approval-request": { maxLifeSeconds: 86400, defaultLifeSeconds: 3600, pathLetter: "a", readOnce: false },
  courier: { maxLifeSeconds: 604800, defaultLifeSeconds: 86400, pathLetter: "c", readOnce: false },
  share: { maxLifeSeconds: 2592e3, defaultLifeSeconds: 2592e3, pathLetter: "s", readOnce: false }
};
var LINK_HEADER_DOMAIN = "xyz.tinycloud.links/header/v1\0";
var LINK_DELETE_DOMAIN = "xyz.tinycloud.links/delete/v1\0";
var LINK_WINDOW_SECONDS = 120;
var LINK_MIN_LIFE_SECONDS = 120;
var LINK_MIN_BODY_BYTES = 30;
var LINK_SEAL_OVERHEAD_BYTES = 29;
var LINK_MAX_RECORD_HEADER_BYTES = 2048;
var DEFAULT_LINKS_API_ORIGIN = "https://api.tinycloud.xyz";
var FULL_LINK_PATH = "/s/full";
var LINK_ID_PATTERN = /^[a-z2-7]{26}$/;
var LinkError = class extends Error {
  code;
  /** HTTP status of a refusal by the links service (`service_refused`), when there was one. */
  status;
  /** The `error` code the service answered with (`service_refused`), when there was one. */
  serviceError;
  constructor(code2, message, details = {}) {
    super(message ?? code2, details.cause === void 0 ? void 0 : { cause: details.cause });
    this.name = "LinkError";
    this.code = code2;
    this.status = details.status;
    this.serviceError = details.serviceError;
  }
};
function isLinkError(value) {
  return value instanceof LinkError;
}
var ED25519_MULTICODEC_PREFIX = Uint8Array.of(237, 1);
var PUBLIC_KEY_LENGTH = 32;
function didKeyFromEd25519PublicKey(publicKey) {
  if (publicKey.length !== PUBLIC_KEY_LENGTH) {
    throw new TypeError(
      `ed25519 public key must be ${PUBLIC_KEY_LENGTH} bytes, got ${publicKey.length}`
    );
  }
  const prefixed = new Uint8Array(ED25519_MULTICODEC_PREFIX.length + publicKey.length);
  prefixed.set(ED25519_MULTICODEC_PREFIX, 0);
  prefixed.set(publicKey, ED25519_MULTICODEC_PREFIX.length);
  return `did:key:${base58btc.encode(prefixed)}`;
}
function ed25519PublicKeyFromDidKey(did2) {
  if (!did2.startsWith("did:key:")) {
    throw new TypeError(`not a did:key: ${did2}`);
  }
  const multibase = did2.slice("did:key:".length);
  const prefixed = base58btc.decode(multibase);
  if (prefixed.length !== ED25519_MULTICODEC_PREFIX.length + PUBLIC_KEY_LENGTH || prefixed[0] !== ED25519_MULTICODEC_PREFIX[0] || prefixed[1] !== ED25519_MULTICODEC_PREFIX[1]) {
    throw new TypeError("did:key does not encode an ed25519 public key");
  }
  return prefixed.slice(ED25519_MULTICODEC_PREFIX.length);
}
var { ExtendedPoint } = ed25519;
var GROUP_ORDER = ed25519.CURVE.n;
var FIELD_PRIME = ed25519.CURVE.Fp.ORDER;
function littleEndian(bytes) {
  let n = 0n;
  for (let i = bytes.length - 1; i >= 0; i -= 1) n = n << 8n | BigInt(bytes[i] ?? 0);
  return n;
}
function decodePoint(bytes) {
  if (bytes.length !== 32) return { problem: "invalid" };
  const word = littleEndian(bytes);
  const y = word & (1n << 255n) - 1n;
  if (y >= FIELD_PRIME) return { problem: "noncanonical" };
  let point;
  try {
    point = ExtendedPoint.fromHex(bytes, false);
  } catch {
    return { problem: "invalid" };
  }
  if (point.toAffine().x === 0n && word >> 255n === 1n) return { problem: "noncanonical" };
  return { point };
}
function hasPrimeOrder(point) {
  return !point.equals(ExtendedPoint.ZERO) && point.isTorsionFree();
}
function ed25519KeyProblem(publicKey) {
  const decoded = decodePoint(publicKey);
  if ("problem" in decoded) return decoded.problem;
  return hasPrimeOrder(decoded.point) ? null : "weak";
}
function verifyEd25519Strict(publicKey, message, signature) {
  if (publicKey.length !== 32 || signature.length !== 64) return false;
  if (littleEndian(signature.subarray(32)) >= GROUP_ORDER) return false;
  const a = decodePoint(publicKey);
  const r = decodePoint(signature.subarray(0, 32));
  if ("problem" in a || "problem" in r || !hasPrimeOrder(a.point) || !hasPrimeOrder(r.point)) return false;
  try {
    return ed25519.verify(signature, message, publicKey, { zip215: false });
  } catch {
    return false;
  }
}
var DID_KEY_PATTERN = /^did:key:z[1-9A-HJ-NP-Za-km-z]+$/;
var SERVICE_ISSUER_PATTERN = /^service:[a-z0-9][a-z0-9-]{0,31}$/;
var AUDIENCE_PATTERN = /^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$/;
var TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
var NONCE_PATTERN = /^[A-Za-z0-9_-]{22}$/;
var CID_PATTERN = /^bafkrei[a-z2-7]{52}$/;
var HEADER_KEYS = ["audience", "bodyCid", "expiresAt", "issuedAt", "issuer", "nonce", "size", "type", "version"];
var DELETE_KEYS = ["audience", "id", "issuedAt", "issuer", "nonce", "op", "version"];
function strictBytes(text, length2) {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const bytes = fromBase64Url(text);
    return length2 === void 0 || bytes.length === length2 ? bytes : null;
  } catch {
    return null;
  }
}
function parseLinkTimestamp(text) {
  if (typeof text !== "string" || !TIMESTAMP_PATTERN.test(text)) return null;
  const ms = Date.parse(text);
  return Number.isFinite(ms) && new Date(ms).toISOString() === text ? ms : null;
}
function linkIssuerPublicKey(did2) {
  if (!DID_KEY_PATTERN.test(did2)) return null;
  try {
    const key = ed25519PublicKeyFromDidKey(did2);
    return didKeyFromEd25519PublicKey(key) === did2 ? key : null;
  } catch {
    return null;
  }
}
var ed25519DidKey = external_exports.string().refine((did2) => {
  const key = linkIssuerPublicKey(did2);
  return key !== null && ed25519KeyProblem(key) === null;
});
var linkTypeSchema = external_exports.enum(LINK_TYPES);
var linkHeaderV1Schema = external_exports.object({
  version: external_exports.literal(1),
  type: linkTypeSchema,
  issuer: external_exports.union([ed25519DidKey, external_exports.string().regex(SERVICE_ISSUER_PATTERN)]),
  audience: external_exports.string().regex(AUDIENCE_PATTERN),
  issuedAt: external_exports.string().refine((text) => parseLinkTimestamp(text) !== null),
  expiresAt: external_exports.string().refine((text) => parseLinkTimestamp(text) !== null),
  size: external_exports.number().int().min(1),
  bodyCid: external_exports.string().regex(CID_PATTERN).refine(isCanonicalRawCid),
  nonce: external_exports.string().regex(NONCE_PATTERN).refine((text) => strictBytes(text, 16) !== null)
}).strict();
var linkSignatureV1Schema = external_exports.object({
  algorithm: external_exports.literal("Ed25519"),
  value: external_exports.string().refine((text) => strictBytes(text, 64) !== null)
}).strict();
var linkDeleteRequestV1Schema = external_exports.object({
  version: external_exports.literal(1),
  op: external_exports.literal("delete"),
  id: external_exports.string(),
  issuer: external_exports.string(),
  audience: external_exports.string(),
  issuedAt: external_exports.string(),
  nonce: external_exports.string()
}).strict();
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function hasExactKeys(value, keys) {
  const own = Object.keys(value).sort();
  return own.length === keys.length && own.every((key, index) => key === keys[index]);
}
function checkIssuer(issuer, mode) {
  if (typeof issuer !== "string") throw new LinkError("issuer_format");
  if (mode === "service") {
    if (!SERVICE_ISSUER_PATTERN.test(issuer)) throw new LinkError("issuer_service_format");
    return;
  }
  if (!issuer.startsWith("did:key:")) throw new LinkError("issuer_method_not_allowed");
  if (!DID_KEY_PATTERN.test(issuer)) throw new LinkError("issuer_format");
  const key = linkIssuerPublicKey(issuer);
  if (key === null) throw new LinkError("issuer_key_type");
  const problem = ed25519KeyProblem(key);
  if (problem === "noncanonical") throw new LinkError("issuer_key_noncanonical");
  if (problem === "invalid") throw new LinkError("issuer_key_invalid");
  if (problem === "weak") throw new LinkError("issuer_weak_key");
}
function validateLinkHeader(value, options) {
  if (!isPlainObject(value)) throw new LinkError("header_shape");
  if (!hasExactKeys(value, HEADER_KEYS)) throw new LinkError("header_fields");
  if (value.version !== 1) throw new LinkError("header_version");
  if (typeof value.type !== "string" || !LINK_TYPES.includes(value.type)) throw new LinkError("unknown_type");
  checkIssuer(value.issuer, options.mode);
  if (typeof value.audience !== "string" || !AUDIENCE_PATTERN.test(value.audience)) throw new LinkError("audience_format");
  if (options.audience !== void 0 && value.audience !== options.audience) throw new LinkError("audience_mismatch");
  if (parseLinkTimestamp(value.issuedAt) === null || parseLinkTimestamp(value.expiresAt) === null) throw new LinkError("timestamp_format");
  if (typeof value.nonce !== "string" || !NONCE_PATTERN.test(value.nonce) || strictBytes(value.nonce, 16) === null) throw new LinkError("nonce_format");
  if (typeof value.size !== "number" || !Number.isSafeInteger(value.size) || value.size < 1) throw new LinkError("size_format");
  if (typeof value.bodyCid !== "string" || !CID_PATTERN.test(value.bodyCid) || !isCanonicalRawCid(value.bodyCid)) throw new LinkError("body_cid_format");
  const parsed = linkHeaderV1Schema.safeParse(value);
  if (!parsed.success) throw new LinkError("header_fields");
  return parsed.data;
}
function checkLinkHeaderLife(header, nowMs) {
  const issued = parseLinkTimestamp(header.issuedAt);
  const expires = parseLinkTimestamp(header.expiresAt);
  if (issued === null || expires === null) throw new LinkError("timestamp_format");
  if (Math.abs(issued - nowMs) > LINK_WINDOW_SECONDS * 1e3) throw new LinkError("issued_at_window");
  if (expires <= issued) throw new LinkError("expires_before_issued");
  const lifeSeconds = (expires - issued) / 1e3;
  if (lifeSeconds < LINK_MIN_LIFE_SECONDS) throw new LinkError("life_too_short");
  if (lifeSeconds > LINK_TYPE_SPECS[header.type].maxLifeSeconds) throw new LinkError("life_too_long");
  if (expires <= nowMs) throw new LinkError("already_expired");
}
function checkLinkBody(header, body, bodyCid) {
  if (body.length !== header.size) throw new LinkError("size_mismatch");
  if (body.length > MAX_LINK_BODY_BYTES) throw new LinkError("body_over_cap");
  if (body.length < LINK_MIN_BODY_BYTES) throw new LinkError("body_too_small");
  if (bodyCid !== header.bodyCid) throw new LinkError("body_hash_mismatch");
}
function linkSigningBytes(domain, object) {
  const prefix = utf8Bytes(domain);
  const body = utf8Bytes(canonicalize(object));
  const bytes = new Uint8Array(prefix.length + body.length);
  bytes.set(prefix);
  bytes.set(body, prefix.length);
  return bytes;
}
function linkSigningDigest(domain, object) {
  return sha2562(linkSigningBytes(domain, object));
}
async function signDigest(signer, domain, object, issuer) {
  if (signer.did !== issuer) throw new LinkError("invalid_argument", "the signer does not match the issuer");
  const digest = linkSigningDigest(domain, object);
  let raw2;
  try {
    raw2 = await signer.sign(digest);
  } catch (cause) {
    throw new LinkError("signer_failed", "the signer failed", { cause });
  }
  const signature = { algorithm: "Ed25519", value: toBase64Url(raw2) };
  if (!verifySignature(issuer, domain, object, signature)) throw new LinkError("signer_failed", "the signer returned a signature that does not verify for its did");
  return signature;
}
function verifySignature(issuer, domain, object, signature) {
  if (!isPlainObject(signature) || !hasExactKeys(signature, ["algorithm", "value"]) || signature.algorithm !== "Ed25519") return false;
  const sig = strictBytes(signature.value, 64);
  const key = linkIssuerPublicKey(issuer);
  if (sig === null || key === null) return false;
  return verifyEd25519Strict(key, linkSigningDigest(domain, object), sig);
}
async function signHeader(header, signer) {
  const valid = validateLinkHeader(header, { mode: "signed" });
  return signDigest(signer, LINK_HEADER_DOMAIN, valid, valid.issuer);
}
function verifyHeader(header, signature) {
  return verifySignature(header.issuer, LINK_HEADER_DOMAIN, header, signature);
}
function validateLinkDeleteRequest(value, options = {}) {
  if (!isPlainObject(value)) throw new LinkError("request_shape");
  if (!hasExactKeys(value, DELETE_KEYS)) throw new LinkError("request_fields");
  if (value.version !== 1 || value.op !== "delete") throw new LinkError("request_version");
  if (typeof value.id !== "string" || !LINK_ID_PATTERN.test(value.id)) throw new LinkError("id_grammar");
  checkIssuer(value.issuer, "signed");
  if (typeof value.audience !== "string" || !AUDIENCE_PATTERN.test(value.audience)) throw new LinkError("audience_format");
  if (options.audience !== void 0 && value.audience !== options.audience) throw new LinkError("audience_mismatch");
  if (parseLinkTimestamp(value.issuedAt) === null) throw new LinkError("timestamp_format");
  if (typeof value.nonce !== "string" || !NONCE_PATTERN.test(value.nonce) || strictBytes(value.nonce, 16) === null) throw new LinkError("nonce_format");
  return linkDeleteRequestV1Schema.parse(value);
}
async function signDelete(request, signer) {
  const valid = validateLinkDeleteRequest(request);
  return signDigest(signer, LINK_DELETE_DOMAIN, valid, valid.issuer);
}
function verifyDelete(request, signature) {
  return verifySignature(request.issuer, LINK_DELETE_DOMAIN, request, signature);
}
function randomLinkNonce() {
  return toBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(16)));
}
function decodeStrictBase64Url(text) {
  return strictBytes(text);
}
function linkTypeForPathLetter(letter) {
  return LINK_TYPES.find((type) => LINK_TYPE_SPECS[type].pathLetter === letter);
}
var LINK_FRAGMENT_VERSION = 4;
var SHORT_PATH = /^\/(s|c|l|a)\/([A-Za-z2-7]{26})$/;
var SHORT_FRAGMENT = /^#v=4&k=([A-Za-z0-9_-]{43})&c=(bafkrei[a-z2-7]{52})$/;
var FULL_FRAGMENT = /^#v=4&k=([A-Za-z0-9_-]{43})&r=([A-Za-z0-9_-]+)$/;
var REMOVED_FRAGMENT = /^#v=[23](&|$)/;
var MAX_FULL_RECORD_JSON_BYTES = MAX_LINK_REQUEST_BYTES;
function normalizeLinkId(id) {
  return /^[A-Za-z2-7]{26}$/.test(id) ? id.toLowerCase() : null;
}
function canonicalHttpsOrigin(origin2) {
  let url;
  try {
    url = new URL(origin2);
  } catch {
    return false;
  }
  return url.protocol === "https:" && url.username === "" && url.password === "" && url.origin === origin2;
}
function assertKey2(key) {
  if (key.length !== 32) throw new LinkError("invalid_argument", "a link key is 32 bytes");
}
function parseLink(href, options) {
  let url;
  try {
    url = new URL(href);
  } catch {
    throw new LinkError("not_a_url");
  }
  if (url.protocol !== "https:") throw new LinkError("not_https");
  if (url.username !== "" || url.password !== "") throw new LinkError("userinfo");
  if (!options.trustedOrigins.includes(url.origin)) throw new LinkError("origin_not_trusted");
  if (href !== `${url.origin}${url.pathname}${url.search}${url.hash}`) throw new LinkError("not_canonical");
  if (url.search !== "") throw new LinkError("query_present");
  if (REMOVED_FRAGMENT.test(url.hash)) throw new LinkError("removed_version");
  const short = SHORT_PATH.exec(url.pathname);
  if (short === null && url.pathname !== FULL_LINK_PATH) throw new LinkError("path_grammar");
  if (short !== null) {
    const fragment2 = SHORT_FRAGMENT.exec(url.hash);
    if (fragment2 === null) throw new LinkError("fragment_grammar");
    const [, k2 = "", c = ""] = fragment2;
    const key2 = decodeStrictBase64Url(k2);
    if (key2 === null || key2.length !== 32) throw new LinkError("key_noncanonical");
    if (!isCanonicalRawCid(c)) throw new LinkError("cid_grammar");
    const pathType = linkTypeForPathLetter(short[1] ?? "");
    if (pathType === void 0) throw new LinkError("path_grammar");
    return { form: "short", origin: url.origin, pathType, id: (short[2] ?? "").toLowerCase(), k: k2, key: key2, c };
  }
  const fragment = FULL_FRAGMENT.exec(url.hash);
  if (fragment === null) throw new LinkError("fragment_grammar");
  const [, k = "", r = ""] = fragment;
  const key = decodeStrictBase64Url(k);
  if (key === null || key.length !== 32) throw new LinkError("key_noncanonical");
  const raw2 = decodeStrictBase64Url(r);
  if (raw2 === null) throw new LinkError("record_encoding");
  if (raw2.length > MAX_FULL_RECORD_JSON_BYTES) throw new LinkError("record_json");
  let text;
  let record;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(raw2);
    record = JSON.parse(text);
  } catch {
    throw new LinkError("record_json");
  }
  let canonical;
  try {
    canonical = canonicalize(record);
  } catch {
    throw new LinkError("record_not_canonical");
  }
  if (canonical !== text) throw new LinkError("record_not_canonical");
  return { form: "full", origin: url.origin, k, key, record };
}
function buildShortLink(input) {
  if (!canonicalHttpsOrigin(input.origin)) throw new LinkError("invalid_argument", "the link origin is not a canonical https origin");
  if (!LINK_ID_PATTERN.test(input.id)) throw new LinkError("id_grammar");
  if (!isCanonicalRawCid(input.bodyCid)) throw new LinkError("body_cid_format");
  assertKey2(input.key);
  return `${input.origin}/${LINK_TYPE_SPECS[input.type].pathLetter}/${input.id}#v=${LINK_FRAGMENT_VERSION}&k=${toBase64Url(input.key)}&c=${input.bodyCid}`;
}
function buildFullLink(input) {
  if (!canonicalHttpsOrigin(input.origin)) throw new LinkError("invalid_argument", "the link origin is not a canonical https origin");
  assertKey2(input.key);
  if (input.record.header.type !== "share") throw new LinkError("full_non_share");
  const body = decodeStrictBase64Url(input.record.body);
  if (body === null) throw new LinkError("body_encoding");
  if (body.length > MAX_LINK_BODY_BYTES) throw new LinkError("body_over_cap");
  const json = canonicalize(input.record);
  const link = `${input.origin}${FULL_LINK_PATH}#v=${LINK_FRAGMENT_VERSION}&k=${toBase64Url(input.key)}&r=${toBase64Url(utf8Bytes(json))}`;
  parseLink(link, { trustedOrigins: [input.origin] });
  return link;
}
var jsonObject = external_exports.record(external_exports.unknown());
function toEpochMs(now) {
  const ms = now === void 0 ? Date.now() : now instanceof Date ? now.getTime() : now;
  if (Number.isNaN(new Date(ms).getTime())) throw new LinkError("timestamp_format");
  return ms;
}
async function checkLinkRecord(record, nowMs) {
  if (!isPlainObject(record)) throw new LinkError("record_shape");
  const fields = record;
  const names = Object.keys(fields).sort().join(",");
  if (names !== "body,header,signature" && names !== "body,header") throw new LinkError("record_fields");
  const signed = "signature" in fields;
  const header = validateLinkHeader(fields.header, { mode: signed ? "signed" : "service" });
  if (!signed && header.type !== "openkey-login") throw new LinkError("unsigned_not_allowed");
  const body = decodeStrictBase64Url(fields.body);
  if (body === null) throw new LinkError("body_encoding");
  checkLinkBody(header, body, await computeCid(body));
  if (signed && !verifyHeader(header, fields.signature)) throw new LinkError("bad_signature");
  const signature = signed ? linkSignatureV1Schema.parse(fields.signature) : void 0;
  if ((parseLinkTimestamp(header.expiresAt) ?? 0) <= nowMs) throw new LinkError("expired");
  return { header, signature, body };
}
async function openRecordChecked(record, key, nowMs) {
  const { header, signature, body } = await checkLinkRecord(record, nowMs);
  if (key.length !== 32) throw new LinkError("invalid_argument", "a link key is 32 bytes");
  let plaintext;
  try {
    plaintext = await open(body, key);
  } catch {
    throw new LinkError("body_open_failed");
  }
  let json;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plaintext));
  } catch {
    throw new LinkError("plaintext_schema");
  }
  const parsedValue = jsonObject.safeParse(json);
  if (!parsedValue.success) throw new LinkError("plaintext_schema");
  const value = parsedValue.data;
  const envelopeSignature = jsonObject.safeParse(value.signature);
  const claimed = header.type === "share" ? envelopeSignature.success ? envelopeSignature.data.signerDid : void 0 : value.issuer;
  if (typeof claimed !== "string" || claimed !== header.issuer) throw new LinkError("issuer_binding_mismatch");
  return { type: header.type, header, signature, body, plaintext, value };
}
async function runBodyValidator(opened, validateBody) {
  if (validateBody === void 0) return;
  try {
    await validateBody(opened.type, opened.value);
  } catch (cause) {
    if (cause instanceof LinkError) throw cause;
    throw new LinkError("body_validation_failed", "the opened body was refused by the caller's validator", { cause });
  }
}
async function openLinkRecord(record, key, options = {}) {
  const opened = await openRecordChecked(record, key, toEpochMs(options.now));
  await runBodyValidator(opened, options.validateBody);
  return opened;
}
var MAX_APPROVAL_LEASE_SECONDS = 365 * 86400;
var positiveSeconds = external_exports.number().int().positive().safe().max(MAX_APPROVAL_LEASE_SECONDS);
var timestamp = external_exports.string().datetime({ precision: 3 });
var did = external_exports.string().startsWith("did:key:z");
var approvalRenewalRequestSchema = external_exports.object({
  version: external_exports.literal(1),
  leaseLifetimeSeconds: positiveSeconds
}).strict();
var approvalRenewalSchema = external_exports.object({
  version: external_exports.literal(1),
  approvedLeaseLifetimeSeconds: positiveSeconds,
  approvedAt: timestamp,
  receipt: external_exports.object({
    originalCid: external_exports.string().min(1),
    leaseCid: external_exports.string().min(1),
    leaseAuthorization: external_exports.string().min(1),
    leaseExpiresAt: timestamp,
    leaseGeneration: external_exports.number().int().positive().safe(),
    nodeIdentity: external_exports.object({
      nodeDid: did,
      renewerDid: did,
      renewerPublicKey: external_exports.string().min(1),
      renewerEpoch: external_exports.number().int().nonnegative().safe()
    }).strict()
  }).strict()
}).strict().refine((value) => {
  const approved = Date.parse(value.approvedAt);
  const end = Date.parse(value.receipt.leaseExpiresAt);
  return end > approved && end <= approved + value.approvedLeaseLifetimeSeconds * 1e3;
});
function parseApprovalRenewal(value) {
  const parsed = approvalRenewalSchema.safeParse(value);
  if (!parsed.success) throw new LinkError("body_validation_failed", "invalid approval renewal");
  return parsed.data;
}
var bytes32 = external_exports.string().refine((value) => decodeStrictBase64Url(value)?.length === 32);
var ed25519Jwk = external_exports.object({ kty: external_exports.literal("OKP"), crv: external_exports.literal("Ed25519"), x: bytes32 }).strict();
var p256Jwk = external_exports.object({ kty: external_exports.literal("EC"), crv: external_exports.literal("P-256"), x: bytes32, y: bytes32 }).strict().refine((key) => {
  try {
    const point = new Uint8Array(65);
    point[0] = 4;
    point.set(decodeStrictBase64Url(key.x), 1);
    point.set(decodeStrictBase64Url(key.y), 33);
    p2562.ProjectivePoint.fromHex(point).assertValidity();
    return true;
  } catch {
    return false;
  }
});
var origin = external_exports.string().refine((value) => {
  try {
    const url = new URL(value);
    return url.origin === value && (url.protocol === "https:" || url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname));
  } catch {
    return false;
  }
});
var permission = external_exports.object({
  service: external_exports.string().min(1),
  space: external_exports.string().min(1),
  path: external_exports.string(),
  actions: external_exports.array(external_exports.string().min(1)).min(1),
  caveats: external_exports.array(external_exports.unknown()).optional()
}).strict();
var isoUtc = external_exports.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/).refine((value) => new Date(value).toISOString() === value);
var invitationContext = external_exports.object({
  kind: external_exports.literal("share-invitation"),
  version: external_exports.literal(1),
  invitationId: external_exports.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/),
  recipientEmail: external_exports.string().min(3).max(254),
  subjectKind: external_exports.enum(["session", "file"]),
  subjectName: external_exports.string().min(1).max(120),
  acceptanceExpiresAt: isoUtc,
  accessExpiresAt: isoUtc
}).strict();
var registryPublishNode = external_exports.object({
  did: external_exports.string().min(1).max(256),
  url: origin
}).strict();
var registryPublishSpaceNode = external_exports.object({
  did: external_exports.string().min(1).max(256),
  mode: external_exports.enum(["read-write", "read-only"])
}).strict();
var registryPublishSpace = external_exports.object({
  space: external_exports.string().min(1).max(256),
  nodes: external_exports.array(registryPublishSpaceNode).min(1).max(16)
}).strict();
var registryPublishPayload = external_exports.object({
  version: external_exports.literal(2),
  subject: external_exports.string().regex(/^did:pkh:eip155:[1-9]\d*:0x[0-9a-fA-F]{40}$/),
  nodes: external_exports.array(registryPublishNode).max(32),
  spaces: external_exports.array(registryPublishSpace).max(64),
  encryptionNode: external_exports.string().min(1).max(256).nullable(),
  updated_at: external_exports.string().min(1).max(64),
  sequence: external_exports.number().int().nonnegative()
}).strict();
var registryPublishContext = external_exports.object({
  kind: external_exports.literal("registry-publish"),
  version: external_exports.literal(1),
  payload: registryPublishPayload
}).strict();
var spaceHostPayload = external_exports.object({
  /** The space to host, `tinycloud:pkh:eip155:<chainId>:<address>:<name>`, the address in EIP-55 form. */
  spaceId: external_exports.string().regex(/^tinycloud:pkh:eip155:[1-9]\d{0,15}:0x[0-9a-fA-F]{40}:[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/),
  /** The storage server's origin; always the request's `nodeOrigin`. */
  nodeOrigin: origin,
  /** The storage server's key for this space (`GET /peer/generate/<space>`). */
  nodeDid: external_exports.string().refine((value) => {
    const key = linkIssuerPublicKey(value);
    return key !== null && ed25519KeyProblem(key) === null;
  })
}).strict();
var spaceHostContext = external_exports.object({
  kind: external_exports.literal("space-host"),
  version: external_exports.literal(1),
  payload: spaceHostPayload
}).strict();
var approvalContext = external_exports.discriminatedUnion("kind", [invitationContext, registryPublishContext, spaceHostContext]);
var approvalIntent = external_exports.object({ kind: external_exports.literal("public-links"), version: external_exports.literal(1) }).strict();
var clientIdSchema = external_exports.string().min(1).max(512).regex(/^[\w.~:/?=&-]+$/);
var requestSchema = external_exports.object({
  issuer: external_exports.string(),
  requestVersion: external_exports.literal(1),
  targetDid: external_exports.string(),
  requesterDid: external_exports.string().optional(),
  targetPublicJwk: ed25519Jwk,
  nodeOrigin: origin,
  permissions: external_exports.array(permission),
  reason: external_exports.string().optional(),
  grantLifetimeSeconds: external_exports.number().int().positive(),
  resultEncryptionPublicJwk: p256Jwk,
  context: approvalContext.optional(),
  /** D11: absence means task; keep absent bytes unchanged for signed request compatibility. */
  purpose: external_exports.enum(["task", "standing"]).optional(),
  renewal: approvalRenewalRequestSchema.optional(),
  /**
   * The lifetime the requester suggests approving, in seconds. Absent means the maximum, `grantLifetimeSeconds`. When present it is at most that
   * maximum; it has no upper bound of its own, and the approver may still choose less.
   */
  suggestedLifetimeSeconds: external_exports.number().int().positive().optional(),
  /**
   * How the requester collects the answer. Absent: it polls with the request id. `"code"`: it has no live wait, so the
   * approver's page shows a short approval code that the requester's user pastes back to collect the same answer.
   */
  resultDelivery: external_exports.literal("code").optional(),
  intent: approvalIntent.optional(),
  /** The OAuth client ID of the app the requester asks for, from its verified access token. It names the app; it proves nothing. */
  clientId: clientIdSchema.optional()
}).strict().refine((request) => request.suggestedLifetimeSeconds === void 0 || request.suggestedLifetimeSeconds <= request.grantLifetimeSeconds).refine((request) => request.context === void 0 ? request.permissions.length > 0 : request.permissions.length === 0).refine((request) => request.context?.kind !== "space-host" || request.context.payload.nodeOrigin === request.nodeOrigin && request.requesterDid === void 0 && request.reason === void 0 && request.suggestedLifetimeSeconds === void 0).refine((request) => request.resultDelivery === void 0 || request.context === void 0).refine((request) => request.clientId === void 0 || request.requesterDid !== void 0).refine((request) => request.intent === void 0 || request.requesterDid !== void 0 && request.context === void 0 && request.renewal === void 0 && request.purpose !== "standing");
var DAY_SECONDS = 86400;
var DEFAULT_REGISTRY_PUBLISH_LIFETIME_SECONDS = 600;
var SPACE_HOST_REQUEST_LIFETIME_SECONDS = 600;
function buildRegistryPublishApprovalSpec(input) {
  const lifetime = input.grantLifetimeSeconds ?? DEFAULT_REGISTRY_PUBLISH_LIFETIME_SECONDS;
  if (!Number.isSafeInteger(lifetime) || lifetime <= 0 || lifetime > DAY_SECONDS) {
    throw new LinkError("body_validation_failed", "approval must expire within 24 hours");
  }
  const parsedPayload = registryPublishPayload.safeParse(input.payload);
  if (!parsedPayload.success) {
    throw new LinkError("body_validation_failed", "invalid registry publish payload");
  }
  return {
    issuer: input.requesterDid ?? input.targetDid,
    ...input.requesterDid === void 0 ? null : { requesterDid: input.requesterDid },
    requestVersion: 1,
    targetDid: input.targetDid,
    targetPublicJwk: input.targetPublicJwk,
    nodeOrigin: input.nodeOrigin,
    permissions: [],
    ...input.reason === void 0 ? null : { reason: input.reason },
    grantLifetimeSeconds: lifetime,
    suggestedLifetimeSeconds: lifetime,
    context: {
      kind: "registry-publish",
      version: 1,
      payload: parsedPayload.data
    }
  };
}
function buildSpaceHostApprovalSpec(input) {
  const payload = spaceHostPayload.safeParse(input.payload);
  if (!payload.success) throw new LinkError("body_validation_failed", "invalid space host payload");
  return {
    issuer: input.requesterDid,
    requestVersion: 1,
    targetDid: input.requesterDid,
    targetPublicJwk: input.requesterPublicJwk,
    nodeOrigin: payload.data.nodeOrigin,
    permissions: [],
    grantLifetimeSeconds: SPACE_HOST_REQUEST_LIFETIME_SECONDS,
    context: { kind: "space-host", version: 1, payload: payload.data }
  };
}
function buildShareInvitationApprovalSpec(input) {
  const { context } = input;
  const lifetime = Math.floor((Date.parse(context.acceptanceExpiresAt) - input.now) / 1e3);
  if (!(lifetime > 0) || lifetime > DAY_SECONDS) throw new LinkError("body_validation_failed", "approval must expire within 24 hours");
  return {
    issuer: input.requesterDid ?? input.targetDid,
    ...input.requesterDid === void 0 ? null : { requesterDid: input.requesterDid },
    requestVersion: 1,
    targetDid: input.targetDid,
    targetPublicJwk: input.targetPublicJwk,
    nodeOrigin: input.nodeOrigin,
    permissions: [],
    grantLifetimeSeconds: lifetime,
    suggestedLifetimeSeconds: lifetime,
    context
  };
}
function parseApprovalRequest(value, options = {}) {
  const parsed = requestSchema.safeParse(value);
  if (!parsed.success) throw new LinkError("body_validation_failed", "invalid approval request");
  const request = parsed.data;
  const publicKey = decodeStrictBase64Url(request.targetPublicJwk.x);
  if (ed25519KeyProblem(publicKey) !== null || didKeyFromEd25519PublicKey(publicKey) !== request.targetDid) {
    throw new LinkError("issuer_binding_mismatch");
  }
  if (request.requesterDid === void 0) {
    if (request.issuer !== request.targetDid || options.issuer !== void 0 && request.issuer !== options.issuer) {
      throw new LinkError("issuer_binding_mismatch");
    }
  } else {
    const requesterKey = linkIssuerPublicKey(request.requesterDid);
    if (requesterKey === null || ed25519KeyProblem(requesterKey) !== null || request.requesterDid !== request.issuer || request.requesterDid === request.targetDid || options.issuer !== request.requesterDid) {
      throw new LinkError("issuer_binding_mismatch");
    }
  }
  return request;
}
function isApprovalClientId(value) {
  return clientIdSchema.safeParse(value).success;
}
function approvalResultDelivery(request) {
  return request.resultDelivery ?? "poll";
}
function approvalRequestPurpose(request) {
  return request.purpose ?? "task";
}
var DEFAULT_TIMEOUT_MS = 1e4;
var MAX_JSON_RESPONSE_BYTES = 4096;
var AUDIENCE_ORIGIN = /^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$/;
var createdSchema = external_exports.object({ id: external_exports.string(), expiresAt: external_exports.string() }).strict();
var errorBodySchema = external_exports.object({ error: external_exports.string() }).passthrough();
function checkApiOrigin(origin2) {
  if (!AUDIENCE_ORIGIN.test(origin2)) throw new LinkError("invalid_argument", "the API origin is not a canonical https origin");
  return origin2;
}
function requestSignal(options) {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  return options.signal === void 0 ? timeout : AbortSignal.any([options.signal, timeout]);
}
async function send(url, init, options, accept) {
  const fetchFn = options.fetch ?? globalThis.fetch;
  try {
    return await fetchFn(url, {
      method: init.method,
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      headers: init.body === void 0 ? { accept } : { accept, "content-type": "application/json" },
      ...init.body === void 0 ? {} : { body: init.body },
      signal: requestSignal(options)
    });
  } catch (cause) {
    throw new LinkError("service_unavailable", "the links service could not be reached", { cause });
  }
}
async function readCapped(response, cap) {
  const declared = response.headers.get("content-length");
  if (declared !== null && Number(declared) > cap) throw new LinkError("response_too_large");
  const reader = response.body?.getReader();
  if (reader === void 0) return new Uint8Array();
  const chunks = [];
  let total = 0;
  try {
    for (; ; ) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > cap) {
        await reader.cancel();
        throw new LinkError("response_too_large");
      }
      chunks.push(value);
    }
  } catch (cause) {
    if (cause instanceof LinkError) throw cause;
    throw new LinkError("service_unavailable", "the links service response was interrupted", { cause });
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}
async function readJson(response) {
  const bytes = await readCapped(response, MAX_JSON_RESPONSE_BYTES);
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return void 0;
  }
}
async function refusal(response) {
  const body = errorBodySchema.safeParse(await readJson(response).catch(() => void 0));
  const serviceError = body.success && /^[a-z_]{1,32}$/.test(body.data.error) ? body.data.error : void 0;
  return new LinkError("service_refused", `the links service refused the request (HTTP ${response.status})`, {
    status: response.status,
    ...serviceError === void 0 ? {} : { serviceError }
  });
}
async function prepareLinkRecord(input) {
  const apiOrigin = checkApiOrigin(input.apiOrigin);
  const nowMs = toEpochMs(input.now);
  const expiresMs = Math.floor(input.expiresAt.getTime() / 1e3) * 1e3;
  if (!Number.isFinite(nowMs) || !Number.isFinite(expiresMs)) throw new LinkError("invalid_argument", "now and expiresAt must be valid dates");
  let blob;
  let key;
  if (input.sealed !== void 0) {
    ({ blob, key } = input.sealed);
    if (key.length !== 32) throw new LinkError("invalid_argument", "a link key is 32 bytes");
  } else {
    key = generateKey();
    blob = (await seal(input.plaintext, key)).blob;
  }
  const bodyCid = await computeCid(blob);
  const header = validateLinkHeader(
    {
      version: 1,
      type: input.type,
      issuer: input.issuerKey.did,
      audience: apiOrigin,
      issuedAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(expiresMs).toISOString(),
      size: blob.length,
      bodyCid,
      nonce: randomLinkNonce()
    },
    { mode: "signed", audience: apiOrigin }
  );
  if (input.enforceServiceLife ?? true) checkLinkHeaderLife(header, nowMs);
  else if (expiresMs <= nowMs) throw new LinkError("already_expired");
  checkLinkBody(header, blob, bodyCid);
  const signature = await signHeader(header, input.issuerKey);
  return { record: { header, signature, body: toBase64Url(blob) }, key, bodyCid };
}
async function createLink(input) {
  const { record, key, bodyCid } = await prepareLinkRecord({ ...input, enforceServiceLife: true });
  const response = await send(`${checkApiOrigin(input.apiOrigin)}/v1/links`, { method: "POST", body: JSON.stringify(record) }, input, "application/json");
  if (response.status !== 201) throw await refusal(response);
  const created = createdSchema.safeParse(await readJson(response));
  if (!created.success || !LINK_ID_PATTERN.test(created.data.id) || created.data.expiresAt !== record.header.expiresAt) throw new LinkError("invalid_response");
  const { id } = created.data;
  return { link: buildShortLink({ origin: input.linkOrigin, type: input.type, id, key, bodyCid }), id, expiresAt: record.header.expiresAt, bodyCid };
}
async function createApprovalRequest(input) {
  const request = parseApprovalRequest(input.request, { issuer: input.issuerKey.did });
  const now = toEpochMs(input.now);
  const prepared = await prepareLinkRecord({
    type: "openkey-approval-request",
    issuerKey: input.issuerKey,
    apiOrigin: input.apiOrigin,
    now,
    expiresAt: input.expiresAt ?? new Date(now + LINK_TYPE_SPECS["openkey-approval-request"].defaultLifeSeconds * 1e3),
    plaintext: new TextEncoder().encode(canonicalize(request))
  });
  const response = await send(
    `${checkApiOrigin(input.apiOrigin)}/v1/links`,
    { method: "POST", body: JSON.stringify(prepared.record) },
    input,
    "application/json"
  );
  if (response.status !== 201) throw await refusal(response);
  const created = createdSchema.safeParse(await readJson(response));
  if (!created.success || !LINK_ID_PATTERN.test(created.data.id) || created.data.expiresAt !== prepared.record.header.expiresAt) throw new LinkError("invalid_response");
  return {
    id: created.data.id,
    expiresAt: prepared.record.header.expiresAt,
    bodyCid: prepared.bodyCid,
    record: prepared.record,
    link: buildShortLink({ origin: input.openkeyOrigin, type: "openkey-approval-request", id: created.data.id, key: prepared.key, bodyCid: prepared.bodyCid })
  };
}
async function deleteLink(input) {
  const apiOrigin = checkApiOrigin(input.apiOrigin);
  const id = normalizeLinkId(input.id);
  if (id === null) throw new LinkError("id_grammar");
  const request = {
    version: 1,
    op: "delete",
    id,
    issuer: input.issuerKey.did,
    audience: apiOrigin,
    issuedAt: new Date(toEpochMs(input.now)).toISOString(),
    nonce: randomLinkNonce()
  };
  const signature = await signDelete(request, input.issuerKey);
  const response = await send(`${apiOrigin}/v1/links/${id}/delete`, { method: "POST", body: JSON.stringify({ request, signature }) }, input, "application/json");
  if (response.status === 204) return "deleted";
  if (response.status === 404) return "absent";
  throw await refusal(response);
}
function parseRecordHeader(text) {
  if (text === null || text.length === 0 || text.length > LINK_MAX_RECORD_HEADER_BYTES) throw new LinkError("invalid_response");
  const bytes = decodeStrictBase64Url(text);
  let decoded;
  let value;
  try {
    if (bytes === null) throw new Error("encoding");
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    value = JSON.parse(decoded);
  } catch {
    throw new LinkError("invalid_response");
  }
  if (!isPlainObject(value) || Object.keys(value).some((name) => name !== "header" && name !== "signature")) throw new LinkError("invalid_response");
  if (!isPlainObject(value.header) || "signature" in value && !isPlainObject(value.signature)) throw new LinkError("invalid_response");
  let canonical;
  try {
    canonical = canonicalize(value);
  } catch {
    throw new LinkError("record_not_canonical");
  }
  if (canonical !== decoded) throw new LinkError("record_not_canonical");
  return { header: value.header, ..."signature" in value ? { signature: value.signature } : {} };
}
async function fetchShortRecord(parsed, input) {
  const apiOrigin = checkApiOrigin(input.apiOrigin);
  const spec = LINK_TYPE_SPECS[parsed.pathType];
  const url = spec.readOnce ? `${apiOrigin}/v1/links/${parsed.id}/take` : `${apiOrigin}/v1/links/${parsed.id}`;
  const response = await send(url, { method: spec.readOnce ? "POST" : "GET" }, input, "application/octet-stream");
  if (response.status === 404) throw new LinkError("gone", "the link is unknown, expired, deleted or already used", { status: 404, serviceError: "not_found" });
  if (response.status !== 200) throw await refusal(response);
  if (!(response.headers.get("content-type") ?? "").toLowerCase().startsWith("application/octet-stream")) throw new LinkError("invalid_response");
  const record = parseRecordHeader(response.headers.get("x-link-record"));
  const body = await readCapped(response, MAX_LINK_BODY_BYTES);
  return { ...record, body: toBase64Url(body) };
}
async function resolveLink(link, input) {
  const parsed = parseLink(link, { trustedOrigins: input.trustedOrigins });
  const record = parsed.form === "short" ? await fetchShortRecord(parsed, input) : parsed.record;
  const opened = await openRecordChecked(record, parsed.key, toEpochMs(input.now));
  if (parsed.form === "short") {
    if (parsed.pathType !== opened.type) throw new LinkError("type_path_mismatch");
    if (parsed.c !== opened.header.bodyCid) throw new LinkError("link_cid_mismatch");
  } else if (opened.type !== "share") {
    throw new LinkError("full_non_share");
  }
  if (opened.type === "openkey-approval-request") {
    if (opened.header.audience !== input.apiOrigin) throw new LinkError("audience_mismatch");
    parseApprovalRequest(opened.value, { issuer: opened.header.issuer });
  }
  await runBodyValidator(opened, input.validateBody);
  return { ...opened, form: parsed.form, id: parsed.form === "short" ? parsed.id : void 0 };
}
async function resolveApprovalRequest(link, input) {
  const opened = await resolveLink(link, input);
  if (opened.type !== "openkey-approval-request") throw new LinkError("type_path_mismatch");
  if (opened.header.audience !== input.apiOrigin) throw new LinkError("audience_mismatch");
  const request = parseApprovalRequest(opened.value, { issuer: opened.header.issuer });
  return { ...opened, request };
}
var KEY_PARAMETER = /[#&]k=([A-Za-z0-9_-]{43})(?:&|$)/;
var DEFAULT_SHARE_ORIGINS = ["https://share.tinycloud.xyz"];
function shortShareLinkCid(href, options) {
  try {
    const parsed = parseLink(href, { trustedOrigins: options.trustedOrigins });
    if (parsed.form !== "short" || parsed.pathType !== "share") return void 0;
    return href === buildShortLink({ origin: parsed.origin, type: "share", id: parsed.id, key: parsed.key, bodyCid: parsed.c }) ? parsed.c : void 0;
  } catch {
    return void 0;
  }
}
function assertDidKeySignature(signerDid, message, signature) {
  const bytes = decodeStrictBase64Url(signature);
  if (bytes === null) throw new Error("share delivery value is not canonical base64url");
  const key = linkIssuerPublicKey(signerDid);
  if (key === null || !verifyEd25519Strict(key, message, bytes)) throw new Error("v3 share delivery admission signature is invalid");
}
function redactLink(text, href) {
  const key = KEY_PARAMETER.exec(href)?.[1];
  const withoutLink = text.split(href).join("[share link]");
  return key === void 0 ? withoutLink : withoutLink.split(key).join("[key]");
}
function signerFromSeed(seed) {
  if (seed.length !== 32) throw new LinkError("invalid_argument", "an Ed25519 seed is 32 bytes");
  const copy = Uint8Array.from(seed);
  return {
    did: didKeyFromEd25519PublicKey(ed25519.getPublicKey(copy)),
    sign: (digest) => ed25519.sign(digest, copy)
  };
}
function signerFromJwk(jwk) {
  if (jwk.kty !== "OKP" || jwk.crv !== "Ed25519") throw new LinkError("invalid_argument", "the JWK is not an Ed25519 key");
  let seed;
  let publicKey;
  try {
    seed = fromBase64Url(jwk.d);
    publicKey = fromBase64Url(jwk.x);
  } catch {
    throw new LinkError("invalid_argument", "the JWK is not canonical base64url");
  }
  const signer = signerFromSeed(seed);
  if (signer.did !== didKeyFromEd25519PublicKey(publicKey)) throw new LinkError("invalid_argument", "the JWK public key does not match its private key");
  return signer;
}
var APPROVAL_RESULT_CLIENT_ID = "openkey-approval-result-v1";
var APPROVAL_POLL_INTERVAL_MS = 2e3;
var REQUEST_TIMEOUT_MS = 1e4;
var MIN_REQUEST_TIMEOUT_MS = 1e3;
var RESULT_REF_PATTERN = /^[A-Za-z0-9_-]{20,128}$/;
var RELAY_INFO = "openkey-device-relay-v1";
var ApprovalClientError = class extends Error {
  code;
  /** HTTP status of the OpenKey reply, when there was one. */
  status;
  constructor(code2, message, status) {
    super(message);
    this.name = "ApprovalClientError";
    this.code = code2;
    this.status = status;
  }
};
function isApprovalClientError(value) {
  return value instanceof ApprovalClientError;
}
function pathFor(action, requestId, resultRef) {
  return action === "discover" ? `/api/approval-requests/${requestId}/result` : `/api/approval-results/${resultRef}/${action}`;
}
function approvalSessionProof(state, action, resultRef = "", ackId = "") {
  const jwk = state.signingKey;
  const thumbprint = toBase64Url(sha2562(utf8Bytes(JSON.stringify({ crv: "Ed25519", kty: "OKP", x: jwk.x }))));
  const header = toBase64Url(utf8Bytes(JSON.stringify({ alg: "EdDSA", kid: thumbprint, typ: "openkey-session-proof+jwt" })));
  const payload = toBase64Url(utf8Bytes(JSON.stringify({
    client_id: APPROVAL_RESULT_CLIENT_ID,
    cred_hash: toBase64Url(sha2562(utf8Bytes(JSON.stringify([action, state.requestId, state.bodyCid, resultRef, ackId])))),
    htm: "POST",
    htu: state.apiOrigin + pathFor(action, state.requestId, resultRef),
    iat: Math.floor(Date.now() / 1e3),
    jti: toBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(24)))
  })));
  const input = `${header}.${payload}`;
  return `${input}.${toBase64Url(ed25519.sign(utf8Bytes(input), fromBase64Url(jwk.d)))}`;
}
async function post(state, action, resultRef, ackId, options) {
  const body = action === "discover" ? { bodyCid: state.bodyCid, header: state.record.header, signature: state.record.signature } : { requestId: state.requestId, bodyCid: state.bodyCid, ...action === "ack" ? { ackId } : {} };
  const timeout = AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  try {
    return await (options.fetch ?? globalThis.fetch)(state.apiOrigin + pathFor(action, state.requestId, resultRef), {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      headers: {
        "content-type": "application/json",
        "OpenKey-Session-Proof": approvalSessionProof(state, action, resultRef, ackId)
      },
      body: JSON.stringify(body),
      // node-floor-ok: Node 20.3+; floor raise tracked in TC-4280
      signal: options.signal ? AbortSignal.any([timeout, options.signal]) : timeout
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApprovalClientError("network", `OpenKey could not be reached to ${action} the approval result.`);
  }
}
async function refuse(response, action) {
  const body = await response.json().catch(() => null);
  const code2 = typeof body?.code === "string" ? body.code : "";
  const status = response.status;
  if (code2 === "expired_request" || code2 === "invalid_request" && action === "discover") throw new ApprovalClientError("request_expired", "This approval request expired before it was approved.", status);
  if (code2 === "expired_result") throw new ApprovalClientError("result_expired", "The approved result expired before it was collected.", status);
  if (code2 === "acknowledged") throw new ApprovalClientError("acknowledged", "OpenKey has already acknowledged this result.", status);
  if (code2 === "not_found") throw new ApprovalClientError("not_found", "OpenKey cannot find this approval request or result.", status);
  if (code2 === "ack_conflict") throw new ApprovalClientError("ack_conflict", "OpenKey rejected a conflicting acknowledgement for this result.", status);
  if (code2 === "request_binding" || code2 === "invalid_proof") {
    throw new ApprovalClientError("request_binding", "OpenKey rejected the request or requester binding.", status);
  }
  throw new ApprovalClientError("unavailable", `OpenKey could not ${action} this approval result (HTTP ${status}).`, status);
}
async function discoverApprovalResult(state, options = {}) {
  const response = await post(state, "discover", "", "", options);
  if (response.status === 202) return { status: "pending" };
  if (!response.ok) return refuse(response, "discover");
  const found = await response.json().catch(() => null);
  if (typeof found?.resultRef !== "string" || !RESULT_REF_PATTERN.test(found.resultRef) || typeof found.expiresAt !== "string" || !Number.isFinite(Date.parse(found.expiresAt))) {
    throw new ApprovalClientError("result_invalid", "OpenKey returned an invalid approval result reference.");
  }
  return { status: "ready", resultRef: found.resultRef, expiresAt: found.expiresAt };
}
async function fetchApprovalResult(state, found, options = {}) {
  const response = await post(state, "fetch", found.resultRef, "", options);
  if (!response.ok) return refuse(response, "fetch");
  const result = await response.json().catch(() => null);
  if (!result || result.requestId !== state.requestId || result.bodyCid !== state.bodyCid || result.resultRef !== found.resultRef || result.expiresAt !== found.expiresAt || !result.relay || typeof result.relay !== "object") {
    throw new ApprovalClientError("result_invalid", "The approval result does not match this request.");
  }
  return result.relay;
}
async function ackApprovalResult(state, resultRef, ackId, options = {}) {
  const response = await post(state, "ack", resultRef, ackId, options);
  const body = await response.clone().json().catch(() => null);
  if (!response.ok && (body?.code === "expired_result" || body?.code === "not_found" || body?.code === "acknowledged")) return "settled";
  if (!response.ok) return refuse(response, "ack");
  if (body?.ackId !== ackId || body.status !== "acknowledged") {
    throw new ApprovalClientError("unavailable", `OpenKey did not confirm the acknowledgement (HTTP ${response.status}).`, response.status);
  }
  return "acknowledged";
}
var defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function bounded(options, now) {
  if (options.deadline === void 0) return options;
  return { ...options, timeoutMs: Math.min(options.timeoutMs ?? REQUEST_TIMEOUT_MS, Math.max(MIN_REQUEST_TIMEOUT_MS, options.deadline - now() + 1e3)) };
}
async function collectApprovalResult(state, options = {}) {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const interval = options.intervalMs ?? APPROVAL_POLL_INTERVAL_MS;
  let found = options.known;
  for (; ; ) {
    if (!found) {
      let discovered;
      try {
        discovered = await discoverApprovalResult(state, bounded(options, now));
      } catch (error) {
        if (!isApprovalClientError(error) || error.code !== "network") throw error;
      }
      if (discovered?.status === "ready") {
        found = { resultRef: discovered.resultRef, expiresAt: discovered.expiresAt };
        await options.onDiscovered?.(found);
      }
    }
    if (found) {
      try {
        return { status: "result", ...found, relay: await fetchApprovalResult(state, found, bounded(options, now)) };
      } catch (error) {
        if (!isApprovalClientError(error) || error.code !== "network") throw error;
      }
    }
    if (options.deadline !== void 0 && now() >= options.deadline) return { status: "deadline" };
    const wait = options.deadline === void 0 ? interval : Math.min(interval, Math.max(0, options.deadline - now()));
    await sleep(wait);
    if (options.signal?.aborted) throw options.signal.reason;
  }
}
function generateRelayKey() {
  const privateKey = p2562.utils.randomPrivateKey();
  const point = p2562.getPublicKey(privateKey, false);
  return {
    privateKey: toBase64Url(privateKey),
    publicJwk: { kty: "EC", crv: "P-256", x: toBase64Url(point.subarray(1, 33)), y: toBase64Url(point.subarray(33)) }
  };
}
function invalidResult(message) {
  return new ApprovalClientError("result_invalid", message);
}
function strictBytes2(value, label) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw invalidResult(`OpenKey returned an invalid ${label}.`);
  try {
    return fromBase64Url(value);
  } catch {
    throw invalidResult(`OpenKey returned an invalid ${label}.`);
  }
}
async function openRelayResult(envelope, requestId, relayPrivateKey) {
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) throw invalidResult("OpenKey returned an invalid encrypted relay result.");
  const relay = envelope;
  if (relay.version !== 1 || relay.algorithm !== "ECDH-P256-A256GCM") throw invalidResult("OpenKey returned an unsupported encrypted relay result.");
  const peer = relay.ephemeralPublicJwk;
  if (!peer || typeof peer !== "object" || peer.kty !== "EC" || peer.crv !== "P-256" || "d" in peer) throw invalidResult("OpenKey returned an invalid relay key.");
  const x = strictBytes2(peer.x, "relay key");
  const y = strictBytes2(peer.y, "relay key");
  const nonce = strictBytes2(relay.nonce, "relay nonce");
  const ciphertext = strictBytes2(relay.ciphertext, "relay ciphertext");
  if (x.length !== 32 || y.length !== 32) throw invalidResult("OpenKey returned an invalid relay key.");
  if (nonce.length !== 12 || ciphertext.length <= 16) throw invalidResult("OpenKey returned an invalid encrypted relay result.");
  let secret;
  try {
    const point = new Uint8Array(65);
    point[0] = 4;
    point.set(x, 1);
    point.set(y, 33);
    p2562.ProjectivePoint.fromHex(point).assertValidity();
    secret = p2562.getSharedSecret(fromBase64Url(relayPrivateKey), point, true).subarray(1);
  } catch {
    throw invalidResult("OpenKey returned an invalid relay key.");
  }
  const salt = utf8Bytes(requestId);
  const key = hmac(sha2562, hmac(sha2562, salt, secret), Uint8Array.from([...utf8Bytes(RELAY_INFO), 1]));
  let value;
  try {
    const aes = await globalThis.crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
    const plain = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: nonce, additionalData: salt, tagLength: 128 },
      aes,
      ciphertext
    );
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain));
  } catch {
    throw invalidResult("OpenKey returned an unreadable encrypted relay result.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalidResult("OpenKey returned an invalid encrypted relay result.");
  return value;
}
function checkApprovalResultBinding(opened, expected) {
  const allowed = /* @__PURE__ */ new Set(["resultVersion", "requestId", "requestDigest", "requesterDid", "targetDid", "ownerDid", "delegationExpiresAt", "delegation", "renewalChoice", "renewal"]);
  if (Object.keys(opened).some((key) => !allowed.has(key))) throw invalidResult("The encrypted result contains unknown fields.");
  let renewal;
  if (expected.request.renewal) {
    if (opened.renewalChoice === "leased") {
      const parsed = approvalRenewalSchema.safeParse(opened.renewal);
      if (!parsed.success || parsed.data.approvedLeaseLifetimeSeconds > expected.request.renewal.leaseLifetimeSeconds || Date.parse(parsed.data.approvedAt) > (expected.now ?? Date.now()) + 6e4) {
        throw invalidResult("The approved renewal does not match this request.");
      }
      renewal = parsed.data;
    } else if (opened.renewalChoice !== "finite" || opened.renewal !== void 0) {
      throw invalidResult("The approved renewal choice is missing or inconsistent.");
    }
  } else if (opened.renewalChoice !== void 0 || opened.renewal !== void 0) {
    throw invalidResult("The result contains renewal that was not requested.");
  }
  const { ownerDid, delegationExpiresAt, delegation } = opened;
  const expiryValid = typeof delegationExpiresAt === "string" && Number.isFinite(Date.parse(delegationExpiresAt)) && new Date(delegationExpiresAt).toISOString() === delegationExpiresAt;
  const differing = [
    ["resultVersion", opened.resultVersion === 1],
    ["requestId", opened.requestId === expected.requestId],
    ["requestDigest", opened.requestDigest === expected.bodyCid],
    ["requesterDid", opened.requesterDid === expected.request.issuer],
    ["targetDid", opened.targetDid === expected.request.targetDid],
    ["ownerDid", typeof ownerDid === "string" && ownerDid.length > 0],
    ["delegationExpiresAt", expiryValid],
    ["delegation", !!delegation && typeof delegation === "object" && !Array.isArray(delegation)]
  ].filter(([, matches]) => !matches).map(([field]) => field);
  if (differing.length > 0) throw invalidResult(`The encrypted result does not match this request (${differing.join(", ")}).`);
  if (Date.parse(delegationExpiresAt) <= (expected.now ?? Date.now()) && !(expected.allowExpiredRenewal && renewal)) throw invalidResult("The approved delegation has already expired.");
  return { ownerDid, delegationExpiresAt, delegation, ...expected.request.renewal ? { renewalChoice: opened.renewalChoice, ...renewal ? { renewal } : {} } : {} };
}
var EVM_SIGNATURE_PATTERN = /^0x[0-9a-fA-F]{130}$/;
function checkRegistryPublishResultBinding(opened, expected) {
  const allowed = /* @__PURE__ */ new Set(["resultVersion", "kind", "requestId", "requestDigest", "requesterDid", "targetDid", "ownerDid", "signature"]);
  if (Object.keys(opened).some((key) => !allowed.has(key))) {
    throw invalidResult("The encrypted result contains unknown fields.");
  }
  const { ownerDid, signature } = opened;
  const ownerMatches = typeof ownerDid === "string" && ownerDid.toLowerCase() === expected.subject.toLowerCase();
  const signatureValid = typeof signature === "string" && EVM_SIGNATURE_PATTERN.test(signature);
  const differing = [
    ["resultVersion", opened.resultVersion === 1],
    ["kind", opened.kind === "registry-publish"],
    ["requestId", opened.requestId === expected.requestId],
    ["requestDigest", opened.requestDigest === expected.bodyCid],
    ["requesterDid", opened.requesterDid === expected.request.issuer],
    ["targetDid", opened.targetDid === expected.request.targetDid],
    ["ownerDid", ownerMatches],
    ["signature", signatureValid]
  ].filter(([, matches]) => !matches).map(([field]) => field);
  if (differing.length > 0) {
    throw invalidResult(`The encrypted result does not match this request (${differing.join(", ")}).`);
  }
  return { ownerDid, signature };
}
function checkSpaceHostResultBinding(opened, expected) {
  const allowed = /* @__PURE__ */ new Set(["resultVersion", "kind", "requestId", "requestDigest", "requesterDid", "targetDid", "ownerDid", "siwe", "signature"]);
  if (Object.keys(opened).some((key) => !allowed.has(key))) {
    throw invalidResult("The encrypted result contains unknown fields.");
  }
  const { ownerDid, siwe, signature } = opened;
  const differing = [
    ["resultVersion", opened.resultVersion === 1],
    ["kind", opened.kind === "space-host"],
    ["requestId", opened.requestId === expected.requestId],
    ["requestDigest", opened.requestDigest === expected.bodyCid],
    ["requesterDid", opened.requesterDid === expected.request.issuer],
    ["targetDid", opened.targetDid === expected.request.targetDid],
    ["ownerDid", typeof ownerDid === "string" && ownerDid.toLowerCase() === expected.ownerDid.toLowerCase()],
    ["siwe", typeof siwe === "string" && siwe.length > 0],
    ["signature", typeof signature === "string" && EVM_SIGNATURE_PATTERN.test(signature)]
  ].filter(([, matches]) => !matches).map(([field]) => field);
  if (differing.length > 0) {
    throw invalidResult(`The encrypted result does not match this request (${differing.join(", ")}).`);
  }
  return { ownerDid, siwe, signature };
}

export {
  LINK_TYPES,
  MAX_LINK_BODY_BYTES,
  MAX_LINK_REQUEST_BYTES,
  LINK_TYPE_SPECS,
  LINK_HEADER_DOMAIN,
  LINK_DELETE_DOMAIN,
  LINK_WINDOW_SECONDS,
  LINK_MIN_LIFE_SECONDS,
  LINK_MIN_BODY_BYTES,
  LINK_SEAL_OVERHEAD_BYTES,
  LINK_MAX_RECORD_HEADER_BYTES,
  DEFAULT_LINKS_API_ORIGIN,
  FULL_LINK_PATH,
  LINK_ID_PATTERN,
  LinkError,
  isLinkError,
  ed25519KeyProblem,
  verifyEd25519Strict,
  parseLinkTimestamp,
  linkIssuerPublicKey,
  linkTypeSchema,
  linkHeaderV1Schema,
  linkSignatureV1Schema,
  linkDeleteRequestV1Schema,
  validateLinkHeader,
  checkLinkHeaderLife,
  checkLinkBody,
  linkSigningBytes,
  linkSigningDigest,
  signHeader,
  verifyHeader,
  validateLinkDeleteRequest,
  signDelete,
  verifyDelete,
  randomLinkNonce,
  LINK_FRAGMENT_VERSION,
  normalizeLinkId,
  parseLink,
  buildShortLink,
  buildFullLink,
  checkLinkRecord,
  openLinkRecord,
  MAX_APPROVAL_LEASE_SECONDS,
  parseApprovalRenewal,
  buildRegistryPublishApprovalSpec,
  buildSpaceHostApprovalSpec,
  buildShareInvitationApprovalSpec,
  parseApprovalRequest,
  isApprovalClientId,
  approvalResultDelivery,
  approvalRequestPurpose,
  prepareLinkRecord,
  createLink,
  createApprovalRequest,
  deleteLink,
  resolveLink,
  resolveApprovalRequest,
  DEFAULT_SHARE_ORIGINS,
  shortShareLinkCid,
  assertDidKeySignature,
  redactLink,
  signerFromSeed,
  signerFromJwk,
  APPROVAL_RESULT_CLIENT_ID,
  APPROVAL_POLL_INTERVAL_MS,
  ApprovalClientError,
  isApprovalClientError,
  approvalSessionProof,
  discoverApprovalResult,
  fetchApprovalResult,
  ackApprovalResult,
  collectApprovalResult,
  generateRelayKey,
  openRelayResult,
  checkApprovalResultBinding,
  checkRegistryPublishResultBinding,
  checkSpaceHostResultBinding
};
/*! Bundled license information:

@noble/curves/esm/abstract/weierstrass.js:
@noble/curves/esm/_shortw_utils.js:
@noble/curves/esm/nist.js:
@noble/curves/esm/p256.js:
  (*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) *)
*/
//# sourceMappingURL=chunk-OCVETHDD.js.map