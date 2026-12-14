var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn2, res) => function __init() {
  return fn2 && (res = (0, fn2[__getOwnPropNames(fn2)[0]])(fn2 = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// ../courier-channels/dist/contract.js
var ROOT;
var init_contract = __esm({
  "../courier-channels/dist/contract.js"() {
    "use strict";
    ROOT = "xyz.tinycloud.channels/";
  }
});

// ../courier-channels/node_modules/@noble/curves/node_modules/@noble/hashes/_u64.js
function fromBig(n, le = false) {
  if (le)
    return { h: Number(n & U32_MASK64), l: Number(n >> _32n & U32_MASK64) };
  return { h: Number(n >> _32n & U32_MASK64) | 0, l: Number(n & U32_MASK64) | 0 };
}
function split(lst, le = false) {
  const len = lst.length;
  let Ah = new Uint32Array(len);
  let Al = new Uint32Array(len);
  for (let i = 0; i < len; i++) {
    const { h, l } = fromBig(lst[i], le);
    [Ah[i], Al[i]] = [h, l];
  }
  return [Ah, Al];
}
function setU64FromNum(view, byteOffset, n, isLE3) {
  const h = fromNumH(n);
  const l = fromNumL(n);
  view.setUint32(byteOffset, isLE3 ? l : h, isLE3);
  view.setUint32(byteOffset + 4, isLE3 ? h : l, isLE3);
}
function add(Ah, Al, Bh, Bl) {
  const l = (Al >>> 0) + (Bl >>> 0);
  return { h: Ah + Bh + (l / 2 ** 32 | 0) | 0, l: l | 0 };
}
var U32_MASK64, _32n, fromNumH, fromNumL, shrSH, shrSL, rotrSH, rotrSL, rotrBH, rotrBL, add3L, add3H, add4L, add4H, add5L, add5H;
var init_u64 = __esm({
  "../courier-channels/node_modules/@noble/curves/node_modules/@noble/hashes/_u64.js"() {
    "use strict";
    U32_MASK64 = /* @__PURE__ */ (() => BigInt(2 ** 32 - 1))();
    _32n = /* @__PURE__ */ BigInt(32);
    fromNumH = (n) => n / 2 ** 32 | 0;
    fromNumL = (n) => n >>> 0;
    shrSH = (h, _l, s) => h >>> s;
    shrSL = (h, l, s) => h << 32 - s | l >>> s;
    rotrSH = (h, l, s) => h >>> s | l << 32 - s;
    rotrSL = (h, l, s) => h << 32 - s | l >>> s;
    rotrBH = (h, l, s) => h << 64 - s | l >>> s - 32;
    rotrBL = (h, l, s) => h >>> s - 32 | l << 64 - s;
    add3L = (Al, Bl, Cl) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0);
    add3H = (low, Ah, Bh, Ch) => Ah + Bh + Ch + (low / 2 ** 32 | 0) | 0;
    add4L = (Al, Bl, Cl, Dl) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0) + (Dl >>> 0);
    add4H = (low, Ah, Bh, Ch, Dh) => Ah + Bh + Ch + Dh + (low / 2 ** 32 | 0) | 0;
    add5L = (Al, Bl, Cl, Dl, El) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0) + (Dl >>> 0) + (El >>> 0);
    add5H = (low, Ah, Bh, Ch, Dh, Eh) => Ah + Bh + Ch + Dh + Eh + (low / 2 ** 32 | 0) | 0;
  }
});

// ../courier-channels/node_modules/@noble/curves/node_modules/@noble/hashes/utils.js
function isBytes(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array" && "BYTES_PER_ELEMENT" in a && a.BYTES_PER_ELEMENT === 1;
}
function anumber(n, title = "") {
  if (typeof n !== "number")
    throw new TypeError(atitle(title) + "expected number, got " + typeof n);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError(atitle(title) + "expected integer >= 0, got " + n);
  return n;
}
function abytes(value, length, title = "") {
  if (isBytes(value) && (length === void 0 || value.length === length))
    return value;
  if (length !== void 0)
    anumber(length, "length");
  const bytes = isBytes(value);
  const ofLen = length !== void 0 ? ` of length ${length}` : "";
  const got = bytes ? `length=${value.length}` : `type=${typeof value}`;
  const message = atitle(title) + "expected Uint8Array" + ofLen + ", got " + got;
  if (!bytes)
    throw new TypeError(message);
  throw new RangeError(message);
}
function aexists(instance, checkFinished = true) {
  if (instance.destroyed)
    throw new Error("hash was destroyed");
  if (checkFinished && instance.finished)
    throw new Error("digest() was already called");
}
function aoutput(out, instance) {
  abytes(out, void 0, "output");
  const min = instance.outputLen;
  if (!(out.length >= min)) {
    throw new RangeError('"output" expected length >= ' + min);
  }
}
function clean(...arrays) {
  for (let i = 0; i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
function createView(arr) {
  return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
function bytesToHex(bytes) {
  abytes(bytes);
  if (hasHexBuiltin)
    return bytes.toHex();
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += hexes[bytes[i]];
  }
  return hex;
}
function asciiToBase16(ch) {
  return ch >= 48 && ch <= 57 ? ch - 48 : ch >= 65 && ch <= 70 ? ch - (65 - 10) : ch >= 97 && ch <= 102 ? ch - (97 - 10) : void 0;
}
function hexToBytes(hex) {
  if (typeof hex !== "string")
    throw new TypeError("hex string expected, got " + typeof hex);
  if (hasHexBuiltin) {
    try {
      return Uint8Array.fromHex(hex);
    } catch (error) {
      if (error instanceof SyntaxError)
        throw new RangeError(error.message);
      throw error;
    }
  }
  const hl = hex.length;
  const al = hl / 2;
  if (hl % 2)
    throw new RangeError("hex string expected, got unpadded hex of length " + hl);
  const array = new Uint8Array(al);
  for (let ai = 0, hi = 0; ai < al; ai++, hi += 2) {
    const n1 = asciiToBase16(hex.charCodeAt(hi));
    const n2 = asciiToBase16(hex.charCodeAt(hi + 1));
    if (n1 === void 0 || n2 === void 0) {
      const char = hex[hi] + hex[hi + 1];
      throw new RangeError('hex string expected, got non-hex character "' + char + '" at index ' + hi);
    }
    array[ai] = n1 * 16 + n2;
  }
  return array;
}
function concatBytes(...arrays) {
  let sum = 0;
  for (let i = 0; i < arrays.length; i++) {
    const a = arrays[i];
    abytes(a);
    sum += a.length;
  }
  const res = new Uint8Array(sum);
  for (let i = 0, pad = 0; i < arrays.length; i++) {
    const a = arrays[i];
    res.set(a, pad);
    pad += a.length;
  }
  return res;
}
function checkOpts(defaults, opts, title = "opts") {
  aopts(defaults, "defaults");
  if (opts !== void 0)
    aopts(opts, title);
  const merged = Object.assign(/* @__PURE__ */ Object.create(null), defaults, opts);
  return merged;
}
function createHasher(hashCons, info = {}) {
  if (typeof hashCons !== "function")
    throw new TypeError('"hashCons" expected function, got type=' + typeof hashCons);
  info = checkOpts({}, info, "info");
  const hashC = (msg, opts) => hashCons(opts).update(msg).digest();
  const tmp = hashCons(void 0);
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.canXOF = tmp.canXOF;
  hashC.create = (opts) => hashCons(opts);
  Object.assign(hashC, info);
  return Object.freeze(hashC);
}
function randomBytes(bytesLength = 32) {
  anumber(bytesLength, "bytesLength");
  const cr = typeof globalThis === "object" ? globalThis.crypto : null;
  if (typeof cr?.getRandomValues !== "function")
    throw new Error("crypto.getRandomValues must be defined");
  if (bytesLength > 65536)
    throw new RangeError(`"bytesLength" expected <= 65536, got ${bytesLength}`);
  return cr.getRandomValues(new Uint8Array(bytesLength));
}
var atitle, aobject, aopts, hasHexBuiltin, hexes, oidNist;
var init_utils = __esm({
  "../courier-channels/node_modules/@noble/curves/node_modules/@noble/hashes/utils.js"() {
    "use strict";
    atitle = (title) => title ? `"${title}" ` : "";
    aobject = (value, label) => {
      if (value === null || typeof value !== "object" || Array.isArray(value))
        throw new TypeError((label === "object" ? "" : `"${label}" `) + "expected object, got type=" + typeof value);
    };
    aopts = (value, label) => {
      aobject(value, label);
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null)
        throw new TypeError(`"${label}" expected plain object`);
      if (Object.hasOwn(value, "__proto__"))
        throw new TypeError(`"${label}.__proto__" is not allowed`);
    };
    hasHexBuiltin = /* @__PURE__ */ (() => (
      // @ts-ignore
      typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
    ))();
    hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
    oidNist = (suffix) => ({
      // Current NIST hashAlgs suffixes used here fit in one DER subidentifier octet.
      // Larger suffix values would need base-128 OID encoding and a different length byte.
      oid: Uint8Array.from([6, 9, 96, 134, 72, 1, 101, 3, 4, 2, suffix])
    });
  }
});

// ../courier-channels/node_modules/@noble/curves/node_modules/@noble/hashes/_md.js
var HashMD, SHA512_IV;
var init_md = __esm({
  "../courier-channels/node_modules/@noble/curves/node_modules/@noble/hashes/_md.js"() {
    "use strict";
    init_u64();
    init_utils();
    HashMD = class {
      blockLen;
      outputLen;
      canXOF = false;
      padOffset;
      isLE;
      // For partial updates less than block size
      buffer;
      view;
      finished = false;
      length = 0;
      pos = 0;
      destroyed = false;
      constructor(blockLen, outputLen, padOffset, isLE3) {
        this.blockLen = blockLen;
        this.outputLen = outputLen;
        this.padOffset = padOffset;
        this.isLE = isLE3;
        this.buffer = new Uint8Array(blockLen);
        this.view = createView(this.buffer);
      }
      update(data) {
        aexists(this);
        abytes(data);
        const { view, buffer, blockLen } = this;
        const len = data.length;
        let processed = false;
        for (let pos = 0; pos < len; ) {
          const take = Math.min(blockLen - this.pos, len - pos);
          if (take === blockLen) {
            const dataView = createView(data);
            for (; blockLen <= len - pos; pos += blockLen)
              this.process(dataView, pos);
            processed = true;
            continue;
          }
          buffer.set(pos === 0 && take === len ? data : data.subarray(pos, pos + take), this.pos);
          this.pos += take;
          pos += take;
          if (this.pos === blockLen) {
            this.process(view, 0);
            this.pos = 0;
            processed = true;
          }
        }
        this.length += data.length;
        if (processed)
          this.roundClean();
        return this;
      }
      digestInto(out) {
        aexists(this);
        aoutput(out, this);
        this.finished = true;
        const { buffer, view, blockLen, isLE: isLE3 } = this;
        let { pos } = this;
        buffer[pos++] = 128;
        buffer.fill(0, pos);
        if (this.padOffset > blockLen - pos) {
          this.process(view, 0);
          buffer.fill(0);
        }
        setU64FromNum(view, blockLen - 8, this.length * 8, isLE3);
        this.process(view, 0);
        this.roundClean();
        const oview = out === buffer ? view : createView(out);
        const len = this.outputLen;
        const outLen = len / 4;
        const state = this.get();
        if (len % 4 || outLen > state.length)
          throw new Error("invalid outputLen");
        for (let i = 0; i < outLen; i++)
          oview.setUint32(4 * i, state[i], isLE3);
      }
      digest() {
        const { buffer, outputLen } = this;
        this.digestInto(buffer);
        const res = buffer.slice(0, outputLen);
        this.destroy();
        return res;
      }
      _cloneIntoMeta(to) {
        const { buffer, length, finished, destroyed, pos } = this;
        to.destroyed = destroyed;
        to.finished = finished;
        to.length = length;
        to.pos = pos;
        if (pos)
          to.buffer.set(buffer);
        return to;
      }
      clone() {
        return this._cloneInto();
      }
    };
    SHA512_IV = /* @__PURE__ */ Uint32Array.from([
      1779033703,
      4089235720,
      3144134277,
      2227873595,
      1013904242,
      4271175723,
      2773480762,
      1595750129,
      1359893119,
      2917565137,
      2600822924,
      725511199,
      528734635,
      4215389547,
      1541459225,
      327033209
    ]);
  }
});

// ../courier-channels/node_modules/@noble/curves/node_modules/@noble/hashes/sha2.js
var K512, SHA512_Kh, SHA512_Kl, SHA512_W_H, SHA512_W_L, SHA2_64B, _SHA512, sha512;
var init_sha2 = __esm({
  "../courier-channels/node_modules/@noble/curves/node_modules/@noble/hashes/sha2.js"() {
    "use strict";
    init_md();
    init_u64();
    init_utils();
    K512 = /* @__PURE__ */ (() => split([
      "0x428a2f98d728ae22",
      "0x7137449123ef65cd",
      "0xb5c0fbcfec4d3b2f",
      "0xe9b5dba58189dbbc",
      "0x3956c25bf348b538",
      "0x59f111f1b605d019",
      "0x923f82a4af194f9b",
      "0xab1c5ed5da6d8118",
      "0xd807aa98a3030242",
      "0x12835b0145706fbe",
      "0x243185be4ee4b28c",
      "0x550c7dc3d5ffb4e2",
      "0x72be5d74f27b896f",
      "0x80deb1fe3b1696b1",
      "0x9bdc06a725c71235",
      "0xc19bf174cf692694",
      "0xe49b69c19ef14ad2",
      "0xefbe4786384f25e3",
      "0x0fc19dc68b8cd5b5",
      "0x240ca1cc77ac9c65",
      "0x2de92c6f592b0275",
      "0x4a7484aa6ea6e483",
      "0x5cb0a9dcbd41fbd4",
      "0x76f988da831153b5",
      "0x983e5152ee66dfab",
      "0xa831c66d2db43210",
      "0xb00327c898fb213f",
      "0xbf597fc7beef0ee4",
      "0xc6e00bf33da88fc2",
      "0xd5a79147930aa725",
      "0x06ca6351e003826f",
      "0x142929670a0e6e70",
      "0x27b70a8546d22ffc",
      "0x2e1b21385c26c926",
      "0x4d2c6dfc5ac42aed",
      "0x53380d139d95b3df",
      "0x650a73548baf63de",
      "0x766a0abb3c77b2a8",
      "0x81c2c92e47edaee6",
      "0x92722c851482353b",
      "0xa2bfe8a14cf10364",
      "0xa81a664bbc423001",
      "0xc24b8b70d0f89791",
      "0xc76c51a30654be30",
      "0xd192e819d6ef5218",
      "0xd69906245565a910",
      "0xf40e35855771202a",
      "0x106aa07032bbd1b8",
      "0x19a4c116b8d2d0c8",
      "0x1e376c085141ab53",
      "0x2748774cdf8eeb99",
      "0x34b0bcb5e19b48a8",
      "0x391c0cb3c5c95a63",
      "0x4ed8aa4ae3418acb",
      "0x5b9cca4f7763e373",
      "0x682e6ff3d6b2b8a3",
      "0x748f82ee5defb2fc",
      "0x78a5636f43172f60",
      "0x84c87814a1f0ab72",
      "0x8cc702081a6439ec",
      "0x90befffa23631e28",
      "0xa4506cebde82bde9",
      "0xbef9a3f7b2c67915",
      "0xc67178f2e372532b",
      "0xca273eceea26619c",
      "0xd186b8c721c0c207",
      "0xeada7dd6cde0eb1e",
      "0xf57d4f7fee6ed178",
      "0x06f067aa72176fba",
      "0x0a637dc5a2c898a6",
      "0x113f9804bef90dae",
      "0x1b710b35131c471b",
      "0x28db77f523047d84",
      "0x32caab7b40c72493",
      "0x3c9ebe0a15c9bebc",
      "0x431d67c49c100d4c",
      "0x4cc5d4becb3e42b6",
      "0x597f299cfc657e2a",
      "0x5fcb6fab3ad6faec",
      "0x6c44198c4a475817"
    ].map((n) => BigInt(n))))();
    SHA512_Kh = /* @__PURE__ */ (() => K512[0])();
    SHA512_Kl = /* @__PURE__ */ (() => K512[1])();
    SHA512_W_H = /* @__PURE__ */ new Uint32Array(80);
    SHA512_W_L = /* @__PURE__ */ new Uint32Array(80);
    SHA2_64B = class extends HashMD {
      // We cannot use array here since array allows indexing by variable
      // which means optimizer/compiler cannot use registers.
      // h -- high 32 bits, l -- low 32 bits
      // Numeric initializers matter: starting the fields as `undefined` changes
      // V8's field representation and slows hashing down (measured on sha256).
      Ah = 0;
      Al = 0;
      Bh = 0;
      Bl = 0;
      Ch = 0;
      Cl = 0;
      Dh = 0;
      Dl = 0;
      Eh = 0;
      El = 0;
      Fh = 0;
      Fl = 0;
      Gh = 0;
      Gl = 0;
      Hh = 0;
      Hl = 0;
      constructor(outputLen, IV) {
        super(128, outputLen, 16, false);
        this.Ah = IV[0] | 0;
        this.Al = IV[1] | 0;
        this.Bh = IV[2] | 0;
        this.Bl = IV[3] | 0;
        this.Ch = IV[4] | 0;
        this.Cl = IV[5] | 0;
        this.Dh = IV[6] | 0;
        this.Dl = IV[7] | 0;
        this.Eh = IV[8] | 0;
        this.El = IV[9] | 0;
        this.Fh = IV[10] | 0;
        this.Fl = IV[11] | 0;
        this.Gh = IV[12] | 0;
        this.Gl = IV[13] | 0;
        this.Hh = IV[14] | 0;
        this.Hl = IV[15] | 0;
      }
      // prettier-ignore
      get() {
        const { Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl } = this;
        return [Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl];
      }
      // prettier-ignore
      set(Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl) {
        this.Ah = Ah | 0;
        this.Al = Al | 0;
        this.Bh = Bh | 0;
        this.Bl = Bl | 0;
        this.Ch = Ch | 0;
        this.Cl = Cl | 0;
        this.Dh = Dh | 0;
        this.Dl = Dl | 0;
        this.Eh = Eh | 0;
        this.El = El | 0;
        this.Fh = Fh | 0;
        this.Fl = Fl | 0;
        this.Gh = Gh | 0;
        this.Gl = Gl | 0;
        this.Hh = Hh | 0;
        this.Hl = Hl | 0;
      }
      _cloneInto(to) {
        (to ||= new this.constructor()).set(...this.get());
        return this._cloneIntoMeta(to);
      }
      process(view, offset) {
        for (let i = 0; i < 16; i++, offset += 4) {
          SHA512_W_H[i] = view.getUint32(offset);
          SHA512_W_L[i] = view.getUint32(offset += 4);
        }
        for (let i = 16; i < 80; i++) {
          const W15h = SHA512_W_H[i - 15] | 0;
          const W15l = SHA512_W_L[i - 15] | 0;
          const s0h = rotrSH(W15h, W15l, 1) ^ rotrSH(W15h, W15l, 8) ^ shrSH(W15h, W15l, 7);
          const s0l = rotrSL(W15h, W15l, 1) ^ rotrSL(W15h, W15l, 8) ^ shrSL(W15h, W15l, 7);
          const W2h = SHA512_W_H[i - 2] | 0;
          const W2l = SHA512_W_L[i - 2] | 0;
          const s1h = rotrSH(W2h, W2l, 19) ^ rotrBH(W2h, W2l, 61) ^ shrSH(W2h, W2l, 6);
          const s1l = rotrSL(W2h, W2l, 19) ^ rotrBL(W2h, W2l, 61) ^ shrSL(W2h, W2l, 6);
          const SUMl = add4L(s0l, s1l, SHA512_W_L[i - 7], SHA512_W_L[i - 16]);
          const SUMh = add4H(SUMl, s0h, s1h, SHA512_W_H[i - 7], SHA512_W_H[i - 16]);
          SHA512_W_H[i] = SUMh | 0;
          SHA512_W_L[i] = SUMl | 0;
        }
        let { Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl } = this;
        for (let i = 0; i < 80; i++) {
          const sigma1h = rotrSH(Eh, El, 14) ^ rotrSH(Eh, El, 18) ^ rotrBH(Eh, El, 41);
          const sigma1l = rotrSL(Eh, El, 14) ^ rotrSL(Eh, El, 18) ^ rotrBL(Eh, El, 41);
          const CHIh = Eh & Fh ^ ~Eh & Gh;
          const CHIl = El & Fl ^ ~El & Gl;
          const T1ll = add5L(Hl, sigma1l, CHIl, SHA512_Kl[i], SHA512_W_L[i]);
          const T1h = add5H(T1ll, Hh, sigma1h, CHIh, SHA512_Kh[i], SHA512_W_H[i]);
          const T1l = T1ll | 0;
          const sigma0h = rotrSH(Ah, Al, 28) ^ rotrBH(Ah, Al, 34) ^ rotrBH(Ah, Al, 39);
          const sigma0l = rotrSL(Ah, Al, 28) ^ rotrBL(Ah, Al, 34) ^ rotrBL(Ah, Al, 39);
          const MAJh = Ah & Bh ^ Ah & Ch ^ Bh & Ch;
          const MAJl = Al & Bl ^ Al & Cl ^ Bl & Cl;
          Hh = Gh | 0;
          Hl = Gl | 0;
          Gh = Fh | 0;
          Gl = Fl | 0;
          Fh = Eh | 0;
          Fl = El | 0;
          ({ h: Eh, l: El } = add(Dh | 0, Dl | 0, T1h | 0, T1l | 0));
          Dh = Ch | 0;
          Dl = Cl | 0;
          Ch = Bh | 0;
          Cl = Bl | 0;
          Bh = Ah | 0;
          Bl = Al | 0;
          const All = add3L(T1l, sigma0l, MAJl);
          Ah = add3H(All, T1h, sigma0h, MAJh);
          Al = All | 0;
        }
        ({ h: Ah, l: Al } = add(this.Ah | 0, this.Al | 0, Ah | 0, Al | 0));
        ({ h: Bh, l: Bl } = add(this.Bh | 0, this.Bl | 0, Bh | 0, Bl | 0));
        ({ h: Ch, l: Cl } = add(this.Ch | 0, this.Cl | 0, Ch | 0, Cl | 0));
        ({ h: Dh, l: Dl } = add(this.Dh | 0, this.Dl | 0, Dh | 0, Dl | 0));
        ({ h: Eh, l: El } = add(this.Eh | 0, this.El | 0, Eh | 0, El | 0));
        ({ h: Fh, l: Fl } = add(this.Fh | 0, this.Fl | 0, Fh | 0, Fl | 0));
        ({ h: Gh, l: Gl } = add(this.Gh | 0, this.Gl | 0, Gh | 0, Gl | 0));
        ({ h: Hh, l: Hl } = add(this.Hh | 0, this.Hl | 0, Hh | 0, Hl | 0));
        this.set(Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl);
      }
      roundClean() {
        clean(SHA512_W_H, SHA512_W_L);
      }
      destroy() {
        this.destroyed = true;
        clean(this.buffer);
        this.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      }
    };
    _SHA512 = class extends SHA2_64B {
      constructor() {
        super(64, SHA512_IV);
      }
    };
    sha512 = /* @__PURE__ */ createHasher(
      () => new _SHA512(),
      /* @__PURE__ */ oidNist(3)
    );
  }
});

// ../courier-channels/node_modules/@noble/curves/utils.js
function aarray(item, title, inner = () => {
}) {
  if (!Array.isArray(item))
    throw new TypeError(`"${title}" expected array, got type=${typeof item}`);
  for (let i = 0; i < item.length; i++)
    inner(item[i], `${title}[${i}]`);
  return item;
}
function aobject2(value, title = "object") {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(title === "object" ? "expected valid options object" : `"${title}" expected object, got type=${typeof value}`);
  return value;
}
function afunction(value, title) {
  if (typeof value !== "function")
    throw new TypeError(`"${title}" is invalid: expected function, got ${typeof value}`);
  return value;
}
function abool(value, title = "") {
  if (typeof value !== "boolean")
    throw new TypeError(atitle2(title) + "expected boolean, got type=" + typeof value);
  return value;
}
function abignumber(n) {
  if (typeof n === "bigint") {
    if (!isPosBig(n))
      throw new RangeError("positive bigint expected, got " + n);
  } else
    anumber2(n);
  return n;
}
function asafenumber(value, title = "") {
  if (typeof value !== "number") {
    const prefix = title && `"${title}" `;
    throw new TypeError(prefix + "expected number, got type=" + typeof value);
  }
  if (!Number.isSafeInteger(value)) {
    const prefix = title && `"${title}" `;
    throw new RangeError(prefix + "expected safe integer, got " + value);
  }
}
function hexToNumber(hex) {
  if (typeof hex !== "string")
    throw new TypeError("hex string expected, got " + typeof hex);
  return hex === "" ? _0n : BigInt("0x" + hex);
}
function bytesToNumberBE(bytes) {
  return hexToNumber(bytesToHex(bytes));
}
function bytesToNumberLE(bytes) {
  return hexToNumber(bytesToHex(copyBytes(abytes(bytes)).reverse()));
}
function numberToBytesBE(n, len) {
  anumber(len);
  if (len === 0)
    throw new Error("zero output length is invalid");
  n = abignumber(n);
  const expectedLen = len * 2;
  const hex = n.toString(16);
  if (hex.length > expectedLen)
    throw new RangeError("number is too large");
  return hexToBytes(hex.padStart(expectedLen, "0"));
}
function numberToBytesLE(n, len) {
  return numberToBytesBE(n, len).reverse();
}
function copyBytes(bytes) {
  return Uint8Array.from(abytes2(bytes));
}
function isPosBig(n) {
  return typeof n === "bigint" && _0n <= n;
}
function inRange(n, min, max) {
  return isPosBig(n) && isPosBig(min) && isPosBig(max) && min <= n && n < max;
}
function aInRange(title, n, min, max) {
  if (!inRange(n, min, max))
    throw new RangeError("expected valid " + title + ": " + min + " <= n < " + max + ", got " + n);
}
function bitLen(n) {
  if (n < _0n)
    throw new Error("expected non-negative bigint, got " + n);
  return n === _0n ? 0 : n.toString(2).length;
}
function validateObject(object, fields = {}, optFields = {}, title = "object") {
  aobject2(object, title);
  aobject2(fields, "fields");
  aobject2(optFields, "optFields");
  function checkField(fieldName, expectedType, isOpt) {
    const label = title === "object" ? `param "${String(fieldName)}"` : `"${title}.${String(fieldName)}"`;
    const val = object[fieldName];
    if (!Object.hasOwn(object, fieldName) && (isOpt ? val !== void 0 : expectedType !== "function")) {
      throw new TypeError(`${label} is invalid: expected own property`);
    }
    if (isOpt && val === void 0)
      return;
    const current = typeof val;
    if (current !== expectedType || val === null)
      throw new TypeError(`${label} is invalid: expected ${expectedType}, got ${current}`);
  }
  const iter = (f, isOpt) => Object.entries(f).forEach(([k, v]) => checkField(k, v, isOpt));
  iter(fields, false);
  iter(optFields, true);
}
var abytes2, anumber2, bytesToHex2, concatBytes2, hexToBytes2, isBytes2, randomBytes2, _0n, _1n, atitle2, bitMask;
var init_utils2 = __esm({
  "../courier-channels/node_modules/@noble/curves/utils.js"() {
    "use strict";
    init_utils();
    abytes2 = (value, length, title) => abytes(value, length, title);
    anumber2 = anumber;
    bytesToHex2 = bytesToHex;
    concatBytes2 = (...arrays) => concatBytes(...arrays);
    hexToBytes2 = (hex) => hexToBytes(hex);
    isBytes2 = isBytes;
    randomBytes2 = (bytesLength) => randomBytes(bytesLength);
    _0n = /* @__PURE__ */ BigInt(0);
    _1n = /* @__PURE__ */ BigInt(1);
    atitle2 = (title) => title ? `"${title}" ` : "";
    bitMask = (n) => {
      asafenumber(n, "n");
      return (_1n << BigInt(n)) - _1n;
    };
  }
});

// ../courier-channels/node_modules/@noble/curves/abstract/modular.js
function mod(a, b) {
  if (b <= _0n2)
    throw new Error("mod: expected positive modulus, got " + b);
  const result = a % b;
  return result >= _0n2 ? result : b + result;
}
function pow(num, power, modulo) {
  if (modulo <= _1n2)
    throw new Error("pow: expected modulus > 1, got " + modulo);
  if (typeof power !== "bigint")
    throw new TypeError("invalid exponent: expected bigint, got " + typeof power);
  if (power < _0n2)
    throw new Error("invalid exponent, negatives unsupported");
  if (power === _0n2)
    return _1n2;
  if (power === _1n2)
    return num;
  let d = num % modulo;
  if (d < _0n2)
    d += modulo;
  if (power < POW_WINDOWED_MIN) {
    let p2 = _1n2;
    while (power > _0n2) {
      if (power & _1n2)
        p2 = p2 * d % modulo;
      d = d * d % modulo;
      power >>= _1n2;
    }
    return p2;
  }
  const digits = [];
  while (power > _0n2) {
    digits.push(Number(power & _15n));
    power >>= _4n;
  }
  const table = new Array(16);
  table[0] = _1n2;
  table[1] = d;
  for (let i = 2; i < 16; i++)
    table[i] = table[i - 1] * d % modulo;
  let p = table[digits[digits.length - 1]];
  for (let w = digits.length - 2; w >= 0; w--) {
    p = p * p % modulo;
    p = p * p % modulo;
    p = p * p % modulo;
    p = p * p % modulo;
    const digit = digits[w];
    if (digit !== 0)
      p = p * table[digit] % modulo;
  }
  return p;
}
function pow2(x, power, modulo) {
  if (modulo <= _1n2)
    throw new Error("pow2: expected modulus > 1, got " + modulo);
  if (power < _0n2)
    throw new Error("pow2: expected non-negative exponent, got " + power);
  let res = x;
  while (power-- > _0n2) {
    res *= res;
    res %= modulo;
  }
  return res;
}
function invert(number, modulo) {
  if (number === _0n2)
    throw new Error("invert: expected non-zero number");
  if (modulo <= _1n2)
    throw new Error("invert: expected modulus > 1, got " + modulo);
  let a = mod(number, modulo);
  let b = modulo;
  let x = _0n2, u = _1n2;
  while (a !== _0n2) {
    const q = b / a;
    const r = b - a * q;
    const m = x - u * q;
    b = a, a = r, x = u, u = m;
  }
  const gcd2 = b;
  if (gcd2 !== _1n2)
    throw new Error("invert: does not exist");
  return mod(x, modulo);
}
function assertIsSquare(Fp4, root3, n) {
  const F = Fp4;
  if (!F.eql(F.sqr(root3), n))
    throw new Error("Cannot find square root");
}
function aoddModulus(order, fnName) {
  if ((order & _1n2) === _0n2)
    throw new Error(fnName + ": expected odd modulus, got " + order);
}
function sqrt3mod4(Fp4, n) {
  const F = Fp4;
  const p1div4 = (F.ORDER + _1n2) / _4n;
  const root3 = F.pow(n, p1div4);
  assertIsSquare(F, root3, n);
  return root3;
}
function sqrt5mod8(Fp4, n) {
  const F = Fp4;
  const p5div8 = (F.ORDER - _5n) / _8n;
  const n2 = F.mul(n, _2n);
  const v = F.pow(n2, p5div8);
  const nv = F.mul(n, v);
  const i = F.mul(F.mul(nv, _2n), v);
  const root3 = F.mul(nv, F.sub(i, F.ONE));
  assertIsSquare(F, root3, n);
  return root3;
}
function sqrt9mod16(P) {
  const Fp_ = Field(P);
  const tn = tonelliShanks(P);
  const c1 = tn(Fp_, Fp_.neg(Fp_.ONE));
  const c2 = tn(Fp_, c1);
  const c3 = tn(Fp_, Fp_.neg(c1));
  const c4 = (P + _7n) / _16n;
  return ((Fp4, n) => {
    const F = Fp4;
    let tv1 = F.pow(n, c4);
    let tv2 = F.mul(tv1, c1);
    const tv3 = F.mul(tv1, c2);
    const tv4 = F.mul(tv1, c3);
    const e1 = F.eql(F.sqr(tv2), n);
    const e2 = F.eql(F.sqr(tv3), n);
    tv1 = F.cmov(tv1, tv2, e1);
    tv2 = F.cmov(tv4, tv3, e2);
    const e3 = F.eql(F.sqr(tv2), n);
    const root3 = F.cmov(tv1, tv2, e3);
    assertIsSquare(F, root3, n);
    return root3;
  });
}
function tonelliShanks(P) {
  if (P < _3n)
    throw new Error("sqrt is not defined for small field");
  aoddModulus(P, "tonelliShanks");
  let Q = P - _1n2;
  let S = 0;
  while (Q % _2n === _0n2) {
    Q /= _2n;
    S++;
  }
  let Z = _2n;
  const _Fp = Field(P);
  while (FpLegendre(_Fp, Z) === 1) {
    if (Z++ > 1e3)
      throw new Error("Cannot find square root: probably non-prime P");
  }
  if (S === 1)
    return sqrt3mod4;
  let cc = _Fp.pow(Z, Q);
  const Q1div2 = (Q + _1n2) / _2n;
  return function tonelliSlow(Fp4, n) {
    const F = Fp4;
    if (F.is0(n))
      return n;
    if (FpLegendre(F, n) !== 1)
      throw new Error("Cannot find square root");
    let M = S;
    let c = F.mul(F.ONE, cc);
    let t = F.pow(n, Q);
    let R = F.pow(n, Q1div2);
    while (!F.eql(t, F.ONE)) {
      if (F.is0(t))
        throw new Error("Cannot find square root: probably non-prime P");
      let i = 1;
      let t_tmp = F.sqr(t);
      while (!F.eql(t_tmp, F.ONE)) {
        i++;
        t_tmp = F.sqr(t_tmp);
        if (i === M)
          throw new Error("Cannot find square root");
      }
      const exponent = _1n2 << BigInt(M - i - 1);
      const b = F.pow(c, exponent);
      M = i;
      c = F.sqr(b);
      t = F.mul(t, c);
      R = F.mul(R, b);
    }
    return R;
  };
}
function FpSqrt(P) {
  aoddModulus(P, "Fp.sqrt");
  if (P % _4n === _3n)
    return sqrt3mod4;
  if (P % _8n === _5n)
    return sqrt5mod8;
  if (P % _16n === _9n)
    return sqrt9mod16(P);
  return tonelliShanks(P);
}
function validateField(field) {
  aobject2(field, "field");
  if (typeof field.ORDER !== "bigint")
    throw new TypeError('param "ORDER" is invalid: expected bigint, got ' + typeof field.ORDER);
  asafenumber(field.BYTES, "BYTES");
  asafenumber(field.BITS, "BITS");
  for (const name of FIELD_FIELDS)
    afunction(field[name], "field." + name);
  if (field.BYTES < 1 || field.BITS < 1)
    throw new Error("invalid field: expected BYTES/BITS > 0");
  if (field.ORDER <= _1n2)
    throw new Error("invalid field: expected ORDER > 1, got " + field.ORDER);
  return field;
}
function FpInvertBatch(Fp4, nums, passZero = false) {
  validateField(Fp4);
  aarray(nums, "nums");
  abool(passZero, "passZero");
  const F = Fp4;
  const inverted = new Array(nums.length).fill(passZero ? F.ZERO : void 0);
  const multipliedAcc = nums.reduce((acc, num, i) => {
    if (F.is0(num))
      return acc;
    inverted[i] = acc;
    return F.mul(acc, num);
  }, F.ONE);
  const invertedAcc = F.inv(multipliedAcc);
  nums.reduceRight((acc, num, i) => {
    if (F.is0(num))
      return acc;
    inverted[i] = F.mul(acc, inverted[i]);
    return F.mul(acc, num);
  }, invertedAcc);
  return inverted;
}
function FpLegendre(Fp4, n) {
  validateField(Fp4);
  const F = Fp4;
  aoddModulus(F.ORDER, "FpLegendre");
  const p1mod2 = (F.ORDER - _1n2) / _2n;
  const powered = F.pow(n, p1mod2);
  const yes = F.eql(powered, F.ONE);
  const zero = F.eql(powered, F.ZERO);
  const no = F.eql(powered, F.neg(F.ONE));
  if (!yes && !zero && !no)
    throw new Error("invalid Legendre symbol result");
  return yes ? 1 : zero ? 0 : -1;
}
function nLength(n, nBitLength) {
  if (nBitLength !== void 0)
    anumber2(nBitLength);
  if (n <= _0n2)
    throw new Error("invalid n length: expected positive n, got " + n);
  if (nBitLength !== void 0 && nBitLength < 1)
    throw new Error("invalid n length: expected positive bit length, got " + nBitLength);
  const bits = bitLen(n);
  if (nBitLength !== void 0 && nBitLength < bits)
    throw new Error(`invalid n length: expected nBitLength (${nBitLength}) >= bitLen(n) (${bits})`);
  const _nBitLength = nBitLength !== void 0 ? nBitLength : bits;
  const nByteLength = Math.ceil(_nBitLength / 8);
  return { nBitLength: _nBitLength, nByteLength };
}
function Field(ORDER, opts = {}) {
  Object.freeze(_Field.prototype);
  return new _Field(ORDER, opts);
}
var _0n2, _1n2, _2n, _3n, _4n, _5n, _7n, _8n, _9n, _15n, _16n, POW_WINDOWED_MIN, isNegativeLE, FIELD_FIELDS, FIELD_SQRT, _Field;
var init_modular = __esm({
  "../courier-channels/node_modules/@noble/curves/abstract/modular.js"() {
    "use strict";
    init_utils2();
    _0n2 = /* @__PURE__ */ BigInt(0);
    _1n2 = /* @__PURE__ */ BigInt(1);
    _2n = /* @__PURE__ */ BigInt(2);
    _3n = /* @__PURE__ */ BigInt(3);
    _4n = /* @__PURE__ */ BigInt(4);
    _5n = /* @__PURE__ */ BigInt(5);
    _7n = /* @__PURE__ */ BigInt(7);
    _8n = /* @__PURE__ */ BigInt(8);
    _9n = /* @__PURE__ */ BigInt(9);
    _15n = /* @__PURE__ */ BigInt(15);
    _16n = /* @__PURE__ */ BigInt(16);
    POW_WINDOWED_MIN = /* @__PURE__ */ BigInt("0x10000000000000000");
    isNegativeLE = (num, modulo) => (mod(num, modulo) & _1n2) === _1n2;
    FIELD_FIELDS = [
      "create",
      "isValid",
      "is0",
      "neg",
      "inv",
      "sqrt",
      "sqr",
      "eql",
      "add",
      "sub",
      "mul",
      "pow",
      "div",
      "addN",
      "subN",
      "mulN",
      "sqrN"
    ];
    FIELD_SQRT = /* @__PURE__ */ new WeakMap();
    _Field = class {
      ORDER;
      BITS;
      BYTES;
      isLE;
      ZERO = _0n2;
      ONE = _1n2;
      _lengths;
      _mod;
      constructor(ORDER, opts = {}) {
        if (ORDER <= _1n2)
          throw new Error("invalid field: expected ORDER > 1, got " + ORDER);
        let _nbitLength = void 0;
        this.isLE = false;
        if (opts != null && typeof opts === "object") {
          if (typeof opts.BITS === "number")
            _nbitLength = opts.BITS;
          if (typeof opts.sqrt === "function")
            Object.defineProperty(this, "sqrt", { value: opts.sqrt, enumerable: true });
          if (typeof opts.isLE === "boolean")
            this.isLE = opts.isLE;
          if (opts.allowedLengths)
            this._lengths = Object.freeze(opts.allowedLengths.slice());
          if (typeof opts.modFromBytes === "boolean")
            this._mod = opts.modFromBytes;
        }
        const { nBitLength, nByteLength } = nLength(ORDER, _nbitLength);
        if (nByteLength > 2048)
          throw new Error("invalid field: expected ORDER of <= 2048 bytes");
        this.ORDER = ORDER;
        this.BITS = nBitLength;
        this.BYTES = nByteLength;
        Object.freeze(this);
      }
      create(num) {
        return mod(num, this.ORDER);
      }
      isValid(num) {
        if (typeof num !== "bigint")
          throw new TypeError("invalid field element: expected bigint, got " + typeof num);
        return _0n2 <= num && num < this.ORDER;
      }
      is0(num) {
        return num === _0n2;
      }
      // is valid and invertible
      isValidNot0(num) {
        return !this.is0(num) && this.isValid(num);
      }
      isOdd(num) {
        return (num & _1n2) === _1n2;
      }
      neg(num) {
        return mod(-num, this.ORDER);
      }
      eql(lhs, rhs) {
        return lhs === rhs;
      }
      sqr(num) {
        return mod(num * num, this.ORDER);
      }
      add(lhs, rhs) {
        return mod(lhs + rhs, this.ORDER);
      }
      sub(lhs, rhs) {
        return mod(lhs - rhs, this.ORDER);
      }
      mul(lhs, rhs) {
        return mod(lhs * rhs, this.ORDER);
      }
      pow(num, power) {
        return pow(num, power, this.ORDER);
      }
      div(lhs, rhs) {
        return mod(lhs * invert(rhs, this.ORDER), this.ORDER);
      }
      // Same as above, but doesn't normalize
      sqrN(num) {
        return num * num;
      }
      addN(lhs, rhs) {
        return lhs + rhs;
      }
      subN(lhs, rhs) {
        return lhs - rhs;
      }
      mulN(lhs, rhs) {
        return lhs * rhs;
      }
      inv(num) {
        return invert(num, this.ORDER);
      }
      sqrt(num) {
        let sqrt = FIELD_SQRT.get(this);
        if (!sqrt)
          FIELD_SQRT.set(this, sqrt = FpSqrt(this.ORDER));
        return sqrt(this, num);
      }
      toBytes(num) {
        return this.isLE ? numberToBytesLE(num, this.BYTES) : numberToBytesBE(num, this.BYTES);
      }
      fromBytes(bytes, skipValidation = false) {
        abytes2(bytes);
        const { _lengths: allowedLengths, BYTES, isLE: isLE3, ORDER, _mod: modFromBytes } = this;
        if (allowedLengths) {
          if (bytes.length < 1 || !allowedLengths.includes(bytes.length) || bytes.length > BYTES) {
            throw new Error("Field.fromBytes: expected " + allowedLengths + " bytes, got " + bytes.length);
          }
          const padded = new Uint8Array(BYTES);
          padded.set(bytes, isLE3 ? 0 : padded.length - bytes.length);
          bytes = padded;
        }
        if (bytes.length !== BYTES)
          throw new Error("Field.fromBytes: expected " + BYTES + " bytes, got " + bytes.length);
        let scalar = isLE3 ? bytesToNumberLE(bytes) : bytesToNumberBE(bytes);
        if (modFromBytes)
          scalar = mod(scalar, ORDER);
        if (!skipValidation) {
          if (!this.isValid(scalar))
            throw new Error("invalid field element: outside of range 0..ORDER");
        }
        return scalar;
      }
      // TODO: we don't need it here, move out to separate fn
      invertBatch(lst) {
        return FpInvertBatch(this, lst, true);
      }
      // We can't move this out because Fp6, Fp12 implement it
      // and it's unclear what to return in there.
      cmov(a, b, condition) {
        abool(condition, "condition");
        return condition ? b : a;
      }
    };
  }
});

// ../courier-channels/node_modules/@noble/curves/abstract/curve.js
function validatePointCons(Point) {
  const pc = Point;
  if (typeof pc !== "function")
    throw new TypeError('"Point" expected constructor, got type=' + typeof Point);
  afunction(pc.fromAffine, "Point.fromAffine");
  afunction(pc.fromBytes, "Point.fromBytes");
  afunction(pc.fromHex, "Point.fromHex");
  aobject2(pc.BASE, "Point.BASE");
  aobject2(pc.ZERO, "Point.ZERO");
  validateField(pc.Fp);
  validateField(pc.Fn);
}
function normalizeZ(c, points) {
  validatePointCons(c);
  validateMSMPoints(points, c);
  const invertedZs = FpInvertBatch(c.Fp, points.map((p) => p.Z));
  return points.map((p, i) => c.fromAffine(p.toAffine(invertedZs[i])));
}
function validateW(W, bits, min = 1) {
  if (!Number.isSafeInteger(W) || W < min || W > bits)
    throw new Error("invalid window size, expected [" + min + ".." + bits + "], got W=" + W);
}
function validateTableBytes(numPoints, fpBytes) {
  const bytes = numPoints * (4 * fpBytes + 128);
  if (bytes > TABLE_BYTES_MAX)
    throw new Error("invalid window size: table would need ~" + Math.ceil(bytes / 2 ** 20) + " MiB, max " + TABLE_BYTES_MAX / 2 ** 20 + " MiB");
}
function probeRandomBytes(randomBytes6, length) {
  if (randomBytes6 === void 0)
    return void 0;
  afunction(randomBytes6, "randomBytes");
  try {
    const probe = randomBytes6(length);
    if (!isBytes2(probe) || probe.length !== length)
      return void 0;
  } catch {
    return void 0;
  }
  return randomBytes6;
}
function validateMSMPoints(points, c) {
  aarray(points, "points");
  points.forEach((p, i) => {
    if (!(p instanceof c))
      throw new Error("invalid point at index " + i);
  });
}
function validateMSMScalars(scalars, field, maxScalar) {
  if (!Array.isArray(scalars))
    throw new Error("array of scalars expected");
  scalars.forEach((s, i) => {
    const ok = maxScalar === void 0 ? field.isValid(s) : isPosBig(s) && s < maxScalar;
    if (!ok)
      throw new Error("invalid scalar at index " + i);
  });
}
function getWindowSize(P) {
  return pointWindowSizes.get(P) || 1;
}
function oddMultiples(p, size) {
  const dbl = p.double();
  const t = [p];
  for (let j = 1; j < size; j++)
    t.push(t[j - 1].add(dbl));
  return t;
}
function wnafDigits(n, W) {
  const size = 2 ** W;
  const half = size / 2;
  const mask = BigInt(size - 1);
  const d = [];
  while (n > _0n3) {
    let w = 0;
    if (n & _1n3) {
      w = Number(n & mask);
      if (w >= half)
        w -= size;
      n -= BigInt(w);
    }
    d.push(w);
    n >>= _1n3;
  }
  return d;
}
function signedWindowDigits(n, W, windows) {
  const size = 2 ** W;
  const half = size / 2;
  const mask = BigInt(size - 1);
  const shiftBy = BigInt(W);
  const d = [];
  for (let w = 0; w < windows; w++) {
    let v = Number(n & mask);
    n >>= shiftBy;
    if (v > half) {
      v -= size;
      n += _1n3;
    }
    d.push(v);
  }
  if (n !== _0n3)
    throw new Error("invalid wnaf");
  return d;
}
function wnafWalk(zero, tables, digits) {
  let max = 0;
  for (const d of digits)
    max = Math.max(max, d.length);
  let acc = zero;
  for (let bit = max - 1; bit >= 0; bit--) {
    if (bit !== max - 1)
      acc = acc.double();
    for (let i = 0; i < digits.length; i++) {
      const w = digits[i][bit];
      if (w) {
        const item = tables[i][Math.abs(w) - 1 >> 1];
        acc = acc.add(w < 0 ? item.negate() : item);
      }
    }
  }
  return acc;
}
function mulAddUnsafe(c, points, scalars, allowOversized = false) {
  validatePointCons(c);
  validateMSMPoints(points, c);
  abool(allowOversized, "allowOversized");
  validateMSMScalars(scalars, c.Fn, allowOversized ? c.Fn.ORDER ** _4n2 : void 0);
  if (points.length !== scalars.length)
    throw new Error("arrays of points and scalars must have equal length");
  const tables = points.map((p) => oddMultiples(p, 4));
  const digits = scalars.map((n) => wnafDigits(n, 4));
  return wnafWalk(c.ZERO, tables, digits);
}
function createField(order, field, isLE3) {
  if (field) {
    if (field.ORDER !== order)
      throw new Error("Field.ORDER must match order: Fp == p, Fn == n");
    validateField(field);
    return field;
  } else {
    return Field(order, { isLE: isLE3 });
  }
}
function createCurveFields(type, CURVE, curveOpts = {}, FpFnLE) {
  if (type !== "weierstrass" && type !== "edwards")
    throw new Error('expected curve type "weierstrass" or "edwards"');
  if (FpFnLE === void 0)
    FpFnLE = type === "edwards";
  if (!CURVE || typeof CURVE !== "object")
    throw new Error(`expected valid ${type} CURVE object`);
  validateObject(curveOpts);
  for (const p of ["p", "n", "h"]) {
    const val = CURVE[p];
    if (!(isPosBig(val) && val !== _0n3))
      throw new Error(`CURVE.${p} must be positive bigint`);
  }
  const Fp4 = createField(CURVE.p, curveOpts.Fp, FpFnLE);
  const Fn3 = createField(CURVE.n, curveOpts.Fn, FpFnLE);
  const _b = type === "weierstrass" ? "b" : "d";
  const params = ["Gx", "Gy", "a", _b];
  for (const p of params) {
    if (!Fp4.isValid(CURVE[p]))
      throw new Error(`CURVE.${p} must be valid field element of CURVE.Fp`);
  }
  CURVE = Object.freeze(Object.assign({}, CURVE));
  return { CURVE, Fp: Fp4, Fn: Fn3 };
}
function createKeygen(randomSecretKey, getPublicKey) {
  return function keygen(seed) {
    const secretKey = randomSecretKey(seed);
    return { secretKey, publicKey: getPublicKey(secretKey) };
  };
}
var _0n3, _1n3, _4n2, BLIND_BYTES, BLIND_BITS, FW_WINDOW, TABLE_BYTES_MAX, pointWindowSizes, ScalarMultiplier;
var init_curve = __esm({
  "../courier-channels/node_modules/@noble/curves/abstract/curve.js"() {
    "use strict";
    init_utils2();
    init_modular();
    _0n3 = /* @__PURE__ */ BigInt(0);
    _1n3 = /* @__PURE__ */ BigInt(1);
    _4n2 = /* @__PURE__ */ BigInt(4);
    BLIND_BYTES = 16;
    BLIND_BITS = 128;
    FW_WINDOW = 5;
    TABLE_BYTES_MAX = /* @__PURE__ */ (() => 2 ** 31)();
    pointWindowSizes = /* @__PURE__ */ new WeakMap();
    ScalarMultiplier = class {
      Point;
      BASE;
      ZERO;
      randomBytes;
      wnafPrecomputes = /* @__PURE__ */ new WeakMap();
      baseCanBeBlinded;
      bits;
      // Parametrized with a given Point class (not individual point)
      constructor(Point, randomBytes6) {
        validatePointCons(Point);
        this.randomBytes = probeRandomBytes(randomBytes6, BLIND_BYTES);
        this.Point = Point;
        this.BASE = Point.BASE;
        this.ZERO = Point.ZERO;
        this.bits = Point.Fn.BITS;
      }
      /**
       * Creates a signed fixed-window wNAF precomputation table: for every window w, the
       * multiples `[1..2^(W−1)]⋅2^(w⋅W)⋅P`, flattened. All doublings are baked into the table,
       * so cached multiplication is additions-only. `windows = ceil(bits/W) + 1`: the extra
       * window absorbs the final carry of signed-digit recoding.
       * For a 256-bit curve and W=6, the table is 44⋅32 = 1408 points.
       * @param point - Point instance
       * @param W - window size
       * @param bits - scalar bitlength the table must cover
       */
      buildWnafTable(point, W, bits) {
        const windows = Math.ceil(bits / W) + 1;
        const half = 2 ** (W - 1);
        const comp = [];
        let base = point;
        for (let w = 0; w < windows; w++) {
          let acc = base;
          for (let i = 0; i < half; i++) {
            comp.push(acc);
            acc = acc.add(base);
          }
          base = comp[comp.length - 1].double();
        }
        return { W, bits, windows, comp };
      }
      /**
       * Implements ec multiplication using precomputed signed fixed-window wNAF tables.
       * Constant-time: fixed window count with one table addition per window — zero digits feed
       * the fake accumulator — and no doublings; the lookup scans the whole window slice.
       * Scalar bounds are validated by the public entry points ({@link ScalarMultiplier.mulCT},
       * {@link ScalarMultiplier.mulCTBlinded}, {@link ScalarMultiplier.mulUnsafe});
       * signedWindowDigits throws if `n` exceeds the table.
       * @returns real and fake (for const-time) points
       */
      wnafCachedCT(precomputes, n) {
        const { W, windows, comp } = precomputes;
        const half = 2 ** (W - 1);
        const digits = signedWindowDigits(n, W, windows);
        let p = this.ZERO;
        let f = this.BASE;
        for (let w = 0; w < windows; w++) {
          const digit = digits[w];
          const start = w * half;
          const idx = Math.abs(digit) - 1;
          let sel = comp[start];
          for (let i = 1; i < half; i++)
            sel = i === idx ? comp[start + i] : sel;
          const neg = sel.negate();
          if (digit === 0)
            f = f.add(comp[start]);
          else
            p = p.add(digit < 0 ? neg : sel);
        }
        return { p, f };
      }
      // Cache key is point identity plus (W, bits); at most two entries exist per point (public-width
      // `Fn.BITS` and blinded `Fn.BITS + BLIND_BITS`). Callers must not reuse the same point with
      // incompatible `transform(...)` layouts and expect a separate cache entry.
      getWnafPrecomputes(W, point, bits, transform) {
        let entries = this.wnafPrecomputes.get(point);
        let comp = entries?.find((entry) => entry.W === W && entry.bits === bits);
        if (!comp) {
          comp = this.buildWnafTable(point, W, bits);
          if (typeof transform === "function")
            comp = { ...comp, comp: transform(comp.comp) };
          if (!entries) {
            entries = [];
            this.wnafPrecomputes.set(point, entries);
          }
          entries.push(comp);
        }
        return comp;
      }
      assertPoint(point) {
        if (!(point instanceof this.Point))
          throw new TypeError('"point" expected Point instance, got type=' + typeof point);
      }
      // Shared prologue of the constant-time entry points. Rejects scalar 0: in key/signature-style
      // callers a zero scalar means broken upstream plumbing, and concrete Points already reject it.
      // Uses inRange instead of Fn.isValidNot0: validateField() only certifies the arithmetic subset.
      validateMulInput(point, scalar) {
        this.assertPoint(point);
        if (!inRange(scalar, _1n3, this.Point.Fn.ORDER))
          throw new Error("invalid scalar");
      }
      // Constant-time dispatch shared by mulCT / mulCTBlinded. Un-precomputed points (W===1, e.g.
      // ECDH peer keys) skip building a throwaway cached table in favor of a small fixed-window
      // multiply. `n` must be < 2^bits.
      runCT(point, n, bits, transform) {
        const W = getWindowSize(point);
        if (W === 1)
          return this.fixedWindowCT(point, n, bits);
        return this.wnafCachedCT(this.getWnafPrecomputes(W, point, bits, transform), n);
      }
      mulCT(point, scalar, transform) {
        this.validateMulInput(point, scalar);
        return this.runCT(point, scalar, this.bits, transform);
      }
      mulCTBlinded(point, scalar, transform) {
        this.validateMulInput(point, scalar);
        if (this.randomBytes === void 0)
          throw new Error("randomBytes is required for scalar blinding");
        const bits = this.Point.Fn.BITS + BLIND_BITS;
        const blind = this.randomBytes(BLIND_BYTES);
        if (!isBytes2(blind) || blind.length !== BLIND_BYTES)
          throw new Error("randomBytes returned invalid byte array");
        blind[0] = blind[0] & 63 | 128;
        const n = scalar + bytesToNumberBE(blind) * this.Point.Fn.ORDER;
        return this.runCT(point, n, bits, transform);
      }
      /**
       * Constant-time multiplication `n*point` for an un-precomputed point, via a small fixed window.
       * A cached wNAF table only pays off when reused; a flat 2^FW_WINDOW table (`size-1` adds) is
       * far cheaper to build for a single use. The point-operation sequence is independent of `n`:
       * build the table, then per window exactly FW_WINDOW doublings, a data-oblivious scan over
       * every table entry, and one addition (adds the identity when the window digit is 0 — never
       * skipped).
       *
       * `n` must be `< 2^bits`. Assumes complete addition (adding the identity costs the same as any
       * add), which holds for the Weierstrass/Edwards point types used here. The table is left in
       * projective form (no normalizeZ): normalizing this small a table costs more than the
       * mixed-add savings it would buy for a single multiply.
       * @returns real point `p`; `f` duplicates it only to match {@link wnafCachedCT}'s return shape
       * (this path needs no fake accumulator — its op-count is already scalar-independent).
       */
      fixedWindowCT(point, n, bits) {
        const W = FW_WINDOW;
        const size = 1 << W;
        const mask = bitMask(W);
        const table = new Array(size);
        table[0] = this.ZERO;
        for (let i = 1; i < size; i++)
          table[i] = table[i - 1].add(point);
        const windows = Math.ceil(bits / W);
        let acc = this.ZERO;
        for (let window = windows - 1; window >= 0; window--) {
          if (window !== windows - 1)
            for (let d = 0; d < W; d++)
              acc = acc.double();
          const digit = Number(n >> BigInt(window * W) & mask);
          let sel = table[0];
          for (let i = 1; i < size; i++)
            sel = i === digit ? table[i] : sel;
          acc = acc.add(sel);
        }
        return { p: acc, f: acc };
      }
      shouldBlind(point, cofactor) {
        if (this.randomBytes === void 0)
          return false;
        if (cofactor === _1n3)
          return true;
        if (point !== this.BASE)
          return false;
        if (this.baseCanBeBlinded === void 0)
          this.baseCanBeBlinded = this.mulUnsafe(this.BASE, this.Point.Fn.ORDER).is0();
        return this.baseCanBeBlinded;
      }
      mulSecret(point, scalar, cofactor, transform) {
        return this.shouldBlind(point, cofactor) ? this.mulCTBlinded(point, scalar, transform) : this.mulCT(point, scalar, transform);
      }
      mulUnsafe(point, scalar, transform) {
        this.assertPoint(point);
        if (!isPosBig(scalar))
          throw new Error("invalid scalar");
        const W = getWindowSize(point);
        if (W === 1 || scalar >= this.Point.Fn.ORDER)
          return mulAddUnsafe(this.Point, [point], [scalar], true);
        const precomputes = this.getWnafPrecomputes(W, point, this.bits, transform);
        return this.wnafCachedCT(precomputes, scalar).p;
      }
      // Remembers the window size used for precomputed wNAF multiplication of the given point
      // and drops any previously built tables. Usually only the base point is precomputed.
      // W=1 resets the point to the un-precomputed (table-less) paths.
      // W is additionally capped so tables stay under ~2 GiB ({@link TABLE_BYTES_MAX}).
      setWindowSize(point, W) {
        this.assertPoint(point);
        validateW(W, this.bits);
        const windows = Math.ceil((this.bits + BLIND_BITS) / W) + 1;
        validateTableBytes(windows * 2 ** (W - 1), this.Point.Fp.BYTES);
        pointWindowSizes.set(point, W);
        this.wnafPrecomputes.delete(point);
      }
      // True when a window size is set: tables themselves are built lazily on first multiply.
      hasWindowSize(point) {
        return getWindowSize(point) !== 1;
      }
    };
  }
});

// ../courier-channels/node_modules/@noble/curves/abstract/edwards.js
function isEdValidXY(Fp4, CURVE, x, y) {
  const x2 = Fp4.sqr(x);
  const y2 = Fp4.sqr(y);
  const left2 = Fp4.add(Fp4.mul(CURVE.a, x2), y2);
  const right2 = Fp4.add(Fp4.ONE, Fp4.mul(CURVE.d, Fp4.mul(x2, y2)));
  return Fp4.eql(left2, right2);
}
function edwards(params, extraOpts = {}) {
  validateObject(extraOpts, {}, {}, "extraOpts");
  const opts = extraOpts;
  const validated = createCurveFields("edwards", params, opts, opts.FpFnLE);
  const { Fp: Fp4, Fn: Fn3 } = validated;
  let CURVE = validated.CURVE;
  const { h: cofactor } = CURVE;
  if (FpLegendre(Fp4, CURVE.a) !== 1)
    throw new Error("edwards: CURVE.a must be a square in Fp for complete addition formulas");
  if (FpLegendre(Fp4, CURVE.d) !== -1)
    throw new Error("edwards: CURVE.d must be a non-square in Fp for complete addition formulas");
  validateObject(opts, {}, { uvRatio: "function", randomBytes: "function" });
  const randomBytes6 = opts.randomBytes === void 0 ? randomBytes2 : opts.randomBytes;
  const MASK = _2n2 << BigInt(Fp4.BYTES * 8) - _1n4;
  function isOdd(n) {
    if (!Fp4.isOdd)
      throw new Error("Field does not have .isOdd()");
    return Fp4.isOdd(n);
  }
  const uvRatio4 = opts.uvRatio === void 0 ? (u, v) => {
    try {
      return { isValid: true, value: Fp4.sqrt(Fp4.div(u, v)) };
    } catch (e) {
      return { isValid: false, value: _0n4 };
    }
  } : opts.uvRatio;
  if (!isEdValidXY(Fp4, CURVE, CURVE.Gx, CURVE.Gy))
    throw new Error("bad curve params: generator point");
  const mulA = Fp4.eql(CURVE.a, Fp4.neg(Fp4.ONE)) ? (x) => Fp4.neg(x) : Fp4.eql(CURVE.a, Fp4.ONE) ? (x) => x : (x) => Fp4.mul(CURVE.a, x);
  function acoord(title, n, banZero = false) {
    const min = banZero ? _1n4 : _0n4;
    aInRange("coordinate " + title, n, min, MASK);
    return n;
  }
  function aedpoint(other) {
    if (!(other instanceof Point))
      throw new Error("EdwardsPoint expected");
  }
  class Point {
    static BASE = new Point(CURVE.Gx, CURVE.Gy, Fp4.ONE, Fp4.mul(CURVE.Gx, CURVE.Gy));
    static ZERO = new Point(Fp4.ZERO, Fp4.ONE, Fp4.ONE, Fp4.ZERO);
    static Fp = Fp4;
    static Fn = Fn3;
    X;
    Y;
    Z;
    T;
    constructor(X, Y, Z, T) {
      this.X = acoord("x", X);
      this.Y = acoord("y", Y);
      this.Z = acoord("z", Z, true);
      this.T = acoord("t", T);
      Object.freeze(this);
    }
    static CURVE() {
      return CURVE;
    }
    /**
     * Create one extended Edwards point from affine coordinates.
     * Does NOT validate that the point is on-curve or torsion-free.
     * Use `.assertValidity()` on adversarial inputs.
     */
    static fromAffine(p) {
      if (p instanceof Point)
        throw new Error("extended point not allowed");
      const { x, y } = p || {};
      acoord("x", x);
      acoord("y", y);
      return new Point(x, y, Fp4.ONE, Fp4.mul(x, y));
    }
    // Uses algo from RFC8032 5.1.3.
    static fromBytes(bytes, zip215 = false) {
      const len = Fp4.BYTES;
      const { a, d } = CURVE;
      bytes = copyBytes(abytes2(bytes, len, "point"));
      abool(zip215, "zip215");
      const normed = copyBytes(bytes);
      const lastByte = bytes[len - 1];
      normed[len - 1] = lastByte & ~128;
      const y = bytesToNumberLE(normed);
      const max = zip215 ? MASK : Fp4.ORDER;
      aInRange("point.y", y, _0n4, max);
      const y2 = Fp4.sqr(y);
      const u = Fp4.sub(y2, Fp4.ONE);
      const v = Fp4.sub(Fp4.mulN(d, y2), a);
      let { isValid, value: x } = uvRatio4(u, v);
      if (!isValid)
        throw new Error("bad point: invalid y coordinate");
      const isXOdd = isOdd(x);
      const isLastByteOdd = (lastByte & 128) !== 0;
      if (!zip215 && Fp4.is0(x) && isLastByteOdd)
        throw new Error("bad point: x=0 and x_0=1");
      if (isLastByteOdd !== isXOdd)
        x = Fp4.neg(x);
      return Point.fromAffine({ x, y });
    }
    static fromHex(hex, zip215 = false) {
      return Point.fromBytes(hexToBytes2(hex), zip215);
    }
    get x() {
      return this.toAffine().x;
    }
    get y() {
      return this.toAffine().y;
    }
    precompute(windowSize = 6, isLazy = true) {
      wnaf.setWindowSize(this, windowSize);
      if (!isLazy)
        this.multiply(_2n2);
      return this;
    }
    // Useful in fromAffine() - not for fromBytes(), which always created valid points.
    assertValidity() {
      const p = this;
      const { a, d } = CURVE;
      if (p.is0())
        throw new Error("bad point: ZERO");
      const { X, Y, Z, T } = p;
      const X2 = Fp4.sqr(X);
      const Y2 = Fp4.sqr(Y);
      const Z2 = Fp4.sqr(Z);
      const Z4 = Fp4.sqr(Z2);
      const aX2 = Fp4.mul(X2, a);
      const left2 = Fp4.mul(Fp4.add(aX2, Y2), Z2);
      const right2 = Fp4.add(Z4, Fp4.mul(d, Fp4.mul(X2, Y2)));
      if (!Fp4.eql(left2, right2))
        throw new Error("bad point: equation left != right (1)");
      const XY = Fp4.mul(X, Y);
      const ZT = Fp4.mul(Z, T);
      if (!Fp4.eql(XY, ZT))
        throw new Error("bad point: equation left != right (2)");
    }
    // Compare one point to another.
    equals(other) {
      aedpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      const X1Z2 = Fp4.mul(X1, Z2);
      const X2Z1 = Fp4.mul(X2, Z1);
      const Y1Z2 = Fp4.mul(Y1, Z2);
      const Y2Z1 = Fp4.mul(Y2, Z1);
      return Fp4.eql(X1Z2, X2Z1) && Fp4.eql(Y1Z2, Y2Z1);
    }
    is0() {
      return this.equals(Point.ZERO);
    }
    negate() {
      return new Point(Fp4.neg(this.X), this.Y, this.Z, Fp4.neg(this.T));
    }
    // Fast algo for doubling Extended Point.
    // https://hyperelliptic.org/EFD/g1p/auto-twisted-extended.html#doubling-dbl-2008-hwcd
    // Cost: 4M + 4S + 1*a + 6add + 1*2.
    double() {
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const A = Fp4.sqr(X1);
      const B = Fp4.sqr(Y1);
      const C = Fp4.mul(Fp4.sqr(Z1), _2n2);
      const D = mulA(A);
      const x1y1 = Fp4.addN(X1, Y1);
      const E = Fp4.sub(Fp4.subN(Fp4.sqr(x1y1), A), B);
      const G = Fp4.addN(D, B);
      const F = Fp4.subN(G, C);
      const H = Fp4.subN(D, B);
      const X3 = Fp4.mul(E, F);
      const Y3 = Fp4.mul(G, H);
      const T3 = Fp4.mul(E, H);
      const Z3 = Fp4.mul(F, G);
      return new Point(X3, Y3, Z3, T3);
    }
    // Fast algo for adding 2 Extended Points.
    // https://hyperelliptic.org/EFD/g1p/auto-twisted-extended.html#addition-add-2008-hwcd
    // Cost: 9M + 1*a + 1*d + 7add.
    add(other) {
      aedpoint(other);
      const { d } = CURVE;
      const { X: X1, Y: Y1, Z: Z1, T: T1 } = this;
      const { X: X2, Y: Y2, Z: Z2, T: T2 } = other;
      const A = Fp4.mul(X1, X2);
      const B = Fp4.mul(Y1, Y2);
      const C = Fp4.mul(Fp4.mulN(T1, d), T2);
      const D = Fp4.mul(Z1, Z2);
      const E = Fp4.sub(Fp4.subN(Fp4.mulN(Fp4.addN(X1, Y1), Fp4.addN(X2, Y2)), A), B);
      const F = Fp4.subN(D, C);
      const G = Fp4.addN(D, C);
      const H = Fp4.sub(B, mulA(A));
      const X3 = Fp4.mul(E, F);
      const Y3 = Fp4.mul(G, H);
      const T3 = Fp4.mul(E, H);
      const Z3 = Fp4.mul(F, G);
      return new Point(X3, Y3, Z3, T3);
    }
    subtract(other) {
      aedpoint(other);
      return this.add(other.negate());
    }
    // Constant-time multiplication.
    multiply(scalar) {
      if (!Fn3.isValidNot0(scalar))
        throw new RangeError("invalid scalar: expected 1 <= sc < curve.n");
      const { p, f } = wnaf.mulSecret(this, scalar, cofactor, normalize);
      return normalize([p, f])[0];
    }
    // Non-constant-time multiplication. Uses double-and-add algorithm.
    // It's faster, but should only be used when you don't care about
    // an exposed private key e.g. sig verification.
    // Keeps the same subgroup-scalar contract: 0 is allowed for public-scalar callers, but
    // n and larger values are rejected instead of being reduced mod n to the identity point.
    multiplyUnsafe(scalar) {
      if (!Fn3.isValid(scalar))
        throw new RangeError("invalid scalar: expected 0 <= sc < curve.n");
      if (scalar === _0n4)
        return Point.ZERO;
      if (this.is0() || scalar === _1n4)
        return this;
      return wnaf.mulUnsafe(this, scalar, normalize);
    }
    // Checks if point is of small order.
    // If you add something to small order point, you will have "dirty"
    // point with torsion component.
    // Clears cofactor and checks if the result is 0.
    isSmallOrder() {
      return this.clearCofactor().is0();
    }
    // Multiplies point by curve order and checks if the result is 0.
    // Returns `false` is the point is dirty.
    isTorsionFree() {
      return wnaf.mulUnsafe(this, CURVE.n).is0();
    }
    // Converts Extended point to default (x, y) coordinates.
    // Can accept precomputed Z^-1 - for example, from invertBatch.
    toAffine(invertedZ) {
      const p = this;
      let iz = invertedZ;
      if (iz != null && typeof iz !== "bigint")
        throw new TypeError('"invertedZ" expected bigint, got type=' + typeof iz);
      const { X, Y, Z } = p;
      const is0 = p.is0();
      if (iz == null)
        iz = is0 ? Fp4.create(_8n2) : Fp4.inv(Z);
      const x = Fp4.mul(X, iz);
      const y = Fp4.mul(Y, iz);
      const zz = Fp4.mul(Z, iz);
      if (is0)
        return { x: Fp4.ZERO, y: Fp4.ONE };
      if (!Fp4.eql(zz, Fp4.ONE))
        throw new Error("invZ was invalid");
      return { x, y };
    }
    clearCofactor() {
      if (cofactor === _1n4)
        return this;
      if (cofactor === _2n2)
        return this.double();
      if (cofactor === _4n3)
        return this.double().double();
      if (cofactor === _8n2)
        return this.double().double().double();
      return this.multiplyUnsafe(cofactor);
    }
    toBytes() {
      const { x, y } = this.toAffine();
      const bytes = Fp4.toBytes(y);
      bytes[bytes.length - 1] |= isOdd(x) ? 128 : 0;
      return bytes;
    }
    toHex() {
      return bytesToHex2(this.toBytes());
    }
    toString() {
      return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
    }
  }
  const normalize = (points) => normalizeZ(Point, points);
  const wnaf = new ScalarMultiplier(Point, randomBytes6);
  if (wnaf.bits >= 6)
    Point.BASE.precompute(6);
  Object.freeze(Point.prototype);
  Object.freeze(Point);
  return Point;
}
function eddsa(Point, cHash, eddsaOpts = {}) {
  validatePointCons(Point);
  if (typeof cHash !== "function")
    throw new Error('"hash" function param is required');
  const hash = cHash;
  const opts = eddsaOpts;
  validateObject(opts, {}, {
    adjustScalarBytes: "function",
    randomBytes: "function",
    domain: "function",
    prehash: "function",
    zip215: "boolean",
    mapToCurve: "function",
    toMontgomery: "function",
    toMontgomerySecret: "function"
  });
  const { prehash } = opts;
  const { BASE, Fp: Fp4, Fn: Fn3 } = Point;
  const outputLen = hash.outputLen;
  const expectedLen = 2 * Fp4.BYTES;
  if (outputLen !== void 0) {
    asafenumber(outputLen, "hash.outputLen");
    if (outputLen !== expectedLen)
      throw new Error(`hash.outputLen must be ${expectedLen}, got ${outputLen}`);
  }
  const randomBytes6 = opts.randomBytes === void 0 ? randomBytes2 : opts.randomBytes;
  const toMontgomery2 = opts.toMontgomery;
  const toMontgomerySecret2 = opts.toMontgomerySecret;
  const adjustScalarBytes4 = opts.adjustScalarBytes === void 0 ? (bytes) => bytes : opts.adjustScalarBytes;
  const domain = opts.domain === void 0 ? (data, ctx, phflag) => {
    abool(phflag, "phflag");
    if (ctx.length || phflag)
      throw new Error("Contexts/pre-hash are not supported");
    return data;
  } : opts.domain;
  function modN_LE(hash2) {
    return Fn3.create(bytesToNumberLE(hash2));
  }
  function getPrivateScalar(key) {
    const len = lengths.secretKey;
    abytes2(key, lengths.secretKey, "secretKey");
    const hashed = abytes2(hash(key), 2 * len, "hashedSecretKey");
    const head = adjustScalarBytes4(hashed.slice(0, len));
    const prefix = hashed.slice(len, 2 * len);
    const scalar = modN_LE(head);
    return { head, prefix, scalar };
  }
  function getExtendedPublicKey(secretKey) {
    const { head, prefix, scalar } = getPrivateScalar(secretKey);
    const point = BASE.multiply(scalar);
    const pointBytes = point.toBytes();
    return { head, prefix, scalar, point, pointBytes };
  }
  function getPublicKey(secretKey) {
    return getExtendedPublicKey(secretKey).pointBytes;
  }
  function hashDomainToScalar(context2 = Uint8Array.of(), ...msgs) {
    const msg = concatBytes2(...msgs);
    return modN_LE(hash(domain(msg, abytes2(context2, void 0, "context"), !!prehash)));
  }
  function sign2(msg, secretKey, options = {}) {
    validateObject(options, {}, {}, "options");
    msg = copyBytes(abytes2(msg, void 0, "message"));
    if (prehash)
      msg = prehash(msg);
    const { prefix, scalar, pointBytes } = getExtendedPublicKey(secretKey);
    const r = hashDomainToScalar(options.context, prefix, msg);
    const R = BASE.multiply(r).toBytes();
    const k = hashDomainToScalar(options.context, R, pointBytes, msg);
    const s = Fn3.create(r + k * scalar);
    if (!Fn3.isValid(s))
      throw new Error("sign failed: invalid s");
    const rs = concatBytes2(R, Fn3.toBytes(s));
    return abytes2(rs, lengths.signature, "result");
  }
  const verifyOpts = {
    zip215: opts.zip215
  };
  function verify2(sig, msg, publicKey, options = verifyOpts) {
    validateObject(options);
    const { context: context2 } = options;
    const zip215 = options.zip215 === void 0 ? !!verifyOpts.zip215 : options.zip215;
    const len = lengths.signature;
    sig = abytes2(sig, len, "signature");
    msg = abytes2(msg, void 0, "message");
    publicKey = abytes2(publicKey, lengths.publicKey, "publicKey");
    if (zip215 !== void 0)
      abool(zip215, "zip215");
    if (prehash)
      msg = prehash(msg);
    const mid = len / 2;
    const r = sig.subarray(0, mid);
    const s = bytesToNumberLE(sig.subarray(mid, len));
    let A, R, SB;
    try {
      A = Point.fromBytes(publicKey, zip215);
      R = Point.fromBytes(r, zip215);
      SB = BASE.multiplyUnsafe(s);
    } catch (error) {
      return false;
    }
    if (!zip215 && A.isSmallOrder())
      return false;
    const k = hashDomainToScalar(context2, r, publicKey, msg);
    const RkA = R.add(A.multiplyUnsafe(k));
    return RkA.subtract(SB).clearCofactor().is0();
  }
  const _size = Fp4.BYTES;
  const lengths = {
    secretKey: _size,
    publicKey: _size,
    signature: 2 * _size,
    seed: _size
  };
  function randomSecretKey(seed) {
    seed = seed === void 0 ? randomBytes6(lengths.seed) : seed;
    return abytes2(seed, lengths.seed, "seed");
  }
  function isValidSecretKey(key) {
    return isBytes2(key) && key.length === lengths.secretKey;
  }
  function isValidPublicKey(key, zip215) {
    try {
      return !!Point.fromBytes(key, zip215 === void 0 ? verifyOpts.zip215 : zip215);
    } catch (error) {
      return false;
    }
  }
  const utils = {
    getExtendedPublicKey,
    randomSecretKey,
    isValidSecretKey,
    isValidPublicKey,
    /** Converts an Edwards public key to a companion Montgomery public key. */
    toMontgomery(publicKey) {
      if (toMontgomery2 === void 0)
        throw new Error("Montgomery conversion is not supported for this curve");
      return toMontgomery2(Point.fromBytes(publicKey));
    },
    toMontgomerySecret(secretKey) {
      if (toMontgomerySecret2 === void 0)
        throw new Error("Montgomery conversion is not supported for this curve");
      return toMontgomerySecret2(secretKey);
    }
  };
  Object.freeze(lengths);
  Object.freeze(utils);
  return Object.freeze({
    keygen: createKeygen(randomSecretKey, getPublicKey),
    getPublicKey,
    sign: sign2,
    verify: verify2,
    utils,
    Point,
    lengths
  });
}
var _0n4, _1n4, _2n2, _4n3, _8n2;
var init_edwards = __esm({
  "../courier-channels/node_modules/@noble/curves/abstract/edwards.js"() {
    "use strict";
    init_utils2();
    init_curve();
    init_modular();
    _0n4 = /* @__PURE__ */ BigInt(0);
    _1n4 = /* @__PURE__ */ BigInt(1);
    _2n2 = /* @__PURE__ */ BigInt(2);
    _4n3 = /* @__PURE__ */ BigInt(4);
    _8n2 = /* @__PURE__ */ BigInt(8);
  }
});

// ../courier-channels/node_modules/@noble/curves/ed25519.js
function ed25519_pow_2_252_3(x) {
  const _10n = BigInt(10), _20n = BigInt(20), _40n = BigInt(40), _80n = BigInt(80);
  const P = ed25519_CURVE_p;
  const x2 = x * x % P;
  const b2 = x2 * x % P;
  const b4 = pow2(b2, _2n3, P) * b2 % P;
  const b5 = pow2(b4, _1n5, P) * x % P;
  const b10 = pow2(b5, _5n2, P) * b5 % P;
  const b20 = pow2(b10, _10n, P) * b10 % P;
  const b40 = pow2(b20, _20n, P) * b20 % P;
  const b80 = pow2(b40, _40n, P) * b40 % P;
  const b160 = pow2(b80, _80n, P) * b80 % P;
  const b240 = pow2(b160, _80n, P) * b80 % P;
  const b250 = pow2(b240, _10n, P) * b10 % P;
  const pow_p_5_8 = pow2(b250, _2n3, P) * x % P;
  return { pow_p_5_8, b2 };
}
function adjustScalarBytes(bytes) {
  bytes[0] &= 248;
  bytes[31] &= 127;
  bytes[31] |= 64;
  return bytes;
}
function uvRatio(u, v) {
  const P = ed25519_CURVE_p;
  const v3 = mod(v * v * v, P);
  const v7 = mod(v3 * v3 * v, P);
  const pow3 = ed25519_pow_2_252_3(u * v7).pow_p_5_8;
  let x = mod(u * v3 * pow3, P);
  const vx2 = mod(v * x * x, P);
  const root1 = x;
  const root22 = mod(x * ED25519_SQRT_M1, P);
  const useRoot1 = vx2 === u;
  const useRoot2 = vx2 === mod(-u, P);
  const noRoot = vx2 === mod(-u * ED25519_SQRT_M1, P);
  if (useRoot1)
    x = root1;
  if (useRoot2 || noRoot)
    x = root22;
  if (isNegativeLE(x, P))
    x = mod(-x, P);
  return { isValid: useRoot1 || useRoot2, value: x };
}
function toMontgomery(point) {
  const { y } = point;
  return Fp.toBytes(Fp.div(_1n5 + y, _1n5 - y));
}
function toMontgomerySecret(secretKey) {
  const size = ed25519_Point.Fp.BYTES;
  abytes(secretKey, size);
  return adjustScalarBytes(sha512(secretKey.subarray(0, size))).subarray(0, size);
}
function ed(opts) {
  return eddsa(ed25519_Point, sha512, Object.assign({ adjustScalarBytes, toMontgomery, toMontgomerySecret, zip215: true }, opts));
}
var _1n5, _2n3, _5n2, _8n3, ed25519_CURVE_p, ed25519_CURVE, ED25519_SQRT_M1, ed25519_Point, Fp, ed25519;
var init_ed25519 = __esm({
  "../courier-channels/node_modules/@noble/curves/ed25519.js"() {
    "use strict";
    init_sha2();
    init_utils();
    init_edwards();
    init_modular();
    _1n5 = /* @__PURE__ */ BigInt(1);
    _2n3 = /* @__PURE__ */ BigInt(2);
    _5n2 = /* @__PURE__ */ BigInt(5);
    _8n3 = /* @__PURE__ */ BigInt(8);
    ed25519_CURVE_p = /* @__PURE__ */ BigInt("0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffed");
    ed25519_CURVE = /* @__PURE__ */ (() => ({
      p: ed25519_CURVE_p,
      n: BigInt("0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3ed"),
      h: _8n3,
      a: BigInt("0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffec"),
      d: BigInt("0x52036cee2b6ffe738cc740797779e89800700a4d4141d8ab75eb4dca135978a3"),
      Gx: BigInt("0x216936d3cd6e53fec0a4e231fdd6dc5c692cc7609525a7b2c9562d608f25d51a"),
      Gy: BigInt("0x6666666666666666666666666666666666666666666666666666666666666658")
    }))();
    ED25519_SQRT_M1 = /* @__PURE__ */ BigInt("19681161376707505956807079304988542015446066515923890162744021073123829784752");
    ed25519_Point = /* @__PURE__ */ edwards(ed25519_CURVE, { uvRatio });
    Fp = /* @__PURE__ */ (() => ed25519_Point.Fp)();
    ed25519 = /* @__PURE__ */ ed({});
  }
});

// ../courier-channels/node_modules/@scure/base/index.js
function isBytes3(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
}
function isArrayOf(isString, arr) {
  if (!Array.isArray(arr))
    return false;
  if (arr.length === 0)
    return true;
  if (isString) {
    return arr.every((item) => typeof item === "string");
  } else {
    return arr.every((item) => Number.isSafeInteger(item));
  }
}
function astr(label, input) {
  if (typeof input !== "string")
    throw new Error(`${label}: string expected`);
  return true;
}
function anumber3(n) {
  if (!Number.isSafeInteger(n))
    throw new Error(`invalid integer: ${n}`);
}
function aArr(input) {
  if (!Array.isArray(input))
    throw new Error("array expected");
}
function astrArr(label, input) {
  if (!isArrayOf(true, input))
    throw new Error(`${label}: array of strings expected`);
}
function anumArr(label, input) {
  if (!isArrayOf(false, input))
    throw new Error(`${label}: array of numbers expected`);
}
// @__NO_SIDE_EFFECTS__
function chain(...args) {
  const id = (a) => a;
  const wrap = (a, b) => (c) => a(b(c));
  const encode2 = args.map((x) => x.encode).reduceRight(wrap, id);
  const decode5 = args.map((x) => x.decode).reduce(wrap, id);
  return { encode: encode2, decode: decode5 };
}
// @__NO_SIDE_EFFECTS__
function alphabet(letters) {
  const lettersA = typeof letters === "string" ? letters.split("") : letters;
  const len = lettersA.length;
  astrArr("alphabet", lettersA);
  const indexes = new Map(lettersA.map((l, i) => [l, i]));
  return {
    encode: (digits) => {
      aArr(digits);
      return digits.map((i) => {
        if (!Number.isSafeInteger(i) || i < 0 || i >= len)
          throw new Error(`alphabet.encode: digit index outside alphabet "${i}". Allowed: ${letters}`);
        return lettersA[i];
      });
    },
    decode: (input) => {
      aArr(input);
      return input.map((letter) => {
        astr("alphabet.decode", letter);
        const i = indexes.get(letter);
        if (i === void 0)
          throw new Error(`Unknown letter: "${letter}". Allowed: ${letters}`);
        return i;
      });
    }
  };
}
// @__NO_SIDE_EFFECTS__
function join(separator = "") {
  astr("join", separator);
  return {
    encode: (from) => {
      astrArr("join.decode", from);
      return from.join(separator);
    },
    decode: (to) => {
      astr("join.decode", to);
      return to.split(separator);
    }
  };
}
function convertRadix(data, from, to) {
  if (from < 2)
    throw new Error(`convertRadix: invalid from=${from}, base cannot be less than 2`);
  if (to < 2)
    throw new Error(`convertRadix: invalid to=${to}, base cannot be less than 2`);
  aArr(data);
  if (!data.length)
    return [];
  let pos = 0;
  const res = [];
  const digits = Array.from(data, (d) => {
    anumber3(d);
    if (d < 0 || d >= from)
      throw new Error(`invalid integer: ${d}`);
    return d;
  });
  const dlen = digits.length;
  while (true) {
    let carry = 0;
    let done = true;
    for (let i = pos; i < dlen; i++) {
      const digit = digits[i];
      const fromCarry = from * carry;
      const digitBase = fromCarry + digit;
      if (!Number.isSafeInteger(digitBase) || fromCarry / from !== carry || digitBase - digit !== fromCarry) {
        throw new Error("convertRadix: carry overflow");
      }
      const div = digitBase / to;
      carry = digitBase % to;
      const rounded = Math.floor(div);
      digits[i] = rounded;
      if (!Number.isSafeInteger(rounded) || rounded * to + carry !== digitBase)
        throw new Error("convertRadix: carry overflow");
      if (!done)
        continue;
      else if (!rounded)
        pos = i;
      else
        done = false;
    }
    res.push(carry);
    if (done)
      break;
  }
  for (let i = 0; i < data.length - 1 && data[i] === 0; i++)
    res.push(0);
  return res.reverse();
}
function convertRadix2(data, from, to, padding) {
  aArr(data);
  if (from <= 0 || from > 32)
    throw new Error(`convertRadix2: wrong from=${from}`);
  if (to <= 0 || to > 32)
    throw new Error(`convertRadix2: wrong to=${to}`);
  if (/* @__PURE__ */ radix2carry(from, to) > 32) {
    throw new Error(`convertRadix2: carry overflow from=${from} to=${to} carryBits=${/* @__PURE__ */ radix2carry(from, to)}`);
  }
  let carry = 0;
  let pos = 0;
  const max = powers[from];
  const mask = powers[to] - 1;
  const res = [];
  for (const n of data) {
    anumber3(n);
    if (n >= max)
      throw new Error(`convertRadix2: invalid data word=${n} from=${from}`);
    carry = carry << from | n;
    if (pos + from > 32)
      throw new Error(`convertRadix2: carry overflow pos=${pos} from=${from}`);
    pos += from;
    for (; pos >= to; pos -= to)
      res.push((carry >> pos - to & mask) >>> 0);
    const pow3 = powers[pos];
    if (pow3 === void 0)
      throw new Error("invalid carry");
    carry &= pow3 - 1;
  }
  carry = carry << to - pos & mask;
  if (!padding && pos >= from)
    throw new Error("Excess padding");
  if (!padding && carry > 0)
    throw new Error(`Non-zero padding: ${carry}`);
  if (padding && pos > 0)
    res.push(carry >>> 0);
  return res;
}
// @__NO_SIDE_EFFECTS__
function radix(num) {
  anumber3(num);
  const _256 = 2 ** 8;
  return {
    encode: (bytes) => {
      if (!isBytes3(bytes))
        throw new Error("radix.encode input should be Uint8Array");
      return convertRadix(Array.from(bytes), _256, num);
    },
    decode: (digits) => {
      anumArr("radix.decode", digits);
      return Uint8Array.from(convertRadix(digits, num, _256));
    }
  };
}
// @__NO_SIDE_EFFECTS__
function radix2(bits, revPadding = false) {
  anumber3(bits);
  if (bits <= 0 || bits > 32)
    throw new Error("radix2: bits should be in (0..32]");
  if (/* @__PURE__ */ radix2carry(8, bits) > 32 || /* @__PURE__ */ radix2carry(bits, 8) > 32)
    throw new Error("radix2: carry overflow");
  return {
    encode: (bytes) => {
      if (!isBytes3(bytes))
        throw new Error("radix2.encode input should be Uint8Array");
      return convertRadix2(Array.from(bytes), 8, bits, !revPadding);
    },
    decode: (digits) => {
      anumArr("radix2.decode", digits);
      return Uint8Array.from(convertRadix2(digits, bits, 8, revPadding));
    }
  };
}
var gcd, radix2carry, powers, base64urlnopad, genBase58, base58;
var init_base = __esm({
  "../courier-channels/node_modules/@scure/base/index.js"() {
    "use strict";
    gcd = (a, b) => b === 0 ? a : gcd(b, a % b);
    radix2carry = /* @__NO_SIDE_EFFECTS__ */ (from, to) => from + (to - gcd(from, to));
    powers = /* @__PURE__ */ (() => {
      let res = [];
      for (let i = 0; i < 40; i++)
        res.push(2 ** i);
      return res;
    })();
    base64urlnopad = /* @__PURE__ */ chain(/* @__PURE__ */ radix2(6), /* @__PURE__ */ alphabet("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"), /* @__PURE__ */ join(""));
    genBase58 = /* @__NO_SIDE_EFFECTS__ */ (abc) => /* @__PURE__ */ chain(/* @__PURE__ */ radix(58), /* @__PURE__ */ alphabet(abc), /* @__PURE__ */ join(""));
    base58 = /* @__PURE__ */ genBase58("123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz");
  }
});

// ../../node_modules/ts-mls/dist/src/codec/tlsEncoder.js
function encode(enc2, t) {
  const [len, write] = enc2(t);
  const buf = new ArrayBuffer(len);
  write(0, buf);
  return new Uint8Array(buf);
}
function viewFor(buffer) {
  if (_cachedBuf !== buffer) {
    _cachedBuf = buffer;
    _cachedView = new DataView(buffer);
  }
  return _cachedView;
}
function contramapBufferEncoder(enc2, f) {
  return (u) => enc2(f(u));
}
function contramapBufferEncoders(encoders, toTuple) {
  return (value) => {
    const values = toTuple(value);
    const lengths = new Array(encoders.length);
    const writes = new Array(encoders.length);
    let totalLength = 0;
    for (let i = 0; i < encoders.length; i++) {
      const [len, write] = encoders[i](values[i]);
      lengths[i] = len;
      writes[i] = write;
      totalLength += len;
    }
    return [
      totalLength,
      (offset, buffer) => {
        let cursor = offset;
        for (let i = 0; i < writes.length; i++) {
          writes[i](cursor, buffer);
          cursor += lengths[i];
        }
      }
    ];
  };
}
function composeBufferEncoders(encoders) {
  return (values) => contramapBufferEncoders(encoders, (t) => t)(values);
}
var _cachedBuf, _cachedView, encVoid;
var init_tlsEncoder = __esm({
  "../../node_modules/ts-mls/dist/src/codec/tlsEncoder.js"() {
    "use strict";
    _cachedBuf = null;
    _cachedView = null;
    encVoid = [0, () => {
    }];
  }
});

// ../../node_modules/ts-mls/dist/src/codec/number.js
var uint8Encoder, uint8Decoder, uint16Encoder, uint16Decoder, uint32Encoder, uint32Decoder, uint64Encoder, uint64Decoder;
var init_number = __esm({
  "../../node_modules/ts-mls/dist/src/codec/number.js"() {
    "use strict";
    init_tlsEncoder();
    uint8Encoder = (n) => [
      1,
      (offset, buffer) => {
        viewFor(buffer).setUint8(offset, n);
      }
    ];
    uint8Decoder = (b, offset) => {
      const value = b.at(offset);
      return value !== void 0 ? [value, 1] : void 0;
    };
    uint16Encoder = (n) => [
      2,
      (offset, buffer) => {
        viewFor(buffer).setUint16(offset, n);
      }
    ];
    uint16Decoder = (b, offset) => {
      if (offset + 2 > b.byteLength)
        return void 0;
      const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
      return [view.getUint16(offset), 2];
    };
    uint32Encoder = (n) => [
      4,
      (offset, buffer) => {
        viewFor(buffer).setUint32(offset, n);
      }
    ];
    uint32Decoder = (b, offset) => {
      if (offset + 4 > b.byteLength)
        return void 0;
      const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
      return [view.getUint32(offset), 4];
    };
    uint64Encoder = (n) => [
      8,
      (offset, buffer) => {
        viewFor(buffer).setBigUint64(offset, n);
      }
    ];
    uint64Decoder = (b, offset) => {
      if (offset + 8 > b.byteLength)
        return void 0;
      const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
      return [view.getBigUint64(offset), 8];
    };
  }
});

// ../../node_modules/ts-mls/dist/src/mlsError.js
var MlsError, ValidationError, AuthenticationError, CodecError, UsageError, DependencyError, CryptoVerificationError, CryptoError, InternalError;
var init_mlsError = __esm({
  "../../node_modules/ts-mls/dist/src/mlsError.js"() {
    "use strict";
    MlsError = class extends Error {
      constructor(message, options) {
        super(message, options);
        this.name = "MlsError";
      }
    };
    ValidationError = class extends MlsError {
      constructor(message, options) {
        super(message, options);
        this.name = "ValidationError";
      }
    };
    AuthenticationError = class extends MlsError {
      constructor(message, options) {
        super(message, options);
        this.name = "AuthenticationError";
      }
    };
    CodecError = class extends MlsError {
      constructor(message, options) {
        super(message, options);
        this.name = "CodecError";
      }
    };
    UsageError = class extends MlsError {
      constructor(message, options) {
        super(message, options);
        this.name = "UsageError";
      }
    };
    DependencyError = class extends MlsError {
      constructor(message, options) {
        super(message, options);
        this.name = "DependencyError";
      }
    };
    CryptoVerificationError = class extends MlsError {
      constructor(message, options) {
        super(message, options);
        this.name = "CryptoVerificationError";
      }
    };
    CryptoError = class extends MlsError {
      constructor(message, options) {
        super(message, options);
        this.name = "CryptoError";
      }
    };
    InternalError = class extends MlsError {
      constructor(message, options) {
        super(`This error should never occur, if you see this please submit a bug report. Message: ${message}`, options);
        this.name = "InternalError";
      }
    };
  }
});

// ../../node_modules/ts-mls/dist/src/codec/tlsDecoder.js
function decode(dec2, t, maxInputSize = 64e6) {
  if (t.length > maxInputSize)
    throw new CodecError("Payload larger than max allowed size, increase maxInputSize if you want to decode this");
  return dec2(t, 0)?.[0];
}
function mapDecoder(dec2, f) {
  return (b, offset) => {
    const x = dec2(b, offset);
    if (x !== void 0) {
      const [t, l] = x;
      return [f(t), l];
    }
  };
}
function mapDecodersOption(rsDecoder, f) {
  return (b, offset) => {
    const initial = mapDecoders(rsDecoder, f)(b, offset);
    if (initial === void 0)
      return void 0;
    else {
      const [r, len] = initial;
      return r !== void 0 ? [r, len] : void 0;
    }
  };
}
function mapDecoders(rsDecoder, f) {
  const n = rsDecoder.length;
  return (b, offset) => {
    const values = new Array(n);
    let cursor = offset;
    for (let i = 0; i < n; i++) {
      const decoded = rsDecoder[i](b, cursor);
      if (decoded === void 0)
        return void 0;
      values[i] = decoded[0];
      cursor += decoded[1];
    }
    return [f(...values), cursor - offset];
  };
}
function mapDecoderOption(dec2, f) {
  return (b, offset) => {
    const x = dec2(b, offset);
    if (x !== void 0) {
      const [t, l] = x;
      const u = f(t);
      return u !== void 0 ? [u, l] : void 0;
    }
  };
}
function flatMapDecoder(dec2, f) {
  return flatMapDecoderAndMap(dec2, f, (_t, u) => u);
}
function orDecoder(decT, decU) {
  return (b, offset) => {
    const t = decT(b, offset);
    return t ? t : decU(b, offset);
  };
}
function flatMapDecoderAndMap(dec2, f, g) {
  return (b, offset) => {
    const decodedT = dec2(b, offset);
    if (decodedT !== void 0) {
      const [t, len] = decodedT;
      const rUDecoder = f(t);
      const decodedU = rUDecoder(b, offset + len);
      if (decodedU !== void 0) {
        const [u, len2] = decodedU;
        return [g(t, u), len + len2];
      }
    }
  };
}
function succeedDecoder(t) {
  return () => [t, 0];
}
function failDecoder() {
  return () => void 0;
}
var init_tlsDecoder = __esm({
  "../../node_modules/ts-mls/dist/src/codec/tlsDecoder.js"() {
    "use strict";
    init_mlsError();
  }
});

// ../../node_modules/ts-mls/dist/src/util/byteArray.js
function bytesToArrayBuffer(b) {
  if (b.buffer instanceof ArrayBuffer) {
    if (b.byteOffset === 0 && b.byteLength === b.buffer.byteLength) {
      return b.buffer;
    }
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  } else {
    const ab = new ArrayBuffer(b.byteLength);
    const arr = new Uint8Array(ab);
    arr.set(b, 0);
    return ab;
  }
}
function toBufferSource(b) {
  if (b.buffer instanceof ArrayBuffer)
    return b;
  const ab = new ArrayBuffer(b.byteLength);
  const arr = new Uint8Array(ab);
  arr.set(b, 0);
  return ab;
}
function bytesToBase64(bytes) {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  } else {
    let binary = "";
    bytes.forEach((b) => binary += String.fromCharCode(b));
    return globalThis.btoa(binary);
  }
}
function base64ToBytes(base64) {
  if (typeof Buffer !== "undefined") {
    return Uint8Array.from(Buffer.from(base64, "base64"));
  } else {
    const binary = globalThis.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
}
function concatUint8Arrays(a, b) {
  const result = new Uint8Array(a.length + b.length);
  result.set(a, 0);
  result.set(b, a.length);
  return result;
}
function zeroOutUint8Array(buf) {
  buf.fill(255);
  buf.fill(0);
}
function fastEqual(a, b) {
  if (a.length !== b.length)
    return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i])
      return false;
  }
  return true;
}
var init_byteArray = __esm({
  "../../node_modules/ts-mls/dist/src/util/byteArray.js"() {
    "use strict";
  }
});

// ../../node_modules/ts-mls/dist/src/codec/variableLength.js
function lengthEncoder(len) {
  if (len < 64) {
    return [
      1,
      (offset, buffer) => {
        const view = new Uint8Array(buffer);
        view[offset] = len & 63;
      }
    ];
  } else if (len < 16384) {
    return [
      2,
      (offset, buffer) => {
        const view = new Uint8Array(buffer);
        view[offset] = len >> 8 & 63 | 64;
        view[offset + 1] = len & 255;
      }
    ];
  } else if (len < 1073741824) {
    return [
      4,
      (offset, buffer) => {
        const view = new Uint8Array(buffer);
        view[offset] = len >> 24 & 63 | 128;
        view[offset + 1] = len >> 16 & 255;
        view[offset + 2] = len >> 8 & 255;
        view[offset + 3] = len & 255;
      }
    ];
  } else {
    throw new CodecError("Length too large to encode (max is 2^30 - 1)");
  }
}
function determineLength(data, offset = 0) {
  if (offset >= data.length) {
    throw new CodecError("Offset beyond buffer");
  }
  const firstByte = data[offset];
  const prefix = firstByte >> 6;
  if (prefix === 0) {
    return { length: firstByte & 63, lengthFieldSize: 1 };
  } else if (prefix === 1) {
    if (offset + 2 > data.length)
      throw new CodecError("Incomplete 2-byte length");
    const length = (firstByte & 63) << 8 | data[offset + 1];
    if (length < 64)
      throw new CodecError("Non-minimal 2-byte length");
    return { length, lengthFieldSize: 2 };
  } else if (prefix === 2) {
    if (offset + 4 > data.length)
      throw new CodecError("Incomplete 4-byte length");
    const length = (firstByte & 63) << 24 | data[offset + 1] << 16 | data[offset + 2] << 8 | data[offset + 3];
    if (length < 16384)
      throw new CodecError("Non-minimal 4-byte length");
    return { length, lengthFieldSize: 4 };
  } else {
    throw new CodecError("8-byte length not supported in this implementation");
  }
}
function varLenTypeEncoder(enc2, until) {
  return (data) => {
    const len = until ?? data.length;
    const lengths = new Array(len);
    const writes = new Array(len);
    let totalLength = 0;
    for (let i = 0; i < len; i++) {
      const [itemLength, write] = enc2(data[i]);
      lengths[i] = itemLength;
      writes[i] = write;
      totalLength += itemLength;
    }
    const [headerLength, writeLength] = lengthEncoder(totalLength);
    return [
      headerLength + totalLength,
      (offset, buffer) => {
        writeLength(offset, buffer);
        let cursor = offset + headerLength;
        for (let i = 0; i < len; i++) {
          writes[i](cursor, buffer);
          cursor += lengths[i];
        }
      }
    ];
  };
}
function varLenTypeDecoder(dec2) {
  return (b, offset) => {
    const d = varLenDataDecoder(b, offset);
    if (d === void 0)
      return;
    const [totalBytes, totalLength] = d;
    let cursor = 0;
    const result = [];
    while (cursor < totalBytes.length) {
      const item = dec2(totalBytes, cursor);
      if (item === void 0)
        return void 0;
      const [value, len] = item;
      result.push(value);
      cursor += len;
    }
    return [result, totalLength];
  };
}
function base64RecordEncoder(valueEncoder) {
  const entryEncoder = contramapBufferEncoders([contramapBufferEncoder(varLenDataEncoder, base64ToBytes), valueEncoder], ([key, value]) => [key, value]);
  return contramapBufferEncoders([varLenTypeEncoder(entryEncoder)], (record) => [Object.entries(record)]);
}
function base64RecordDecoder(valueDecoder) {
  return mapDecoder(varLenTypeDecoder(mapDecoders([mapDecoder(varLenDataDecoder, bytesToBase64), valueDecoder], (key, value) => [key, value])), (entries) => {
    const record = {};
    for (const [key, value] of entries) {
      record[key] = value;
    }
    return record;
  });
}
function numberRecordEncoder(numberEncoder, valueEncoder) {
  const entryEncoder = contramapBufferEncoders([numberEncoder, valueEncoder], ([key, value]) => [key, value]);
  return contramapBufferEncoder(varLenTypeEncoder(entryEncoder), (record) => Object.entries(record).map(([key, value]) => [Number(key), value]));
}
function numberRecordDecoder(numberDecoder, valueDecoder) {
  return mapDecoder(varLenTypeDecoder(mapDecoders([numberDecoder, valueDecoder], (key, value) => [key, value])), (entries) => {
    const record = {};
    for (const [key, value] of entries) {
      record[key] = value;
    }
    return record;
  });
}
function bigintMapEncoder(valueEncoder) {
  const entryEncoder = contramapBufferEncoders([uint64Encoder, valueEncoder], ([key, value]) => [key, value]);
  return contramapBufferEncoder(varLenTypeEncoder(entryEncoder), (map) => Array.from(map.entries()));
}
function bigintMapDecoder(valueDecoder) {
  return mapDecoder(varLenTypeDecoder(mapDecoders([uint64Decoder, valueDecoder], (key, value) => [key, value])), (entries) => new Map(entries));
}
var varLenDataEncoder, varLenDataDecoder;
var init_variableLength = __esm({
  "../../node_modules/ts-mls/dist/src/codec/variableLength.js"() {
    "use strict";
    init_mlsError();
    init_byteArray();
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    varLenDataEncoder = (data) => {
      const [len, write] = lengthEncoder(data.length);
      return [
        len + data.length,
        (offset, buffer) => {
          write(offset, buffer);
          const view = new Uint8Array(buffer);
          view.set(data, offset + len);
        }
      ];
    };
    varLenDataDecoder = (buf, offset) => {
      if (offset >= buf.length) {
        throw new CodecError("Offset beyond buffer");
      }
      const { length, lengthFieldSize } = determineLength(buf, offset);
      const totalBytes = lengthFieldSize + length;
      if (offset + totalBytes > buf.length) {
        throw new CodecError("Data length exceeds buffer");
      }
      const data = buf.subarray(offset + lengthFieldSize, offset + totalBytes);
      return [data, totalBytes];
    };
  }
});

// ../../node_modules/ts-mls/dist/src/defaultExtensionType.js
function isDefaultExtensionTypeValue(v) {
  return Object.values(defaultExtensionTypes).includes(v);
}
var defaultExtensionTypes;
var init_defaultExtensionType = __esm({
  "../../node_modules/ts-mls/dist/src/defaultExtensionType.js"() {
    "use strict";
    defaultExtensionTypes = {
      application_id: 1,
      ratchet_tree: 2,
      required_capabilities: 3,
      external_pub: 4,
      external_senders: 5
    };
  }
});

// ../../node_modules/ts-mls/dist/src/defaultCredentialType.js
function isDefaultCredentialTypeValue(v) {
  return defaultCredentialTypeValues.has(v);
}
var defaultCredentialTypes, defaultCredentialTypeValues;
var init_defaultCredentialType = __esm({
  "../../node_modules/ts-mls/dist/src/defaultCredentialType.js"() {
    "use strict";
    defaultCredentialTypes = {
      basic: 1,
      x509: 2
    };
    defaultCredentialTypeValues = new Set(Object.values(defaultCredentialTypes));
  }
});

// ../../node_modules/ts-mls/dist/src/credential.js
function isDefaultCredential(c) {
  return isDefaultCredentialTypeValue(c.credentialType);
}
function credentialCustomDecoder(credentialType) {
  return mapDecoder(varLenDataDecoder, (data) => ({ credentialType, data }));
}
function credentialEquals(a, b) {
  if (a === b)
    return true;
  if (a.credentialType !== b.credentialType)
    return false;
  if (isDefaultCredential(a)) {
    switch (a.credentialType) {
      case defaultCredentialTypes.basic:
        return fastEqual(a.identity, b.identity);
      case defaultCredentialTypes.x509: {
        const other = b;
        return a.certificates.length === other.certificates.length && a.certificates.every((cert, i) => fastEqual(cert, other.certificates[i]));
      }
    }
  }
  return fastEqual(a.data, b.data);
}
var credentialBasicEncoder, credentialX509Encoder, credentialCustomEncoder, credentialEncoder, credentialBasicDecoder, credentialX509Decoder, credentialDecoder;
var init_credential = __esm({
  "../../node_modules/ts-mls/dist/src/credential.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_defaultCredentialType();
    init_byteArray();
    credentialBasicEncoder = contramapBufferEncoders([uint16Encoder, varLenDataEncoder], (c) => [c.credentialType, c.identity]);
    credentialX509Encoder = contramapBufferEncoders([uint16Encoder, varLenTypeEncoder(varLenDataEncoder)], (c) => [c.credentialType, c.certificates]);
    credentialCustomEncoder = contramapBufferEncoders([uint16Encoder, varLenDataEncoder], (c) => [c.credentialType, c.data]);
    credentialEncoder = (c) => {
      if (!isDefaultCredential(c))
        return credentialCustomEncoder(c);
      switch (c.credentialType) {
        case defaultCredentialTypes.basic:
          return credentialBasicEncoder(c);
        case defaultCredentialTypes.x509:
          return credentialX509Encoder(c);
      }
    };
    credentialBasicDecoder = mapDecoder(varLenDataDecoder, (identity) => ({
      credentialType: defaultCredentialTypes.basic,
      identity
    }));
    credentialX509Decoder = mapDecoder(varLenTypeDecoder(varLenDataDecoder), (certificates) => ({ credentialType: defaultCredentialTypes.x509, certificates }));
    credentialDecoder = flatMapDecoder(uint16Decoder, (credentialType) => {
      switch (credentialType) {
        case defaultCredentialTypes.basic:
          return credentialBasicDecoder;
        case defaultCredentialTypes.x509:
          return credentialX509Decoder;
        default:
          return credentialCustomDecoder(credentialType);
      }
    });
  }
});

// ../../node_modules/ts-mls/dist/src/externalSender.js
var externalSenderEncoder, externalSenderDecoder;
var init_externalSender = __esm({
  "../../node_modules/ts-mls/dist/src/externalSender.js"() {
    "use strict";
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_credential();
    externalSenderEncoder = contramapBufferEncoders([varLenDataEncoder, credentialEncoder], (e) => [e.signaturePublicKey, e.credential]);
    externalSenderDecoder = mapDecoders([varLenDataDecoder, credentialDecoder], (signaturePublicKey, credential) => ({ signaturePublicKey, credential }));
  }
});

// ../../node_modules/ts-mls/dist/src/util/array.js
function arraysEqual(a, b) {
  if (a.length !== b.length)
    return false;
  return a.every((val, index) => val === b[index]);
}
function chunk(items, batchSize) {
  const batches = [];
  for (let i = 0; i < items.length; i += batchSize) {
    batches.push(items.slice(i, i + batchSize));
  }
  return batches;
}
var init_array = __esm({
  "../../node_modules/ts-mls/dist/src/util/array.js"() {
    "use strict";
  }
});

// ../../node_modules/ts-mls/dist/src/requiredCapabilities.js
function requiredCapabilitiesEqual(a, b) {
  return arraysEqual(a.extensionTypes, b.extensionTypes) && arraysEqual(a.proposalTypes, b.proposalTypes) && arraysEqual(a.credentialTypes, b.credentialTypes);
}
var requiredCapabilitiesEncoder, requiredCapabilitiesDecoder;
var init_requiredCapabilities = __esm({
  "../../node_modules/ts-mls/dist/src/requiredCapabilities.js"() {
    "use strict";
    init_variableLength();
    init_tlsEncoder();
    init_tlsDecoder();
    init_number();
    init_array();
    requiredCapabilitiesEncoder = contramapBufferEncoders([varLenTypeEncoder(uint16Encoder), varLenTypeEncoder(uint16Encoder), varLenTypeEncoder(uint16Encoder)], (rc) => [rc.extensionTypes, rc.proposalTypes, rc.credentialTypes]);
    requiredCapabilitiesDecoder = mapDecoders([varLenTypeDecoder(uint16Decoder), varLenTypeDecoder(uint16Decoder), varLenTypeDecoder(uint16Decoder)], (extensionTypes, proposalTypes, credentialTypes) => ({ extensionTypes, proposalTypes, credentialTypes }));
  }
});

// ../../node_modules/ts-mls/dist/src/util/constantTimeCompare.js
function constantTimeEqual(a, b) {
  if (a.length !== b.length)
    return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a[i] ^ b[i];
  }
  return result === 0;
}
var init_constantTimeCompare = __esm({
  "../../node_modules/ts-mls/dist/src/util/constantTimeCompare.js"() {
    "use strict";
  }
});

// ../../node_modules/ts-mls/dist/src/extension.js
function makeCustomExtension(extension) {
  if (isDefaultExtensionTypeValue(extension.extensionType)) {
    throw new UsageError("Cannot create custom exception with default extension type");
  }
  return extension;
}
function isDefaultExtension(e) {
  return isDefaultExtensionTypeValue(e.extensionType);
}
function isRequiredCapabilitiesExtension(e) {
  return e.extensionType === defaultExtensionTypes.required_capabilities;
}
function isExternalSendersExtension(e) {
  return e.extensionType === defaultExtensionTypes.external_senders;
}
function extensionEqual(a, b) {
  if (a.extensionType !== b.extensionType)
    return false;
  if (isDefaultExtension(a)) {
    if (a.extensionType === defaultExtensionTypes.required_capabilities) {
      return requiredCapabilitiesEqual(a.extensionData, b.extensionData);
    } else if (a.extensionType === defaultExtensionTypes.external_senders) {
      return constantTimeEqual(encode(varLenTypeEncoder(externalSenderEncoder), a.extensionData), encode(varLenTypeEncoder(externalSenderEncoder), b.extensionData));
    }
  }
  return constantTimeEqual(a.extensionData, b.extensionData);
}
function extensionsEqual(a, b) {
  if (a.length !== b.length)
    return false;
  return a.every((val, i) => extensionEqual(val, b[i]));
}
function extensionsSupportedByCapabilities(requiredExtensions, capabilities) {
  return requiredExtensions.filter((ex) => !isDefaultExtensionTypeValue(ex.extensionType)).every((ex) => capabilities.extensions.includes(ex.extensionType));
}
function findExtension(extensionType, extensions) {
  return extensions.find((e) => e.extensionType === extensionType)?.extensionData;
}
var extensionEncoder, customExtensionDecoder, leafNodeExtensionDecoder, groupInfoExtensionDecoder, groupContextExtensionDecoder;
var init_extension = __esm({
  "../../node_modules/ts-mls/dist/src/extension.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_defaultExtensionType();
    init_externalSender();
    init_mlsError();
    init_requiredCapabilities();
    init_constantTimeCompare();
    extensionEncoder = contramapBufferEncoders([uint16Encoder, varLenDataEncoder], (e) => {
      if (isDefaultExtension(e)) {
        if (e.extensionType === defaultExtensionTypes.required_capabilities) {
          return [e.extensionType, encode(requiredCapabilitiesEncoder, e.extensionData)];
        } else if (e.extensionType === defaultExtensionTypes.external_senders) {
          return [e.extensionType, encode(varLenTypeEncoder(externalSenderEncoder), e.extensionData)];
        } else if (e.extensionType === defaultExtensionTypes.external_pub) {
          return [e.extensionType, encode(varLenDataEncoder, e.extensionData)];
        }
        return [e.extensionType, e.extensionData];
      } else
        return [e.extensionType, e.extensionData];
    });
    customExtensionDecoder = mapDecoders([uint16Decoder, varLenDataDecoder], (extensionType, extensionData) => ({ extensionType, extensionData }));
    leafNodeExtensionDecoder = flatMapDecoder(uint16Decoder, (extensionType) => {
      if (extensionType === defaultExtensionTypes.application_id) {
        return mapDecoder(varLenDataDecoder, (extensionData) => {
          return { extensionType: defaultExtensionTypes.application_id, extensionData };
        });
      } else
        return mapDecoder(varLenDataDecoder, (extensionData) => ({ extensionType, extensionData }));
    });
    groupInfoExtensionDecoder = flatMapDecoder(uint16Decoder, (extensionType) => {
      if (extensionType === defaultExtensionTypes.external_pub) {
        return (b, offset) => {
          const x = varLenDataDecoder(b, offset);
          if (!x)
            return void 0;
          const res = varLenDataDecoder(x[0], 0);
          if (!res)
            return void 0;
          return [{ extensionType: defaultExtensionTypes.external_pub, extensionData: res[0] }, x[1]];
        };
      } else if (extensionType === defaultExtensionTypes.ratchet_tree) {
        return mapDecoder(varLenDataDecoder, (extensionData) => {
          return { extensionType: defaultExtensionTypes.ratchet_tree, extensionData };
        });
      } else
        return mapDecoder(varLenDataDecoder, (extensionData) => ({ extensionType, extensionData }));
    });
    groupContextExtensionDecoder = flatMapDecoder(uint16Decoder, (extensionType) => {
      if (extensionType === defaultExtensionTypes.external_senders) {
        return mapDecoderOption(varLenDataDecoder, (extensionData) => {
          const res = decode(varLenTypeDecoder(externalSenderDecoder), extensionData);
          if (res)
            return { extensionType: defaultExtensionTypes.external_senders, extensionData: res };
        });
      } else if (extensionType === defaultExtensionTypes.required_capabilities) {
        return mapDecoderOption(varLenDataDecoder, (extensionData) => {
          const res = decode(requiredCapabilitiesDecoder, extensionData);
          if (res)
            return { extensionType: defaultExtensionTypes.required_capabilities, extensionData: res };
        });
      } else
        return mapDecoder(varLenDataDecoder, (extensionData) => ({ extensionType, extensionData }));
    });
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/hash.js
function refhash(label, value, h) {
  return h.digest(encodeRefHash(label, value));
}
function encodeRefHash(label, value) {
  return encode(_refHashEncoder, [_textEncoder.encode(label), value]);
}
var _textEncoder, _refHashEncoder;
var init_hash = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/hash.js"() {
    "use strict";
    init_tlsEncoder();
    init_variableLength();
    _textEncoder = new TextEncoder();
    _refHashEncoder = composeBufferEncoders([varLenDataEncoder, varLenDataEncoder]);
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/signature.js
async function signWithLabel(signKey, label, content, s) {
  const messageEncoder = composeBufferEncoders([varLenDataEncoder, varLenDataEncoder]);
  return s.sign(signKey, encode(messageEncoder, [new TextEncoder().encode(`MLS 1.0 ${label}`), content]));
}
async function verifyWithLabel(publicKey, label, content, signature, s) {
  const messageEncoder = composeBufferEncoders([varLenDataEncoder, varLenDataEncoder]);
  return s.verify(publicKey, encode(messageEncoder, [new TextEncoder().encode(`MLS 1.0 ${label}`), content]), signature);
}
var init_signature = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/signature.js"() {
    "use strict";
    init_tlsEncoder();
    init_variableLength();
  }
});

// ../../node_modules/ts-mls/dist/src/protocolVersion.js
var protocolVersions, protocolVersionEncoder, protocolVersionDecoder;
var init_protocolVersion = __esm({
  "../../node_modules/ts-mls/dist/src/protocolVersion.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    protocolVersions = {
      mls10: 1
    };
    protocolVersionEncoder = uint16Encoder;
    protocolVersionDecoder = mapDecoderOption(uint16Decoder, (v) => v);
  }
});

// ../../node_modules/ts-mls/dist/src/capabilities.js
var capabilitiesEncoder, capabilitiesDecoder;
var init_capabilities = __esm({
  "../../node_modules/ts-mls/dist/src/capabilities.js"() {
    "use strict";
    init_tlsEncoder();
    init_tlsDecoder();
    init_variableLength();
    init_number();
    capabilitiesEncoder = contramapBufferEncoders([
      varLenTypeEncoder(uint16Encoder),
      varLenTypeEncoder(uint16Encoder),
      varLenTypeEncoder(uint16Encoder),
      varLenTypeEncoder(uint16Encoder),
      varLenTypeEncoder(uint16Encoder)
    ], (cap) => [cap.versions, cap.ciphersuites, cap.extensions, cap.proposals, cap.credentials]);
    capabilitiesDecoder = mapDecoders([
      varLenTypeDecoder(uint16Decoder),
      varLenTypeDecoder(uint16Decoder),
      varLenTypeDecoder(uint16Decoder),
      varLenTypeDecoder(uint16Decoder),
      varLenTypeDecoder(uint16Decoder)
    ], (versions, ciphersuites2, extensions, proposals, credentials) => ({
      versions,
      ciphersuites: ciphersuites2,
      extensions,
      proposals,
      credentials
    }));
  }
});

// ../../node_modules/ts-mls/dist/src/leafNodeSource.js
var leafNodeSources, leafNodeSourceValues, leafNodeSourceValueEncoder, leafNodeSourceValueDecoder;
var init_leafNodeSource = __esm({
  "../../node_modules/ts-mls/dist/src/leafNodeSource.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    leafNodeSources = {
      key_package: 1,
      update: 2,
      commit: 3
    };
    leafNodeSourceValues = new Set(Object.values(leafNodeSources));
    leafNodeSourceValueEncoder = uint8Encoder;
    leafNodeSourceValueDecoder = mapDecoderOption(uint8Decoder, (v) => leafNodeSourceValues.has(v) ? v : void 0);
  }
});

// ../../node_modules/ts-mls/dist/src/lifetime.js
function defaultLifetime() {
  const now = Math.floor(Date.now() / 1e3);
  return {
    notBefore: BigInt(now - 86400),
    notAfter: BigInt(now + 1314e3)
    // Half month
  };
}
function validateLifetime(lifetime, config, sentByClient) {
  const { notBefore, notAfter } = lifetime;
  if (notAfter < notBefore)
    return new ValidationError("Lifetime notAfter must not be before notBefore");
  if (notAfter - notBefore > config.maximumTotalLifetime)
    return new ValidationError("Lifetime exceeds maximum total lifetime");
  if (sentByClient || config.validateLifetimeOnReceive) {
    const currentTime = BigInt(Math.floor(Date.now() / 1e3));
    if (notBefore > currentTime || notAfter < currentTime)
      return new ValidationError("Current time not within Lifetime");
  }
}
var lifetimeEncoder, lifetimeDecoder;
var init_lifetime = __esm({
  "../../node_modules/ts-mls/dist/src/lifetime.js"() {
    "use strict";
    init_number();
    init_tlsEncoder();
    init_tlsDecoder();
    init_mlsError();
    lifetimeEncoder = contramapBufferEncoders([uint64Encoder, uint64Encoder], (lt) => [lt.notBefore, lt.notAfter]);
    lifetimeDecoder = mapDecoders([uint64Decoder, uint64Decoder], (notBefore, notAfter) => ({
      notBefore,
      notAfter
    }));
  }
});

// ../../node_modules/ts-mls/dist/src/leafNode.js
function toTbs(leafNode, groupId, leafIndex) {
  switch (leafNode.leafNodeSource) {
    case leafNodeSources.key_package:
      return { ...leafNode, leafNodeSource: leafNode.leafNodeSource };
    case leafNodeSources.update:
      return { ...leafNode, leafNodeSource: leafNode.leafNodeSource, groupId, leafIndex };
    case leafNodeSources.commit:
      return { ...leafNode, leafNodeSource: leafNode.leafNodeSource, groupId, leafIndex };
  }
}
async function signLeafNodeCommit(tbs, signaturePrivateKey, sig) {
  return {
    ...tbs,
    signature: await signWithLabel(signaturePrivateKey, "LeafNodeTBS", encode(leafNodeTBSEncoder, tbs), sig)
  };
}
async function signLeafNodeKeyPackage(tbs, signaturePrivateKey, sig) {
  return {
    ...tbs,
    signature: await signWithLabel(signaturePrivateKey, "LeafNodeTBS", encode(leafNodeTBSEncoder, tbs), sig)
  };
}
function verifyLeafNodeSignature(leaf, groupId, leafIndex, sig) {
  return verifyWithLabel(leaf.signaturePublicKey, "LeafNodeTBS", encode(leafNodeTBSEncoder, toTbs(leaf, groupId, leafIndex)), leaf.signature, sig);
}
function verifyLeafNodeSignatureKeyPackage(leaf, sig) {
  return verifyWithLabel(leaf.signaturePublicKey, "LeafNodeTBS", encode(leafNodeTBSEncoder, leaf), leaf.signature, sig);
}
function leafNodeEqual(a, b) {
  return fastEqual(a.signaturePublicKey, b.signaturePublicKey);
}
var leafNodeDataEncoder, leafNodeDataDecoder, leafNodeInfoKeyPackageEncoder, leafNodeInfoUpdateOmittedEncoder, leafNodeInfoCommitOmittedEncoder, leafNodeInfoOmittedEncoder, leafNodeInfoKeyPackageDecoder, leafNodeInfoUpdateOmittedDecoder, leafNodeInfoCommitOmittedDecoder, leafNodeInfoOmittedDecoder, leafNodeInfoUpdateEncoder, leafNodeInfoCommitEncoder, leafNodeInfoEncoder, leafNodeTBSEncoder, leafNodeEncoder, leafNodeDecoder, leafNodeKeyPackageDecoder, leafNodeCommitDecoder, leafNodeUpdateDecoder;
var init_leafNode = __esm({
  "../../node_modules/ts-mls/dist/src/leafNode.js"() {
    "use strict";
    init_capabilities();
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_credential();
    init_signature();
    init_extension();
    init_leafNodeSource();
    init_lifetime();
    init_byteArray();
    leafNodeDataEncoder = contramapBufferEncoders([varLenDataEncoder, varLenDataEncoder, credentialEncoder, capabilitiesEncoder], (data) => [data.hpkePublicKey, data.signaturePublicKey, data.credential, data.capabilities]);
    leafNodeDataDecoder = mapDecoders([varLenDataDecoder, varLenDataDecoder, credentialDecoder, capabilitiesDecoder], (hpkePublicKey, signaturePublicKey, credential, capabilities) => ({
      hpkePublicKey,
      signaturePublicKey,
      credential,
      capabilities
    }));
    leafNodeInfoKeyPackageEncoder = contramapBufferEncoders([leafNodeSourceValueEncoder, lifetimeEncoder, varLenTypeEncoder(extensionEncoder)], (info) => [leafNodeSources.key_package, info.lifetime, info.extensions]);
    leafNodeInfoUpdateOmittedEncoder = contramapBufferEncoders([leafNodeSourceValueEncoder, varLenTypeEncoder(extensionEncoder)], (i) => [i.leafNodeSource, i.extensions]);
    leafNodeInfoCommitOmittedEncoder = contramapBufferEncoders([leafNodeSourceValueEncoder, varLenDataEncoder, varLenTypeEncoder(extensionEncoder)], (info) => [info.leafNodeSource, info.parentHash, info.extensions]);
    leafNodeInfoOmittedEncoder = (info) => {
      switch (info.leafNodeSource) {
        case leafNodeSources.key_package:
          return leafNodeInfoKeyPackageEncoder(info);
        case leafNodeSources.update:
          return leafNodeInfoUpdateOmittedEncoder(info);
        case leafNodeSources.commit:
          return leafNodeInfoCommitOmittedEncoder(info);
      }
    };
    leafNodeInfoKeyPackageDecoder = mapDecoders([lifetimeDecoder, varLenTypeDecoder(leafNodeExtensionDecoder)], (lifetime, extensions) => ({
      leafNodeSource: leafNodeSources.key_package,
      lifetime,
      extensions
    }));
    leafNodeInfoUpdateOmittedDecoder = mapDecoder(varLenTypeDecoder(leafNodeExtensionDecoder), (extensions) => ({
      leafNodeSource: leafNodeSources.update,
      extensions
    }));
    leafNodeInfoCommitOmittedDecoder = mapDecoders([varLenDataDecoder, varLenTypeDecoder(leafNodeExtensionDecoder)], (parentHash, extensions) => ({
      leafNodeSource: leafNodeSources.commit,
      parentHash,
      extensions
    }));
    leafNodeInfoOmittedDecoder = flatMapDecoder(leafNodeSourceValueDecoder, (leafNodeSource) => {
      switch (leafNodeSource) {
        case leafNodeSources.key_package:
          return leafNodeInfoKeyPackageDecoder;
        case leafNodeSources.update:
          return leafNodeInfoUpdateOmittedDecoder;
        case leafNodeSources.commit:
          return leafNodeInfoCommitOmittedDecoder;
      }
    });
    leafNodeInfoUpdateEncoder = contramapBufferEncoders([leafNodeInfoUpdateOmittedEncoder, varLenDataEncoder, uint32Encoder], (i) => [i, i.groupId, i.leafIndex]);
    leafNodeInfoCommitEncoder = contramapBufferEncoders([leafNodeInfoCommitOmittedEncoder, varLenDataEncoder, uint32Encoder], (info) => [info, info.groupId, info.leafIndex]);
    leafNodeInfoEncoder = (info) => {
      switch (info.leafNodeSource) {
        case leafNodeSources.key_package:
          return leafNodeInfoKeyPackageEncoder(info);
        case leafNodeSources.update:
          return leafNodeInfoUpdateEncoder(info);
        case leafNodeSources.commit:
          return leafNodeInfoCommitEncoder(info);
      }
    };
    leafNodeTBSEncoder = contramapBufferEncoders([leafNodeDataEncoder, leafNodeInfoEncoder], (tbs) => [tbs, tbs]);
    leafNodeEncoder = contramapBufferEncoders([leafNodeDataEncoder, leafNodeInfoOmittedEncoder, varLenDataEncoder], (leafNode) => [leafNode, leafNode, leafNode.signature]);
    leafNodeDecoder = mapDecoders([leafNodeDataDecoder, leafNodeInfoOmittedDecoder, varLenDataDecoder], (data, info, signature) => ({
      ...data,
      ...info,
      signature
    }));
    leafNodeKeyPackageDecoder = mapDecoderOption(leafNodeDecoder, (ln) => ln.leafNodeSource === leafNodeSources.key_package ? ln : void 0);
    leafNodeCommitDecoder = mapDecoderOption(leafNodeDecoder, (ln) => ln.leafNodeSource === leafNodeSources.commit ? ln : void 0);
    leafNodeUpdateDecoder = mapDecoderOption(leafNodeDecoder, (ln) => ln.leafNodeSource === leafNodeSources.update ? ln : void 0);
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/ciphersuite.js
function isDefaultCiphersuiteId(id) {
  return ciphersuiteValues[id] !== void 0;
}
var ciphersuites, ciphersuiteValues;
var init_ciphersuite = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/ciphersuite.js"() {
    "use strict";
    ciphersuites = {
      MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519: 1,
      MLS_128_DHKEMP256_AES128GCM_SHA256_P256: 2,
      MLS_128_DHKEMX25519_CHACHA20POLY1305_SHA256_Ed25519: 3,
      MLS_256_DHKEMX448_AES256GCM_SHA512_Ed448: 4,
      MLS_256_DHKEMP521_AES256GCM_SHA512_P521: 5,
      MLS_256_DHKEMX448_CHACHA20POLY1305_SHA512_Ed448: 6,
      MLS_256_DHKEMP384_AES256GCM_SHA384_P384: 7,
      MLS_128_MLKEM512_AES128GCM_SHA256_Ed25519: 61447,
      MLS_128_MLKEM512_CHACHA20POLY1305_SHA256_Ed25519: 61448,
      MLS_256_MLKEM768_AES256GCM_SHA384_Ed25519: 61449,
      MLS_256_MLKEM768_CHACHA20POLY1305_SHA384_Ed25519: 61450,
      MLS_256_MLKEM1024_AES256GCM_SHA512_Ed25519: 61451,
      MLS_256_MLKEM1024_CHACHA20POLY1305_SHA512_Ed25519: 61452,
      MLS_256_XWING_AES256GCM_SHA512_Ed25519: 61453,
      MLS_256_XWING_CHACHA20POLY1305_SHA512_Ed25519: 61454,
      MLS_256_MLKEM1024_AES256GCM_SHA512_MLDSA87: 61455,
      MLS_256_MLKEM1024_CHACHA20POLY1305_SHA512_MLDSA87: 61456,
      MLS_256_XWING_AES256GCM_SHA512_MLDSA87: 61457,
      MLS_256_XWING_CHACHA20POLY1305_SHA512_MLDSA87: 61458,
      MLS_256_XWING_AES128GCM_SHA256_Ed25519: 61459,
      MLS_256_XWING_CHACHA20POLY1305_SHA256_Ed25519: 61460,
      MLS_256_XWING_AES128GCM_SHA256_MLDSA44: 61461,
      MLS_256_XWING_CHACHA20POLY1305_SHA256_MLDSA44: 61462,
      MLS_256_XWING_AES256GCM_SHA256_MLDSA65: 61463,
      MLS_256_XWING_CHACHA20POLY1305_SHA256_MLDSA65: 61464
    };
    ciphersuiteValues = {
      1: {
        hash: "SHA-256",
        hpke: {
          kem: "DHKEM-X25519-HKDF-SHA256",
          aead: "AES128GCM",
          kdf: "HKDF-SHA256"
        },
        signature: "Ed25519",
        id: 1
      },
      2: {
        hash: "SHA-256",
        hpke: {
          kem: "DHKEM-P256-HKDF-SHA256",
          aead: "AES128GCM",
          kdf: "HKDF-SHA256"
        },
        signature: "P256",
        id: 2
      },
      3: {
        hash: "SHA-256",
        hpke: {
          kem: "DHKEM-X25519-HKDF-SHA256",
          aead: "CHACHA20POLY1305",
          kdf: "HKDF-SHA256"
        },
        signature: "Ed25519",
        id: 3
      },
      4: {
        hash: "SHA-512",
        hpke: {
          kem: "DHKEM-X448-HKDF-SHA512",
          aead: "AES256GCM",
          kdf: "HKDF-SHA512"
        },
        signature: "Ed448",
        id: 4
      },
      5: {
        hash: "SHA-512",
        hpke: {
          kem: "DHKEM-P521-HKDF-SHA512",
          aead: "AES256GCM",
          kdf: "HKDF-SHA512"
        },
        signature: "P521",
        id: 5
      },
      6: {
        hash: "SHA-512",
        hpke: {
          kem: "DHKEM-X448-HKDF-SHA512",
          aead: "CHACHA20POLY1305",
          kdf: "HKDF-SHA512"
        },
        signature: "Ed448",
        id: 6
      },
      7: {
        hash: "SHA-384",
        hpke: {
          kem: "DHKEM-P384-HKDF-SHA384",
          aead: "AES256GCM",
          kdf: "HKDF-SHA384"
        },
        signature: "P384",
        id: 7
      },
      61447: {
        hash: "SHA-256",
        hpke: {
          kem: "ML-KEM-512",
          aead: "AES256GCM",
          kdf: "HKDF-SHA512"
        },
        signature: "Ed25519",
        id: 61447
      },
      61448: {
        hash: "SHA-256",
        hpke: {
          kem: "ML-KEM-512",
          aead: "CHACHA20POLY1305",
          kdf: "HKDF-SHA512"
        },
        signature: "Ed25519",
        id: 61448
      },
      61449: {
        hash: "SHA-384",
        hpke: {
          kem: "ML-KEM-768",
          aead: "AES256GCM",
          kdf: "HKDF-SHA512"
        },
        signature: "Ed25519",
        id: 61449
      },
      61450: {
        hash: "SHA-384",
        hpke: {
          kem: "ML-KEM-768",
          aead: "CHACHA20POLY1305",
          kdf: "HKDF-SHA512"
        },
        signature: "Ed25519",
        id: 61450
      },
      61451: {
        hash: "SHA-512",
        hpke: {
          kem: "ML-KEM-1024",
          aead: "AES256GCM",
          kdf: "HKDF-SHA512"
        },
        signature: "Ed25519",
        id: 61451
      },
      61452: {
        hash: "SHA-512",
        hpke: {
          kem: "ML-KEM-1024",
          aead: "CHACHA20POLY1305",
          kdf: "HKDF-SHA512"
        },
        signature: "Ed25519",
        id: 61452
      },
      61453: {
        hash: "SHA-512",
        hpke: {
          kem: "X-Wing",
          aead: "AES256GCM",
          kdf: "HKDF-SHA512"
        },
        signature: "Ed25519",
        id: 61453
      },
      61454: {
        hash: "SHA-512",
        hpke: {
          kem: "X-Wing",
          aead: "CHACHA20POLY1305",
          kdf: "HKDF-SHA512"
        },
        signature: "Ed25519",
        id: 61454
      },
      61455: {
        hash: "SHA-512",
        hpke: {
          kem: "ML-KEM-1024",
          aead: "AES256GCM",
          kdf: "HKDF-SHA512"
        },
        signature: "ML-DSA-87",
        id: 61455
      },
      61456: {
        hash: "SHA-512",
        hpke: {
          kem: "ML-KEM-1024",
          aead: "CHACHA20POLY1305",
          kdf: "HKDF-SHA512"
        },
        signature: "ML-DSA-87",
        id: 61456
      },
      61457: {
        hash: "SHA-512",
        hpke: {
          kem: "X-Wing",
          aead: "AES256GCM",
          kdf: "HKDF-SHA512"
        },
        signature: "ML-DSA-87",
        id: 61457
      },
      61458: {
        hash: "SHA-512",
        hpke: {
          kem: "X-Wing",
          aead: "CHACHA20POLY1305",
          kdf: "HKDF-SHA512"
        },
        signature: "ML-DSA-87",
        id: 61458
      },
      61459: {
        hash: "SHA-256",
        hpke: {
          kem: "X-Wing",
          aead: "AES128GCM",
          kdf: "HKDF-SHA256"
        },
        signature: "Ed25519",
        id: 61459
      },
      61460: {
        hash: "SHA-256",
        hpke: {
          kem: "X-Wing",
          aead: "CHACHA20POLY1305",
          kdf: "HKDF-SHA256"
        },
        signature: "Ed25519",
        id: 61460
      },
      61461: {
        hash: "SHA-256",
        hpke: {
          kem: "X-Wing",
          aead: "AES128GCM",
          kdf: "HKDF-SHA256"
        },
        signature: "ML-DSA-44",
        id: 61461
      },
      61462: {
        hash: "SHA-256",
        hpke: {
          kem: "X-Wing",
          aead: "CHACHA20POLY1305",
          kdf: "HKDF-SHA256"
        },
        signature: "ML-DSA-44",
        id: 61462
      },
      61463: {
        hash: "SHA-256",
        hpke: {
          kem: "X-Wing",
          aead: "AES256GCM",
          kdf: "HKDF-SHA256"
        },
        signature: "ML-DSA-65",
        id: 61463
      },
      61464: {
        hash: "SHA-256",
        hpke: {
          kem: "X-Wing",
          aead: "CHACHA20POLY1305",
          kdf: "HKDF-SHA256"
        },
        signature: "ML-DSA-65",
        id: 61464
      }
    };
  }
});

// ../../node_modules/ts-mls/dist/src/grease.js
function grease(greaseConfig) {
  return greaseValues.filter(() => greaseConfig.probabilityPerGreaseValue > Math.random());
}
function greaseCiphersuites(greaseConfig) {
  return grease(greaseConfig).map((n) => n);
}
function greaseCredentials(greaseConfig) {
  return grease(greaseConfig);
}
function greaseExtensions(greaseConfig) {
  return grease(greaseConfig).map((n) => ({ extensionType: n, extensionData: new Uint8Array() }));
}
function greaseCapabilities(config, capabilities) {
  return {
    ciphersuites: [...capabilities.ciphersuites, ...greaseCiphersuites(config)],
    credentials: [...capabilities.credentials, ...greaseCredentials(config)],
    extensions: [...capabilities.extensions, ...grease(config)],
    proposals: [...capabilities.proposals, ...grease(config)],
    versions: capabilities.versions
  };
}
var greaseValues, defaultGreaseConfig;
var init_grease = __esm({
  "../../node_modules/ts-mls/dist/src/grease.js"() {
    "use strict";
    greaseValues = [
      2570,
      6682,
      10794,
      14906,
      19018,
      23130,
      27242,
      31354,
      35466,
      39578,
      43690,
      47802,
      51914,
      56026,
      60138
    ];
    defaultGreaseConfig = {
      probabilityPerGreaseValue: 0.1
    };
  }
});

// ../../node_modules/ts-mls/dist/src/defaultCapabilities.js
function defaultCapabilities() {
  return greaseCapabilities(defaultGreaseConfig, {
    versions: [protocolVersions.mls10],
    ciphersuites: Object.values(ciphersuites),
    extensions: [],
    proposals: [],
    credentials: Object.values(defaultCredentialTypes)
  });
}
var init_defaultCapabilities = __esm({
  "../../node_modules/ts-mls/dist/src/defaultCapabilities.js"() {
    "use strict";
    init_defaultCredentialType();
    init_ciphersuite();
    init_grease();
    init_protocolVersion();
  }
});

// ../../node_modules/ts-mls/dist/src/keyPackage.js
async function signKeyPackage(tbs, signKey, s) {
  return { ...tbs, signature: await signWithLabel(signKey, "KeyPackageTBS", encode(keyPackageTBSEncoder, tbs), s) };
}
async function verifyKeyPackage(kp, s) {
  return verifyWithLabel(kp.leafNode.signaturePublicKey, "KeyPackageTBS", encode(keyPackageTBSEncoder, kp), kp.signature, s);
}
function makeKeyPackageRef(value, h) {
  return refhash("MLS 1.0 KeyPackage Reference", encode(keyPackageEncoder, value), h);
}
async function generateKeyPackageWithKey(params) {
  const { credential, signatureKeyPair, cipherSuite, leafNodeExtensions } = params;
  const capabilities = params.capabilities ?? defaultCapabilities();
  const lifetime = params.lifetime ?? defaultLifetime();
  const extensions = params.extensions ?? greaseExtensions(defaultGreaseConfig);
  const cs = cipherSuite;
  const initKeys = await cs.hpke.generateKeyPair();
  const hpkeKeys = await cs.hpke.generateKeyPair();
  const privatePackage = {
    initPrivateKey: await cs.hpke.exportPrivateKey(initKeys.privateKey),
    hpkePrivateKey: await cs.hpke.exportPrivateKey(hpkeKeys.privateKey),
    signaturePrivateKey: signatureKeyPair.signKey
  };
  const leafNodeTbs = {
    leafNodeSource: leafNodeSources.key_package,
    hpkePublicKey: await cs.hpke.exportPublicKey(hpkeKeys.publicKey),
    signaturePublicKey: signatureKeyPair.publicKey,
    extensions: leafNodeExtensions ?? [],
    credential,
    capabilities,
    lifetime
  };
  const tbs = {
    version: protocolVersions.mls10,
    cipherSuite: cs.id,
    initKey: await cs.hpke.exportPublicKey(initKeys.publicKey),
    leafNode: await signLeafNodeKeyPackage(leafNodeTbs, signatureKeyPair.signKey, cs.signature),
    extensions
  };
  return { publicPackage: await signKeyPackage(tbs, signatureKeyPair.signKey, cs.signature), privatePackage };
}
var keyPackageTBSEncoder, keyPackageTBSDecoder, keyPackageEncoder, keyPackageDecoder, privateKeyPackageEncoder, privateKeyPackageDecoder;
var init_keyPackage = __esm({
  "../../node_modules/ts-mls/dist/src/keyPackage.js"() {
    "use strict";
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_hash();
    init_signature();
    init_extension();
    init_protocolVersion();
    init_leafNode();
    init_leafNodeSource();
    init_lifetime();
    init_defaultCapabilities();
    init_number();
    init_grease();
    keyPackageTBSEncoder = contramapBufferEncoders([protocolVersionEncoder, uint16Encoder, varLenDataEncoder, leafNodeEncoder, varLenTypeEncoder(extensionEncoder)], (keyPackageTBS) => [
      keyPackageTBS.version,
      keyPackageTBS.cipherSuite,
      keyPackageTBS.initKey,
      keyPackageTBS.leafNode,
      keyPackageTBS.extensions
    ]);
    keyPackageTBSDecoder = mapDecoders([
      protocolVersionDecoder,
      uint16Decoder,
      varLenDataDecoder,
      leafNodeKeyPackageDecoder,
      varLenTypeDecoder(customExtensionDecoder)
    ], (version, cipherSuite, initKey, leafNode, extensions) => ({
      version,
      cipherSuite,
      initKey,
      leafNode,
      extensions
    }));
    keyPackageEncoder = contramapBufferEncoders([keyPackageTBSEncoder, varLenDataEncoder], (keyPackage) => [keyPackage, keyPackage.signature]);
    keyPackageDecoder = mapDecoders([keyPackageTBSDecoder, varLenDataDecoder], (keyPackageTBS, signature) => ({
      ...keyPackageTBS,
      signature
    }));
    privateKeyPackageEncoder = contramapBufferEncoders([varLenDataEncoder, varLenDataEncoder, varLenDataEncoder], (pkp) => [pkp.initPrivateKey, pkp.hpkePrivateKey, pkp.signaturePrivateKey]);
    privateKeyPackageDecoder = mapDecoders([varLenDataDecoder, varLenDataDecoder, varLenDataDecoder], (initPrivateKey, hpkePrivateKey, signaturePrivateKey) => ({ initPrivateKey, hpkePrivateKey, signaturePrivateKey }));
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/kdf.js
function labelBytes(label) {
  let bytes = _labelCache.get(label);
  if (bytes === void 0) {
    bytes = _textEncoder2.encode(`MLS 1.0 ${label}`);
    _labelCache.set(label, bytes);
  }
  return bytes;
}
function expandWithLabel(secret, label, context2, length, kdf) {
  return kdf.expand(secret, encode(_infoEncoder, [length, labelBytes(label), context2]), length);
}
async function deriveSecret(secret, label, kdf) {
  return expandWithLabel(secret, label, _emptyContext, kdf.size, kdf);
}
async function deriveTreeSecret(secret, label, generation, length, kdf) {
  return expandWithLabel(secret, label, encode(uint32Encoder, generation), length, kdf);
}
var _textEncoder2, _infoEncoder, _emptyContext, _labelCache;
var init_kdf = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/kdf.js"() {
    "use strict";
    init_variableLength();
    init_number();
    init_tlsEncoder();
    _textEncoder2 = new TextEncoder();
    _infoEncoder = composeBufferEncoders([uint16Encoder, varLenDataEncoder, varLenDataEncoder]);
    _emptyContext = new Uint8Array(0);
    _labelCache = /* @__PURE__ */ new Map();
  }
});

// ../../node_modules/ts-mls/dist/src/util/enumHelpers.js
function numberToEnum(t) {
  return (n) => Object.values(t).includes(n) ? n : void 0;
}
var init_enumHelpers = __esm({
  "../../node_modules/ts-mls/dist/src/util/enumHelpers.js"() {
    "use strict";
  }
});

// ../../node_modules/ts-mls/dist/src/presharedkey.js
async function updatePskSecret(secret, pskId, psk, index, count, impl) {
  const zeroes = new Uint8Array(impl.kdf.size);
  return impl.kdf.extract(await expandWithLabel(await impl.kdf.extract(zeroes, psk), "derived psk", encode(pskLabelEncoder, { id: pskId, index, count }), impl.kdf.size, impl.kdf), secret);
}
var pskTypes, pskTypeEncoder, pskTypeDecoder, resumptionPSKUsages, resumptionPSKUsageEncoder, resumptionPSKUsageDecoder, encodePskInfoExternal, encodePskInfoResumption, pskInfoResumptionDecoder, pskInfoEncoder, pskInfoDecoder, pskIdEncoder, pskIdDecoder, pskLabelEncoder, pskLabelDecoder;
var init_presharedkey = __esm({
  "../../node_modules/ts-mls/dist/src/presharedkey.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_kdf();
    init_enumHelpers();
    pskTypes = {
      external: 1,
      resumption: 2
    };
    pskTypeEncoder = uint8Encoder;
    pskTypeDecoder = mapDecoderOption(uint8Decoder, numberToEnum(pskTypes));
    resumptionPSKUsages = {
      application: 1,
      reinit: 2,
      branch: 3
    };
    resumptionPSKUsageEncoder = uint8Encoder;
    resumptionPSKUsageDecoder = mapDecoderOption(uint8Decoder, numberToEnum(resumptionPSKUsages));
    encodePskInfoExternal = contramapBufferEncoders([pskTypeEncoder, varLenDataEncoder], (i) => [i.psktype, i.pskId]);
    encodePskInfoResumption = contramapBufferEncoders([pskTypeEncoder, resumptionPSKUsageEncoder, varLenDataEncoder, uint64Encoder], (info) => [info.psktype, info.usage, info.pskGroupId, info.pskEpoch]);
    pskInfoResumptionDecoder = mapDecoders([resumptionPSKUsageDecoder, varLenDataDecoder, uint64Decoder], (usage, pskGroupId, pskEpoch) => {
      return { usage, pskGroupId, pskEpoch };
    });
    pskInfoEncoder = (info) => {
      switch (info.psktype) {
        case pskTypes.external:
          return encodePskInfoExternal(info);
        case pskTypes.resumption:
          return encodePskInfoResumption(info);
      }
    };
    pskInfoDecoder = flatMapDecoder(pskTypeDecoder, (psktype) => {
      switch (psktype) {
        case pskTypes.external:
          return mapDecoder(varLenDataDecoder, (pskId) => ({
            psktype,
            pskId
          }));
        case pskTypes.resumption:
          return mapDecoder(pskInfoResumptionDecoder, (resumption) => ({
            psktype,
            ...resumption
          }));
      }
    });
    pskIdEncoder = contramapBufferEncoders([pskInfoEncoder, varLenDataEncoder], (pskid) => [pskid, pskid.pskNonce]);
    pskIdDecoder = mapDecoders([pskInfoDecoder, varLenDataDecoder], (info, pskNonce) => ({
      ...info,
      pskNonce
    }));
    pskLabelEncoder = contramapBufferEncoders([pskIdEncoder, uint16Encoder, uint16Encoder], (label) => [label.id, label.index, label.count]);
    pskLabelDecoder = mapDecoders([pskIdDecoder, uint16Decoder, uint16Decoder], (id, index, count) => ({ id, index, count }));
  }
});

// ../../node_modules/ts-mls/dist/src/defaultProposalType.js
function isDefaultProposalTypeValue(v) {
  return defaultProposalTypeValues.has(v);
}
var defaultProposalTypes, defaultProposalTypeValues, defaultProposalTypeValueEncoder, decodeDefaultProposalTypeValue;
var init_defaultProposalType = __esm({
  "../../node_modules/ts-mls/dist/src/defaultProposalType.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    defaultProposalTypes = {
      add: 1,
      update: 2,
      remove: 3,
      psk: 4,
      reinit: 5,
      external_init: 6,
      group_context_extensions: 7
    };
    defaultProposalTypeValues = new Set(Object.values(defaultProposalTypes));
    defaultProposalTypeValueEncoder = uint16Encoder;
    decodeDefaultProposalTypeValue = mapDecoderOption(uint16Decoder, (v) => defaultProposalTypeValues.has(v) ? v : void 0);
  }
});

// ../../node_modules/ts-mls/dist/src/proposal.js
function isDefaultProposal(p) {
  return isDefaultProposalTypeValue(p.proposalType);
}
function proposalCustomDecoder(proposalType) {
  return mapDecoder(varLenDataDecoder, (proposalData) => ({ proposalType, proposalData }));
}
var addEncoder, addDecoder, updateEncoder, updateDecoder, removeEncoder, removeDecoder, pskEncoder, pskDecoder, reinitEncoder, reinitDecoder, externalInitEncoder, externalInitDecoder, groupContextExtensionsEncoder, groupContextExtensionsDecoder, proposalAddEncoder, proposalUpdateEncoder, proposalRemoveEncoder, proposalPSKEncoder, proposalReinitEncoder, proposalExternalInitEncoder, proposalGroupContextExtensionsEncoder, proposalCustomEncoder, proposalEncoder, proposalAddDecoder, proposalUpdateDecoder, proposalRemoveDecoder, proposalPSKDecoder, proposalReinitDecoder, proposalExternalInitDecoder, proposalGroupContextExtensionsDecoder, proposalDecoder;
var init_proposal = __esm({
  "../../node_modules/ts-mls/dist/src/proposal.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_extension();
    init_keyPackage();
    init_presharedkey();
    init_defaultProposalType();
    init_protocolVersion();
    init_leafNode();
    addEncoder = contramapBufferEncoder(keyPackageEncoder, (a) => a.keyPackage);
    addDecoder = mapDecoder(keyPackageDecoder, (keyPackage) => ({ keyPackage }));
    updateEncoder = contramapBufferEncoder(leafNodeEncoder, (u) => u.leafNode);
    updateDecoder = mapDecoder(leafNodeUpdateDecoder, (leafNode) => ({ leafNode }));
    removeEncoder = contramapBufferEncoder(uint32Encoder, (r) => r.removed);
    removeDecoder = mapDecoder(uint32Decoder, (removed) => ({ removed }));
    pskEncoder = contramapBufferEncoder(pskIdEncoder, (p) => p.preSharedKeyId);
    pskDecoder = mapDecoder(pskIdDecoder, (preSharedKeyId) => ({ preSharedKeyId }));
    reinitEncoder = contramapBufferEncoders([varLenDataEncoder, protocolVersionEncoder, uint16Encoder, varLenTypeEncoder(extensionEncoder)], (r) => [r.groupId, r.version, r.cipherSuite, r.extensions]);
    reinitDecoder = mapDecoders([varLenDataDecoder, protocolVersionDecoder, uint16Decoder, varLenTypeDecoder(groupContextExtensionDecoder)], (groupId, version, cipherSuite, extensions) => ({ groupId, version, cipherSuite, extensions }));
    externalInitEncoder = contramapBufferEncoder(varLenDataEncoder, (e) => e.kemOutput);
    externalInitDecoder = mapDecoder(varLenDataDecoder, (kemOutput) => ({ kemOutput }));
    groupContextExtensionsEncoder = contramapBufferEncoder(varLenTypeEncoder(extensionEncoder), (g) => g.extensions);
    groupContextExtensionsDecoder = mapDecoder(varLenTypeDecoder(groupContextExtensionDecoder), (extensions) => ({ extensions }));
    proposalAddEncoder = contramapBufferEncoders([defaultProposalTypeValueEncoder, addEncoder], (p) => [p.proposalType, p.add]);
    proposalUpdateEncoder = contramapBufferEncoders([defaultProposalTypeValueEncoder, updateEncoder], (p) => [p.proposalType, p.update]);
    proposalRemoveEncoder = contramapBufferEncoders([defaultProposalTypeValueEncoder, removeEncoder], (p) => [p.proposalType, p.remove]);
    proposalPSKEncoder = contramapBufferEncoders([defaultProposalTypeValueEncoder, pskEncoder], (p) => [p.proposalType, p.psk]);
    proposalReinitEncoder = contramapBufferEncoders([defaultProposalTypeValueEncoder, reinitEncoder], (p) => [p.proposalType, p.reinit]);
    proposalExternalInitEncoder = contramapBufferEncoders([defaultProposalTypeValueEncoder, externalInitEncoder], (p) => [p.proposalType, p.externalInit]);
    proposalGroupContextExtensionsEncoder = contramapBufferEncoders([defaultProposalTypeValueEncoder, groupContextExtensionsEncoder], (p) => [p.proposalType, p.groupContextExtensions]);
    proposalCustomEncoder = contramapBufferEncoders([uint16Encoder, varLenDataEncoder], (p) => [p.proposalType, p.proposalData]);
    proposalEncoder = (p) => {
      if (!isDefaultProposal(p))
        return proposalCustomEncoder(p);
      switch (p.proposalType) {
        case defaultProposalTypes.add:
          return proposalAddEncoder(p);
        case defaultProposalTypes.update:
          return proposalUpdateEncoder(p);
        case defaultProposalTypes.remove:
          return proposalRemoveEncoder(p);
        case defaultProposalTypes.psk:
          return proposalPSKEncoder(p);
        case defaultProposalTypes.reinit:
          return proposalReinitEncoder(p);
        case defaultProposalTypes.external_init:
          return proposalExternalInitEncoder(p);
        case defaultProposalTypes.group_context_extensions:
          return proposalGroupContextExtensionsEncoder(p);
      }
    };
    proposalAddDecoder = mapDecoder(addDecoder, (add4) => ({
      proposalType: defaultProposalTypes.add,
      add: add4
    }));
    proposalUpdateDecoder = mapDecoder(updateDecoder, (update) => ({
      proposalType: defaultProposalTypes.update,
      update
    }));
    proposalRemoveDecoder = mapDecoder(removeDecoder, (remove2) => ({
      proposalType: defaultProposalTypes.remove,
      remove: remove2
    }));
    proposalPSKDecoder = mapDecoder(pskDecoder, (psk) => ({
      proposalType: defaultProposalTypes.psk,
      psk
    }));
    proposalReinitDecoder = mapDecoder(reinitDecoder, (reinit) => ({
      proposalType: defaultProposalTypes.reinit,
      reinit
    }));
    proposalExternalInitDecoder = mapDecoder(externalInitDecoder, (externalInit) => ({
      proposalType: defaultProposalTypes.external_init,
      externalInit
    }));
    proposalGroupContextExtensionsDecoder = mapDecoder(groupContextExtensionsDecoder, (groupContextExtensions) => ({
      proposalType: defaultProposalTypes.group_context_extensions,
      groupContextExtensions
    }));
    proposalDecoder = orDecoder(flatMapDecoder(decodeDefaultProposalTypeValue, (proposalType) => {
      switch (proposalType) {
        case defaultProposalTypes.add:
          return proposalAddDecoder;
        case defaultProposalTypes.update:
          return proposalUpdateDecoder;
        case defaultProposalTypes.remove:
          return proposalRemoveDecoder;
        case defaultProposalTypes.psk:
          return proposalPSKDecoder;
        case defaultProposalTypes.reinit:
          return proposalReinitDecoder;
        case defaultProposalTypes.external_init:
          return proposalExternalInitDecoder;
        case defaultProposalTypes.group_context_extensions:
          return proposalGroupContextExtensionsDecoder;
      }
    }), flatMapDecoder(uint16Decoder, (n) => proposalCustomDecoder(n)));
  }
});

// ../../node_modules/ts-mls/dist/src/codec/optional.js
function optionalEncoder(encodeT) {
  return (t) => {
    if (t !== void 0) {
      const [len, write] = encodeT(t);
      return [
        len + 1,
        (offset, buffer) => {
          const view = new DataView(buffer);
          view.setUint8(offset, 1);
          write(offset + 1, buffer);
        }
      ];
    } else {
      return [
        1,
        (offset, buffer) => {
          const view = new DataView(buffer);
          view.setUint8(offset, 0);
        }
      ];
    }
  };
}
function optionalDecoder(decodeT) {
  return (b, offset) => {
    const presenceOctet = uint8Decoder(b, offset)?.[0];
    if (presenceOctet === 0)
      return [void 0, 1];
    if (presenceOctet !== 1)
      return void 0;
    const result = decodeT(b, offset + 1);
    return result === void 0 ? void 0 : [result[0], result[1] + 1];
  };
}
var init_optional = __esm({
  "../../node_modules/ts-mls/dist/src/codec/optional.js"() {
    "use strict";
    init_number();
  }
});

// ../../node_modules/ts-mls/dist/src/proposalOrRefType.js
var proposalOrRefTypes, proposalOrRefTypeEncoder, proposalOrRefTypeDecoder, proposalOrRefProposalEncoder, proposalOrRefProposalRefEncoder, proposalOrRefEncoder, proposalOrRefDecoder;
var init_proposalOrRefType = __esm({
  "../../node_modules/ts-mls/dist/src/proposalOrRefType.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_proposal();
    init_enumHelpers();
    proposalOrRefTypes = {
      proposal: 1,
      reference: 2
    };
    proposalOrRefTypeEncoder = uint8Encoder;
    proposalOrRefTypeDecoder = mapDecoderOption(uint8Decoder, numberToEnum(proposalOrRefTypes));
    proposalOrRefProposalEncoder = contramapBufferEncoders([proposalOrRefTypeEncoder, proposalEncoder], (p) => [p.proposalOrRefType, p.proposal]);
    proposalOrRefProposalRefEncoder = contramapBufferEncoders([proposalOrRefTypeEncoder, varLenDataEncoder], (r) => [r.proposalOrRefType, r.reference]);
    proposalOrRefEncoder = (input) => {
      switch (input.proposalOrRefType) {
        case proposalOrRefTypes.proposal:
          return proposalOrRefProposalEncoder(input);
        case proposalOrRefTypes.reference:
          return proposalOrRefProposalRefEncoder(input);
      }
    };
    proposalOrRefDecoder = flatMapDecoder(proposalOrRefTypeDecoder, (proposalOrRefType) => {
      switch (proposalOrRefType) {
        case proposalOrRefTypes.proposal:
          return mapDecoder(proposalDecoder, (proposal) => ({ proposalOrRefType, proposal }));
        case proposalOrRefTypes.reference:
          return mapDecoder(varLenDataDecoder, (reference) => ({ proposalOrRefType, reference }));
      }
    });
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/hpke.js
function encryptWithLabel(publicKey, label, context2, plaintext, hpke) {
  const infoEncoder = composeBufferEncoders([varLenDataEncoder, varLenDataEncoder]);
  return hpke.seal(publicKey, plaintext, encode(infoEncoder, [new TextEncoder().encode(`MLS 1.0 ${label}`), context2]), new Uint8Array());
}
function decryptWithLabel(privateKey, label, context2, kemOutput, ciphertext, hpke) {
  const infoEncoder = composeBufferEncoders([varLenDataEncoder, varLenDataEncoder]);
  return hpke.open(privateKey, kemOutput, ciphertext, encode(infoEncoder, [new TextEncoder().encode(`MLS 1.0 ${label}`), context2]));
}
var init_hpke = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/hpke.js"() {
    "use strict";
    init_variableLength();
    init_tlsEncoder();
  }
});

// ../../node_modules/ts-mls/dist/src/groupContext.js
async function extractEpochSecret(context2, joinerSecret, kdf, pskSecret) {
  const psk = pskSecret === void 0 ? new Uint8Array(kdf.size) : pskSecret;
  const extracted = await kdf.extract(joinerSecret, psk);
  return expandWithLabel(extracted, "epoch", encode(groupContextEncoder, context2), kdf.size, kdf);
}
async function extractJoinerSecret(context2, previousInitSecret, commitSecret, kdf) {
  const extracted = await kdf.extract(previousInitSecret, commitSecret);
  return expandWithLabel(extracted, "joiner", encode(groupContextEncoder, context2), kdf.size, kdf);
}
var groupContextEncoder, groupContextDecoder;
var init_groupContext = __esm({
  "../../node_modules/ts-mls/dist/src/groupContext.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_kdf();
    init_extension();
    init_protocolVersion();
    groupContextEncoder = contramapBufferEncoders([
      protocolVersionEncoder,
      uint16Encoder,
      varLenDataEncoder,
      // groupId
      uint64Encoder,
      // epoch
      varLenDataEncoder,
      // treeHash
      varLenDataEncoder,
      // confirmedTranscriptHash
      varLenTypeEncoder(extensionEncoder)
    ], (gc) => [gc.version, gc.cipherSuite, gc.groupId, gc.epoch, gc.treeHash, gc.confirmedTranscriptHash, gc.extensions]);
    groupContextDecoder = mapDecoders([
      protocolVersionDecoder,
      uint16Decoder,
      varLenDataDecoder,
      // groupId
      uint64Decoder,
      // epoch
      varLenDataDecoder,
      // treeHash
      varLenDataDecoder,
      // confirmedTranscriptHash
      varLenTypeDecoder(groupContextExtensionDecoder)
    ], (version, cipherSuite, groupId, epoch, treeHash2, confirmedTranscriptHash, extensions) => ({
      version,
      cipherSuite,
      groupId,
      epoch,
      treeHash: treeHash2,
      confirmedTranscriptHash,
      extensions
    }));
  }
});

// ../../node_modules/ts-mls/dist/src/nodeType.js
var nodeTypes, nodeTypeEncoder, nodeTypeDecoder;
var init_nodeType = __esm({
  "../../node_modules/ts-mls/dist/src/nodeType.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_enumHelpers();
    nodeTypes = {
      leaf: 1,
      parent: 2
    };
    nodeTypeEncoder = uint8Encoder;
    nodeTypeDecoder = mapDecoderOption(uint8Decoder, numberToEnum(nodeTypes));
  }
});

// ../../node_modules/ts-mls/dist/src/parentNode.js
var parentNodeEncoder, parentNodeDecoder;
var init_parentNode = __esm({
  "../../node_modules/ts-mls/dist/src/parentNode.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    parentNodeEncoder = contramapBufferEncoders([varLenDataEncoder, varLenDataEncoder, varLenTypeEncoder(uint32Encoder)], (node) => [node.hpkePublicKey, node.parentHash, node.unmergedLeaves]);
    parentNodeDecoder = mapDecoders([varLenDataDecoder, varLenDataDecoder, varLenTypeDecoder(uint32Decoder)], (hpkePublicKey, parentHash, unmergedLeaves) => ({
      hpkePublicKey,
      parentHash,
      unmergedLeaves
    }));
  }
});

// ../../node_modules/ts-mls/dist/src/treemath.js
function toNodeIndex(n) {
  return n;
}
function toLeafIndex(n) {
  return n;
}
function log2(x) {
  if (x === 0)
    return 0;
  let k = 0;
  while (x >> k > 0) {
    k++;
  }
  return k - 1;
}
function level(nodeIndex) {
  if ((nodeIndex & 1) === 0)
    return 0;
  let k = 0;
  while ((nodeIndex >> k & 1) === 1) {
    k++;
  }
  return k;
}
function isLeaf(nodeIndex) {
  return nodeIndex % 2 == 0;
}
function leafToNodeIndex(leafIndex) {
  return toNodeIndex(leafIndex * 2);
}
function nodeToLeafIndex(nodeIndex) {
  return toLeafIndex(nodeIndex / 2);
}
function leafWidth(nodeWidth2) {
  return nodeWidth2 == 0 ? 0 : (nodeWidth2 - 1) / 2 + 1;
}
function nodeWidth(leafWidth2) {
  return leafWidth2 === 0 ? 0 : 2 * (leafWidth2 - 1) + 1;
}
function rootFromNodeWidth(nodeWidth2) {
  return toNodeIndex((1 << log2(nodeWidth2)) - 1);
}
function root(leafWidth2) {
  const w = nodeWidth(leafWidth2);
  return rootFromNodeWidth(w);
}
function left(nodeIndex) {
  const k = level(nodeIndex);
  if (k === 0)
    throw new InternalError("leaf node has no children");
  return toNodeIndex(nodeIndex ^ 1 << k - 1);
}
function right(nodeIndex) {
  const k = level(nodeIndex);
  if (k === 0)
    throw new InternalError("leaf node has no children");
  return toNodeIndex(nodeIndex ^ 3 << k - 1);
}
function parent(nodeIndex, leafWidth2) {
  if (nodeIndex === root(leafWidth2))
    throw new InternalError("root node has no parent");
  const k = level(nodeIndex);
  const b = nodeIndex >> k + 1 & 1;
  return toNodeIndex((nodeIndex | 1 << k) ^ b << k + 1);
}
function sibling(x, leafWidth2) {
  const p = parent(x, leafWidth2);
  return x < p ? right(p) : left(p);
}
function directPath(nodeIndex, leafWidth2) {
  if (nodeIndex < 0 || nodeIndex >= nodeWidth(leafWidth2))
    throw new InternalError("node index out of bounds");
  const r = root(leafWidth2);
  if (nodeIndex === r)
    return [];
  const d = [];
  while (nodeIndex !== r) {
    nodeIndex = parent(nodeIndex, leafWidth2);
    d.push(nodeIndex);
  }
  return d;
}
function copath(nodeIndex, leafWidth2) {
  if (nodeIndex === root(leafWidth2))
    return [];
  const d = directPath(nodeIndex, leafWidth2);
  d.unshift(nodeIndex);
  d.pop();
  return d.map((y) => sibling(y, leafWidth2));
}
function isAncestor(childNodeIndex, ancestor, nodeWidth2) {
  return directPath(childNodeIndex, leafWidth(nodeWidth2)).includes(ancestor);
}
var init_treemath = __esm({
  "../../node_modules/ts-mls/dist/src/treemath.js"() {
    "use strict";
    init_mlsError();
  }
});

// ../../node_modules/ts-mls/dist/src/ratchetTree.js
function getHpkePublicKey(n) {
  switch (n.nodeType) {
    case nodeTypes.parent:
      return n.parent.hpkePublicKey;
    case nodeTypes.leaf:
      return n.leaf.hpkePublicKey;
  }
}
function extendRatchetTree(tree) {
  const lastIndex = tree.length - 1;
  if (tree[lastIndex] === void 0) {
    throw new InternalError("The last node in the ratchet tree must be non-blank.");
  }
  const neededSize = nextFullBinaryTreeSize(tree.length);
  while (tree.length < neededSize) {
    tree.push(void 0);
  }
  return tree;
}
function nextFullBinaryTreeSize(n) {
  const value = n + 1;
  const exponent = 32 - Math.clz32(value - 1);
  return 2 ** exponent - 1;
}
function stripBlankNodes(tree) {
  const lastNonBlank = findLastNonBlankNodeIndex(tree);
  if (lastNonBlank === tree.length - 1) {
    return tree;
  }
  return tree.slice(0, lastNonBlank + 1);
}
function stripBlankNodesMutable(tree) {
  const lastNonBlank = findLastNonBlankNodeIndex(tree);
  if (lastNonBlank === tree.length - 1) {
    return tree;
  }
  tree.length = lastNonBlank + 1;
  return tree;
}
function findLastNonBlankNodeIndex(tree) {
  let lastNonBlank = tree.length - 1;
  while (lastNonBlank >= 0 && tree[lastNonBlank] === void 0) {
    lastNonBlank--;
  }
  return lastNonBlank;
}
function findBlankLeafNodeIndex(tree) {
  const nodeIndex = tree.findIndex((node, nodeIndex2) => node === void 0 && isLeaf(toNodeIndex(nodeIndex2)));
  if (nodeIndex < 0)
    return void 0;
  else
    return toNodeIndex(nodeIndex);
}
function findBlankLeafNodeIndexOrExtend(tree) {
  const blankLeaf = findBlankLeafNodeIndex(tree);
  return blankLeaf === void 0 ? toNodeIndex(tree.length + 1) : blankLeaf;
}
function extendTreeMutable(mutableTree, leafNode) {
  const newRoot = void 0;
  const insertedNodeIndex = toNodeIndex(mutableTree.length + 1);
  const originalLength = mutableTree.length;
  mutableTree.push(newRoot);
  mutableTree.push({ nodeType: nodeTypes.leaf, leaf: leafNode });
  for (let i = 0; i < originalLength - 1; i++) {
    mutableTree.push(void 0);
  }
  return insertedNodeIndex;
}
function addLeafNodeMutable(mutableTree, leafNode) {
  const blankLeaf = findBlankLeafNodeIndex(mutableTree);
  if (blankLeaf === void 0) {
    return extendTreeMutable(mutableTree, leafNode);
  }
  const insertedLeafIndex = nodeToLeafIndex(blankLeaf);
  const dp = directPath(blankLeaf, leafWidth(mutableTree.length));
  for (const nodeIndex of dp) {
    const node = mutableTree[nodeIndex];
    if (node !== void 0) {
      const parentNode = node;
      const updated = {
        nodeType: nodeTypes.parent,
        parent: { ...parentNode.parent, unmergedLeaves: [...parentNode.parent.unmergedLeaves, insertedLeafIndex] }
      };
      mutableTree[nodeIndex] = updated;
    }
  }
  mutableTree[blankLeaf] = { nodeType: nodeTypes.leaf, leaf: leafNode };
  return blankLeaf;
}
function updateLeafNodeMutable(mutableTree, leafNode, leafNodeIndex) {
  const pathToBlank = directPath(leafNodeIndex, leafWidth(mutableTree.length));
  for (const nodeIndex of pathToBlank) {
    const node = mutableTree[nodeIndex];
    if (node !== void 0) {
      mutableTree[nodeIndex] = void 0;
    }
  }
  mutableTree[leafNodeIndex] = { nodeType: nodeTypes.leaf, leaf: leafNode };
}
function removeLeafNodeMutable(mutableTree, removedLeafIndex) {
  const leafNodeIndex = leafToNodeIndex(removedLeafIndex);
  const pathToBlank = directPath(leafNodeIndex, leafWidth(mutableTree.length));
  for (const nodeIndex of pathToBlank) {
    const node = mutableTree[nodeIndex];
    if (node !== void 0) {
      mutableTree[nodeIndex] = void 0;
    }
  }
  mutableTree[leafNodeIndex] = void 0;
  condenseRatchetTreeAfterRemoveMutable(mutableTree);
}
function condenseRatchetTreeAfterRemove(tree) {
  return extendRatchetTree(stripBlankNodes(tree));
}
function condenseRatchetTreeAfterRemoveMutable(tree) {
  stripBlankNodesMutable(tree);
  if (tree.length === 0) {
    tree.push(void 0);
    return tree;
  }
  return extendRatchetTree(tree);
}
function resolution(tree, nodeIndex) {
  const node = tree[nodeIndex];
  if (node === void 0) {
    if (isLeaf(nodeIndex)) {
      return [];
    }
    const l = left(nodeIndex);
    const r = right(nodeIndex);
    const leftRes = resolution(tree, l);
    const rightRes = resolution(tree, r);
    if (leftRes.length === 0)
      return rightRes;
    if (rightRes.length === 0)
      return leftRes;
    leftRes.push(...rightRes);
    return leftRes;
  }
  if (isLeaf(nodeIndex)) {
    return [nodeIndex];
  }
  const unmerged = node.nodeType === nodeTypes.parent ? node.parent.unmergedLeaves : [];
  return [nodeIndex, ...unmerged.map((u) => leafToNodeIndex(toLeafIndex(u)))];
}
function filteredDirectPathAndCopathResolution(leafIndex, tree) {
  const leafNodeIndex = leafToNodeIndex(leafIndex);
  const lWidth = leafWidth(tree.length);
  const cp = copath(leafNodeIndex, lWidth);
  const result = [];
  const direct = directPath(leafNodeIndex, lWidth);
  for (let n = 0; n < direct.length; n++) {
    const cur = direct[n];
    const r = resolution(tree, cp[n]);
    if (r.length !== 0) {
      result.push({ nodeIndex: cur, resolution: r });
    }
  }
  return result;
}
function removeLeaves(tree, leafIndices) {
  const copy = tree.slice();
  const removedLeaves = new Set(leafIndices);
  function shouldBeRemoved(leafIndex) {
    return removedLeaves.has(toLeafIndex(leafIndex));
  }
  for (const [i, n] of tree.entries()) {
    if (n !== void 0) {
      const nodeIndex = toNodeIndex(i);
      if (isLeaf(nodeIndex) && shouldBeRemoved(nodeToLeafIndex(nodeIndex))) {
        copy[i] = void 0;
      } else if (n.nodeType === nodeTypes.parent) {
        copy[i] = {
          ...n,
          parent: { ...n.parent, unmergedLeaves: n.parent.unmergedLeaves.filter((l) => !shouldBeRemoved(l)) }
        };
      }
    }
  }
  return condenseRatchetTreeAfterRemove(copy);
}
function traverseToRoot(tree, leafIndex, f) {
  const rootIndex = root(leafWidth(tree.length));
  let currentIndex = leafToNodeIndex(leafIndex);
  while (currentIndex != rootIndex) {
    currentIndex = parent(currentIndex, leafWidth(tree.length));
    const currentNode = tree[currentIndex];
    if (currentNode !== void 0) {
      if (currentNode.nodeType === nodeTypes.leaf) {
        throw new InternalError("Expected parent node");
      }
      const result = f(currentIndex, currentNode.parent);
      if (result !== void 0) {
        return [result, currentIndex];
      }
    }
  }
}
function findFirstNonBlankAncestor(tree, nodeIndex) {
  return traverseToRoot(tree, nodeToLeafIndex(nodeIndex), (nodeIndex2, _node) => nodeIndex2)?.[0] ?? root(leafWidth(tree.length));
}
function findLeafIndex(tree, leaf) {
  const foundIndex = tree.findIndex((node, nodeIndex) => {
    if (isLeaf(toNodeIndex(nodeIndex)) && node !== void 0) {
      if (node.nodeType === nodeTypes.parent)
        throw new InternalError("Found parent node in leaf node position");
      return leafNodeEqual(leaf, node.leaf);
    }
    return false;
  });
  return foundIndex === -1 ? void 0 : nodeToLeafIndex(toNodeIndex(foundIndex));
}
function getSignaturePublicKeyFromLeafIndex(ratchetTree, leafIndex) {
  const leafNode = ratchetTree[leafToNodeIndex(leafIndex)];
  if (leafNode === void 0 || leafNode.nodeType === nodeTypes.parent)
    throw new ValidationError("Unable to find leafnode for leafIndex");
  return leafNode.leaf.signaturePublicKey;
}
var nodeEncoder, nodeDecoder, ratchetTreeEncoder, ratchetTreeDecoder;
var init_ratchetTree = __esm({
  "../../node_modules/ts-mls/dist/src/ratchetTree.js"() {
    "use strict";
    init_tlsEncoder();
    init_tlsDecoder();
    init_variableLength();
    init_nodeType();
    init_optional();
    init_parentNode();
    init_treemath();
    init_leafNode();
    init_mlsError();
    nodeEncoder = (node) => {
      switch (node.nodeType) {
        case nodeTypes.parent:
          return contramapBufferEncoders([nodeTypeEncoder, parentNodeEncoder], (n) => [n.nodeType, n.parent])(node);
        case nodeTypes.leaf:
          return contramapBufferEncoders([nodeTypeEncoder, leafNodeEncoder], (n) => [n.nodeType, n.leaf])(node);
      }
    };
    nodeDecoder = flatMapDecoder(nodeTypeDecoder, (nodeType) => {
      switch (nodeType) {
        case nodeTypes.parent:
          return mapDecoder(parentNodeDecoder, (parent2) => ({
            nodeType,
            parent: parent2
          }));
        case nodeTypes.leaf:
          return mapDecoder(leafNodeDecoder, (leaf) => ({
            nodeType,
            leaf
          }));
      }
    });
    ratchetTreeEncoder = (tree) => varLenTypeEncoder(optionalEncoder(nodeEncoder), findLastNonBlankNodeIndex(tree) + 1)(tree);
    ratchetTreeDecoder = mapDecoder(varLenTypeDecoder(optionalDecoder(nodeDecoder)), extendRatchetTree);
  }
});

// ../../node_modules/ts-mls/dist/src/treeHash.js
async function treeHashRoot(tree, h, mutableTreeHashCache) {
  return treeHash(tree, rootFromNodeWidth(tree.length), h, mutableTreeHashCache);
}
async function treeHash(tree, subtreeIndex, h, mutableTreeHashCache) {
  if (mutableTreeHashCache !== void 0) {
    const cached = mutableTreeHashCache[subtreeIndex];
    if (cached !== void 0)
      return cached;
  }
  let result;
  if (isLeaf(subtreeIndex)) {
    const leafNode = tree[subtreeIndex];
    if (leafNode?.nodeType === nodeTypes.parent)
      throw new InternalError("Somehow found parent node in leaf position");
    const input = encode(leafNodeHashInputEncoder, {
      nodeType: nodeTypes.leaf,
      leafIndex: nodeToLeafIndex(subtreeIndex),
      leafNode: leafNode?.leaf
    });
    result = await h.digest(input);
  } else {
    const parentNode = tree[subtreeIndex];
    if (parentNode?.nodeType === nodeTypes.leaf)
      throw new InternalError("Somehow found leaf node in parent position");
    const leftHash = await treeHash(tree, left(subtreeIndex), h, mutableTreeHashCache);
    const rightHash = await treeHash(tree, right(subtreeIndex), h, mutableTreeHashCache);
    const input = {
      nodeType: nodeTypes.parent,
      parentNode: parentNode?.parent,
      leftHash,
      rightHash
    };
    result = await h.digest(encode(parentNodeHashInputEncoder, input));
  }
  if (mutableTreeHashCache !== void 0)
    mutableTreeHashCache[subtreeIndex] = result;
  return result;
}
var leafNodeHashInputEncoder, leafNodeHashInputDecoder, parentNodeHashInputEncoder, parentNodeHashInputDecoder, treeHashInputDecoder;
var init_treeHash = __esm({
  "../../node_modules/ts-mls/dist/src/treeHash.js"() {
    "use strict";
    init_number();
    init_optional();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_leafNode();
    init_mlsError();
    init_nodeType();
    init_parentNode();
    init_treemath();
    leafNodeHashInputEncoder = contramapBufferEncoders([nodeTypeEncoder, uint32Encoder, optionalEncoder(leafNodeEncoder)], (input) => [input.nodeType, input.leafIndex, input.leafNode]);
    leafNodeHashInputDecoder = mapDecoders([uint32Decoder, optionalDecoder(leafNodeDecoder)], (leafIndex, leafNode) => ({
      nodeType: nodeTypes.leaf,
      leafIndex,
      leafNode
    }));
    parentNodeHashInputEncoder = contramapBufferEncoders([nodeTypeEncoder, optionalEncoder(parentNodeEncoder), varLenDataEncoder, varLenDataEncoder], (input) => [input.nodeType, input.parentNode, input.leftHash, input.rightHash]);
    parentNodeHashInputDecoder = mapDecoders([optionalDecoder(parentNodeDecoder), varLenDataDecoder, varLenDataDecoder], (parentNode, leftHash, rightHash) => ({
      nodeType: nodeTypes.parent,
      parentNode,
      leftHash,
      rightHash
    }));
    treeHashInputDecoder = flatMapDecoder(nodeTypeDecoder, (nodeType) => {
      switch (nodeType) {
        case nodeTypes.leaf:
          return leafNodeHashInputDecoder;
        case nodeTypes.parent:
          return parentNodeHashInputDecoder;
      }
    });
  }
});

// ../../node_modules/ts-mls/dist/src/parentHash.js
async function verifyParentHashes(tree, h, mutableTreeHashCache) {
  let hasParent = false;
  for (let i = 0; i < tree.length; i++) {
    const cur = tree[i];
    if (cur !== void 0 && cur.nodeType === nodeTypes.parent) {
      hasParent = true;
      break;
    }
  }
  if (!hasParent)
    return true;
  const coverage = await parentHashCoverage(tree, h, mutableTreeHashCache);
  for (let i = 0; i < tree.length; i++) {
    const cur = tree[i];
    if (cur !== void 0 && cur.nodeType === nodeTypes.parent) {
      if ((coverage.get(i) ?? 0) !== 1)
        return false;
    }
  }
  return true;
}
async function parentHashCoverage(tree, h, mutableTreeHashCache) {
  const rootIndex = root(leafWidth(tree.length));
  const memo = /* @__PURE__ */ new Map();
  const memoedCalculate = (idx) => {
    let p = memo.get(idx);
    if (p === void 0) {
      p = calculateParentHash(tree, idx, h, mutableTreeHashCache);
      memo.set(idx, p);
    }
    return p;
  };
  const leafCovered = await Promise.all(tree.map(async (node, nodeIndex) => {
    const startIndex = toNodeIndex(nodeIndex);
    if (!isLeaf(startIndex) || node === void 0)
      return void 0;
    const covered = [];
    let currentIndex = startIndex;
    let currentNode = node;
    while (currentIndex !== rootIndex) {
      const [parentHash, parentHashNodeIndex] = await memoedCalculate(currentIndex);
      if (parentHashNodeIndex === void 0) {
        throw new InternalError("Reached root before completing parent hash coeverage");
      }
      const expectedParentHash = getParentHash(currentNode);
      if (expectedParentHash !== void 0 && constantTimeEqual(parentHash, expectedParentHash)) {
        covered.push(parentHashNodeIndex);
      } else {
        break;
      }
      currentIndex = parentHashNodeIndex;
      const nextNode = tree[currentIndex];
      if (nextNode === void 0)
        break;
      currentNode = nextNode;
    }
    return covered;
  }));
  const coverage = /* @__PURE__ */ new Map();
  for (const covered of leafCovered) {
    if (covered === void 0)
      continue;
    for (const idx of covered) {
      coverage.set(idx, (coverage.get(idx) ?? 0) + 1);
    }
  }
  return coverage;
}
function getParentHash(node) {
  if (node.nodeType === nodeTypes.parent)
    return node.parent.parentHash;
  else if (node.leaf.leafNodeSource === leafNodeSources.commit)
    return node.leaf.parentHash;
}
async function calculateParentHash(tree, nodeIndex, h, mutableTreeHashCache) {
  const rootIndex = root(leafWidth(tree.length));
  if (nodeIndex === rootIndex) {
    return [new Uint8Array(), void 0];
  }
  const parentNodeIndex = findFirstNonBlankAncestor(tree, nodeIndex);
  const parentNode = tree[parentNodeIndex];
  if (parentNodeIndex === rootIndex && parentNode === void 0) {
    return [new Uint8Array(), parentNodeIndex];
  }
  const siblingIndex = nodeIndex < parentNodeIndex ? right(parentNodeIndex) : left(parentNodeIndex);
  if (parentNode === void 0 || parentNode.nodeType === nodeTypes.leaf)
    throw new InternalError("Expected non-blank parent Node");
  const unmerged = parentNode.parent.unmergedLeaves;
  const originalSiblingTreeHash = unmerged.length === 0 ? await treeHash(tree, siblingIndex, h, mutableTreeHashCache) : await treeHash(removeLeaves(tree, unmerged), siblingIndex, h);
  const input = {
    encryptionKey: parentNode.parent.hpkePublicKey,
    parentHash: parentNode.parent.parentHash,
    originalSiblingTreeHash
  };
  return [await h.digest(encode(parentHashInputEncoder, input)), parentNodeIndex];
}
var parentHashInputEncoder, parentHashInputDecoder;
var init_parentHash = __esm({
  "../../node_modules/ts-mls/dist/src/parentHash.js"() {
    "use strict";
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_mlsError();
    init_ratchetTree();
    init_treeHash();
    init_treemath();
    init_nodeType();
    init_leafNodeSource();
    init_constantTimeCompare();
    parentHashInputEncoder = contramapBufferEncoders([varLenDataEncoder, varLenDataEncoder, varLenDataEncoder], (i) => [i.encryptionKey, i.parentHash, i.originalSiblingTreeHash]);
    parentHashInputDecoder = mapDecoders([varLenDataDecoder, varLenDataDecoder, varLenDataDecoder], (encryptionKey, parentHash, originalSiblingTreeHash) => ({
      encryptionKey,
      parentHash,
      originalSiblingTreeHash
    }));
  }
});

// ../../node_modules/ts-mls/dist/src/hpkeCiphertext.js
var hpkeCiphertextEncoder, hpkeCiphertextDecoder;
var init_hpkeCiphertext = __esm({
  "../../node_modules/ts-mls/dist/src/hpkeCiphertext.js"() {
    "use strict";
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    hpkeCiphertextEncoder = contramapBufferEncoders([varLenDataEncoder, varLenDataEncoder], (egs) => [egs.kemOutput, egs.ciphertext]);
    hpkeCiphertextDecoder = mapDecoders([varLenDataDecoder, varLenDataDecoder], (kemOutput, ciphertext) => ({ kemOutput, ciphertext }));
  }
});

// ../../node_modules/ts-mls/dist/src/updatePath.js
async function createUpdatePath(mutableTree, senderLeafIndex, groupContext, signaturePrivateKey, cs, mutableTreeHashCache, excludeNodes, patch) {
  const originalLeafNode = mutableTree[leafToNodeIndex(senderLeafIndex)];
  if (originalLeafNode === void 0 || originalLeafNode.nodeType === nodeTypes.parent)
    throw new InternalError("Expected non-blank leaf node");
  const pathSecret = cs.rng.randomBytes(cs.kdf.size);
  const leafNodeSecret = await deriveSecret(pathSecret, "node", cs.kdf);
  const leafKeypair = await cs.hpke.deriveKeyPair(leafNodeSecret);
  const fdp = filteredDirectPathAndCopathResolution(senderLeafIndex, mutableTree);
  blankStructuralDirectPath(mutableTree, senderLeafIndex);
  const excludeSet = new Set(excludeNodes);
  const ps = await applyInitialTreeUpdate(fdp, pathSecret, senderLeafIndex, mutableTree, cs, excludeSet);
  await insertParentHashes(fdp, mutableTree, cs, mutableTreeHashCache);
  const leafParentHash = await calculateParentHash(mutableTree, leafToNodeIndex(senderLeafIndex), cs.hash, mutableTreeHashCache);
  const updatedLeafNodeTbs = {
    leafNodeSource: leafNodeSources.commit,
    hpkePublicKey: await cs.hpke.exportPublicKey(leafKeypair.publicKey),
    extensions: patch?.extensions ?? originalLeafNode.leaf.extensions,
    capabilities: patch?.capabilities ?? originalLeafNode.leaf.capabilities,
    credential: patch?.credential ?? originalLeafNode.leaf.credential,
    signaturePublicKey: patch?.signatureKeyPair?.publicKey ?? originalLeafNode.leaf.signaturePublicKey,
    parentHash: leafParentHash[0],
    groupId: groupContext.groupId,
    leafIndex: senderLeafIndex
  };
  const signKey = patch?.signatureKeyPair?.signKey ?? signaturePrivateKey;
  const updatedLeafNode = await signLeafNodeCommit(updatedLeafNodeTbs, signKey, cs.signature);
  mutableTree[leafToNodeIndex(senderLeafIndex)] = {
    nodeType: nodeTypes.leaf,
    leaf: updatedLeafNode
  };
  const updatedTreeHash = await treeHashRoot(mutableTree, cs.hash, mutableTreeHashCache);
  const updatedGroupContext = {
    ...groupContext,
    treeHash: updatedTreeHash,
    epoch: groupContext.epoch + 1n
  };
  ps.pop();
  const pathSecrets = ps.reverse();
  const encrypt = encryptSecretsForPath(mutableTree, updatedGroupContext, cs);
  const updatePathNodes = await Promise.all(pathSecrets.map(encrypt));
  const updatePath = { leafNode: updatedLeafNode, nodes: updatePathNodes };
  return [mutableTree, updatePath, pathSecrets, leafKeypair.privateKey, updatedTreeHash];
}
function encryptSecretsForPath(updatedTree, updatedGroupContext, cs) {
  return async (pathSecret) => {
    const key = getHpkePublicKey(updatedTree[pathSecret.nodeIndex]);
    const encodedContext = encode(groupContextEncoder, updatedGroupContext);
    const encryptedPathSecret = new Array(pathSecret.sendTo.length);
    for (let start = 0; start < pathSecret.sendTo.length; start += HPKE_ENCRYPT_BATCH_SIZE) {
      const end = Math.min(start + HPKE_ENCRYPT_BATCH_SIZE, pathSecret.sendTo.length);
      const batch = await Promise.all(pathSecret.sendTo.slice(start, end).map(async (nodeIndex) => {
        const { ct, enc: enc2 } = await encryptWithLabel(await cs.hpke.importPublicKey(getHpkePublicKey(updatedTree[nodeIndex])), "UpdatePathNode", encodedContext, pathSecret.secret, cs.hpke);
        return { ciphertext: ct, kemOutput: enc2 };
      }));
      for (let j = 0; j < batch.length; j++)
        encryptedPathSecret[start + j] = batch[j];
    }
    return { hpkePublicKey: key, encryptedPathSecret };
  };
}
function blankStructuralDirectPath(mutableTree, senderLeafIndex) {
  const dp = directPath(leafToNodeIndex(senderLeafIndex), leafWidth(mutableTree.length));
  for (const nodeIndex of dp) {
    mutableTree[nodeIndex] = void 0;
  }
}
async function insertParentHashes(fdp, mutableTree, cs, mutableTreeHashCache) {
  for (let x = fdp.length - 1; x >= 0; x--) {
    const { nodeIndex } = fdp[x];
    const parentHash = await calculateParentHash(mutableTree, nodeIndex, cs.hash, mutableTreeHashCache);
    const currentNode = mutableTree[nodeIndex];
    if (currentNode === void 0 || currentNode.nodeType === nodeTypes.leaf)
      throw new InternalError("Expected non-blank parent node");
    const updatedNode = {
      nodeType: nodeTypes.parent,
      parent: { ...currentNode.parent, parentHash: parentHash[0] }
    };
    mutableTree[nodeIndex] = updatedNode;
  }
}
async function applyInitialTreeUpdate(fdp, pathSecret, senderLeafIndex, mutableTree, cs, excludeNodes = /* @__PURE__ */ new Set()) {
  let lastPathSecret = { secret: pathSecret, nodeIndex: leafToNodeIndex(senderLeafIndex), sendTo: new Array() };
  const pathSecrets = new Array(lastPathSecret);
  for (const [_i, { nodeIndex, resolution: resolution2 }] of fdp.entries()) {
    const nextPathSecret = await deriveSecret(lastPathSecret.secret, "path", cs.kdf);
    const nextNodeSecret = await deriveSecret(nextPathSecret, "node", cs.kdf);
    const { publicKey } = await cs.hpke.deriveKeyPair(nextNodeSecret);
    mutableTree[nodeIndex] = {
      nodeType: nodeTypes.parent,
      parent: {
        hpkePublicKey: await cs.hpke.exportPublicKey(publicKey),
        parentHash: new Uint8Array(),
        unmergedLeaves: []
      }
    };
    const sendTo = excludeNodes.size === 0 ? resolution2 : resolution2.filter((i) => !excludeNodes.has(i));
    lastPathSecret = { nodeIndex: toNodeIndex(nodeIndex), secret: nextPathSecret, sendTo };
    pathSecrets.unshift(lastPathSecret);
  }
  return pathSecrets;
}
async function applyUpdatePath(mutableTree, senderLeafIndex, path, h, mutableTreeHashCache, isExternal = false, excludeNodes = []) {
  if (!isExternal) {
    const leafToUpdate = mutableTree[leafToNodeIndex(senderLeafIndex)];
    if (leafToUpdate === void 0 || leafToUpdate.nodeType === nodeTypes.parent)
      throw new InternalError("Leaf node not defined or is parent");
    const leafNodePublicKeyNotNew = constantTimeEqual(leafToUpdate.leaf.hpkePublicKey, path.leafNode.hpkePublicKey);
    if (leafNodePublicKeyNotNew)
      throw new ValidationError("Public key in the LeafNode is the same as the committer's current leaf node");
  }
  const parentKeys = /* @__PURE__ */ new Set();
  for (const treeNode of mutableTree) {
    if (treeNode?.nodeType === nodeTypes.parent) {
      parentKeys.add(bytesToBase64(treeNode.parent.hpkePublicKey));
    }
  }
  const pathNodePublicKeysExistInTree = path.nodes.some((node) => parentKeys.has(bytesToBase64(node.hpkePublicKey)));
  if (pathNodePublicKeysExistInTree)
    throw new ValidationError("Public keys in the UpdatePath may not appear in a node of the new ratchet tree");
  const filteredPath = filteredDirectPathAndCopathResolution(senderLeafIndex, mutableTree);
  if (path.nodes.length !== filteredPath.length)
    throw new ValidationError("Invalid length of UpdatePath");
  const excludedNodes = new Set(excludeNodes);
  for (const [index, { resolution: resolution2 }] of filteredPath.entries()) {
    let expectedCount = 0;
    for (const node of resolution2) {
      if (!excludedNodes.has(node))
        expectedCount++;
    }
    if (path.nodes[index].encryptedPathSecret.length !== expectedCount) {
      throw new ValidationError("Encrypted path secret count does not match the copath resolution");
    }
  }
  const reverseFilteredDirectPath = filteredPath.map(({ nodeIndex }) => nodeIndex).reverse();
  blankStructuralDirectPath(mutableTree, senderLeafIndex);
  mutableTree[leafToNodeIndex(senderLeafIndex)] = { nodeType: nodeTypes.leaf, leaf: path.leafNode };
  const reverseUpdatePath = path.nodes.slice().reverse();
  for (const [level2, nodeIndex] of reverseFilteredDirectPath.entries()) {
    const parentHash = await calculateParentHash(mutableTree, nodeIndex, h, mutableTreeHashCache);
    mutableTree[nodeIndex] = {
      nodeType: nodeTypes.parent,
      parent: { hpkePublicKey: reverseUpdatePath[level2].hpkePublicKey, unmergedLeaves: [], parentHash: parentHash[0] }
    };
  }
  const leafParentHash = await calculateParentHash(mutableTree, leafToNodeIndex(senderLeafIndex), h, mutableTreeHashCache);
  if (!constantTimeEqual(leafParentHash[0], path.leafNode.parentHash))
    throw new ValidationError("Parent hash did not match the UpdatePath");
}
function firstCommonAncestor(tree, leafIndex, senderLeafIndex) {
  const fdp = filteredDirectPathAndCopathResolution(senderLeafIndex, tree);
  for (const { nodeIndex } of fdp) {
    if (isAncestor(leafToNodeIndex(leafIndex), nodeIndex, tree.length)) {
      return nodeIndex;
    }
  }
  throw new ValidationError("Could not find common ancestor");
}
function firstMatchAncestor(tree, leafIndex, senderLeafIndex, path) {
  const fdp = filteredDirectPathAndCopathResolution(senderLeafIndex, tree);
  for (const [n, { nodeIndex, resolution: resolution2 }] of fdp.entries()) {
    if (isAncestor(leafToNodeIndex(leafIndex), nodeIndex, tree.length)) {
      return { nodeIndex, resolution: resolution2, updateNode: path.nodes[n] };
    }
  }
  throw new ValidationError("Could not find common ancestor");
}
var updatePathNodeEncoder, updatePathNodeDecoder, updatePathEncoder, updatePathDecoder, HPKE_ENCRYPT_BATCH_SIZE;
var init_updatePath = __esm({
  "../../node_modules/ts-mls/dist/src/updatePath.js"() {
    "use strict";
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_hpke();
    init_kdf();
    init_groupContext();
    init_leafNode();
    init_leafNodeSource();
    init_parentHash();
    init_ratchetTree();
    init_nodeType();
    init_treeHash();
    init_treemath();
    init_constantTimeCompare();
    init_byteArray();
    init_hpkeCiphertext();
    init_mlsError();
    updatePathNodeEncoder = contramapBufferEncoders([varLenDataEncoder, varLenTypeEncoder(hpkeCiphertextEncoder)], (node) => [node.hpkePublicKey, node.encryptedPathSecret]);
    updatePathNodeDecoder = mapDecoders([varLenDataDecoder, varLenTypeDecoder(hpkeCiphertextDecoder)], (hpkePublicKey, encryptedPathSecret) => ({ hpkePublicKey, encryptedPathSecret }));
    updatePathEncoder = contramapBufferEncoders([leafNodeEncoder, varLenTypeEncoder(updatePathNodeEncoder)], (path) => [path.leafNode, path.nodes]);
    updatePathDecoder = mapDecoders([leafNodeCommitDecoder, varLenTypeDecoder(updatePathNodeDecoder)], (leafNode, nodes) => ({ leafNode, nodes }));
    HPKE_ENCRYPT_BATCH_SIZE = 512;
  }
});

// ../../node_modules/ts-mls/dist/src/commit.js
var commitEncoder, commitDecoder;
var init_commit = __esm({
  "../../node_modules/ts-mls/dist/src/commit.js"() {
    "use strict";
    init_optional();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_proposalOrRefType();
    init_updatePath();
    commitEncoder = contramapBufferEncoders([varLenTypeEncoder(proposalOrRefEncoder), optionalEncoder(updatePathEncoder)], (commit) => [commit.proposals, commit.path]);
    commitDecoder = mapDecoders([varLenTypeDecoder(proposalOrRefDecoder), optionalDecoder(updatePathDecoder)], (proposals, path) => ({ proposals, path }));
  }
});

// ../../node_modules/ts-mls/dist/src/contentType.js
var contentTypes, contentTypeEncoder, contentTypeDecoder;
var init_contentType = __esm({
  "../../node_modules/ts-mls/dist/src/contentType.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_enumHelpers();
    contentTypes = {
      application: 1,
      proposal: 2,
      commit: 3
    };
    contentTypeEncoder = uint8Encoder;
    contentTypeDecoder = mapDecoderOption(uint8Decoder, numberToEnum(contentTypes));
  }
});

// ../../node_modules/ts-mls/dist/src/wireformat.js
var wireformats, wireformatEncoder, wireformatDecoder;
var init_wireformat = __esm({
  "../../node_modules/ts-mls/dist/src/wireformat.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_enumHelpers();
    wireformats = {
      mls_public_message: 1,
      mls_private_message: 2,
      mls_welcome: 3,
      mls_group_info: 4,
      mls_key_package: 5
    };
    wireformatEncoder = uint16Encoder;
    wireformatDecoder = mapDecoderOption(uint16Decoder, numberToEnum(wireformats));
  }
});

// ../../node_modules/ts-mls/dist/src/sender.js
function getSenderLeafNodeIndex(sender) {
  return sender.senderType === senderTypes.member ? toLeafIndex(sender.leafIndex) : void 0;
}
function sampleCiphertext(cs, ciphertext) {
  return ciphertext.length < cs.kdf.size ? ciphertext : ciphertext.subarray(0, cs.kdf.size);
}
async function expandSenderDataKey(cs, senderDataSecret, ciphertext) {
  const ciphertextSample = sampleCiphertext(cs, ciphertext);
  const keyLength = cs.hpke.keyLength;
  return await expandWithLabel(senderDataSecret, "key", ciphertextSample, keyLength, cs.kdf);
}
async function expandSenderDataNonce(cs, senderDataSecret, ciphertext) {
  const ciphertextSample = sampleCiphertext(cs, ciphertext);
  const keyLength = cs.hpke.nonceLength;
  return await expandWithLabel(senderDataSecret, "nonce", ciphertextSample, keyLength, cs.kdf);
}
var senderTypes, senderTypeEncoder, senderTypeDecoder, senderEncoder, senderDecoder, reuseGuardEncoder, reuseGuardDecoder, senderDataEncoder, senderDataDecoder, senderDataAADEncoder, senderDataAADDecoder;
var init_sender = __esm({
  "../../node_modules/ts-mls/dist/src/sender.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_contentType();
    init_kdf();
    init_treemath();
    init_enumHelpers();
    senderTypes = {
      member: 1,
      external: 2,
      new_member_proposal: 3,
      new_member_commit: 4
    };
    senderTypeEncoder = uint8Encoder;
    senderTypeDecoder = mapDecoderOption(uint8Decoder, numberToEnum(senderTypes));
    senderEncoder = (s) => {
      switch (s.senderType) {
        case senderTypes.member:
          return contramapBufferEncoders([senderTypeEncoder, uint32Encoder], (s2) => [s2.senderType, s2.leafIndex])(s);
        case senderTypes.external:
          return contramapBufferEncoders([senderTypeEncoder, uint32Encoder], (s2) => [s2.senderType, s2.senderIndex])(s);
        case senderTypes.new_member_proposal:
        case senderTypes.new_member_commit:
          return senderTypeEncoder(s.senderType);
      }
    };
    senderDecoder = flatMapDecoder(senderTypeDecoder, (senderType) => {
      switch (senderType) {
        case senderTypes.member:
          return mapDecoder(uint32Decoder, (leafIndex) => ({
            senderType,
            leafIndex
          }));
        case senderTypes.external:
          return mapDecoder(uint32Decoder, (senderIndex) => ({
            senderType,
            senderIndex
          }));
        case senderTypes.new_member_proposal:
          return mapDecoder(() => [void 0, 0], () => ({
            senderType
          }));
        case senderTypes.new_member_commit:
          return mapDecoder(() => [void 0, 0], () => ({
            senderType
          }));
      }
    });
    reuseGuardEncoder = (g) => [
      4,
      (offset, buffer) => {
        const view = new Uint8Array(buffer, offset, 4);
        view.set(g, 0);
      }
    ];
    reuseGuardDecoder = (b, offset) => {
      if (offset + 4 > b.length)
        return void 0;
      return [b.subarray(offset, offset + 4), 4];
    };
    senderDataEncoder = contramapBufferEncoders([uint32Encoder, uint32Encoder, reuseGuardEncoder], (s) => [s.leafIndex, s.generation, s.reuseGuard]);
    senderDataDecoder = mapDecoders([uint32Decoder, uint32Decoder, reuseGuardDecoder], (leafIndex, generation, reuseGuard) => ({
      leafIndex,
      generation,
      reuseGuard
    }));
    senderDataAADEncoder = contramapBufferEncoders([varLenDataEncoder, uint64Encoder, contentTypeEncoder], (aad) => [aad.groupId, aad.epoch, aad.contentType]);
    senderDataAADDecoder = mapDecoders([varLenDataDecoder, uint64Decoder, contentTypeDecoder], (groupId, epoch, contentType) => ({
      groupId,
      epoch,
      contentType
    }));
  }
});

// ../../node_modules/ts-mls/dist/src/framedContent.js
function toTbs2(content, wireformat, context2) {
  return { protocolVersion: context2.version, wireformat, content, senderType: content.sender.senderType, context: context2 };
}
function framedContentAuthDataDecoder(contentType) {
  switch (contentType) {
    case contentTypes.commit:
      return mapDecoders([varLenDataDecoder, framedContentAuthDataCommitDecoder], (signature, commitData) => ({
        signature,
        ...commitData
      }));
    case contentTypes.application:
    case contentTypes.proposal:
      return mapDecoder(varLenDataDecoder, (signature) => ({
        signature,
        contentType
      }));
  }
}
async function verifyFramedContentSignature(signKey, wireformat, content, auth, context2, s) {
  return verifyWithLabel(signKey, "FramedContentTBS", encode(framedContentTBSEncoder, toTbs2(content, wireformat, context2)), auth.signature, s);
}
function signFramedContentTBS(signKey, tbs, s) {
  return signWithLabel(signKey, "FramedContentTBS", encode(framedContentTBSEncoder, tbs), s);
}
async function signFramedContentApplicationOrProposal(signKey, tbs, cs) {
  const signature = await signFramedContentTBS(signKey, tbs, cs.signature);
  return {
    contentType: tbs.content.contentType,
    signature
  };
}
function createConfirmationTag(confirmationKey, confirmedTranscriptHash, h) {
  return h.mac(confirmationKey, confirmedTranscriptHash);
}
function verifyConfirmationTag(confirmationKey, tag, confirmedTranscriptHash, h) {
  return h.verifyMac(confirmationKey, tag, confirmedTranscriptHash);
}
async function createContentCommitSignature(groupContext, wireformat, c, sender, authenticatedData, signKey, s) {
  const tbs = {
    protocolVersion: groupContext.version,
    wireformat: wireformats[wireformat],
    content: {
      contentType: contentTypes.commit,
      commit: c,
      groupId: groupContext.groupId,
      epoch: groupContext.epoch,
      sender,
      authenticatedData
    },
    senderType: sender.senderType,
    context: groupContext
  };
  const signature = await signFramedContentTBS(signKey, tbs, s);
  return { framedContent: tbs.content, signature };
}
var framedContentApplicationDataEncoder, framedContentProposalDataEncoder, framedContentCommitDataEncoder, framedContentInfoEncoder, framedContentApplicationDataDecoder, framedContentProposalDataDecoder, framedContentCommitDataDecoder, framedContentInfoDecoder, framedContentEncoder, framedContentDecoder, senderInfoEncoder, framedContentTBSEncoder, encodeFramedContentAuthDataContent, encodeFramedContentAuthDataCommit, framedContentAuthDataEncoder, framedContentAuthDataCommitDecoder;
var init_framedContent = __esm({
  "../../node_modules/ts-mls/dist/src/framedContent.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_commit();
    init_contentType();
    init_signature();
    init_groupContext();
    init_wireformat();
    init_proposal();
    init_protocolVersion();
    init_sender();
    init_sender();
    framedContentApplicationDataEncoder = contramapBufferEncoders([contentTypeEncoder, varLenDataEncoder], (f) => [f.contentType, f.applicationData]);
    framedContentProposalDataEncoder = contramapBufferEncoders([contentTypeEncoder, proposalEncoder], (f) => [f.contentType, f.proposal]);
    framedContentCommitDataEncoder = contramapBufferEncoders([contentTypeEncoder, commitEncoder], (f) => [f.contentType, f.commit]);
    framedContentInfoEncoder = (fc) => {
      switch (fc.contentType) {
        case contentTypes.application:
          return framedContentApplicationDataEncoder(fc);
        case contentTypes.proposal:
          return framedContentProposalDataEncoder(fc);
        case contentTypes.commit:
          return framedContentCommitDataEncoder(fc);
      }
    };
    framedContentApplicationDataDecoder = mapDecoder(varLenDataDecoder, (applicationData) => ({ contentType: contentTypes.application, applicationData }));
    framedContentProposalDataDecoder = mapDecoder(proposalDecoder, (proposal) => ({ contentType: contentTypes.proposal, proposal }));
    framedContentCommitDataDecoder = mapDecoder(commitDecoder, (commit) => ({
      contentType: contentTypes.commit,
      commit
    }));
    framedContentInfoDecoder = flatMapDecoder(contentTypeDecoder, (contentType) => {
      switch (contentType) {
        case contentTypes.application:
          return framedContentApplicationDataDecoder;
        case contentTypes.proposal:
          return framedContentProposalDataDecoder;
        case contentTypes.commit:
          return framedContentCommitDataDecoder;
      }
    });
    framedContentEncoder = contramapBufferEncoders([varLenDataEncoder, uint64Encoder, senderEncoder, varLenDataEncoder, framedContentInfoEncoder], (fc) => [fc.groupId, fc.epoch, fc.sender, fc.authenticatedData, fc]);
    framedContentDecoder = mapDecoders([varLenDataDecoder, uint64Decoder, senderDecoder, varLenDataDecoder, framedContentInfoDecoder], (groupId, epoch, sender, authenticatedData, info) => ({
      groupId,
      epoch,
      sender,
      authenticatedData,
      ...info
    }));
    senderInfoEncoder = (info) => {
      switch (info.senderType) {
        case senderTypes.member:
        case senderTypes.new_member_commit:
          return groupContextEncoder(info.context);
        case senderTypes.external:
        case senderTypes.new_member_proposal:
          return encVoid;
      }
    };
    framedContentTBSEncoder = contramapBufferEncoders([protocolVersionEncoder, wireformatEncoder, framedContentEncoder, senderInfoEncoder], (f) => [f.protocolVersion, f.wireformat, f.content, f]);
    encodeFramedContentAuthDataContent = (authData) => {
      switch (authData.contentType) {
        case contentTypes.commit:
          return encodeFramedContentAuthDataCommit(authData);
        case contentTypes.application:
        case contentTypes.proposal:
          return encVoid;
      }
    };
    encodeFramedContentAuthDataCommit = contramapBufferEncoder(varLenDataEncoder, (data) => data.confirmationTag);
    framedContentAuthDataEncoder = contramapBufferEncoders([varLenDataEncoder, encodeFramedContentAuthDataContent], (d) => [d.signature, d]);
    framedContentAuthDataCommitDecoder = mapDecoder(varLenDataDecoder, (confirmationTag) => ({
      contentType: contentTypes.commit,
      confirmationTag
    }));
  }
});

// ../../node_modules/ts-mls/dist/src/authenticatedContent.js
function createMembershipTag(membershipKey, tbm, h) {
  return h.mac(membershipKey, encode(authenticatedContentTBMEncoder, tbm));
}
function verifyMembershipTag(membershipKey, tbm, tag, h) {
  return h.verifyMac(membershipKey, tag, encode(authenticatedContentTBMEncoder, tbm));
}
function makeProposalRef(proposal, h) {
  return refhash("MLS 1.0 Proposal Reference", encode(authenticatedContentEncoder, proposal), h);
}
var authenticatedContentEncoder, authenticatedContentDecoder, authenticatedContentTBMEncoder;
var init_authenticatedContent = __esm({
  "../../node_modules/ts-mls/dist/src/authenticatedContent.js"() {
    "use strict";
    init_tlsDecoder();
    init_tlsEncoder();
    init_hash();
    init_framedContent();
    init_wireformat();
    authenticatedContentEncoder = contramapBufferEncoders([wireformatEncoder, framedContentEncoder, framedContentAuthDataEncoder], (a) => [a.wireformat, a.content, a.auth]);
    authenticatedContentDecoder = mapDecoders([
      wireformatDecoder,
      flatMapDecoder(framedContentDecoder, (content) => {
        return mapDecoder(framedContentAuthDataDecoder(content.contentType), (auth) => ({ content, auth }));
      })
    ], (wireformat, contentAuth) => ({
      wireformat,
      ...contentAuth
    }));
    authenticatedContentTBMEncoder = contramapBufferEncoders([framedContentTBSEncoder, framedContentAuthDataEncoder], (t) => [t.contentTbs, t.auth]);
  }
});

// ../../node_modules/ts-mls/dist/src/groupInfo.js
function ratchetTreeFromExtension(info) {
  const treeExtension = findExtension(defaultExtensionTypes.ratchet_tree, info.extensions);
  if (treeExtension !== void 0) {
    const tree = ratchetTreeDecoder(treeExtension, 0);
    if (tree === void 0)
      throw new CodecError("Could not decode RatchetTree");
    return tree[0];
  }
}
async function signGroupInfo(tbs, privateKey, s) {
  const signature = await signWithLabel(privateKey, "GroupInfoTBS", encode(groupInfoTBSEncoder, tbs), s);
  return { ...tbs, signature };
}
function verifyGroupInfoSignature(gi, publicKey, s) {
  return verifyWithLabel(publicKey, "GroupInfoTBS", encode(groupInfoTBSEncoder, gi), gi.signature, s);
}
async function verifyGroupInfoConfirmationTag(gi, joinerSecret, pskSecret, cs) {
  const epochSecret = await extractEpochSecret(gi.groupContext, joinerSecret, cs.kdf, pskSecret);
  const key = await deriveSecret(epochSecret, "confirm", cs.kdf);
  return cs.hash.verifyMac(key, gi.confirmationTag, gi.groupContext.confirmedTranscriptHash);
}
async function extractWelcomeSecret(joinerSecret, pskSecret, kdf) {
  return deriveSecret(await kdf.extract(joinerSecret, pskSecret), "welcome", kdf);
}
var groupInfoTBSEncoder, groupInfoTBSDecoder, groupInfoEncoder, groupInfoDecoder;
var init_groupInfo = __esm({
  "../../node_modules/ts-mls/dist/src/groupInfo.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_kdf();
    init_signature();
    init_extension();
    init_groupContext();
    init_ratchetTree();
    init_defaultExtensionType();
    init_mlsError();
    groupInfoTBSEncoder = contramapBufferEncoders([groupContextEncoder, varLenTypeEncoder(extensionEncoder), varLenDataEncoder, uint32Encoder], (g) => [g.groupContext, g.extensions, g.confirmationTag, g.signer]);
    groupInfoTBSDecoder = mapDecoders([groupContextDecoder, varLenTypeDecoder(groupInfoExtensionDecoder), varLenDataDecoder, uint32Decoder], (groupContext, extensions, confirmationTag, signer) => ({
      groupContext,
      extensions,
      confirmationTag,
      signer
    }));
    groupInfoEncoder = contramapBufferEncoders([groupInfoTBSEncoder, varLenDataEncoder], (g) => [g, g.signature]);
    groupInfoDecoder = mapDecoders([groupInfoTBSDecoder, varLenDataDecoder], (tbs, signature) => ({
      ...tbs,
      signature
    }));
  }
});

// ../../node_modules/ts-mls/dist/src/keySchedule.js
async function deriveKeySchedule(joinerSecret, pskSecret, groupContext, kdf) {
  const epochSecret = await extractEpochSecret(groupContext, joinerSecret, kdf, pskSecret);
  const encryptionSecret = await deriveSecret(epochSecret, "encryption", kdf);
  const keySchedule = await initializeKeySchedule(epochSecret, kdf);
  return [keySchedule, encryptionSecret];
}
async function initializeKeySchedule(epochSecret, kdf) {
  const newInitSecret = await deriveSecret(epochSecret, "init", kdf);
  const senderDataSecret = await deriveSecret(epochSecret, "sender data", kdf);
  const exporterSecret = await deriveSecret(epochSecret, "exporter", kdf);
  const externalSecret = await deriveSecret(epochSecret, "external", kdf);
  const confirmationKey = await deriveSecret(epochSecret, "confirm", kdf);
  const membershipKey = await deriveSecret(epochSecret, "membership", kdf);
  const resumptionPsk = await deriveSecret(epochSecret, "resumption", kdf);
  const epochAuthenticator = await deriveSecret(epochSecret, "authentication", kdf);
  const newKeySchedule = {
    initSecret: newInitSecret,
    senderDataSecret,
    exporterSecret,
    externalSecret,
    confirmationKey,
    membershipKey,
    resumptionPsk,
    epochAuthenticator
  };
  return newKeySchedule;
}
async function initializeEpoch(initSecret, commitSecret, groupContext, pskSecret, kdf) {
  const joinerSecret = await extractJoinerSecret(groupContext, initSecret, commitSecret, kdf);
  const welcomeSecret = await extractWelcomeSecret(joinerSecret, pskSecret, kdf);
  const [newKeySchedule, encryptionSecret] = await deriveKeySchedule(joinerSecret, pskSecret, groupContext, kdf);
  return { welcomeSecret, joinerSecret, encryptionSecret, keySchedule: newKeySchedule };
}
var keyScheduleEncoder, keyScheduleDecoder;
var init_keySchedule = __esm({
  "../../node_modules/ts-mls/dist/src/keySchedule.js"() {
    "use strict";
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_kdf();
    init_groupContext();
    init_groupInfo();
    keyScheduleEncoder = contramapBufferEncoders([
      varLenDataEncoder,
      varLenDataEncoder,
      varLenDataEncoder,
      varLenDataEncoder,
      varLenDataEncoder,
      varLenDataEncoder,
      varLenDataEncoder,
      varLenDataEncoder
    ], (ks) => [
      ks.senderDataSecret,
      ks.exporterSecret,
      ks.externalSecret,
      ks.confirmationKey,
      ks.membershipKey,
      ks.resumptionPsk,
      ks.epochAuthenticator,
      ks.initSecret
    ]);
    keyScheduleDecoder = mapDecoders([
      varLenDataDecoder,
      varLenDataDecoder,
      varLenDataDecoder,
      varLenDataDecoder,
      varLenDataDecoder,
      varLenDataDecoder,
      varLenDataDecoder,
      varLenDataDecoder
    ], (senderDataSecret, exporterSecret, externalSecret, confirmationKey, membershipKey, resumptionPsk, epochAuthenticator, initSecret) => ({
      senderDataSecret,
      exporterSecret,
      externalSecret,
      confirmationKey,
      membershipKey,
      resumptionPsk,
      epochAuthenticator,
      initSecret
    }));
  }
});

// ../../node_modules/ts-mls/dist/src/secretTree.js
function appendSecretTreeValues(tree, out) {
  for (const node of Object.values(tree.leafNodes)) {
    out.push(node.application.secret);
    out.push(node.handshake.secret);
    for (const gen of Object.values(node.application.unusedGenerations)) {
      out.push(gen.key, gen.nonce);
    }
    for (const gen of Object.values(node.handshake.unusedGenerations)) {
      out.push(gen.key, gen.nonce);
    }
  }
  for (const node of Object.values(tree.intermediateNodes)) {
    out.push(node);
  }
}
async function deriveLeafSecret(leafIndex, secretTree, kdf) {
  const targetNodeIndex = leafToNodeIndex(leafIndex);
  const rootIndex = root(secretTree.leafWidth);
  const updatedIntermediateNodes = { ...secretTree.intermediateNodes };
  const consumed = new Array();
  const pathFromLeaf = [];
  let current = targetNodeIndex;
  while (current !== rootIndex) {
    pathFromLeaf.push(current);
    current = parent(current, secretTree.leafWidth);
  }
  pathFromLeaf.push(rootIndex);
  let startIndex = pathFromLeaf.length - 1;
  while (startIndex >= 0 && updatedIntermediateNodes[pathFromLeaf[startIndex]] === void 0) {
    startIndex--;
  }
  if (startIndex < 0) {
    throw new InternalError("No intermediate nodes found in path from leaf to root");
  }
  current = pathFromLeaf[startIndex];
  while (current !== targetNodeIndex) {
    const l = left(current);
    const r = right(current);
    const nextNodeIndex = targetNodeIndex < current ? l : r;
    const currentSecret = updatedIntermediateNodes[current];
    const leftSecret = await expandWithLabel(currentSecret, "tree", _leftBytes, kdf.size, kdf);
    const rightSecret = await expandWithLabel(currentSecret, "tree", _rightBytes, kdf.size, kdf);
    updatedIntermediateNodes[l] = leftSecret;
    updatedIntermediateNodes[r] = rightSecret;
    consumed.push(currentSecret);
    delete updatedIntermediateNodes[current];
    current = nextNodeIndex;
  }
  return { secret: updatedIntermediateNodes[targetNodeIndex], updatedIntermediateNodes, consumed };
}
function createSecretTree(leafWidth2, encryptionSecret) {
  const rootIndex = root(leafWidth2);
  return {
    leafWidth: leafWidth2,
    intermediateNodes: {
      [rootIndex]: encryptionSecret
    },
    leafNodes: {}
  };
}
async function deriveNonce(secret, generation, cs) {
  return await deriveTreeSecret(secret, "nonce", generation, cs.hpke.nonceLength, cs.kdf);
}
async function deriveKey(secret, generation, cs) {
  return await deriveTreeSecret(secret, "key", generation, cs.hpke.keyLength, cs.kdf);
}
async function ratchetUntil(current, desiredGen, config, cs) {
  const generationDifference = desiredGen - current.generation;
  if (generationDifference > config.maximumForwardRatchetSteps)
    throw new ValidationError("Desired generation too far in the future");
  const consumed = [];
  let result = { ...current };
  for (let i = 0; i < generationDifference; i++) {
    const nextSecret = await deriveTreeSecret(result.secret, "secret", result.generation, cs.kdf.size, cs.kdf);
    const keyAndNonce = await createKeyAndNonce(result.secret, result.generation, cs);
    const [updated, old] = updateUnusedGenerations(result, keyAndNonce, config.retainKeysForGenerations);
    consumed.push(result.secret, ...old);
    result = {
      secret: nextSecret,
      generation: result.generation + 1,
      unusedGenerations: updated
    };
  }
  return [result, consumed];
}
function updateUnusedGenerations(s, keyAndNonce, retainGenerationsMax) {
  const withNew = { ...s.unusedGenerations, [s.generation]: keyAndNonce };
  const generations = Object.keys(withNew);
  const result = generations.length >= retainGenerationsMax ? removeOldGenerations(withNew, retainGenerationsMax) : [withNew, []];
  return result;
}
function removeOldGenerations(unusedGenerations, max) {
  const generations = Object.keys(unusedGenerations).map(Number).sort((a, b) => a - b);
  const cutoff = generations.length - max;
  const consumed = new Array();
  const record = {};
  for (const [n, gen] of generations.entries()) {
    const value = unusedGenerations[gen];
    if (n < cutoff) {
      consumed.push(value.key, value.nonce);
    } else {
      record[gen] = value;
    }
  }
  return [record, consumed];
}
function applyReuseGuard(baseNonce, reuseGuard) {
  const nonce = baseNonce.slice();
  if (nonce.length >= 4 && reuseGuard.length >= 4) {
    for (let i = 0; i < 4; i++) {
      nonce[i] ^= reuseGuard[i];
    }
  } else
    throw new ValidationError("Reuse guard or nonce incorrect length");
  return nonce;
}
async function ratchetToGeneration(tree, senderData, contentType, config, cs) {
  const index = toLeafIndex(senderData.leafIndex);
  const nodeIndex = leafToNodeIndex(index);
  const [updatedTree, consumedSecrets] = await updateTreeWithLeafSecret(tree, index, nodeIndex, cs);
  const node = updatedTree.leafNodes[nodeIndex];
  const ratchet = ratchetForContentType(node, contentType);
  if (ratchet.generation > senderData.generation) {
    const desired = ratchet.unusedGenerations[senderData.generation];
    if (desired !== void 0) {
      const { [senderData.generation]: _, ...removedDesiredGen } = ratchet.unusedGenerations;
      const ratchetState = { ...ratchet, unusedGenerations: removedDesiredGen };
      return createRatchetResultWithKeys(node, nodeIndex, desired, senderData.generation, senderData.reuseGuard, updatedTree, contentType, consumedSecrets, ratchetState);
    }
    throw new ValidationError("Desired gen in the past");
  }
  const [currentSecret, consumed] = await ratchetUntil(ratchetForContentType(node, contentType), senderData.generation, config, cs);
  return createRatchetResult(node, index, currentSecret, senderData.reuseGuard, updatedTree, contentType, [...consumed, ...consumedSecrets], cs);
}
async function consumeRatchet(tree, index, contentType, cs) {
  const nodeIndex = leafToNodeIndex(index);
  const [updatedTree, consumedSecrets] = await updateTreeWithLeafSecret(tree, index, nodeIndex, cs);
  const node = updatedTree.leafNodes[nodeIndex];
  const currentSecret = ratchetForContentType(node, contentType);
  const reuseGuard = cs.rng.randomBytes(4);
  return createRatchetResult(node, index, currentSecret, reuseGuard, updatedTree, contentType, consumedSecrets, cs);
}
async function updateTreeWithLeafSecret(tree, index, nodeIndex, cs) {
  const existingNode = tree.leafNodes[nodeIndex];
  if (existingNode === void 0) {
    const { secret: leafSecret, updatedIntermediateNodes, consumed } = await deriveLeafSecret(index, tree, cs.kdf);
    const application = await createRatchetRoot(leafSecret, "application", cs.kdf);
    const handshake = await createRatchetRoot(leafSecret, "handshake", cs.kdf);
    const { [nodeIndex]: _, ...remainingIntermediateNodes } = updatedIntermediateNodes;
    return [
      {
        ...tree,
        intermediateNodes: remainingIntermediateNodes,
        leafNodes: { ...tree.leafNodes, [nodeIndex]: { handshake, application } }
      },
      [...consumed, leafSecret]
    ];
  } else {
    return [tree, []];
  }
}
async function createRatchetResult(node, index, currentSecret, reuseGuard, tree, contentType, consumed, cs) {
  const nextSecret = await deriveTreeSecret(currentSecret.secret, "secret", currentSecret.generation, cs.kdf.size, cs.kdf);
  const ratchetState = { ...currentSecret, secret: nextSecret, generation: currentSecret.generation + 1 };
  return createRatchetResultWithKeys(node, leafToNodeIndex(index), await createKeyAndNonce(currentSecret.secret, currentSecret.generation, cs), currentSecret.generation, reuseGuard, tree, contentType, [...consumed, currentSecret.secret], ratchetState);
}
function createRatchetResultWithKeys(node, index, keys, generation, reuseGuard, tree, contentType, consumed, ratchetState) {
  const { key } = keys;
  const nonce = applyReuseGuard(keys.nonce, reuseGuard);
  const newNode = contentType === contentTypes.application ? { ...node, application: ratchetState } : { ...node, handshake: ratchetState };
  const newTree = {
    ...tree,
    leafNodes: { ...tree.leafNodes, [index]: newNode }
  };
  return {
    generation,
    reuseGuard,
    nonce,
    key,
    newTree,
    consumed: [...consumed, key, keys.nonce, nonce]
  };
}
async function createKeyAndNonce(secret, generation, cs) {
  const key = await deriveKey(secret, generation, cs);
  const nonce = await deriveNonce(secret, generation, cs);
  return { nonce, key };
}
function ratchetForContentType(node, contentType) {
  switch (contentType) {
    case contentTypes.application:
      return node.application;
    case contentTypes.proposal:
      return node.handshake;
    case contentTypes.commit:
      return node.handshake;
  }
}
async function createRatchetRoot(node, label, kdf) {
  const secret = await expandWithLabel(node, label, new Uint8Array(), kdf.size, kdf);
  return { secret, generation: 0, unusedGenerations: {} };
}
var _leftBytes, _rightBytes, keyAndNonceEncoder, keyAndNonceDecoder, generationSecretEncoder, generationSecretDecoder, secretTreeNodeEncoder, secretTreeNodeDecoder, secretTreeEncoder, secretTreeDecoder;
var init_secretTree = __esm({
  "../../node_modules/ts-mls/dist/src/secretTree.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_contentType();
    init_kdf();
    init_mlsError();
    init_treemath();
    _leftBytes = new TextEncoder().encode("left");
    _rightBytes = new TextEncoder().encode("right");
    keyAndNonceEncoder = contramapBufferEncoders([varLenDataEncoder, varLenDataEncoder], ({ key, nonce }) => [key, nonce]);
    keyAndNonceDecoder = mapDecoders([varLenDataDecoder, varLenDataDecoder], (key, nonce) => ({
      key,
      nonce
    }));
    generationSecretEncoder = contramapBufferEncoders([varLenDataEncoder, uint32Encoder, numberRecordEncoder(uint32Encoder, keyAndNonceEncoder)], (gs) => [gs.secret, gs.generation, gs.unusedGenerations]);
    generationSecretDecoder = mapDecoders([varLenDataDecoder, uint32Decoder, numberRecordDecoder(uint32Decoder, keyAndNonceDecoder)], (secret, generation, unusedGenerations) => ({
      secret,
      generation,
      unusedGenerations
    }));
    secretTreeNodeEncoder = contramapBufferEncoders([generationSecretEncoder, generationSecretEncoder], (node) => [node.handshake, node.application]);
    secretTreeNodeDecoder = mapDecoders([generationSecretDecoder, generationSecretDecoder], (handshake, application) => ({
      handshake,
      application
    }));
    secretTreeEncoder = contramapBufferEncoders([
      uint32Encoder,
      numberRecordEncoder(uint32Encoder, varLenDataEncoder),
      numberRecordEncoder(uint32Encoder, secretTreeNodeEncoder)
    ], (st) => [st.leafWidth, st.intermediateNodes, st.leafNodes]);
    secretTreeDecoder = mapDecoders([
      uint32Decoder,
      numberRecordDecoder(uint32Decoder, varLenDataDecoder),
      numberRecordDecoder(uint32Decoder, secretTreeNodeDecoder)
    ], (leafWidth2, intermediateNodes, leafNodes) => ({ leafWidth: leafWidth2, intermediateNodes, leafNodes }));
  }
});

// ../../node_modules/ts-mls/dist/src/transcriptHash.js
function createConfirmedHash(interimTranscriptHash, input, hash) {
  const [len, write] = confirmedTranscriptHashInputEncoder(input);
  const buf = new ArrayBuffer(interimTranscriptHash.byteLength + len);
  const arr = new Uint8Array(buf);
  arr.set(interimTranscriptHash, 0);
  write(interimTranscriptHash.byteLength, buf);
  return hash.digest(arr);
}
function createInterimHash(confirmedHash, confirmationTag, hash) {
  const [len, write] = varLenDataEncoder(confirmationTag);
  const buf = new ArrayBuffer(confirmedHash.byteLength + len);
  const arr = new Uint8Array(buf);
  arr.set(confirmedHash, 0);
  write(confirmedHash.byteLength, buf);
  return hash.digest(arr);
}
var confirmedTranscriptHashInputEncoder, confirmedTranscriptHashInputDecoder;
var init_transcriptHash = __esm({
  "../../node_modules/ts-mls/dist/src/transcriptHash.js"() {
    "use strict";
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_framedContent();
    init_wireformat();
    init_contentType();
    confirmedTranscriptHashInputEncoder = contramapBufferEncoders([wireformatEncoder, framedContentEncoder, varLenDataEncoder], (input) => [input.wireformat, input.content, input.signature]);
    confirmedTranscriptHashInputDecoder = mapDecodersOption([wireformatDecoder, framedContentDecoder, varLenDataDecoder], (wireformat, content, signature) => {
      if (content.contentType === contentTypes.commit)
        return {
          wireformat,
          content,
          signature
        };
      else
        return void 0;
    });
  }
});

// ../../node_modules/ts-mls/dist/src/pathSecrets.js
function pathToPathSecrets(pathSecrets) {
  return pathSecrets.reduce((acc, cur) => ({
    ...acc,
    [cur.nodeIndex]: cur.secret
  }), {});
}
async function getCommitSecret(tree, nodeIndex, pathSecret, kdf) {
  return (await derivePathSecrets(tree, nodeIndex, pathSecret, kdf)).commitSecret;
}
async function pathToRoot(tree, nodeIndex, pathSecret, kdf) {
  return (await derivePathSecrets(tree, nodeIndex, pathSecret, kdf)).pathSecrets;
}
async function derivePathSecrets(tree, nodeIndex, pathSecret, kdf) {
  const pathSecrets = { [nodeIndex]: pathSecret };
  let lastPathSecret = pathSecret;
  for (const ancestor of directPath(nodeIndex, leafWidth(tree.length))) {
    if (tree[ancestor] === void 0)
      continue;
    lastPathSecret = await deriveSecret(lastPathSecret, "path", kdf);
    pathSecrets[ancestor] = lastPathSecret;
  }
  return { pathSecrets, commitSecret: await deriveSecret(lastPathSecret, "path", kdf) };
}
var init_pathSecrets = __esm({
  "../../node_modules/ts-mls/dist/src/pathSecrets.js"() {
    "use strict";
    init_kdf();
    init_treemath();
  }
});

// ../../node_modules/ts-mls/dist/src/privateKeyPath.js
function mergePrivateKeyPaths(a, b) {
  return { ...a, privateKeys: { ...a.privateKeys, ...b.privateKeys } };
}
function updateLeafKey(path, newKey) {
  return { ...path, privateKeys: { ...path.privateKeys, [leafToNodeIndex(toLeafIndex(path.leafIndex))]: newKey } };
}
async function toPrivateKeyPath(pathSecrets, leafIndex, cs, tree) {
  const asArray = await Promise.all(Object.entries(pathSecrets).map(async ([nodeIndex, pathSecret]) => {
    const nodeSecret = await deriveSecret(pathSecret, "node", cs.kdf);
    const { privateKey, publicKey } = await cs.hpke.deriveKeyPair(nodeSecret);
    const node = tree[Number(nodeIndex)];
    if (node === void 0 || !constantTimeEqual(await cs.hpke.exportPublicKey(publicKey), getHpkePublicKey(node))) {
      throw new CryptoVerificationError("Derived public key does not match the ratchet tree");
    }
    return [Number(nodeIndex), await cs.hpke.exportPrivateKey(privateKey)];
  }));
  const privateKeys = Object.fromEntries(asArray);
  return { leafIndex, privateKeys };
}
var privateKeyPathEncoder, privateKeyPathDecoder;
var init_privateKeyPath = __esm({
  "../../node_modules/ts-mls/dist/src/privateKeyPath.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_kdf();
    init_mlsError();
    init_ratchetTree();
    init_treemath();
    init_constantTimeCompare();
    privateKeyPathEncoder = contramapBufferEncoders([uint32Encoder, numberRecordEncoder(uint32Encoder, varLenDataEncoder)], (pkp) => [pkp.leafIndex, pkp.privateKeys]);
    privateKeyPathDecoder = mapDecoders([uint32Decoder, numberRecordDecoder(uint32Decoder, varLenDataDecoder)], (leafIndex, privateKeys) => ({
      leafIndex,
      privateKeys
    }));
  }
});

// ../../node_modules/ts-mls/dist/src/unappliedProposals.js
function addUnappliedProposal(ref, proposals, proposal, senderLeafIndex) {
  const r = bytesToBase64(ref);
  return {
    ...proposals,
    [r]: { proposal, senderLeafIndex }
  };
}
var proposalWithSenderEncoder, proposalWithSenderDecoder, unappliedProposalsEncoder, unappliedProposalsDecoder;
var init_unappliedProposals = __esm({
  "../../node_modules/ts-mls/dist/src/unappliedProposals.js"() {
    "use strict";
    init_number();
    init_optional();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_proposal();
    init_byteArray();
    proposalWithSenderEncoder = contramapBufferEncoders([proposalEncoder, optionalEncoder(uint32Encoder)], (pws) => [pws.proposal, pws.senderLeafIndex]);
    proposalWithSenderDecoder = mapDecoders([proposalDecoder, optionalDecoder(uint32Decoder)], (proposal, senderLeafIndex) => ({
      proposal,
      senderLeafIndex
    }));
    unappliedProposalsEncoder = base64RecordEncoder(proposalWithSenderEncoder);
    unappliedProposalsDecoder = base64RecordDecoder(proposalWithSenderDecoder);
  }
});

// ../../node_modules/ts-mls/dist/src/pskIndex.js
function validatePskId(id, nonceLength, isResumption = false) {
  if (id.pskNonce.length !== nonceLength)
    throw new ValidationError("PSK nonce must have length KDF.Nh");
  if (id.psktype === pskTypes.resumption && !isResumption) {
    if (id.usage === resumptionPSKUsages.branch)
      throw new ValidationError("Resumption PSK usage branch is only allowed when branching");
    if (id.usage === resumptionPSKUsages.reinit)
      throw new ValidationError("Resumption PSK usage reinit is only allowed when reinitializing");
  }
}
async function accumulatePskSecret(groupedPsk, pskSearch, cs, zeroes, isResumption = false) {
  let secret = zeroes;
  const count = groupedPsk.length;
  for (const [index, id] of groupedPsk.entries()) {
    validatePskId(id, cs.kdf.size, isResumption);
    const psk = pskSearch.findPsk(id);
    if (psk === void 0)
      throw new ValidationError("Could not find pskId referenced in proposal");
    secret = await updatePskSecret(secret, id, psk, index, count, cs);
  }
  return secret;
}
var init_pskIndex = __esm({
  "../../node_modules/ts-mls/dist/src/pskIndex.js"() {
    "use strict";
    init_mlsError();
    init_presharedkey();
  }
});

// ../../node_modules/ts-mls/dist/src/util/addToMap.js
function addToMap(map, k, v) {
  const copy = new Map(map);
  copy.set(k, v);
  return copy;
}
var init_addToMap = __esm({
  "../../node_modules/ts-mls/dist/src/util/addToMap.js"() {
    "use strict";
  }
});

// ../../node_modules/ts-mls/dist/src/groupSecrets.js
var groupSecretsEncoder, groupSecretsDecoder;
var init_groupSecrets = __esm({
  "../../node_modules/ts-mls/dist/src/groupSecrets.js"() {
    "use strict";
    init_optional();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_presharedkey();
    groupSecretsEncoder = contramapBufferEncoders([varLenDataEncoder, optionalEncoder(varLenDataEncoder), varLenTypeEncoder(pskIdEncoder)], (gs) => [gs.joinerSecret, gs.pathSecret, gs.psks]);
    groupSecretsDecoder = mapDecoders([varLenDataDecoder, optionalDecoder(varLenDataDecoder), varLenTypeDecoder(pskIdDecoder)], (joinerSecret, pathSecret, psks) => ({ joinerSecret, pathSecret, psks }));
  }
});

// ../../node_modules/ts-mls/dist/src/welcome.js
function welcomeNonce(welcomeSecret, cs) {
  return expandWithLabel(welcomeSecret, "nonce", new Uint8Array(), cs.hpke.nonceLength, cs.kdf);
}
function welcomeKey(welcomeSecret, cs) {
  return expandWithLabel(welcomeSecret, "key", new Uint8Array(), cs.hpke.keyLength, cs.kdf);
}
async function encryptGroupInfo(groupInfo, welcomeSecret, cs) {
  const key = await welcomeKey(welcomeSecret, cs);
  const nonce = await welcomeNonce(welcomeSecret, cs);
  const encrypted = await cs.hpke.encryptAead(key, nonce, void 0, encode(groupInfoEncoder, groupInfo));
  return encrypted;
}
async function decryptGroupInfo(w, joinerSecret, pskSecret, cs) {
  const welcomeSecret = await extractWelcomeSecret(joinerSecret, pskSecret, cs.kdf);
  const key = await welcomeKey(welcomeSecret, cs);
  const nonce = await welcomeNonce(welcomeSecret, cs);
  const decrypted = await cs.hpke.decryptAead(key, nonce, void 0, w.encryptedGroupInfo);
  const decoded = groupInfoDecoder(decrypted, 0);
  return decoded?.[0];
}
function encryptGroupSecrets(initKey, encryptedGroupInfo, groupSecrets, hpke) {
  return encryptWithLabel(initKey, "Welcome", encryptedGroupInfo, encode(groupSecretsEncoder, groupSecrets), hpke);
}
async function decryptGroupSecrets(initPrivateKey, keyPackageRef, welcome, hpke) {
  const secret = welcome.secrets.find((s) => constantTimeEqual(s.newMember, keyPackageRef));
  if (secret === void 0)
    throw new ValidationError("No matching secret found");
  const decrypted = await decryptWithLabel(initPrivateKey, "Welcome", welcome.encryptedGroupInfo, secret.encryptedGroupSecrets.kemOutput, secret.encryptedGroupSecrets.ciphertext, hpke);
  return groupSecretsDecoder(decrypted, 0)?.[0];
}
var encryptedGroupSecretsEncoder, encryptedGroupSecretsDecoder, welcomeEncoder, welcomeDecoder;
var init_welcome = __esm({
  "../../node_modules/ts-mls/dist/src/welcome.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_hpke();
    init_kdf();
    init_groupInfo();
    init_groupSecrets();
    init_hpkeCiphertext();
    init_mlsError();
    init_constantTimeCompare();
    encryptedGroupSecretsEncoder = contramapBufferEncoders([varLenDataEncoder, hpkeCiphertextEncoder], (egs) => [egs.newMember, egs.encryptedGroupSecrets]);
    encryptedGroupSecretsDecoder = mapDecoders([varLenDataDecoder, hpkeCiphertextDecoder], (newMember, encryptedGroupSecrets) => ({ newMember, encryptedGroupSecrets }));
    welcomeEncoder = contramapBufferEncoders([uint16Encoder, varLenTypeEncoder(encryptedGroupSecretsEncoder), varLenDataEncoder], (welcome) => [welcome.cipherSuite, welcome.secrets, welcome.encryptedGroupInfo]);
    welcomeDecoder = mapDecoders([uint16Decoder, varLenTypeDecoder(encryptedGroupSecretsDecoder), varLenDataDecoder], (cipherSuite, secrets, encryptedGroupInfo) => ({ cipherSuite, secrets, encryptedGroupInfo }));
  }
});

// ../../node_modules/ts-mls/dist/src/keyPackageEqualityConfig.js
var defaultKeyPackageEqualityConfig;
var init_keyPackageEqualityConfig = __esm({
  "../../node_modules/ts-mls/dist/src/keyPackageEqualityConfig.js"() {
    "use strict";
    init_credential();
    init_constantTimeCompare();
    defaultKeyPackageEqualityConfig = {
      compareKeyPackages(a, b) {
        return constantTimeEqual(a.leafNode.signaturePublicKey, b.leafNode.signaturePublicKey);
      },
      compareKeyPackageToLeafNode(a, b) {
        if (constantTimeEqual(a.leafNode.signaturePublicKey, b.signaturePublicKey))
          return true;
        return credentialEquals(a.leafNode.credential, b.credential);
      }
    };
  }
});

// ../../node_modules/ts-mls/dist/src/keyRetentionConfig.js
var defaultKeyRetentionConfig;
var init_keyRetentionConfig = __esm({
  "../../node_modules/ts-mls/dist/src/keyRetentionConfig.js"() {
    "use strict";
    defaultKeyRetentionConfig = {
      retainKeysForGenerations: 10,
      retainKeysForEpochs: 4,
      maximumForwardRatchetSteps: 200
    };
  }
});

// ../../node_modules/ts-mls/dist/src/lifetimeConfig.js
var defaultLifetimeConfig;
var init_lifetimeConfig = __esm({
  "../../node_modules/ts-mls/dist/src/lifetimeConfig.js"() {
    "use strict";
    defaultLifetimeConfig = {
      maximumTotalLifetime: 10368000n,
      // 4 months
      validateLifetimeOnReceive: false
    };
  }
});

// ../../node_modules/ts-mls/dist/src/paddingConfig.js
function byteLengthToPad(encodedLength, config) {
  if (config.kind === "alwaysPad")
    return config.paddingLength;
  else
    return encodedLength >= config.padUntilLength ? 0 : config.padUntilLength - encodedLength;
}
var defaultPaddingConfig;
var init_paddingConfig = __esm({
  "../../node_modules/ts-mls/dist/src/paddingConfig.js"() {
    "use strict";
    defaultPaddingConfig = { kind: "padUntilLength", padUntilLength: 256 };
  }
});

// ../../node_modules/ts-mls/dist/src/clientConfig.js
var defaultClientConfig;
var init_clientConfig = __esm({
  "../../node_modules/ts-mls/dist/src/clientConfig.js"() {
    "use strict";
    init_keyPackageEqualityConfig();
    init_keyRetentionConfig();
    init_lifetimeConfig();
    init_paddingConfig();
    defaultClientConfig = {
      keyRetentionConfig: defaultKeyRetentionConfig,
      lifetimeConfig: defaultLifetimeConfig,
      keyPackageEqualityConfig: defaultKeyPackageEqualityConfig,
      paddingConfig: defaultPaddingConfig
    };
  }
});

// ../../node_modules/ts-mls/dist/src/codec/string.js
var _textEncoder3, _textDecoder, stringEncoder, stringDecoder;
var init_string = __esm({
  "../../node_modules/ts-mls/dist/src/codec/string.js"() {
    "use strict";
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    _textEncoder3 = new TextEncoder();
    _textDecoder = new TextDecoder();
    stringEncoder = contramapBufferEncoder(varLenDataEncoder, (s) => _textEncoder3.encode(s));
    stringDecoder = mapDecoder(varLenDataDecoder, (u) => _textDecoder.decode(u));
  }
});

// ../../node_modules/ts-mls/dist/src/groupActiveState.js
var activeEncoder, suspendedPendingReinitEncoder, removedFromGroupEncoder, groupActiveStateEncoder, groupActiveStateDecoder;
var init_groupActiveState = __esm({
  "../../node_modules/ts-mls/dist/src/groupActiveState.js"() {
    "use strict";
    init_string();
    init_tlsDecoder();
    init_tlsEncoder();
    init_proposal();
    activeEncoder = contramapBufferEncoder(stringEncoder, () => "active");
    suspendedPendingReinitEncoder = contramapBufferEncoders([stringEncoder, reinitEncoder], (s) => ["suspendedPendingReinit", s.reinit]);
    removedFromGroupEncoder = contramapBufferEncoder(stringEncoder, () => "removedFromGroup");
    groupActiveStateEncoder = (state) => {
      switch (state.kind) {
        case "active":
          return activeEncoder(state);
        case "suspendedPendingReinit":
          return suspendedPendingReinitEncoder(state);
        case "removedFromGroup":
          return removedFromGroupEncoder(state);
      }
    };
    groupActiveStateDecoder = flatMapDecoder(stringDecoder, (kind) => {
      switch (kind) {
        case "active":
          return succeedDecoder({ kind: "active" });
        case "suspendedPendingReinit":
          return mapDecoder(reinitDecoder, (reinit) => ({ kind: "suspendedPendingReinit", reinit }));
        case "removedFromGroup":
          return succeedDecoder({ kind: "removedFromGroup" });
        default:
          return failDecoder();
      }
    });
  }
});

// ../../node_modules/ts-mls/dist/src/epochReceiverData.js
var epochReceiverDataEncoder, epochReceiverDataDecoder;
var init_epochReceiverData = __esm({
  "../../node_modules/ts-mls/dist/src/epochReceiverData.js"() {
    "use strict";
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_groupContext();
    init_ratchetTree();
    init_secretTree();
    epochReceiverDataEncoder = contramapBufferEncoders([varLenDataEncoder, secretTreeEncoder, ratchetTreeEncoder, varLenDataEncoder, groupContextEncoder], (erd) => [erd.resumptionPsk, erd.secretTree, erd.ratchetTree, erd.senderDataSecret, erd.groupContext]);
    epochReceiverDataDecoder = mapDecoders([varLenDataDecoder, secretTreeDecoder, ratchetTreeDecoder, varLenDataDecoder, groupContextDecoder], (resumptionPsk, secretTree, ratchetTree, senderDataSecret, groupContext) => ({
      resumptionPsk,
      secretTree,
      ratchetTree,
      senderDataSecret,
      groupContext
    }));
  }
});

// ../../node_modules/ts-mls/dist/src/util/batchBuilder.js
function initBatchBuilder(batchSize) {
  const currentBatch = new Array();
  const batches = new Array();
  return { currentBatch, batches, batchSize };
}
function addBatchBuilder(b, t) {
  b.currentBatch.push(t);
  if (b.currentBatch.length == b.batchSize) {
    b.batches.push(b.currentBatch);
    b.currentBatch = new Array();
  }
}
function finalizeBatchBuilder(b) {
  if (b.currentBatch.length > 0) {
    b.batches.push(b.currentBatch);
  }
  return b.batches;
}
var init_batchBuilder = __esm({
  "../../node_modules/ts-mls/dist/src/util/batchBuilder.js"() {
    "use strict";
  }
});

// ../../node_modules/ts-mls/dist/src/validationStructural.js
async function validateLeafNodeUpdateOrCommit(leafNode, leafIndex, requiredCapabilities, groupContext, s) {
  const signatureValid = await verifyLeafNodeSignature(leafNode, groupContext.groupId, leafIndex, s);
  if (!signatureValid)
    return new CryptoVerificationError("Could not verify leaf node signature");
  const commonError = await validateLeafNodeCommon(leafNode, requiredCapabilities);
  if (commonError !== void 0)
    return commonError;
}
async function validateLeafNodeCommon(leafNode, requiredCapabilities) {
  if (requiredCapabilities !== void 0) {
    const leafSupportsCapabilities = capabiltiesAreSupported(requiredCapabilities, leafNode.capabilities);
    if (!leafSupportsCapabilities)
      return new ValidationError("Commit contains proposals of member without required capabilities");
  }
  const extensionsSupported = extensionsSupportedByCapabilities(leafNode.extensions, leafNode.capabilities);
  if (!extensionsSupported)
    return new ValidationError("LeafNode contains extension not listed in capabilities");
}
async function validateLeafNodeKeyPackage(leafNode, requiredCapabilities, sentByClient, config, s) {
  const signatureValid = await verifyLeafNodeSignatureKeyPackage(leafNode, s);
  if (!signatureValid)
    return new CryptoVerificationError("Could not verify leaf node signature");
  const lifetimeError = validateLifetime(leafNode.lifetime, config, sentByClient);
  if (lifetimeError !== void 0)
    return lifetimeError;
  const commonError = await validateLeafNodeCommon(leafNode, requiredCapabilities);
  if (commonError !== void 0)
    return commonError;
}
async function validateKeyPackage(kp, groupContext, requiredCapabilities, sentByClient, config, s) {
  if (kp.cipherSuite !== groupContext.cipherSuite)
    return new ValidationError("Invalid CipherSuite");
  if (kp.version !== groupContext.version)
    return new ValidationError("Invalid mls version");
  const leafNodeError = await validateLeafNodeKeyPackage(kp.leafNode, requiredCapabilities, sentByClient, config, s);
  if (leafNodeError !== void 0)
    return leafNodeError;
  const signatureValid = await verifyKeyPackage(kp, s);
  if (!signatureValid)
    return new CryptoVerificationError("Invalid keypackage signature");
  if (constantTimeEqual(kp.initKey, kp.leafNode.hpkePublicKey))
    return new ValidationError("Cannot have identicial init and encryption keys");
}
function capabiltiesAreSupported(caps, cs) {
  return caps.credentialTypes.every((c) => cs.credentials.includes(c)) && caps.extensionTypes.every((e) => cs.extensions.includes(e)) && caps.proposalTypes.every((p) => cs.proposals.includes(p));
}
function supportsNonDefaultProposalType(proposalType, supportedTypes) {
  return supportedTypes.includes(proposalType) && !greaseValues.some((value) => value === proposalType);
}
var init_validationStructural = __esm({
  "../../node_modules/ts-mls/dist/src/validationStructural.js"() {
    "use strict";
    init_leafNode();
    init_mlsError();
    init_extension();
    init_lifetime();
    init_keyPackage();
    init_constantTimeCompare();
    init_grease();
  }
});

// ../../node_modules/ts-mls/dist/src/validation.js
async function validateExternalSenders(extensions, authService2) {
  const externalSenders = findExtension(defaultExtensionTypes.external_senders, extensions);
  if (externalSenders !== void 0) {
    const validCredential = await authService2.validateCredentialBatch(chunk(externalSenders, authService2.batchSize));
    if (validCredential.kind === "error")
      return new ValidationError(`Could not validate external credential: ${validCredential.error}`);
  }
}
async function validateRatchetTree(tree, groupContext, config, authService2, treeHash2, cs, mutableTreeHashCache) {
  const cache = mutableTreeHashCache ?? [];
  const hpkeKeys = /* @__PURE__ */ new Set();
  const signatureKeys = /* @__PURE__ */ new Set();
  const credentialTypes = /* @__PURE__ */ new Set();
  let commonCredentialTypes;
  const requiredCapabilities = findExtension(defaultExtensionTypes.required_capabilities, groupContext.extensions);
  if (authService2.batchSize < 1) {
    return new UsageError("batchSize should not be less than 1");
  }
  const batchBuilder = initBatchBuilder(authService2.batchSize);
  for (const [i, n] of tree.entries()) {
    const nodeIndex = toNodeIndex(i);
    if (n?.nodeType === nodeTypes.leaf) {
      if (!isLeaf(nodeIndex))
        return new ValidationError("Received Ratchet Tree is not structurally sound");
      const hpkeKey = bytesToBase64(n.leaf.hpkePublicKey);
      if (hpkeKeys.has(hpkeKey))
        return new ValidationError("hpke keys not unique");
      else
        hpkeKeys.add(hpkeKey);
      const signatureKey = bytesToBase64(n.leaf.signaturePublicKey);
      if (signatureKeys.has(signatureKey))
        return new ValidationError("signature keys not unique");
      else
        signatureKeys.add(signatureKey);
      credentialTypes.add(n.leaf.credential.credentialType);
      const supported = n.leaf.capabilities.credentials;
      if (commonCredentialTypes === void 0) {
        commonCredentialTypes = new Set(supported);
      } else {
        for (const type of commonCredentialTypes) {
          if (!supported.includes(type))
            commonCredentialTypes.delete(type);
        }
      }
      const err = n.leaf.leafNodeSource === leafNodeSources.key_package ? await validateLeafNodeKeyPackage(n.leaf, requiredCapabilities, false, config, cs.signature) : await validateLeafNodeUpdateOrCommit(n.leaf, nodeToLeafIndex(nodeIndex), requiredCapabilities, groupContext, cs.signature);
      if (err !== void 0)
        return err;
      addBatchBuilder(batchBuilder, { credential: n.leaf.credential, signaturePublicKey: n.leaf.signaturePublicKey });
    } else if (n?.nodeType === nodeTypes.parent) {
      if (isLeaf(nodeIndex))
        return new ValidationError("Received Ratchet Tree is not structurally sound");
      const hpkeKey = bytesToBase64(n.parent.hpkePublicKey);
      if (hpkeKeys.has(hpkeKey))
        return new ValidationError("hpke keys not unique");
      else
        hpkeKeys.add(hpkeKey);
      for (const unmergedLeaf of n.parent.unmergedLeaves) {
        if (!Number.isInteger(unmergedLeaf) || unmergedLeaf < 0 || unmergedLeaf >= leafWidth(tree.length))
          return new ValidationError("Unmerged leaf index out of range");
        const leafIndex = toLeafIndex(unmergedLeaf);
        const dp = directPath(leafToNodeIndex(leafIndex), leafWidth(tree.length));
        const nodeIndex2 = leafToNodeIndex(leafIndex);
        if (tree[nodeIndex2]?.nodeType !== nodeTypes.leaf || !dp.includes(toNodeIndex(i)))
          return new ValidationError("Unmerged leaf did not represent a non-blank descendant leaf node");
        for (const parentIdx of dp) {
          if (parentIdx === toNodeIndex(i))
            break;
          const dpNode = tree[parentIdx];
          if (dpNode !== void 0) {
            if (dpNode.nodeType !== nodeTypes.parent)
              return new InternalError("Expected parent node");
            if (!dpNode.parent.unmergedLeaves.includes(unmergedLeaf))
              return new ValidationError("non-blank intermediate node must list leaf node in its unmerged_leaves");
          }
        }
      }
    }
  }
  const batches = finalizeBatchBuilder(batchBuilder);
  const authResult = await authService2.validateCredentialBatch(batches);
  if (authResult.kind === "error") {
    return new ValidationError(`Could not validate credentials: ${authResult.error}`);
  }
  if (commonCredentialTypes === void 0 || !isSubsetOf(credentialTypes, commonCredentialTypes)) {
    return new ValidationError("LeafNode has credential that is not supported by member of the group");
  }
  const parentHashesVerified = await verifyParentHashes(tree, cs.hash, cache);
  if (!parentHashesVerified)
    return new CryptoVerificationError("Unable to verify parent hash");
  if (!constantTimeEqual(treeHash2, await treeHashRoot(tree, cs.hash, cache)))
    return new ValidationError("Unable to verify tree hash");
}
function isSubsetOf(values, allowed) {
  if (values.size > allowed.size)
    return false;
  for (const value of values) {
    if (!allowed.has(value))
      return false;
  }
  return true;
}
function throwIfDefined(err) {
  if (err !== void 0)
    throw err;
}
function validateReinit(reinit, gc) {
  if (reinit.version < gc.version)
    return new ValidationError("A ReInit proposal cannot use a version less than the version for the current group");
}
var init_validation = __esm({
  "../../node_modules/ts-mls/dist/src/validation.js"() {
    "use strict";
    init_defaultExtensionType();
    init_extension();
    init_leafNodeSource();
    init_mlsError();
    init_nodeType();
    init_parentHash();
    init_treeHash();
    init_treemath();
    init_byteArray();
    init_constantTimeCompare();
    init_batchBuilder();
    init_array();
    init_validationStructural();
  }
});

// ../../node_modules/ts-mls/dist/src/validationTreeContext.js
async function validateProposalsExtractAuthIndices(leafValidationInput, updatePathNodes, requiredCaps, groupContext, effectiveGroupContextExtensions, config, batchSize, s) {
  const proposedCredentialTypes = /* @__PURE__ */ new Set();
  const hpkeKeys = /* @__PURE__ */ new Set();
  const signatureKeys = /* @__PURE__ */ new Map();
  const credentialBatchBuilder = initBatchBuilder(batchSize);
  if (leafValidationInput.groupContextExtensions?.newExternalSenders !== void 0 && !leafValidationInput.groupContextExtensions.authenticated) {
    for (const externalSender of leafValidationInput.groupContextExtensions.newExternalSenders) {
      addBatchBuilder(credentialBatchBuilder, externalSender);
    }
  }
  for (const [index, add4] of leafValidationInput.adds.entries()) {
    throwIfDefined(await validateKeyPackage(add4.keyPackage, groupContext, requiredCaps, add4.sentByClient, config.lifetimeConfig, s));
    const ln = add4.keyPackage.leafNode;
    addCredentialsAndKeysCheckSupport(proposedCredentialTypes, ln, hpkeKeys, effectiveGroupContextExtensions);
    const stringKey = bytesToBase64(ln.signaturePublicKey);
    if (signatureKeys.has(stringKey))
      throw new ValidationError("Duplicate signature key");
    signatureKeys.set(stringKey, null);
    for (let x = 0; x < index; x++) {
      if (config.keyPackageEqualityConfig.compareKeyPackages(leafValidationInput.adds[x].keyPackage, add4.keyPackage)) {
        throw new ValidationError("Duplicate keyPackage in add proposals");
      }
    }
    if (!add4.authenticated) {
      addBatchBuilder(credentialBatchBuilder, ln);
    }
  }
  for (const [senderLeafIndex, update] of leafValidationInput.leafChanges.entries()) {
    const ln = update.newLeafNode;
    throwIfDefined(await validateLeafNodeUpdateOrCommit(update.newLeafNode, senderLeafIndex, requiredCaps, groupContext, s));
    addCredentialsAndKeysCheckSupport(proposedCredentialTypes, ln, hpkeKeys, effectiveGroupContextExtensions);
    if (update.oldLeafNode !== void 0 && fastEqual(ln.hpkePublicKey, update.oldLeafNode.hpkePublicKey)) {
      throw new ValidationError("Updated LeafNode cannot have the same HPKE key");
    }
    const stringKey = bytesToBase64(ln.signaturePublicKey);
    if (signatureKeys.has(stringKey))
      throw new ValidationError("Duplicate signature key");
    signatureKeys.set(bytesToBase64(ln.signaturePublicKey), senderLeafIndex);
    const oldCredential = update.oldLeafNode !== void 0 ? { credential: update.oldLeafNode.credential, signaturePublicKey: update.oldLeafNode.signaturePublicKey } : void 0;
    if (!update.authenticated) {
      addBatchBuilder(credentialBatchBuilder, {
        credential: ln.credential,
        signaturePublicKey: ln.signaturePublicKey,
        oldCredential
      });
    }
  }
  if (updatePathNodes !== void 0) {
    for (const pathItem of updatePathNodes) {
      const stringKey = bytesToBase64(pathItem.hpkePublicKey);
      if (hpkeKeys.has(stringKey))
        throw new ValidationError("Duplicate HPKE key in update path");
      hpkeKeys.add(bytesToBase64(pathItem.hpkePublicKey));
    }
  }
  for (const add4 of leafValidationInput.adds) {
    if (!isSubset(proposedCredentialTypes, add4.keyPackage.leafNode.capabilities.credentials)) {
      throw new ValidationError("Proposals include leafNode that doesn't support a proposed leafNode's credentialType");
    }
  }
  for (const update of leafValidationInput.leafChanges.values()) {
    if (!isSubset(proposedCredentialTypes, update.newLeafNode.capabilities.credentials)) {
      throw new ValidationError("Proposals include leafNode that doesn't support a proposed leafNode's credentialType");
    }
  }
  return {
    treeIndexes: { proposedCredentialTypes, hpkeKeys, signatureKeys },
    authInput: finalizeBatchBuilder(credentialBatchBuilder)
  };
}
function addCredentialsAndKeysCheckSupport(credentialTypes, ln, hpkeKeys, effectiveExtensions) {
  credentialTypes.add(ln.credential.credentialType);
  const stringKey = bytesToBase64(ln.hpkePublicKey);
  if (hpkeKeys.has(stringKey))
    throw new ValidationError("Duplicate HPKE public key");
  hpkeKeys.add(stringKey);
  if (!extensionsSupportedByCapabilities(effectiveExtensions, ln.capabilities)) {
    throw new ValidationError("LeafNode does not support GroupContext extensions");
  }
}
function validateProposalsAgainstFullTree(tree, input, proposals, config, removals, newGroupContextExtensions) {
  const existingCredentialTypes = /* @__PURE__ */ new Set();
  for (const [nodeIndex, node] of tree.entries()) {
    const leafIndex = nodeToLeafIndex(toNodeIndex(nodeIndex));
    if (node?.nodeType === nodeTypes.leaf) {
      if (!removals.has(leafIndex)) {
        if (proposals.nonDefaultProposalTypes !== void 0 && proposals.nonDefaultProposalTypes.size > 0) {
          for (const proposalType of proposals.nonDefaultProposalTypes) {
            if (!supportsNonDefaultProposalType(proposalType, node.leaf.capabilities.proposals)) {
              return new ValidationError(`Proposal type ${proposalType} is not supported by all continuing members`);
            }
          }
        }
        const leafChange = proposals.leafChanges.get(leafIndex);
        if (leafChange === void 0) {
          const hpkeKey = bytesToBase64(node.leaf.hpkePublicKey);
          if (input.hpkeKeys.has(hpkeKey))
            return new ValidationError("hpke keys not unique");
          const signatureKey = bytesToBase64(node.leaf.signaturePublicKey);
          const signatureMatch = input.signatureKeys.get(signatureKey);
          if (signatureMatch === null) {
            return new ValidationError("signature keys not unique");
          } else if (signatureMatch !== void 0 && signatureMatch !== leafIndex) {
            return new ValidationError("signature keys not unique");
          }
          if (!isSubset(input.proposedCredentialTypes, node.leaf.capabilities.credentials)) {
            return new ValidationError("LeafNode has credential that is not supported by member of the group");
          }
          if (newGroupContextExtensions !== void 0) {
            if (!extensionsSupportedByCapabilities(newGroupContextExtensions.groupContextExtensions, node.leaf.capabilities)) {
              return new ValidationError("Not all members support required group context extensions");
            }
            if (newGroupContextExtensions.newRequiredCapabilities !== void 0) {
              if (!capabiltiesAreSupported(newGroupContextExtensions.newRequiredCapabilities, node.leaf.capabilities)) {
                return new ValidationError("Not all members support required capabilities");
              }
            }
          }
        }
        const keyPackageMatch = proposals.adds.some((kp) => config.compareKeyPackageToLeafNode(kp.keyPackage, node.leaf));
        if (keyPackageMatch) {
          return new ValidationError("Commit cannot contain an Add proposal for someone already in the group");
        }
        const leaf = leafChange !== void 0 ? leafChange.newLeafNode : node.leaf;
        existingCredentialTypes.add(leaf.credential.credentialType);
      }
    } else if (node?.nodeType === nodeTypes.parent) {
      const hpkeKey = bytesToBase64(node.parent.hpkePublicKey);
      if (input.hpkeKeys.has(hpkeKey))
        return new ValidationError("hpke keys not unique");
    }
  }
  for (const add4 of proposals.adds) {
    if (!isSubset(existingCredentialTypes, add4.keyPackage.leafNode.capabilities.credentials)) {
      throw new ValidationError("Proposals include leafNode that doesn't support a proposed leafNode's credentialType");
    }
  }
  for (const update of proposals.leafChanges.values()) {
    if (!isSubset(existingCredentialTypes, update.newLeafNode.capabilities.credentials)) {
      throw new ValidationError("Proposals include leafNode that doesn't support a proposed leafNode's credentialType");
    }
  }
}
function authenticateCredentials(authInput, authService2) {
  return authService2.validateCredentialBatch(authInput);
}
function isSubset(a, b) {
  if (a.size > b.length)
    return false;
  for (const x of a) {
    if (!b.includes(x)) {
      return false;
    }
  }
  return true;
}
var init_validationTreeContext = __esm({
  "../../node_modules/ts-mls/dist/src/validationTreeContext.js"() {
    "use strict";
    init_validation();
    init_treemath();
    init_byteArray();
    init_validationStructural();
    init_nodeType();
    init_batchBuilder();
    init_mlsError();
    init_extension();
  }
});

// ../../node_modules/ts-mls/dist/src/getLeafNodeAt.js
function getLeafNode(tree, leafIndex) {
  const idx = leafToNodeIndex(toLeafIndex(leafIndex));
  const leaf = tree[idx];
  if (!leaf)
    throw new UsageError("No leaf at given leafIndex");
  if (leaf.nodeType !== nodeTypes.leaf)
    throw new InternalError("Expected leaf node");
  return leaf.leaf;
}
var init_getLeafNodeAt = __esm({
  "../../node_modules/ts-mls/dist/src/getLeafNodeAt.js"() {
    "use strict";
    init_mlsError();
    init_nodeType();
    init_treemath();
  }
});

// ../../node_modules/ts-mls/dist/src/clientState.js
function getOwnLeafNode(state) {
  const idx = leafToNodeIndex(toLeafIndex(state.privatePath.leafIndex));
  const leaf = state.ratchetTree[idx];
  if (leaf?.nodeType !== nodeTypes.leaf)
    throw new InternalError("Expected leaf node");
  return leaf.leaf;
}
function checkCanSendApplicationMessages(state) {
  if (Object.keys(state.unappliedProposals).length !== 0)
    throw new UsageError("Cannot send application message with unapplied proposals");
  checkCanSendHandshakeMessages(state);
}
function checkCanSendHandshakeMessages(state) {
  if (state.groupActiveState.kind === "suspendedPendingReinit")
    throw new UsageError("Cannot send messages while Group is suspended pending reinit");
  else if (state.groupActiveState.kind === "removedFromGroup")
    throw new UsageError("Cannot send messages after being removed from group");
}
function preprocessProposals(proposals, updatePath, committerLeafIndex, tree, unappliedProposals, sentByClient) {
  const adds = new Array();
  const leafChanges = /* @__PURE__ */ new Map();
  const removals = /* @__PURE__ */ new Set();
  const psks = new Array();
  const pskIds = /* @__PURE__ */ new Set();
  const allProposals = new Array();
  const nonDefaultProposalTypes = /* @__PURE__ */ new Set();
  let gce;
  let externalInit;
  let reinit;
  let hasReferences = false;
  function handleProposal(proposal, inline, senderLeafIndex) {
    if (isDefaultProposal(proposal)) {
      switch (proposal.proposalType) {
        case defaultProposalTypes.add:
          adds.push({ keyPackage: proposal.add.keyPackage, authenticated: !inline, sentByClient });
          break;
        case defaultProposalTypes.update: {
          if (inline) {
            throw new ValidationError("Committer can't update themselves via proposal");
          }
          if (senderLeafIndex === void 0)
            throw new Error("Can't apply update proposal from unknown sender?");
          const leafIndex = toLeafIndex(senderLeafIndex);
          const leaf = getLeafNode(tree, leafIndex);
          checkLeafTarget(leafIndex, committerLeafIndex, leafChanges, removals);
          leafChanges.set(leafIndex, {
            oldLeafNode: leaf,
            newLeafNode: proposal.update.leafNode,
            authenticated: true
          });
          break;
        }
        case defaultProposalTypes.remove: {
          if (inline && proposal.remove.removed === committerLeafIndex) {
            throw new ValidationError("Commiter can't remove themselves via inline proposal");
          }
          const removedIndex = toLeafIndex(proposal.remove.removed);
          if (tree[leafToNodeIndex(removedIndex)] === void 0) {
            throw new ValidationError("Remove Proposal cannot target empty leaf");
          }
          checkLeafTarget(removedIndex, committerLeafIndex, leafChanges, removals);
          removals.add(removedIndex);
          break;
        }
        case defaultProposalTypes.psk: {
          const asString = bytesToBase64(encode(pskIdEncoder, proposal.psk.preSharedKeyId));
          if (pskIds.has(asString))
            throw new ValidationError("Commit cannot contain multiple PreSharedKey proposals that reference the same PreSharedKeyID");
          pskIds.add(asString);
          psks.push(proposal.psk);
          break;
        }
        case defaultProposalTypes.group_context_extensions: {
          if (gce !== void 0)
            throw new ValidationError("Commit cannot contain multiple GroupContextExtension Proposals");
          else
            gce = { groupContextExtensions: proposal.groupContextExtensions, inline };
          break;
        }
        case defaultProposalTypes.reinit: {
          if (reinit !== void 0)
            throw new ValidationError("Commit cannot contain multiple reinit Proposals");
          reinit = proposal.reinit;
          break;
        }
        case defaultProposalTypes.external_init: {
          if (externalInit !== void 0)
            throw new ValidationError("Commit cannot contain multiple external_init Proposals");
          externalInit = proposal.externalInit;
          break;
        }
      }
    } else {
      nonDefaultProposalTypes.add(proposal.proposalType);
    }
  }
  for (const proposal of proposals) {
    if (proposal.proposalOrRefType === proposalOrRefTypes.proposal) {
      handleProposal(proposal.proposal, true);
      allProposals.push({ proposal: proposal.proposal, senderLeafIndex: committerLeafIndex, authenticated: false });
    } else {
      const base64 = bytesToBase64(proposal.reference);
      if (!Object.hasOwn(unappliedProposals, base64))
        throw new ValidationError("Could not find proposal with supplied reference");
      const p = unappliedProposals[base64];
      hasReferences = true;
      handleProposal(p.proposal, false, p.senderLeafIndex);
      allProposals.push({ ...p, authenticated: true });
    }
  }
  if (externalInit !== void 0) {
    if (nonDefaultProposalTypes.size > 0)
      throw new ValidationError("ExternalInit cannot have non-default proposals");
    if (removals.size > 1)
      throw new ValidationError("ExternalInit can only have up to one Remove proposal");
    if (adds.length > 0)
      throw new ValidationError("ExternalInit cannot have Add Proposal");
    if (leafChanges.size > 0)
      throw new ValidationError("ExternalInit cannot have Update Proposal");
    if (gce !== void 0)
      throw new ValidationError("ExternalInit cannot have GroupContextExtensions Proposal");
    if (reinit !== void 0)
      throw new ValidationError("ExternalInit cannot have Reinit proposal");
    if (hasReferences)
      throw new ValidationError("ExternalInit cannot have proposal references");
    if (committerLeafIndex !== void 0)
      throw new ValidationError("ExternalInit cannot come from a member commit");
    const remove2 = removals.values().next().value;
    const availableLeafIndex = nodeToLeafIndex(findBlankLeafNodeIndexOrExtend(tree));
    const externalCommiterLeafIndex = remove2 === void 0 ? availableLeafIndex : toLeafIndex(Math.min(availableLeafIndex, remove2));
    if (updatePath === void 0) {
      throw new ValidationError("ExternalInit must have an UpdatePath?");
    }
    const leafChange = {
      newLeafNode: updatePath.path.leafNode,
      authenticated: updatePath.authenticated,
      oldLeafNode: void 0
    };
    if (remove2 !== void 0) {
      const removeNodeIndex = leafToNodeIndex(remove2);
      const oldLeafNode = tree[removeNodeIndex];
      if (oldLeafNode === void 0 || oldLeafNode.nodeType === nodeTypes.parent) {
        throw new InternalError("Found parent node in leaf Node position");
      }
      leafChange["oldLeafNode"] = oldLeafNode.leaf;
    }
    leafChanges.set(externalCommiterLeafIndex, leafChange);
    const leafValidation2 = {
      adds,
      leafChanges,
      removals,
      groupContextExtensions: void 0
    };
    return {
      kind: "externalInit",
      externalInit,
      committerLeafIndex: externalCommiterLeafIndex,
      leafValidation: leafValidation2,
      psks,
      allProposals
    };
  }
  if (committerLeafIndex === void 0) {
    throw new ValidationError("Member commit must have a commiter leafIndex");
  }
  if (updatePath !== void 0) {
    const oldLeafNode = tree[leafToNodeIndex(committerLeafIndex)];
    if (oldLeafNode?.nodeType === nodeTypes.parent) {
      throw new InternalError("Found parent node in leaf position");
    }
    leafChanges.set(committerLeafIndex, {
      newLeafNode: updatePath.path.leafNode,
      oldLeafNode: oldLeafNode?.leaf,
      authenticated: updatePath.authenticated
    });
  }
  if (reinit !== void 0) {
    if (proposals.length > 1) {
      throw new ValidationError("Reinit cannot contain any other proposals");
    }
    const leafValidation2 = {
      leafChanges,
      adds: [],
      removals: /* @__PURE__ */ new Set(),
      groupContextExtensions: void 0
    };
    return { kind: "reinit", reinit, committerLeafIndex, leafValidation: leafValidation2, allProposals };
  }
  const groupContextExtensions = gce !== void 0 ? parseGce(gce.groupContextExtensions, !gce.inline) : void 0;
  const leafValidation = {
    adds,
    leafChanges,
    removals,
    groupContextExtensions,
    nonDefaultProposalTypes
  };
  return { kind: "memberCommit", committerLeafIndex, psks, leafValidation, allProposals };
}
function checkLeafTarget(leafIndex, committerLeafIndex, leafChanges, removals) {
  if (leafIndex === committerLeafIndex) {
    throw new ValidationError("Commit cannot update or remove the committer via a proposal");
  }
  if (leafChanges.has(leafIndex) || removals.has(leafIndex)) {
    throw new ValidationError("Commit cannot contain multiple update and/or remove proposals that apply to the same leaf");
  }
}
function parseGce(gce, authenticated) {
  const seen = /* @__PURE__ */ new Set();
  let newExternalSenders = void 0;
  let newRequiredCapabilities = void 0;
  for (const extension of gce.extensions) {
    if (seen.has(extension.extensionType)) {
      throw new ValidationError(`Duplicate extension type: ${extension.extensionType}`);
    }
    seen.add(extension.extensionType);
    if (isExternalSendersExtension(extension)) {
      newExternalSenders = extension.extensionData;
    } else if (isRequiredCapabilitiesExtension(extension)) {
      newRequiredCapabilities = extension.extensionData;
    }
  }
  return { groupContextExtensions: gce.extensions, authenticated, newExternalSenders, newRequiredCapabilities };
}
async function applyProposals(state, mutableTree, updatePath, proposals, committerLeafIndex, pskSearch, clientConfig, authService2, sentByClient, cs, isResumption = false) {
  const existingRequiredCapabilities = findExtension(defaultExtensionTypes.required_capabilities, state.groupContext.extensions);
  const processedProposals = preprocessProposals(proposals, updatePath !== void 0 ? { path: updatePath, authenticated: false } : void 0, committerLeafIndex, mutableTree, state.unappliedProposals, sentByClient);
  const zeroes = new Uint8Array(cs.kdf.size);
  const pskIds = processedProposals.kind === "reinit" ? [] : processedProposals.psks.map((p) => p.preSharedKeyId);
  const updatedPskSecret = await accumulatePskSecret(pskIds, pskSearch, cs, zeroes, isResumption);
  const requiredCapabilities = processedProposals.leafValidation.groupContextExtensions === void 0 ? existingRequiredCapabilities : processedProposals.leafValidation.groupContextExtensions.newRequiredCapabilities;
  const authIndices = await validateProposalsExtractAuthIndices(processedProposals.leafValidation, updatePath?.nodes, requiredCapabilities, state.groupContext, processedProposals.leafValidation.groupContextExtensions?.groupContextExtensions ?? state.groupContext.extensions, clientConfig, authService2.batchSize, cs.signature);
  throwIfDefined(validateProposalsAgainstFullTree(mutableTree, authIndices.treeIndexes, processedProposals.leafValidation, clientConfig.keyPackageEqualityConfig, processedProposals.leafValidation.removals, processedProposals.leafValidation.groupContextExtensions));
  if (authIndices.authInput.length > 0) {
    const authResult = await authenticateCredentials(authIndices.authInput, authService2);
    if (authResult.kind === "error") {
      throw new AuthenticationError(authResult.error);
    }
  }
  const newExtensions = processedProposals.leafValidation.groupContextExtensions?.groupContextExtensions;
  const { addedLeafNodes, updatedLeaves, removedLeaves } = applyTreeMutations(mutableTree, processedProposals);
  const selfRemoved = processedProposals.leafValidation.removals.has(toLeafIndex(state.privatePath.leafIndex));
  const needsUpdatePath = processedProposals.allProposals.length === 0 || processedProposals.allProposals.some(({ proposal }) => {
    const t = proposal.proposalType;
    return t !== defaultProposalTypes.add && t !== defaultProposalTypes.psk && t !== defaultProposalTypes.reinit;
  });
  const proposalsData = await deriveProposalsData(processedProposals, cs, state, mutableTree, addedLeafNodes, newExtensions);
  return {
    pskSecret: updatedPskSecret,
    additionalResult: proposalsData,
    pskIds,
    needsUpdatePath,
    selfRemoved,
    allProposals: processedProposals.allProposals,
    updatedLeaves,
    removedLeaves
  };
}
async function deriveProposalsData(proposals, cs, state, mutableTree, addedLeafNodes, newExtensions) {
  if (proposals.kind === "externalInit") {
    const externalKeyPair = await cs.hpke.deriveKeyPair(state.keySchedule.externalSecret);
    const externalInitSecret = await importSecret(await cs.hpke.exportPrivateKey(externalKeyPair.privateKey), proposals.externalInit.kemOutput, cs);
    return {
      kind: "externalCommit",
      externalInitSecret,
      newMemberLeafIndex: nodeToLeafIndex(findBlankLeafNodeIndexOrExtend(mutableTree))
    };
  } else if (proposals.kind === "reinit") {
    const reinit = proposals.reinit;
    throwIfDefined(validateReinit(proposals.reinit, state.groupContext));
    return {
      kind: "reinit",
      reinit
    };
  } else {
    return {
      kind: "memberCommit",
      addedLeafNodes,
      extensions: newExtensions
    };
  }
}
function makePskIndex(state, externalPsks) {
  return {
    findPsk(preSharedKeyId) {
      if (preSharedKeyId.psktype === pskTypes.external) {
        return externalPsks[bytesToBase64(preSharedKeyId.pskId)];
      }
      if (state !== void 0 && constantTimeEqual(preSharedKeyId.pskGroupId, state.groupContext.groupId)) {
        if (preSharedKeyId.pskEpoch === state.groupContext.epoch)
          return state.keySchedule.resumptionPsk;
        else
          return state.historicalReceiverData.get(preSharedKeyId.pskEpoch)?.resumptionPsk;
      }
    }
  };
}
async function nextEpochContext(groupContext, wireformat, content, signature, updatedTreeHash, confirmationTag, h) {
  const interimTranscriptHash = await createInterimHash(groupContext.confirmedTranscriptHash, confirmationTag, h);
  const newConfirmedHash = await createConfirmedHash(interimTranscriptHash, { wireformat: wireformats[wireformat], content, signature }, h);
  return {
    ...groupContext,
    epoch: groupContext.epoch + 1n,
    treeHash: updatedTreeHash,
    confirmedTranscriptHash: newConfirmedHash
  };
}
async function joinGroupInternal(params) {
  const context2 = params.context;
  const welcome = params.welcome;
  const keyPackage = params.keyPackage;
  const privateKeys = params.privateKeys;
  const pskSearch = makePskIndex(params.resumingFromState, context2.externalPsks ?? {});
  const authService2 = context2.authService;
  const cs = context2.cipherSuite;
  const clientConfig = context2.clientConfig ?? defaultClientConfig;
  const ratchetTree = params.ratchetTree;
  const resumingFromState = params.resumingFromState;
  const keyPackageRef = await makeKeyPackageRef(keyPackage, cs.hash);
  const privKey = await cs.hpke.importPrivateKey(privateKeys.initPrivateKey);
  const groupSecrets = await decryptGroupSecrets(privKey, keyPackageRef, welcome, cs.hpke);
  if (groupSecrets === void 0)
    throw new CodecError("Could not decode group secrets");
  const resumptionPsk = groupSecrets.psks.find((id) => id.psktype === pskTypes.resumption);
  if (params.expectedResumptionPskUsage !== void 0) {
    if (resumptionPsk === void 0)
      throw new ValidationError("Missing required resumption PSK");
    if (resumptionPsk.usage !== params.expectedResumptionPskUsage)
      throw new ValidationError("Resumption PSK usage mismatch");
  }
  const zeroes = new Uint8Array(cs.kdf.size);
  const pskSecret = await accumulatePskSecret(groupSecrets.psks, pskSearch, cs, zeroes, resumingFromState !== void 0);
  const gi = await decryptGroupInfo(welcome, groupSecrets.joinerSecret, pskSecret, cs);
  if (gi === void 0)
    throw new CodecError("Could not decode group info");
  if (resumptionPsk !== void 0) {
    if (resumingFromState === void 0)
      throw new ValidationError("No prior state passed for resumption");
    if (resumptionPsk.pskEpoch !== resumingFromState.groupContext.epoch)
      throw new ValidationError("Epoch mismatch");
    if (!constantTimeEqual(resumptionPsk.pskGroupId, resumingFromState.groupContext.groupId))
      throw new ValidationError("old groupId mismatch");
    if (gi.groupContext.epoch !== 1n)
      throw new ValidationError("Resumption must be started at epoch 1");
    if (resumptionPsk.usage === resumptionPSKUsages.reinit) {
      if (resumingFromState.groupActiveState.kind !== "suspendedPendingReinit")
        throw new ValidationError("Found reinit psk but no old suspended clientState");
      if (!constantTimeEqual(resumingFromState.groupActiveState.reinit.groupId, gi.groupContext.groupId))
        throw new ValidationError("new groupId mismatch");
      if (resumingFromState.groupActiveState.reinit.version !== gi.groupContext.version)
        throw new ValidationError("Version mismatch");
      if (resumingFromState.groupActiveState.reinit.cipherSuite !== gi.groupContext.cipherSuite)
        throw new ValidationError("Ciphersuite mismatch");
      if (!extensionsEqual(resumingFromState.groupActiveState.reinit.extensions, gi.groupContext.extensions))
        throw new ValidationError("Extensions mismatch");
    }
  }
  const allExtensionsSupported = extensionsSupportedByCapabilities(gi.groupContext.extensions, keyPackage.leafNode.capabilities);
  if (!allExtensionsSupported)
    throw new UsageError("client does not support every extension in the GroupContext");
  const tree = ratchetTreeFromExtension(gi) ?? ratchetTree;
  if (tree === void 0)
    throw new UsageError("No RatchetTree passed and no ratchet_tree extension");
  const signerNode = tree[leafToNodeIndex(toLeafIndex(gi.signer))];
  if (signerNode === void 0) {
    throw new ValidationError("Could not find signer leafNode");
  }
  if (signerNode.nodeType === nodeTypes.parent)
    throw new ValidationError("Expected non blank leaf node");
  const groupInfoSignatureVerified = await verifyGroupInfoSignature(gi, signerNode.leaf.signaturePublicKey, cs.signature);
  if (!groupInfoSignatureVerified)
    throw new CryptoVerificationError("Could not verify groupInfo signature");
  if (gi.groupContext.cipherSuite !== keyPackage.cipherSuite)
    throw new ValidationError("cipher suite in the GroupInfo does not match the cipher_suite in the KeyPackage");
  const treeHashCache = [];
  throwIfDefined(await validateRatchetTree(tree, gi.groupContext, clientConfig.lifetimeConfig, authService2, gi.groupContext.treeHash, cs, treeHashCache));
  const newLeaf = findLeafIndex(tree, keyPackage.leafNode);
  if (newLeaf === void 0)
    throw new ValidationError("Could not find own leaf when processing welcome");
  const privateKeyPath = {
    leafIndex: newLeaf,
    privateKeys: { [leafToNodeIndex(newLeaf)]: privateKeys.hpkePrivateKey }
  };
  const ancestorNodeIndex = firstCommonAncestor(tree, newLeaf, toLeafIndex(gi.signer));
  const updatedPkp = groupSecrets.pathSecret === void 0 ? privateKeyPath : mergePrivateKeyPaths(await toPrivateKeyPath(await pathToRoot(tree, ancestorNodeIndex, groupSecrets.pathSecret, cs.kdf), newLeaf, cs, tree), privateKeyPath);
  const [keySchedule, encryptionSecret] = await deriveKeySchedule(groupSecrets.joinerSecret, pskSecret, gi.groupContext, cs.kdf);
  const confirmationTagVerified = await verifyGroupInfoConfirmationTag(gi, groupSecrets.joinerSecret, pskSecret, cs);
  if (!confirmationTagVerified)
    throw new CryptoVerificationError("Could not verify confirmation tag");
  const secretTree = createSecretTree(leafWidth(tree.length), encryptionSecret);
  zeroOutUint8Array(groupSecrets.joinerSecret);
  return {
    state: {
      groupContext: gi.groupContext,
      ratchetTree: tree,
      privatePath: updatedPkp,
      signaturePrivateKey: privateKeys.signaturePrivateKey,
      confirmationTag: gi.confirmationTag,
      unappliedProposals: {},
      keySchedule,
      secretTree,
      historicalReceiverData: /* @__PURE__ */ new Map(),
      groupActiveState: { kind: "active" },
      treeHashCache
    },
    groupInfoExtensions: gi.extensions
  };
}
async function joinGroupWithExtensions(params) {
  return joinGroupInternal(params);
}
async function createGroup(params) {
  const { context: context2, groupId, keyPackage, privateKeyPackage } = params;
  const extensions = params.extensions ?? [];
  const authService2 = context2.authService;
  const cs = context2.cipherSuite;
  const ratchetTree = [{ nodeType: nodeTypes.leaf, leaf: keyPackage.leafNode }];
  const privatePath = {
    leafIndex: 0,
    privateKeys: { [0]: privateKeyPackage.hpkePrivateKey }
  };
  const confirmedTranscriptHash = new Uint8Array();
  const groupContext = {
    version: protocolVersions.mls10,
    cipherSuite: cs.id,
    epoch: 0n,
    treeHash: await treeHashRoot(ratchetTree, cs.hash),
    groupId,
    extensions,
    confirmedTranscriptHash
  };
  throwIfDefined(await validateExternalSenders(extensions, authService2));
  const epochSecret = cs.rng.randomBytes(cs.kdf.size);
  const keySchedule = await initializeKeySchedule(epochSecret, cs.kdf);
  const confirmationTag = await createConfirmationTag(keySchedule.confirmationKey, confirmedTranscriptHash, cs.hash);
  const encryptionSecret = await deriveSecret(epochSecret, "encryption", cs.kdf);
  const secretTree = createSecretTree(1, encryptionSecret);
  zeroOutUint8Array(epochSecret);
  return {
    ratchetTree,
    keySchedule,
    secretTree,
    privatePath,
    signaturePrivateKey: privateKeyPackage.signaturePrivateKey,
    unappliedProposals: {},
    historicalReceiverData: /* @__PURE__ */ new Map(),
    groupContext,
    confirmationTag,
    groupActiveState: { kind: "active" },
    treeHashCache: []
  };
}
async function importSecret(privateKey, kemOutput, cs) {
  return cs.hpke.importSecret(await cs.hpke.importPrivateKey(privateKey), new TextEncoder().encode("MLS 1.0 external init secret"), kemOutput, cs.kdf.size, new Uint8Array());
}
function applyTreeMutations(mutableTree, grouped) {
  const updatedLeaves = [];
  const removedLeaves = [];
  for (const [leafIndex, proposal] of grouped.leafValidation.leafChanges) {
    updatedLeaves.push(leafIndex);
    if (leafIndex !== grouped.committerLeafIndex) {
      updateLeafNodeMutable(mutableTree, proposal.newLeafNode, leafToNodeIndex(leafIndex));
    }
  }
  for (const removed of grouped.leafValidation.removals) {
    removeLeafNodeMutable(mutableTree, removed);
    removedLeaves.push(removed);
  }
  const addedLeafNodes = new Array(grouped.leafValidation.adds.length);
  for (const [index, add4] of grouped.leafValidation.adds.entries()) {
    const leafNodeIndex = addLeafNodeMutable(mutableTree, add4.keyPackage.leafNode);
    const leafIndex = nodeToLeafIndex(leafNodeIndex);
    addedLeafNodes[index] = [leafIndex, add4.keyPackage];
    updatedLeaves.push(leafIndex);
  }
  return { addedLeafNodes, updatedLeaves, removedLeaves };
}
async function processProposal(state, content, proposal, senderLeafIndex, clientConfig, authService2, impl) {
  const requiredCapabilities = findExtension(defaultExtensionTypes.required_capabilities, state.groupContext.extensions);
  if (!isDefaultProposal(proposal) && !supportsNonDefaultProposalType(proposal.proposalType, getOwnLeafNode(state).capabilities.proposals)) {
    throw new ValidationError(`Unsupported proposal type: ${proposal.proposalType}`);
  }
  if (isDefaultProposal(proposal)) {
    switch (proposal.proposalType) {
      case defaultProposalTypes.add:
        await validateAddProposal(proposal, state, requiredCapabilities, clientConfig, authService2, impl);
        break;
      case defaultProposalTypes.psk:
        validatePskId(proposal.psk.preSharedKeyId, impl.kdf.size);
        break;
      case defaultProposalTypes.update:
        if (senderLeafIndex === void 0)
          throw new ValidationError("Received an Update proposal from a non-member");
        await validateUpdateProposal(proposal, senderLeafIndex, requiredCapabilities, clientConfig, state.groupContext, state.ratchetTree, authService2, impl);
        break;
      case defaultProposalTypes.group_context_extensions:
        await validateGroupContextExtensionProposal(proposal, state, clientConfig, authService2, state.ratchetTree, impl);
        break;
    }
  }
  return saveProposal(state, content, proposal, impl.hash);
}
async function validateAddProposal(proposal, state, requiredCapabilities, clientConfig, authService2, impl) {
  const validationInput = {
    adds: [{ authenticated: false, sentByClient: false, keyPackage: proposal.add.keyPackage }],
    leafChanges: /* @__PURE__ */ new Map(),
    removals: /* @__PURE__ */ new Set(),
    groupContextExtensions: void 0
  };
  const authIndices = await validateProposalsExtractAuthIndices(validationInput, [], requiredCapabilities, state.groupContext, state.groupContext.extensions, clientConfig, authService2.batchSize, impl.signature);
  throwIfDefined(validateProposalsAgainstFullTree(state.ratchetTree, authIndices.treeIndexes, validationInput, clientConfig.keyPackageEqualityConfig, /* @__PURE__ */ new Set(), void 0));
  if (authIndices.authInput.length > 0) {
    const authResult = await authenticateCredentials(authIndices.authInput, authService2);
    if (authResult.kind === "error") {
      throw new AuthenticationError(authResult.error);
    }
  }
}
async function validateUpdateProposal(proposal, senderLeafIndex, requiredCapabilities, clientConfig, groupContext, tree, authService2, impl) {
  const oldLeafNode = getLeafNode(tree, senderLeafIndex);
  const validationInput = {
    adds: [],
    leafChanges: /* @__PURE__ */ new Map([
      [senderLeafIndex, { oldLeafNode, newLeafNode: proposal.update.leafNode, authenticated: false }]
    ]),
    removals: /* @__PURE__ */ new Set(),
    groupContextExtensions: void 0
  };
  const authIndices = await validateProposalsExtractAuthIndices(validationInput, [], requiredCapabilities, groupContext, groupContext.extensions, clientConfig, authService2.batchSize, impl.signature);
  throwIfDefined(validateProposalsAgainstFullTree(tree, authIndices.treeIndexes, validationInput, clientConfig.keyPackageEqualityConfig, /* @__PURE__ */ new Set(), void 0));
  if (authIndices.authInput.length > 0) {
    const authResult = await authenticateCredentials(authIndices.authInput, authService2);
    if (authResult.kind === "error") {
      throw new AuthenticationError(authResult.error);
    }
  }
}
async function validateGroupContextExtensionProposal(proposal, state, clientConfig, authService2, tree, cs) {
  const gce = parseGce(proposal.groupContextExtensions, false);
  const validationInput = {
    adds: [],
    leafChanges: /* @__PURE__ */ new Map(),
    groupContextExtensions: gce,
    removals: /* @__PURE__ */ new Set()
  };
  const authIndices = await validateProposalsExtractAuthIndices(validationInput, [], gce.newRequiredCapabilities, state.groupContext, gce.groupContextExtensions, clientConfig, authService2.batchSize, cs.signature);
  throwIfDefined(validateProposalsAgainstFullTree(tree, authIndices.treeIndexes, validationInput, clientConfig.keyPackageEqualityConfig, /* @__PURE__ */ new Set(), gce));
  if (authIndices.authInput.length > 0) {
    const authResult = await authenticateCredentials(authIndices.authInput, authService2);
    if (authResult.kind === "error") {
      throw new AuthenticationError(authResult.error);
    }
  }
}
async function saveProposal(state, content, proposal, h) {
  const ref = await makeProposalRef(content, h);
  return {
    ...state,
    unappliedProposals: addUnappliedProposal(ref, state.unappliedProposals, proposal, getSenderLeafNodeIndex(content.content.sender))
  };
}
function addHistoricalReceiverData(state, clientConfig) {
  const withNew = addToMap(state.historicalReceiverData, state.groupContext.epoch, {
    secretTree: state.secretTree,
    ratchetTree: state.ratchetTree,
    senderDataSecret: state.keySchedule.senderDataSecret,
    groupContext: state.groupContext,
    resumptionPsk: state.keySchedule.resumptionPsk
  });
  const epochs = [...withNew.keys()];
  const result = epochs.length >= clientConfig.keyRetentionConfig.retainKeysForEpochs ? removeOldHistoricalReceiverData(withNew, clientConfig.keyRetentionConfig.retainKeysForEpochs) : [withNew, []];
  return result;
}
function removeOldHistoricalReceiverData(historicalReceiverData, max) {
  const sortedEpochs = [...historicalReceiverData.keys()].sort((a, b) => a < b ? -1 : 1);
  const cutoff = sortedEpochs.length - max;
  const toBeDeleted = [];
  for (let n = 0; n < cutoff; n++) {
    appendSecretTreeValues(historicalReceiverData.get(sortedEpochs[n]).secretTree, toBeDeleted);
  }
  if (max === 0) {
    return [/* @__PURE__ */ new Map(), toBeDeleted];
  } else {
    const map = new Map(sortedEpochs.slice(-max).map((epoch) => [epoch, historicalReceiverData.get(epoch)]));
    return [map, toBeDeleted];
  }
}
var publicGroupStateEncoder, treeHashCacheEncoder, treeHashCacheDecoder, groupStateEncoder, clientStateEncoder, publicGroupStateDecoder, groupStateDecoder, clientStateDecoder;
var init_clientState = __esm({
  "../../node_modules/ts-mls/dist/src/clientState.js"() {
    "use strict";
    init_authenticatedContent();
    init_extension();
    init_framedContent();
    init_groupContext();
    init_groupInfo();
    init_keyPackage();
    init_keySchedule();
    init_presharedkey();
    init_ratchetTree();
    init_secretTree();
    init_transcriptHash();
    init_treeHash();
    init_treemath();
    init_wireformat();
    init_proposalOrRefType();
    init_proposal();
    init_defaultProposalType();
    init_pathSecrets();
    init_privateKeyPath();
    init_unappliedProposals();
    init_pskIndex();
    init_sender();
    init_addToMap();
    init_byteArray();
    init_constantTimeCompare();
    init_mlsError();
    init_nodeType();
    init_protocolVersion();
    init_updatePath();
    init_welcome();
    init_clientConfig();
    init_tlsEncoder();
    init_variableLength();
    init_optional();
    init_groupActiveState();
    init_epochReceiverData();
    init_tlsDecoder();
    init_kdf();
    init_validation();
    init_defaultExtensionType();
    init_validationTreeContext();
    init_validationStructural();
    init_getLeafNodeAt();
    publicGroupStateEncoder = contramapBufferEncoders([groupContextEncoder, ratchetTreeEncoder], (state) => [state.groupContext, state.ratchetTree]);
    treeHashCacheEncoder = varLenTypeEncoder(optionalEncoder(varLenDataEncoder));
    treeHashCacheDecoder = varLenTypeDecoder(optionalDecoder(varLenDataDecoder));
    groupStateEncoder = contramapBufferEncoders([
      keyScheduleEncoder,
      secretTreeEncoder,
      privateKeyPathEncoder,
      varLenDataEncoder,
      unappliedProposalsEncoder,
      varLenDataEncoder,
      bigintMapEncoder(epochReceiverDataEncoder),
      groupActiveStateEncoder,
      treeHashCacheEncoder
    ], (state) => [
      state.keySchedule,
      state.secretTree,
      state.privatePath,
      state.signaturePrivateKey,
      state.unappliedProposals,
      state.confirmationTag,
      state.historicalReceiverData,
      state.groupActiveState,
      state.treeHashCache
    ]);
    clientStateEncoder = contramapBufferEncoders([publicGroupStateEncoder, groupStateEncoder], (state) => [state, state]);
    publicGroupStateDecoder = mapDecoders([groupContextDecoder, ratchetTreeDecoder], (groupContext, ratchetTree) => ({
      groupContext,
      ratchetTree
    }));
    groupStateDecoder = mapDecoders([
      keyScheduleDecoder,
      secretTreeDecoder,
      privateKeyPathDecoder,
      varLenDataDecoder,
      unappliedProposalsDecoder,
      varLenDataDecoder,
      bigintMapDecoder(epochReceiverDataDecoder),
      groupActiveStateDecoder,
      treeHashCacheDecoder
    ], (keySchedule, secretTree, privatePath, signaturePrivateKey, unappliedProposals, confirmationTag, historicalReceiverData, groupActiveState, treeHashCache) => ({
      keySchedule,
      secretTree,
      privatePath,
      signaturePrivateKey,
      unappliedProposals,
      confirmationTag,
      historicalReceiverData,
      groupActiveState,
      treeHashCache
    }));
    clientStateDecoder = mapDecoders([publicGroupStateDecoder, groupStateDecoder], (publicState, state) => ({
      ...publicState,
      ...state
    }));
  }
});

// ../../node_modules/ts-mls/dist/src/privateMessage.js
function privateMessageContentDecoder(contentType) {
  switch (contentType) {
    case contentTypes.application:
      return decoderWithPadding(mapDecoders([varLenDataDecoder, varLenDataDecoder], (applicationData, signature) => ({
        contentType,
        applicationData,
        auth: { contentType, signature }
      })));
    case contentTypes.proposal:
      return decoderWithPadding(mapDecoders([proposalDecoder, varLenDataDecoder], (proposal, signature) => ({
        contentType,
        proposal,
        auth: { contentType, signature }
      })));
    case contentTypes.commit:
      return decoderWithPadding(mapDecoders([commitDecoder, varLenDataDecoder, framedContentAuthDataCommitDecoder], (commit, signature, auth) => ({
        contentType,
        commit,
        auth: { ...auth, signature, contentType }
      })));
  }
}
function privateMessageContentEncoder(config) {
  return (msg) => {
    switch (msg.contentType) {
      case contentTypes.application:
        return encoderWithPadding(contramapBufferEncoders([varLenDataEncoder, framedContentAuthDataEncoder], (m) => [m.applicationData, m.auth]), config)(msg);
      case contentTypes.proposal:
        return encoderWithPadding(contramapBufferEncoders([proposalEncoder, framedContentAuthDataEncoder], (m) => [m.proposal, m.auth]), config)(msg);
      case contentTypes.commit:
        return encoderWithPadding(contramapBufferEncoders([commitEncoder, framedContentAuthDataEncoder], (m) => [m.commit, m.auth]), config)(msg);
    }
  };
}
async function decryptSenderData(msg, senderDataSecret, cs) {
  const key = await expandSenderDataKey(cs, senderDataSecret, msg.ciphertext);
  const nonce = await expandSenderDataNonce(cs, senderDataSecret, msg.ciphertext);
  const aad = {
    groupId: msg.groupId,
    epoch: msg.epoch,
    contentType: msg.contentType
  };
  const decrypted = await cs.hpke.decryptAead(key, nonce, encode(senderDataAADEncoder, aad), msg.encryptedSenderData);
  return senderDataDecoder(decrypted, 0)?.[0];
}
async function encryptSenderData(senderDataSecret, senderData, aad, ciphertext, cs) {
  const key = await expandSenderDataKey(cs, senderDataSecret, ciphertext);
  const nonce = await expandSenderDataNonce(cs, senderDataSecret, ciphertext);
  return await cs.hpke.encryptAead(key, nonce, encode(senderDataAADEncoder, aad), encode(senderDataEncoder, senderData));
}
function toAuthenticatedContent(content, msg, senderLeafIndex) {
  return {
    wireformat: wireformats.mls_private_message,
    content: {
      groupId: msg.groupId,
      epoch: msg.epoch,
      sender: {
        senderType: senderTypes.member,
        leafIndex: senderLeafIndex
      },
      authenticatedData: msg.authenticatedData,
      ...content
    },
    auth: content.auth
  };
}
function encoderWithPadding(encoder, config) {
  return (t) => {
    const [len, write] = encoder(t);
    const totalLength = len + byteLengthToPad(len, config);
    return [
      totalLength,
      (offset, buffer) => {
        write(offset, buffer);
      }
    ];
  };
}
function decoderWithPadding(decoder) {
  return (bytes, offset) => {
    const result = decoder(bytes, offset);
    if (result === void 0)
      return void 0;
    const [decoded, innerOffset] = result;
    const paddingBytes = bytes.subarray(offset + innerOffset, bytes.length);
    const allZeroes = paddingBytes.every((byte) => byte === 0);
    if (!allZeroes)
      return void 0;
    return [decoded, bytes.length];
  };
}
var privateMessageEncoder, privateMessageDecoder, privateContentAADEncoder, privateContentAADDecoder;
var init_privateMessage = __esm({
  "../../node_modules/ts-mls/dist/src/privateMessage.js"() {
    "use strict";
    init_number();
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_commit();
    init_contentType();
    init_framedContent();
    init_paddingConfig();
    init_proposal();
    init_sender();
    init_wireformat();
    privateMessageEncoder = contramapBufferEncoders([varLenDataEncoder, uint64Encoder, contentTypeEncoder, varLenDataEncoder, varLenDataEncoder, varLenDataEncoder], (msg) => [msg.groupId, msg.epoch, msg.contentType, msg.authenticatedData, msg.encryptedSenderData, msg.ciphertext]);
    privateMessageDecoder = mapDecoders([varLenDataDecoder, uint64Decoder, contentTypeDecoder, varLenDataDecoder, varLenDataDecoder, varLenDataDecoder], (groupId, epoch, contentType, authenticatedData, encryptedSenderData, ciphertext) => ({
      groupId,
      epoch,
      contentType,
      authenticatedData,
      encryptedSenderData,
      ciphertext
    }));
    privateContentAADEncoder = contramapBufferEncoders([varLenDataEncoder, uint64Encoder, contentTypeEncoder, varLenDataEncoder], (aad) => [aad.groupId, aad.epoch, aad.contentType, aad.authenticatedData]);
    privateContentAADDecoder = mapDecoders([varLenDataDecoder, uint64Decoder, contentTypeDecoder, varLenDataDecoder], (groupId, epoch, contentType, authenticatedData) => ({
      groupId,
      epoch,
      contentType,
      authenticatedData
    }));
  }
});

// ../../node_modules/ts-mls/dist/src/messageProtection.js
async function protectApplicationData(signKey, senderDataSecret, applicationData, authenticatedData, groupContext, secretTree, leafIndex, paddingConfig, cs) {
  const tbs = {
    protocolVersion: groupContext.version,
    wireformat: wireformats.mls_private_message,
    content: {
      contentType: contentTypes.application,
      applicationData,
      groupId: groupContext.groupId,
      epoch: groupContext.epoch,
      sender: {
        senderType: senderTypes.member,
        leafIndex
      },
      authenticatedData
    },
    senderType: senderTypes.member,
    context: groupContext
  };
  const auth = await signFramedContentApplicationOrProposal(signKey, tbs, cs);
  const content = {
    ...tbs.content,
    auth
  };
  const result = await protect(senderDataSecret, authenticatedData, groupContext, secretTree, content, leafIndex, paddingConfig, cs);
  return { newSecretTree: result.tree, privateMessage: result.privateMessage, consumed: result.consumed };
}
async function protect(senderDataSecret, authenticatedData, groupContext, secretTree, content, leafIndex, config, cs) {
  const { newTree, generation, reuseGuard, nonce, key, consumed } = await consumeRatchet(secretTree, toLeafIndex(leafIndex), content.contentType, cs);
  const aad = {
    groupId: groupContext.groupId,
    epoch: groupContext.epoch,
    contentType: content.contentType,
    authenticatedData
  };
  const ciphertext = await cs.hpke.encryptAead(key, nonce, encode(privateContentAADEncoder, aad), encode(privateMessageContentEncoder(config), content));
  const senderData = {
    leafIndex,
    generation,
    reuseGuard
  };
  const senderAad = {
    groupId: groupContext.groupId,
    epoch: groupContext.epoch,
    contentType: content.contentType
  };
  const encryptedSenderData = await encryptSenderData(senderDataSecret, senderData, senderAad, ciphertext, cs);
  return {
    privateMessage: {
      groupId: groupContext.groupId,
      epoch: groupContext.epoch,
      encryptedSenderData,
      contentType: content.contentType,
      authenticatedData,
      ciphertext
    },
    tree: newTree,
    consumed
  };
}
async function unprotectPrivateMessage(senderDataSecret, msg, secretTree, ratchetTree, groupContext, config, cs, overrideSignatureKey) {
  const senderData = await decryptSenderData(msg, senderDataSecret, cs);
  if (senderData === void 0)
    throw new CodecError("Could not decode senderdata");
  throwIfDefined(validateSenderData(senderData, ratchetTree));
  const { key, nonce, newTree, consumed } = await ratchetToGeneration(secretTree, senderData, msg.contentType, config, cs);
  const aad = {
    groupId: msg.groupId,
    epoch: msg.epoch,
    contentType: msg.contentType,
    authenticatedData: msg.authenticatedData
  };
  const decrypted = await cs.hpke.decryptAead(key, nonce, encode(privateContentAADEncoder, aad), msg.ciphertext);
  const pmc = privateMessageContentDecoder(msg.contentType)(decrypted, 0)?.[0];
  if (pmc === void 0)
    throw new CodecError("Could not decode PrivateMessageContent");
  const content = toAuthenticatedContent(pmc, msg, senderData.leafIndex);
  const signaturePublicKey = overrideSignatureKey !== void 0 ? overrideSignatureKey : getSignaturePublicKeyFromLeafIndex(ratchetTree, toLeafIndex(senderData.leafIndex));
  const signatureValid = await verifyFramedContentSignature(signaturePublicKey, wireformats.mls_private_message, content.content, content.auth, groupContext, cs.signature);
  if (!signatureValid)
    throw new CryptoVerificationError("Signature invalid");
  return { tree: newTree, content, consumed, senderLeafIndex: senderData.leafIndex };
}
function validateSenderData(senderData, tree) {
  try {
    getLeafNode(tree, toLeafIndex(senderData.leafIndex));
  } catch (e) {
    return new ValidationError("SenderData did not point to a non-blank leaf node");
  }
}
var init_messageProtection = __esm({
  "../../node_modules/ts-mls/dist/src/messageProtection.js"() {
    "use strict";
    init_framedContent();
    init_privateMessage();
    init_secretTree();
    init_ratchetTree();
    init_sender();
    init_treemath();
    init_mlsError();
    init_tlsEncoder();
    init_contentType();
    init_wireformat();
    init_validation();
    init_getLeafNodeAt();
  }
});

// ../../node_modules/ts-mls/dist/src/publicMessage.js
function publicMessageInfoDecoder(senderType) {
  switch (senderType) {
    case senderTypes.member:
      return mapDecoder(varLenDataDecoder, (membershipTag) => ({
        senderType,
        membershipTag
      }));
    case senderTypes.external:
    case senderTypes.new_member_proposal:
    case senderTypes.new_member_commit:
      return succeedDecoder({ senderType });
  }
}
function findSignaturePublicKey(ratchetTree, groupContext, framedContent) {
  switch (framedContent.sender.senderType) {
    case senderTypes.member:
      return getSignaturePublicKeyFromLeafIndex(ratchetTree, toLeafIndex(framedContent.sender.leafIndex));
    case senderTypes.external: {
      const sender = senderFromExtension(groupContext.extensions, framedContent.sender.senderIndex);
      if (sender === void 0)
        throw new ValidationError("Received external but no external_sender extension");
      return sender.signaturePublicKey;
    }
    case senderTypes.new_member_proposal:
      if (framedContent.contentType !== contentTypes.proposal)
        throw new ValidationError("Received new_member_proposal but contentType is not proposal");
      if (!isDefaultProposal(framedContent.proposal) || framedContent.proposal.proposalType !== defaultProposalTypes.add)
        throw new ValidationError("Received new_member_proposal but proposalType was not add");
      return framedContent.proposal.add.keyPackage.leafNode.signaturePublicKey;
    case senderTypes.new_member_commit: {
      if (framedContent.contentType !== contentTypes.commit)
        throw new ValidationError("Received new_member_commit but contentType is not commit");
      if (framedContent.commit.path === void 0)
        throw new ValidationError("Commit contains no update path");
      return framedContent.commit.path.leafNode.signaturePublicKey;
    }
  }
}
function senderFromExtension(extensions, senderIndex) {
  return findExtension(defaultExtensionTypes.external_senders, extensions)?.[senderIndex];
}
var publicMessageInfoEncoder, publicMessageEncoder, publicMessageDecoder;
var init_publicMessage = __esm({
  "../../node_modules/ts-mls/dist/src/publicMessage.js"() {
    "use strict";
    init_tlsDecoder();
    init_tlsEncoder();
    init_variableLength();
    init_extension();
    init_framedContent();
    init_mlsError();
    init_defaultProposalType();
    init_defaultExtensionType();
    init_ratchetTree();
    init_sender();
    init_treemath();
    init_proposal();
    init_contentType();
    publicMessageInfoEncoder = (info) => {
      switch (info.senderType) {
        case senderTypes.member:
          return varLenDataEncoder(info.membershipTag);
        case senderTypes.external:
        case senderTypes.new_member_proposal:
        case senderTypes.new_member_commit:
          return encVoid;
      }
    };
    publicMessageEncoder = contramapBufferEncoders([framedContentEncoder, framedContentAuthDataEncoder, publicMessageInfoEncoder], (msg) => [msg.content, msg.auth, msg]);
    publicMessageDecoder = flatMapDecoder(framedContentDecoder, (content) => mapDecoders([framedContentAuthDataDecoder(content.contentType), publicMessageInfoDecoder(content.sender.senderType)], (auth, info) => ({
      ...info,
      content,
      auth
    })));
  }
});

// ../../node_modules/ts-mls/dist/src/messageProtectionPublic.js
async function protectPublicMessage(membershipKey, groupContext, content, cs) {
  if (content.content.contentType === contentTypes.application)
    throw new UsageError("Can't make an application message public");
  if (content.content.sender.senderType === senderTypes.member) {
    const authenticatedContent = {
      contentTbs: toTbs2(content.content, wireformats.mls_public_message, groupContext),
      auth: content.auth
    };
    const tag = await createMembershipTag(membershipKey, authenticatedContent, cs.hash);
    return {
      content: content.content,
      auth: content.auth,
      senderType: senderTypes.member,
      membershipTag: tag
    };
  }
  return {
    content: content.content,
    auth: content.auth,
    senderType: content.content.sender.senderType
  };
}
async function unprotectPublicMessage(membershipKey, groupContext, ratchetTree, msg, cs, overrideSignatureKey) {
  if (msg.content.contentType === contentTypes.application)
    throw new UsageError("Can't make an application message public");
  if (msg.senderType === senderTypes.member) {
    const authenticatedContent = {
      contentTbs: toTbs2(msg.content, wireformats.mls_public_message, groupContext),
      auth: msg.auth
    };
    if (!await verifyMembershipTag(membershipKey, authenticatedContent, msg.membershipTag, cs.hash))
      throw new CryptoVerificationError("Could not verify membership");
  }
  const signaturePublicKey = overrideSignatureKey !== void 0 ? overrideSignatureKey : findSignaturePublicKey(ratchetTree, groupContext, msg.content);
  const signatureValid = await verifyFramedContentSignature(signaturePublicKey, wireformats.mls_public_message, msg.content, msg.auth, groupContext, cs.signature);
  if (!signatureValid)
    throw new CryptoVerificationError("Signature invalid");
  return {
    wireformat: wireformats.mls_public_message,
    content: msg.content,
    auth: msg.auth
  };
}
var init_messageProtectionPublic = __esm({
  "../../node_modules/ts-mls/dist/src/messageProtectionPublic.js"() {
    "use strict";
    init_authenticatedContent();
    init_framedContent();
    init_mlsError();
    init_publicMessage();
    init_sender();
    init_contentType();
    init_wireformat();
  }
});

// ../../node_modules/ts-mls/dist/src/createCommit.js
async function createCommitInternal(params) {
  const { context: context2, state, resumingFromState: pskState, ...options } = params;
  const { cipherSuite } = context2;
  const pskIndex = makePskIndex(pskState ?? state, context2.externalPsks ?? {});
  const clientConfig = context2.clientConfig ?? defaultClientConfig;
  const { wireAsPublicMessage = false, extraProposals = [], ratchetTreeExtension = false, authenticatedData = new Uint8Array(), groupInfoExtensions = [] } = options;
  checkCanSendHandshakeMessages(state);
  const wireformat = wireAsPublicMessage ? "mls_public_message" : "mls_private_message";
  const allProposals = bundleAllProposals(state, extraProposals);
  const mutableTree = state.ratchetTree.slice();
  const res = await applyProposals(state, mutableTree, void 0, allProposals, toLeafIndex(state.privatePath.leafIndex), pskIndex, clientConfig, context2.authService, true, cipherSuite, pskState !== void 0);
  if (res.additionalResult.kind === "externalCommit")
    throw new UsageError("Cannot create externalCommit as a member");
  const needsUpdatePath = res.needsUpdatePath || options.leafNodePatch !== void 0;
  const suspendedPendingReinit = res.additionalResult.kind === "reinit" ? res.additionalResult.reinit : void 0;
  const touchedLeaves = needsUpdatePath ? [...res.updatedLeaves, ...res.removedLeaves, toLeafIndex(state.privatePath.leafIndex)] : [...res.updatedLeaves, ...res.removedLeaves];
  const treeHashCache = deriveTreeHashCache(mutableTree.length, state.treeHashCache, touchedLeaves);
  const updatedExtensions = res.additionalResult.kind === "memberCommit" && res.additionalResult.extensions !== void 0 ? res.additionalResult.extensions : state.groupContext.extensions;
  const groupContextWithExtensions = { ...state.groupContext, extensions: updatedExtensions };
  const excludeNodes = res.additionalResult.kind === "memberCommit" ? res.additionalResult.addedLeafNodes.map(([leafIndex]) => leafToNodeIndex(leafIndex)) : [];
  const signKey = params.leafNodePatch?.signatureKeyPair?.signKey ?? state.signaturePrivateKey;
  const [tree, updatePath, pathSecrets, newPrivateKey, precomputedTreeHash] = needsUpdatePath ? await createUpdatePath(mutableTree, toLeafIndex(state.privatePath.leafIndex), groupContextWithExtensions, signKey, cipherSuite, treeHashCache, excludeNodes, options.leafNodePatch) : [mutableTree, void 0, [], void 0, void 0];
  const privateKeys = mergePrivateKeyPaths(newPrivateKey !== void 0 ? updateLeafKey(state.privatePath, await cipherSuite.hpke.exportPrivateKey(newPrivateKey)) : state.privatePath, await toPrivateKeyPath(pathToPathSecrets(pathSecrets), state.privatePath.leafIndex, cipherSuite, tree));
  const lastPathSecret = pathSecrets.at(-1);
  const commitSecret = lastPathSecret === void 0 ? new Uint8Array(cipherSuite.kdf.size) : await getCommitSecret(tree, toNodeIndex(lastPathSecret.nodeIndex), lastPathSecret.secret, cipherSuite.kdf);
  const { signature, framedContent } = await createContentCommitSignature(state.groupContext, wireformat, { proposals: allProposals, path: updatePath }, { senderType: senderTypes.member, leafIndex: state.privatePath.leafIndex }, authenticatedData, state.signaturePrivateKey, cipherSuite.signature);
  const treeHash2 = precomputedTreeHash ?? await treeHashRoot(tree, cipherSuite.hash, treeHashCache);
  const updatedGroupContext = await nextEpochContext(groupContextWithExtensions, wireformat, framedContent, signature, treeHash2, state.confirmationTag, cipherSuite.hash);
  const epochSecrets = await initializeEpoch(state.keySchedule.initSecret, commitSecret, updatedGroupContext, res.pskSecret, cipherSuite.kdf);
  const confirmationTag = await createConfirmationTag(epochSecrets.keySchedule.confirmationKey, updatedGroupContext.confirmedTranscriptHash, cipherSuite.hash);
  const authData = {
    contentType: framedContent.contentType,
    signature,
    confirmationTag
  };
  const [commit, updatedSecretTree, consumedSecrets] = await protectCommit(wireAsPublicMessage, state, clientConfig, authenticatedData, framedContent, authData, cipherSuite);
  const welcome = await createWelcome(ratchetTreeExtension, updatedGroupContext, confirmationTag, state, tree, cipherSuite, epochSecrets, res, pathSecrets, groupInfoExtensions);
  const groupActiveState = res.selfRemoved ? { kind: "removedFromGroup" } : suspendedPendingReinit !== void 0 ? { kind: "suspendedPendingReinit", reinit: suspendedPendingReinit } : { kind: "active" };
  const currentState = { ...state, secretTree: updatedSecretTree };
  const [historicalReceiverData, consumedEpochData] = addHistoricalReceiverData(currentState, clientConfig);
  const newState = {
    groupContext: updatedGroupContext,
    ratchetTree: tree,
    secretTree: createSecretTree(leafWidth(tree.length), epochSecrets.encryptionSecret),
    keySchedule: epochSecrets.keySchedule,
    privatePath: privateKeys,
    unappliedProposals: {},
    historicalReceiverData,
    confirmationTag,
    signaturePrivateKey: signKey,
    groupActiveState,
    treeHashCache
  };
  zeroOutUint8Array(commitSecret);
  zeroOutUint8Array(epochSecrets.joinerSecret);
  const consumed = [...consumedSecrets, ...consumedEpochData, state.keySchedule.initSecret];
  const newPrivateKeys = Object.entries(privateKeys.privateKeys).filter(([nodeIndex, key]) => key !== state.privatePath.privateKeys[Number(nodeIndex)]).map(([, key]) => key);
  const consumedOnReject = [
    ...consumedSecrets,
    ...Object.values({ ...epochSecrets.keySchedule }),
    epochSecrets.encryptionSecret,
    ...newPrivateKeys
  ];
  const mlsWelcome = welcome ? { welcome, wireformat: wireformats.mls_welcome, version: protocolVersions.mls10 } : void 0;
  return {
    newState,
    newStateOnReject: currentState,
    welcome: mlsWelcome,
    commit,
    consumed,
    consumedOnReject
  };
}
async function createCommit(params) {
  return createCommitInternal(params);
}
function bundleAllProposals(state, extraProposals) {
  const refs = Object.keys(state.unappliedProposals).map((p) => ({
    proposalOrRefType: proposalOrRefTypes.reference,
    reference: base64ToBytes(p)
  }));
  const proposals = extraProposals.map((p) => ({
    proposalOrRefType: proposalOrRefTypes.proposal,
    proposal: p
  }));
  return [...refs, ...proposals];
}
async function createWelcome(ratchetTreeExtension, groupContext, confirmationTag, state, tree, cs, epochSecrets, res, pathSecrets, extensions) {
  const groupInfo = ratchetTreeExtension ? await createGroupInfoWithRatchetTree(groupContext, confirmationTag, state, tree, extensions, cs) : await createGroupInfo(groupContext, confirmationTag, state, extensions, cs);
  const encryptedGroupInfo = await encryptGroupInfo(groupInfo, epochSecrets.welcomeSecret, cs);
  const encryptedGroupSecrets = res.additionalResult.kind === "memberCommit" ? await Promise.all(res.additionalResult.addedLeafNodes.map(([leafNodeIndex, keyPackage]) => {
    return createEncryptedGroupSecrets(tree, leafNodeIndex, state, pathSecrets, cs, keyPackage, encryptedGroupInfo, epochSecrets, res);
  })) : [];
  return encryptedGroupSecrets.length > 0 ? {
    cipherSuite: groupContext.cipherSuite,
    secrets: encryptedGroupSecrets,
    encryptedGroupInfo
  } : void 0;
}
async function createEncryptedGroupSecrets(tree, leafNodeIndex, state, pathSecrets, cs, keyPackage, encryptedGroupInfo, epochSecrets, res) {
  const nodeIndex = firstCommonAncestor(tree, leafNodeIndex, toLeafIndex(state.privatePath.leafIndex));
  const pathSecret = pathSecrets.find((ps) => ps.nodeIndex === nodeIndex);
  const pk = await cs.hpke.importPublicKey(keyPackage.initKey);
  const egs = await encryptGroupSecrets(pk, encryptedGroupInfo, { joinerSecret: epochSecrets.joinerSecret, pathSecret: pathSecret?.secret, psks: res.pskIds }, cs.hpke);
  const ref = await makeKeyPackageRef(keyPackage, cs.hash);
  return { newMember: ref, encryptedGroupSecrets: { kemOutput: egs.enc, ciphertext: egs.ct } };
}
async function createGroupInfo(groupContext, confirmationTag, state, extensions, cs) {
  const groupInfoTbs = {
    groupContext,
    extensions,
    confirmationTag,
    signer: state.privatePath.leafIndex
  };
  return signGroupInfo(groupInfoTbs, state.signaturePrivateKey, cs.signature);
}
async function createGroupInfoWithRatchetTree(groupContext, confirmationTag, state, tree, extensions, cs) {
  const gi = await createGroupInfo(groupContext, confirmationTag, state, [
    ...extensions,
    { extensionType: defaultExtensionTypes.ratchet_tree, extensionData: encode(ratchetTreeEncoder, tree) }
  ], cs);
  return gi;
}
async function protectCommit(publicMessage, state, clientConfig, authenticatedData, content, authData, cs) {
  const wireformat = publicMessage ? wireformats.mls_public_message : wireformats.mls_private_message;
  const authenticatedContent = {
    wireformat,
    content,
    auth: authData
  };
  if (publicMessage) {
    const msg = await protectPublicMessage(state.keySchedule.membershipKey, state.groupContext, authenticatedContent, cs);
    return [
      { version: protocolVersions.mls10, wireformat: wireformats.mls_public_message, publicMessage: msg },
      state.secretTree,
      []
    ];
  } else {
    const res = await protect(state.keySchedule.senderDataSecret, authenticatedData, state.groupContext, state.secretTree, { ...content, auth: authData }, state.privatePath.leafIndex, clientConfig.paddingConfig, cs);
    return [
      {
        version: protocolVersions.mls10,
        wireformat: wireformats.mls_private_message,
        privateMessage: res.privateMessage
      },
      res.tree,
      res.consumed
    ];
  }
}
async function applyUpdatePathSecret(tree, privatePath, senderLeafIndex, gc, path, excludeNodes, cs) {
  const { nodeIndex: ancestorNodeIndex, resolution: resolution2, updateNode } = firstMatchAncestor(tree, toLeafIndex(privatePath.leafIndex), senderLeafIndex, path);
  for (const [i, nodeIndex] of filterNewLeaves(resolution2, excludeNodes).entries()) {
    if (privatePath.privateKeys[nodeIndex] !== void 0) {
      const key = await cs.hpke.importPrivateKey(privatePath.privateKeys[nodeIndex]);
      const ct = updateNode.encryptedPathSecret[i];
      const pathSecret = await decryptWithLabel(key, "UpdatePathNode", encode(groupContextEncoder, gc), ct.kemOutput, ct.ciphertext, cs.hpke);
      return { nodeIndex: ancestorNodeIndex, pathSecret };
    }
  }
  throw new InternalError("No overlap between provided private keys and update path");
}
function filterNewLeaves(resolution2, excludeNodes) {
  const set = new Set(excludeNodes);
  return resolution2.filter((i) => !set.has(i));
}
function deriveTreeHashCache(newLen, oldCache, touchedLeaves) {
  const cache = oldCache.slice(0, newLen);
  if (cache.length < newLen)
    cache.length = newLen;
  const newLeafWidth = leafWidth(newLen);
  for (const leaf of touchedLeaves) {
    if (leaf >= newLeafWidth)
      continue;
    const leafNode = leafToNodeIndex(leaf);
    cache[leafNode] = void 0;
    for (const anc of directPath(leafNode, newLeafWidth))
      cache[anc] = void 0;
  }
  return cache;
}
var init_createCommit = __esm({
  "../../node_modules/ts-mls/dist/src/createCommit.js"() {
    "use strict";
    init_clientState();
    init_clientState();
    init_protocolVersion();
    init_hpke();
    init_framedContent();
    init_sender();
    init_groupContext();
    init_groupInfo();
    init_keyPackage();
    init_keySchedule();
    init_messageProtection();
    init_messageProtectionPublic();
    init_pathSecrets();
    init_privateKeyPath();
    init_defaultExtensionType();
    init_proposalOrRefType();
    init_ratchetTree();
    init_secretTree();
    init_treeHash();
    init_treemath();
    init_updatePath();
    init_byteArray();
    init_welcome();
    init_mlsError();
    init_clientConfig();
    init_tlsEncoder();
    init_wireformat();
  }
});

// ../../node_modules/ts-mls/dist/src/createMessage.js
async function createApplicationMessage(params) {
  const context2 = params.context;
  const state = params.state;
  const cs = context2.cipherSuite;
  const ad = params.authenticatedData ?? new Uint8Array();
  const clientConfig = context2.clientConfig ?? defaultClientConfig;
  const message = params.message;
  checkCanSendApplicationMessages(state);
  const result = await protectApplicationData(state.signaturePrivateKey, state.keySchedule.senderDataSecret, message, ad, state.groupContext, state.secretTree, state.privatePath.leafIndex, clientConfig.paddingConfig, cs);
  return {
    newState: { ...state, secretTree: result.newSecretTree },
    message: {
      version: protocolVersions.mls10,
      wireformat: wireformats.mls_private_message,
      privateMessage: result.privateMessage
    },
    consumed: result.consumed
  };
}
var init_createMessage = __esm({
  "../../node_modules/ts-mls/dist/src/createMessage.js"() {
    "use strict";
    init_clientState();
    init_messageProtection();
    init_protocolVersion();
    init_wireformat();
    init_clientConfig();
  }
});

// ../../node_modules/ts-mls/dist/src/incomingMessageAction.js
var acceptAll;
var init_incomingMessageAction = __esm({
  "../../node_modules/ts-mls/dist/src/incomingMessageAction.js"() {
    "use strict";
    acceptAll = () => "accept";
  }
});

// ../../node_modules/ts-mls/dist/src/processMessages.js
async function processPrivateMessage(params) {
  const context2 = params.context;
  const state = params.state;
  const cipherSuite = context2.cipherSuite;
  const pskSearch = makePskIndex(state, context2.externalPsks ?? {});
  const auth = context2.authService;
  const cb = params.callback ?? acceptAll;
  const clientConfig = context2.clientConfig ?? defaultClientConfig;
  const pm = params.privateMessage;
  if (pm.epoch < state.groupContext.epoch) {
    const receiverData = state.historicalReceiverData.get(pm.epoch);
    if (receiverData !== void 0) {
      const result2 = await unprotectPrivateMessage(receiverData.senderDataSecret, pm, receiverData.secretTree, receiverData.ratchetTree, receiverData.groupContext, clientConfig.keyRetentionConfig, cipherSuite);
      const newHistoricalReceiverData = addToMap(state.historicalReceiverData, pm.epoch, {
        ...receiverData,
        secretTree: result2.tree
      });
      const newState = { ...state, historicalReceiverData: newHistoricalReceiverData };
      if (result2.content.content.contentType === contentTypes.application) {
        return {
          kind: "applicationMessage",
          message: result2.content.content.applicationData,
          newState,
          consumed: result2.consumed,
          aad: result2.content.content.authenticatedData,
          senderLeafIndex: result2.senderLeafIndex
        };
      } else {
        throw new ValidationError("Cannot process commit or proposal from former epoch");
      }
    } else {
      throw new ValidationError("Cannot process message, epoch too old");
    }
  }
  const result = await unprotectPrivateMessage(state.keySchedule.senderDataSecret, pm, state.secretTree, state.ratchetTree, state.groupContext, clientConfig.keyRetentionConfig, cipherSuite);
  const updatedState = { ...state, secretTree: result.tree };
  if (result.content.content.contentType === contentTypes.application) {
    return {
      kind: "applicationMessage",
      message: result.content.content.applicationData,
      newState: updatedState,
      consumed: result.consumed,
      aad: result.content.content.authenticatedData,
      senderLeafIndex: result.senderLeafIndex
    };
  } else if (result.content.content.contentType === contentTypes.commit) {
    if (result.content.auth.contentType !== result.content.content.contentType)
      throw new ValidationError("Received content as commit, but not auth");
    const { newState, actionTaken, consumed } = await processCommit(updatedState, result.content.content, result.content.auth, "mls_private_message", pskSearch, cb, auth, clientConfig, cipherSuite);
    return {
      kind: "newState",
      newState,
      actionTaken,
      consumed: [...result.consumed, ...consumed],
      aad: result.content.content.authenticatedData,
      senderLeafIndex: result.senderLeafIndex
    };
  } else {
    const action = cb({
      kind: "proposal",
      proposal: {
        proposal: result.content.content.proposal,
        senderLeafIndex: getSenderLeafNodeIndex(result.content.content.sender)
      }
    });
    if (action === "reject")
      return {
        kind: "newState",
        newState: updatedState,
        actionTaken: action,
        consumed: result.consumed,
        aad: result.content.content.authenticatedData,
        senderLeafIndex: result.senderLeafIndex
      };
    else
      return {
        kind: "newState",
        newState: await processProposal(updatedState, result.content, result.content.content.proposal, toLeafIndex(result.senderLeafIndex), context2.clientConfig ?? defaultClientConfig, context2.authService, cipherSuite),
        actionTaken: action,
        consumed: result.consumed,
        aad: result.content.content.authenticatedData,
        senderLeafIndex: result.senderLeafIndex
      };
  }
}
async function processPublicMessage(params) {
  const context2 = params.context;
  const state = params.state;
  const cipherSuite = context2.cipherSuite;
  const pskSearch = makePskIndex(state, context2.externalPsks ?? {});
  const auth = context2.authService;
  const clientConfig = context2.clientConfig ?? defaultClientConfig;
  const pm = params.publicMessage;
  const callback = params.callback ?? acceptAll;
  if (!constantTimeEqual(pm.content.groupId, state.groupContext.groupId))
    throw new ValidationError("Group ID mismatch");
  if (pm.content.epoch !== state.groupContext.epoch)
    throw new ValidationError("Could not validate epoch");
  const content = await unprotectPublicMessage(state.keySchedule.membershipKey, state.groupContext, state.ratchetTree, pm, cipherSuite);
  if (content.content.contentType === contentTypes.proposal) {
    const action = callback({
      kind: "proposal",
      proposal: { proposal: content.content.proposal, senderLeafIndex: getSenderLeafNodeIndex(content.content.sender) }
    });
    if (action === "reject")
      return {
        newState: state,
        actionTaken: action,
        consumed: [],
        aad: content.content.authenticatedData,
        sender: content.content.sender
      };
    else
      return {
        newState: await processProposal(state, content, content.content.proposal, getSenderLeafNodeIndex(content.content.sender), context2.clientConfig ?? defaultClientConfig, context2.authService, cipherSuite),
        actionTaken: action,
        consumed: [],
        aad: content.content.authenticatedData,
        sender: content.content.sender
      };
  } else {
    if (content.auth.contentType !== content.content.contentType)
      throw new ValidationError("Received content as commit, but not auth");
    return processCommit(state, content.content, content.auth, "mls_public_message", pskSearch, callback, auth, clientConfig, cipherSuite);
  }
}
async function processCommit(state, content, auth, wireformat, pskSearch, callback, authService2, clientConfig, cs) {
  if (content.epoch !== state.groupContext.epoch)
    throw new ValidationError("Could not validate epoch");
  const senderLeafIndex = content.sender.senderType === senderTypes.member ? toLeafIndex(content.sender.leafIndex) : void 0;
  const mutableTree = state.ratchetTree.slice();
  const result = await applyProposals(state, mutableTree, content.commit.path, content.commit.proposals, senderLeafIndex, pskSearch, clientConfig, authService2, false, cs);
  const action = callback({ kind: "commit", senderLeafIndex, proposals: result.allProposals });
  if (action === "reject") {
    return {
      newState: state,
      actionTaken: action,
      consumed: [],
      aad: content.authenticatedData,
      sender: content.sender
    };
  }
  if (result.needsUpdatePath && content.commit.path === void 0)
    throw new ValidationError("Update path is required");
  if (result.selfRemoved) {
    return {
      newState: {
        ...state,
        ratchetTree: mutableTree,
        groupActiveState: { kind: "removedFromGroup" },
        unappliedProposals: {}
      },
      actionTaken: action,
      consumed: [],
      aad: content.authenticatedData,
      sender: content.sender
    };
  }
  const groupContextWithExtensions = result.additionalResult.kind === "memberCommit" && result.additionalResult.extensions !== void 0 ? { ...state.groupContext, extensions: result.additionalResult.extensions } : state.groupContext;
  const proposalTouchedLeaves = [...result.updatedLeaves, ...result.removedLeaves];
  const [pkp, commitSecret, newTreeHash, treeHashCache] = await applyTreeUpdate(content.commit.path, content.sender, mutableTree, cs, state, groupContextWithExtensions, result.additionalResult.kind === "memberCommit" ? result.additionalResult.addedLeafNodes.map((l) => leafToNodeIndex(toLeafIndex(l[0]))) : [findBlankLeafNodeIndex(mutableTree) ?? toNodeIndex(mutableTree.length + 1)], cs.kdf, proposalTouchedLeaves);
  const updatedGroupContext = await nextEpochContext(groupContextWithExtensions, wireformat, content, auth.signature, newTreeHash, state.confirmationTag, cs.hash);
  const initSecret = result.additionalResult.kind === "externalCommit" ? result.additionalResult.externalInitSecret : state.keySchedule.initSecret;
  const epochSecrets = await initializeEpoch(initSecret, commitSecret, updatedGroupContext, result.pskSecret, cs.kdf);
  const confirmationTagValid = await verifyConfirmationTag(epochSecrets.keySchedule.confirmationKey, auth.confirmationTag, updatedGroupContext.confirmedTranscriptHash, cs.hash);
  if (!confirmationTagValid)
    throw new CryptoVerificationError("Could not verify confirmation tag");
  const secretTree = createSecretTree(leafWidth(mutableTree.length), epochSecrets.encryptionSecret);
  const suspendedPendingReinit = result.additionalResult.kind === "reinit" ? result.additionalResult.reinit : void 0;
  const groupActiveState = suspendedPendingReinit !== void 0 ? { kind: "suspendedPendingReinit", reinit: suspendedPendingReinit } : { kind: "active" };
  const [historicalReceiverData, consumedEpochData] = addHistoricalReceiverData(state, clientConfig);
  zeroOutUint8Array(commitSecret);
  zeroOutUint8Array(epochSecrets.joinerSecret);
  const consumed = [...consumedEpochData, initSecret];
  return {
    newState: {
      ...state,
      secretTree,
      ratchetTree: mutableTree,
      privatePath: pkp,
      groupContext: updatedGroupContext,
      keySchedule: epochSecrets.keySchedule,
      confirmationTag: auth.confirmationTag,
      historicalReceiverData,
      unappliedProposals: {},
      groupActiveState,
      treeHashCache
    },
    actionTaken: action,
    consumed,
    aad: content.authenticatedData,
    sender: content.sender
  };
}
async function applyTreeUpdate(path, sender, mutableTree, cs, state, groupContext, excludeNodes, kdf, proposalTouchedLeaves) {
  if (path === void 0) {
    const cache = deriveTreeHashCache(mutableTree.length, state.treeHashCache, proposalTouchedLeaves);
    const treeHash2 = await treeHashRoot(mutableTree, cs.hash, cache);
    return [state.privatePath, new Uint8Array(kdf.size), treeHash2, cache];
  }
  if (sender.senderType === senderTypes.member) {
    const touched = [...proposalTouchedLeaves, toLeafIndex(sender.leafIndex)];
    const cache = deriveTreeHashCache(mutableTree.length, state.treeHashCache, touched);
    await applyUpdatePath(mutableTree, toLeafIndex(sender.leafIndex), path, cs.hash, cache, false, excludeNodes);
    const newTreeHash = await treeHashRoot(mutableTree, cs.hash, cache);
    const [pkp, commitSecret] = await updatePrivateKeyPath(mutableTree, state, toLeafIndex(sender.leafIndex), { ...groupContext, treeHash: newTreeHash, epoch: groupContext.epoch + 1n }, path, excludeNodes, cs);
    return [pkp, commitSecret, newTreeHash, cache];
  } else {
    const leafNodeIndex = addLeafNodeMutable(mutableTree, path.leafNode);
    const senderLeafIndex = nodeToLeafIndex(leafNodeIndex);
    const touched = [...proposalTouchedLeaves, senderLeafIndex];
    const cache = deriveTreeHashCache(mutableTree.length, state.treeHashCache, touched);
    await applyUpdatePath(mutableTree, senderLeafIndex, path, cs.hash, cache, true, excludeNodes);
    const newTreeHash = await treeHashRoot(mutableTree, cs.hash, cache);
    const [pkp, commitSecret] = await updatePrivateKeyPath(mutableTree, state, senderLeafIndex, { ...groupContext, treeHash: newTreeHash, epoch: groupContext.epoch + 1n }, path, excludeNodes, cs);
    return [pkp, commitSecret, newTreeHash, cache];
  }
}
async function updatePrivateKeyPath(tree, state, leafNodeIndex, groupContext, path, excludeNodes, cs) {
  const secret = await applyUpdatePathSecret(tree, state.privatePath, leafNodeIndex, groupContext, path, excludeNodes, cs);
  const { pathSecrets, commitSecret } = await derivePathSecrets(tree, secret.nodeIndex, secret.pathSecret, cs.kdf);
  const newPkp = mergePrivateKeyPaths(state.privatePath, await toPrivateKeyPath(pathSecrets, state.privatePath.leafIndex, cs, tree));
  return [newPkp, commitSecret];
}
async function processMessage(params) {
  const context2 = params.context;
  const state = params.state;
  const authService2 = context2.authService;
  const cs = context2.cipherSuite;
  const externalPsks = context2.externalPsks ?? {};
  const clientConfig = context2.clientConfig ?? defaultClientConfig;
  const message = params.message;
  const action = params.callback ?? acceptAll;
  if (message.wireformat === wireformats.mls_public_message) {
    const result = await processPublicMessage({
      context: { cipherSuite: cs, authService: authService2, externalPsks, clientConfig },
      state,
      publicMessage: message.publicMessage,
      callback: action
    });
    return { ...result, kind: "newState", senderLeafIndex: getSenderLeafNodeIndex(result.sender) };
  } else
    return processPrivateMessage({
      context: { cipherSuite: cs, authService: authService2, externalPsks, clientConfig },
      state,
      privateMessage: message.privateMessage,
      callback: action
    });
}
async function processKeyPackage(params) {
  const requiredCapabilities = findExtension(defaultExtensionTypes.required_capabilities, params.state.groupContext.extensions);
  throwIfDefined(await validateKeyPackage(params.keyPackage, params.state.groupContext, requiredCapabilities, false, params.context.clientConfig?.lifetimeConfig ?? defaultLifetimeConfig, params.context.cipherSuite.signature));
  const credentialValid = await params.context.authService.validateCredentialBatch([
    [
      {
        credential: params.keyPackage.leafNode.credential,
        signaturePublicKey: params.keyPackage.leafNode.signaturePublicKey
      }
    ]
  ]);
  if (credentialValid.kind === "error")
    throw new ValidationError(`Could not validate credential: ${credentialValid.error}`);
  return {
    proposalType: defaultProposalTypes.add,
    add: { keyPackage: params.keyPackage }
  };
}
var init_processMessages = __esm({
  "../../node_modules/ts-mls/dist/src/processMessages.js"() {
    "use strict";
    init_clientState();
    init_validation();
    init_createCommit();
    init_framedContent();
    init_incomingMessageAction();
    init_keySchedule();
    init_messageProtection();
    init_messageProtectionPublic();
    init_mlsError();
    init_pathSecrets();
    init_privateKeyPath();
    init_ratchetTree();
    init_secretTree();
    init_sender();
    init_treeHash();
    init_createCommit();
    init_treemath();
    init_updatePath();
    init_addToMap();
    init_wireformat();
    init_byteArray();
    init_constantTimeCompare();
    init_contentType();
    init_clientConfig();
    init_lifetimeConfig();
    init_defaultProposalType();
    init_extension();
    init_defaultExtensionType();
    init_validationStructural();
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/implementation/default/makeHashImpl.js
function makeHashImpl(sc, h) {
  return {
    async digest(data) {
      const result = await sc.digest(h, toBufferSource(data));
      return new Uint8Array(result);
    },
    async mac(key, data) {
      const result = await sc.sign("HMAC", await importMacKey(key, h), toBufferSource(data));
      return new Uint8Array(result);
    },
    async verifyMac(key, mac, data) {
      return sc.verify("HMAC", await importMacKey(key, h), toBufferSource(mac), toBufferSource(data));
    }
  };
}
function importMacKey(rawKey, h) {
  return crypto.subtle.importKey("raw", toBufferSource(rawKey), {
    name: "HMAC",
    hash: { name: h }
  }, false, ["sign", "verify"]);
}
var init_makeHashImpl = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/implementation/default/makeHashImpl.js"() {
    "use strict";
    init_byteArray();
  }
});

// ../../node_modules/@hpke/common/esm/src/errors.js
var HpkeError, InvalidParamError, SerializeError, DeserializeError, EncapError, DecapError, ExportError, SealError, OpenError, MessageLimitReachedError, DeriveKeyPairError, NotSupportedError;
var init_errors = __esm({
  "../../node_modules/@hpke/common/esm/src/errors.js"() {
    "use strict";
    HpkeError = class extends Error {
      constructor(e) {
        let message;
        if (e instanceof Error) {
          message = e.message;
        } else if (typeof e === "string") {
          message = e;
        } else {
          message = "";
        }
        super(message);
        this.name = this.constructor.name;
      }
    };
    InvalidParamError = class extends HpkeError {
    };
    SerializeError = class extends HpkeError {
    };
    DeserializeError = class extends HpkeError {
    };
    EncapError = class extends HpkeError {
    };
    DecapError = class extends HpkeError {
    };
    ExportError = class extends HpkeError {
    };
    SealError = class extends HpkeError {
    };
    OpenError = class extends HpkeError {
    };
    MessageLimitReachedError = class extends HpkeError {
    };
    DeriveKeyPairError = class extends HpkeError {
    };
    NotSupportedError = class extends HpkeError {
    };
  }
});

// ../../node_modules/@hpke/common/esm/_dnt.shims.js
function createMergeProxy(baseObj, extObj) {
  return new Proxy(baseObj, {
    get(_target, prop, _receiver) {
      if (prop in extObj) {
        return extObj[prop];
      } else {
        return baseObj[prop];
      }
    },
    set(_target, prop, value) {
      if (prop in extObj) {
        delete extObj[prop];
      }
      baseObj[prop] = value;
      return true;
    },
    deleteProperty(_target, prop) {
      let success = false;
      if (prop in extObj) {
        delete extObj[prop];
        success = true;
      }
      if (prop in baseObj) {
        delete baseObj[prop];
        success = true;
      }
      return success;
    },
    ownKeys(_target) {
      const baseKeys = Reflect.ownKeys(baseObj);
      const extKeys = Reflect.ownKeys(extObj);
      const extKeysSet = new Set(extKeys);
      return [...baseKeys.filter((k) => !extKeysSet.has(k)), ...extKeys];
    },
    defineProperty(_target, prop, desc) {
      if (prop in extObj) {
        delete extObj[prop];
      }
      Reflect.defineProperty(baseObj, prop, desc);
      return true;
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (prop in extObj) {
        return Reflect.getOwnPropertyDescriptor(extObj, prop);
      } else {
        return Reflect.getOwnPropertyDescriptor(baseObj, prop);
      }
    },
    has(_target, prop) {
      return prop in extObj || prop in baseObj;
    }
  });
}
var dntGlobals, dntGlobalThis;
var init_dnt_shims = __esm({
  "../../node_modules/@hpke/common/esm/_dnt.shims.js"() {
    "use strict";
    dntGlobals = {};
    dntGlobalThis = createMergeProxy(globalThis, dntGlobals);
  }
});

// ../../node_modules/@hpke/common/esm/src/algorithm.js
async function loadSubtleCrypto() {
  if (dntGlobalThis !== void 0 && globalThis.crypto !== void 0) {
    return globalThis.crypto.subtle;
  }
  try {
    const { webcrypto: webcrypto2 } = await import("crypto");
    return webcrypto2.subtle;
  } catch (e) {
    throw new NotSupportedError(e);
  }
}
var NativeAlgorithm;
var init_algorithm = __esm({
  "../../node_modules/@hpke/common/esm/src/algorithm.js"() {
    "use strict";
    init_dnt_shims();
    init_errors();
    NativeAlgorithm = class {
      constructor() {
        Object.defineProperty(this, "_api", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
      }
      async _setup() {
        if (this._api !== void 0) {
          return;
        }
        this._api = await loadSubtleCrypto();
      }
    };
  }
});

// ../../node_modules/@hpke/common/esm/src/consts.js
var INPUT_LENGTH_LIMIT, INFO_LENGTH_LIMIT, MINIMUM_PSK_LENGTH, EMPTY;
var init_consts = __esm({
  "../../node_modules/@hpke/common/esm/src/consts.js"() {
    "use strict";
    INPUT_LENGTH_LIMIT = 8192;
    INFO_LENGTH_LIMIT = 268435456;
    MINIMUM_PSK_LENGTH = 32;
    EMPTY = /* @__PURE__ */ new Uint8Array(0);
  }
});

// ../../node_modules/@hpke/common/esm/src/interfaces/kemInterface.js
var SUITE_ID_HEADER_KEM;
var init_kemInterface = __esm({
  "../../node_modules/@hpke/common/esm/src/interfaces/kemInterface.js"() {
    "use strict";
    SUITE_ID_HEADER_KEM = /* @__PURE__ */ new Uint8Array([
      75,
      69,
      77,
      0,
      0
    ]);
  }
});

// ../../node_modules/@hpke/common/esm/src/utils/misc.js
function i2Osp(n, w) {
  if (w <= 0) {
    throw new Error("i2Osp: too small size");
  }
  if (n >= 256 ** w) {
    throw new Error("i2Osp: too large integer");
  }
  const ret = new Uint8Array(w);
  for (let i = 0; i < w && n; i++) {
    ret[w - (i + 1)] = n % 256;
    n = Math.floor(n / 256);
  }
  return ret;
}
function concat(...parts) {
  let len = 0;
  for (const p of parts)
    len += p.length;
  const ret = new Uint8Array(len);
  let offset = 0;
  for (const p of parts) {
    ret.set(p, offset);
    offset += p.length;
  }
  return ret;
}
function base64UrlToBytes(v) {
  const base64 = v.replace(/-/g, "+").replace(/_/g, "/");
  const byteString = atob(base64);
  const ret = new Uint8Array(byteString.length);
  for (let i = 0; i < byteString.length; i++) {
    ret[i] = byteString.charCodeAt(i);
  }
  return ret;
}
function xor(a, b) {
  if (a.byteLength !== b.byteLength) {
    throw new Error("xor: different length inputs");
  }
  const buf = new Uint8Array(a.byteLength);
  for (let i = 0; i < a.byteLength; i++) {
    buf[i] = a[i] ^ b[i];
  }
  return buf;
}
var isCryptoKeyPair;
var init_misc = __esm({
  "../../node_modules/@hpke/common/esm/src/utils/misc.js"() {
    "use strict";
    isCryptoKeyPair = (x) => typeof x === "object" && x !== null && typeof x.privateKey === "object" && typeof x.publicKey === "object";
  }
});

// ../../node_modules/@hpke/common/esm/src/kdfs/hkdf.js
function toUint8Array(input) {
  return new Uint8Array(toArrayBuffer(input));
}
function toArrayBuffer(input) {
  if (input instanceof ArrayBuffer) {
    return input;
  }
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength).slice().buffer;
  }
  return new Uint8Array(input).slice().buffer;
}
var HPKE_VERSION, HkdfNative, HkdfSha256Native, HkdfSha384Native, HkdfSha512Native;
var init_hkdf = __esm({
  "../../node_modules/@hpke/common/esm/src/kdfs/hkdf.js"() {
    "use strict";
    init_consts();
    init_algorithm();
    init_misc();
    HPKE_VERSION = /* @__PURE__ */ new Uint8Array([
      72,
      80,
      75,
      69,
      45,
      118,
      49
    ]);
    HkdfNative = class extends NativeAlgorithm {
      /**
       * Uses WebCrypto HMAC for salts of any length when no callback is supplied.
       * Prefer omitting the callback and its JavaScript HMAC/SHA-2 imports to reduce
       * bundle size. Empty salts are normalized to hashSize zero bytes.
       *
       * @param fallbackExtract Optional legacy callback, taking precedence over
       * WebCrypto for nonempty salts whose length differs from hashSize.
       * Empty and hash-sized salts always use WebCrypto.
       */
      constructor(fallbackExtract) {
        super();
        Object.defineProperty(this, "id", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 1
        });
        Object.defineProperty(this, "hashSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 0
        });
        Object.defineProperty(this, "_suiteId", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: EMPTY
        });
        Object.defineProperty(this, "algHash", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: {
            name: "HMAC",
            hash: "SHA-256",
            length: 256
          }
        });
        Object.defineProperty(this, "_fallbackExtract", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        this._fallbackExtract = fallbackExtract;
      }
      init(suiteId) {
        this._suiteId = suiteId;
      }
      buildLabeledIkm(label, ikm) {
        this._checkInit();
        return concat(HPKE_VERSION, this._suiteId, label, ikm);
      }
      buildLabeledInfo(label, info, len) {
        this._checkInit();
        return concat(
          // I2OSP(len, 2)
          new Uint8Array([len >> 8, len]),
          HPKE_VERSION,
          this._suiteId,
          label,
          info
        );
      }
      async extract(salt, ikm) {
        await this._setup();
        const saltBuf = salt.byteLength === 0 ? new ArrayBuffer(this.hashSize) : toArrayBuffer(salt);
        const ikmBuf = toArrayBuffer(ikm);
        if (saltBuf.byteLength !== this.hashSize && this._fallbackExtract !== void 0) {
          return this._fallbackExtract(new Uint8Array(saltBuf), new Uint8Array(ikmBuf)).buffer;
        }
        const key = await this._api.importKey("raw", saltBuf, { name: this.algHash.name, hash: this.algHash.hash }, false, [
          "sign"
        ]);
        return await this._api.sign("HMAC", key, ikmBuf);
      }
      async expand(prk, info, len) {
        await this._setup();
        if (len > 255 * this.hashSize) {
          throw new Error("Entropy limit reached");
        }
        const prkBuf = toArrayBuffer(prk);
        const key = await this._api.importKey("raw", prkBuf, this.algHash, false, [
          "sign"
        ]);
        const okm = new Uint8Array(len);
        let prev = EMPTY;
        const mid = toUint8Array(info);
        for (let counter = 1, offset = 0; offset < okm.length; counter++) {
          const input = new Uint8Array(prev.length + mid.length + 1);
          input.set(prev);
          input.set(mid, prev.length);
          input[input.length - 1] = counter;
          prev = new Uint8Array(await this._api.sign("HMAC", key, input));
          const block = prev.subarray(0, Math.min(prev.length, okm.length - offset));
          okm.set(block, offset);
          offset += block.length;
        }
        return okm.buffer;
      }
      async extractAndExpand(salt, ikm, info, len) {
        await this._setup();
        const ikmBuf = toArrayBuffer(ikm);
        const baseKey = await this._api.importKey("raw", ikmBuf, "HKDF", false, ["deriveBits"]);
        return await this._api.deriveBits({
          name: "HKDF",
          hash: this.algHash.hash,
          salt: toArrayBuffer(salt),
          info: toArrayBuffer(info)
        }, baseKey, len * 8);
      }
      async labeledExtract(salt, label, ikm) {
        return await this.extract(salt, this.buildLabeledIkm(label, ikm));
      }
      async labeledExpand(prk, label, info, len) {
        return await this.expand(prk, this.buildLabeledInfo(label, info, len), len);
      }
      _checkInit() {
        if (this._suiteId === EMPTY) {
          throw new Error("Not initialized. Call init()");
        }
      }
    };
    HkdfSha256Native = class extends HkdfNative {
      constructor() {
        super(...arguments);
        Object.defineProperty(this, "id", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 1
        });
        Object.defineProperty(this, "hashSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 32
        });
        Object.defineProperty(this, "algHash", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: {
            name: "HMAC",
            hash: "SHA-256",
            length: 256
          }
        });
      }
    };
    HkdfSha384Native = class extends HkdfNative {
      constructor() {
        super(...arguments);
        Object.defineProperty(this, "id", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 2
        });
        Object.defineProperty(this, "hashSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 48
        });
        Object.defineProperty(this, "algHash", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: {
            name: "HMAC",
            hash: "SHA-384",
            length: 384
          }
        });
      }
    };
    HkdfSha512Native = class extends HkdfNative {
      constructor() {
        super(...arguments);
        Object.defineProperty(this, "id", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 3
        });
        Object.defineProperty(this, "hashSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 64
        });
        Object.defineProperty(this, "algHash", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: {
            name: "HMAC",
            hash: "SHA-512",
            length: 512
          }
        });
      }
    };
  }
});

// ../../node_modules/@hpke/common/esm/src/kems/dhkem.js
var LABEL_EAE_PRK, LABEL_SHARED_SECRET, Dhkem;
var init_dhkem = __esm({
  "../../node_modules/@hpke/common/esm/src/kems/dhkem.js"() {
    "use strict";
    init_consts();
    init_errors();
    init_kemInterface();
    init_hkdf();
    init_misc();
    LABEL_EAE_PRK = /* @__PURE__ */ new Uint8Array([
      101,
      97,
      101,
      95,
      112,
      114,
      107
    ]);
    LABEL_SHARED_SECRET = /* @__PURE__ */ new Uint8Array([
      115,
      104,
      97,
      114,
      101,
      100,
      95,
      115,
      101,
      99,
      114,
      101,
      116
    ]);
    Dhkem = class {
      constructor(id, prim, kdf) {
        Object.defineProperty(this, "id", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "secretSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 0
        });
        Object.defineProperty(this, "encSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 0
        });
        Object.defineProperty(this, "publicKeySize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 0
        });
        Object.defineProperty(this, "privateKeySize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 0
        });
        Object.defineProperty(this, "_prim", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_kdf", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        this.id = id;
        this._prim = prim;
        this._kdf = kdf;
        const suiteId = new Uint8Array(SUITE_ID_HEADER_KEM);
        suiteId.set(i2Osp(this.id, 2), 3);
        this._kdf.init(suiteId);
      }
      async serializePublicKey(key) {
        return await this._prim.serializePublicKey(key);
      }
      async deserializePublicKey(key) {
        return await this._prim.deserializePublicKey(toArrayBuffer(key));
      }
      async serializePrivateKey(key) {
        return await this._prim.serializePrivateKey(key);
      }
      async deserializePrivateKey(key) {
        return await this._prim.deserializePrivateKey(toArrayBuffer(key));
      }
      async importKey(format, key, isPublic = true) {
        return await this._prim.importKey(format, key, isPublic);
      }
      async generateKeyPair() {
        return await this._prim.generateKeyPair();
      }
      async deriveKeyPair(ikm) {
        const rawIkm = toArrayBuffer(ikm);
        if (rawIkm.byteLength > INPUT_LENGTH_LIMIT) {
          throw new InvalidParamError("Too long ikm");
        }
        return await this._prim.deriveKeyPair(rawIkm);
      }
      async encap(params) {
        let ke;
        if (params.ekm === void 0) {
          ke = await this.generateKeyPair();
        } else if (isCryptoKeyPair(params.ekm)) {
          ke = params.ekm;
        } else {
          ke = await this.deriveKeyPair(params.ekm);
        }
        const enc2 = await this._prim.serializePublicKey(ke.publicKey);
        const pkrm = await this._prim.serializePublicKey(params.recipientPublicKey);
        let dh = EMPTY;
        let dh1 = EMPTY;
        let dh2 = EMPTY;
        try {
          dh1 = new Uint8Array(await this._prim.dh(ke.privateKey, params.recipientPublicKey));
          dh = dh1;
          let pksm = EMPTY;
          if (params.senderKey !== void 0) {
            const sks = isCryptoKeyPair(params.senderKey) ? params.senderKey.privateKey : params.senderKey;
            dh2 = new Uint8Array(await this._prim.dh(sks, params.recipientPublicKey));
            dh = concat(dh1, dh2);
            dh1.fill(0);
            dh2.fill(0);
            const pks = isCryptoKeyPair(params.senderKey) ? params.senderKey.publicKey : await this._prim.derivePublicKey(params.senderKey);
            pksm = new Uint8Array(await this._prim.serializePublicKey(pks));
          }
          const kemContext = concat(new Uint8Array(enc2), new Uint8Array(pkrm), pksm);
          const sharedSecret = await this._generateSharedSecret(dh, kemContext);
          return {
            enc: enc2,
            sharedSecret
          };
        } catch (e) {
          throw new EncapError(e);
        } finally {
          dh.fill(0);
          dh1.fill(0);
          dh2.fill(0);
        }
      }
      async decap(params) {
        const enc2 = toArrayBuffer(params.enc);
        const pke = await this._prim.deserializePublicKey(enc2);
        const skr = isCryptoKeyPair(params.recipientKey) ? params.recipientKey.privateKey : params.recipientKey;
        const pkr = isCryptoKeyPair(params.recipientKey) ? params.recipientKey.publicKey : await this._prim.derivePublicKey(params.recipientKey);
        const pkrm = await this._prim.serializePublicKey(pkr);
        let dh = EMPTY;
        let dh1 = EMPTY;
        let dh2 = EMPTY;
        try {
          dh1 = new Uint8Array(await this._prim.dh(skr, pke));
          dh = dh1;
          let pksm = EMPTY;
          if (params.senderPublicKey !== void 0) {
            dh2 = new Uint8Array(await this._prim.dh(skr, params.senderPublicKey));
            dh = concat(dh1, dh2);
            dh1.fill(0);
            dh2.fill(0);
            pksm = new Uint8Array(await this._prim.serializePublicKey(params.senderPublicKey));
          }
          const kemContext = concat(new Uint8Array(enc2), new Uint8Array(pkrm), pksm);
          return await this._generateSharedSecret(dh, kemContext);
        } catch (e) {
          throw new DecapError(e);
        } finally {
          dh.fill(0);
          dh1.fill(0);
          dh2.fill(0);
        }
      }
      async _generateSharedSecret(dh, kemContext) {
        const labeledIkm = this._kdf.buildLabeledIkm(LABEL_EAE_PRK, dh);
        try {
          const labeledInfo = this._kdf.buildLabeledInfo(LABEL_SHARED_SECRET, kemContext, this.secretSize);
          return await this._kdf.extractAndExpand(EMPTY, labeledIkm, labeledInfo, this.secretSize);
        } finally {
          labeledIkm.fill(0);
        }
      }
    };
  }
});

// ../../node_modules/@hpke/common/esm/src/interfaces/dhkemPrimitives.js
var KEM_USAGES, LABEL_DKP_PRK, LABEL_SK;
var init_dhkemPrimitives = __esm({
  "../../node_modules/@hpke/common/esm/src/interfaces/dhkemPrimitives.js"() {
    "use strict";
    KEM_USAGES = ["deriveBits"];
    LABEL_DKP_PRK = /* @__PURE__ */ new Uint8Array([
      100,
      107,
      112,
      95,
      112,
      114,
      107
    ]);
    LABEL_SK = /* @__PURE__ */ new Uint8Array([115, 107]);
  }
});

// ../../node_modules/@hpke/common/esm/src/kems/dhkemPrimitives/ecDhkemPrimitives.js
function bigIntToBytes(v, len) {
  const out = new Uint8Array(len);
  let n = v;
  for (let i = len - 1; i >= 0; i--) {
    out[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  if (n !== 0n) {
    throw new Error("Invalid coordinate length");
  }
  return out;
}
function lessThan(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return a[i] < b[i];
    }
  }
  return false;
}
function isZero(a) {
  let acc = 0;
  for (let i = 0; i < a.length; i++) {
    acc |= a[i];
  }
  return acc === 0;
}
var LABEL_CANDIDATE, EC_P_256, EC_P_384, EC_P_521, EcDhkemPrimitives;
var init_ecDhkemPrimitives = __esm({
  "../../node_modules/@hpke/common/esm/src/kems/dhkemPrimitives/ecDhkemPrimitives.js"() {
    "use strict";
    init_algorithm();
    init_consts();
    init_hkdf();
    init_errors();
    init_dhkemPrimitives();
    init_misc();
    LABEL_CANDIDATE = /* @__PURE__ */ new Uint8Array([
      99,
      97,
      110,
      100,
      105,
      100,
      97,
      116,
      101
    ]);
    EC_P_256 = {
      namedCurve: "P-256",
      size: 32,
      bitmask: 255,
      // deno-fmt-ignore
      pkcs8AlgId: /* @__PURE__ */ new Uint8Array([
        48,
        65,
        2,
        1,
        0,
        48,
        19,
        6,
        7,
        42,
        134,
        72,
        206,
        61,
        2,
        1,
        6,
        8,
        42,
        134,
        72,
        206,
        61,
        3,
        1,
        7,
        4,
        39,
        48,
        37,
        2,
        1,
        1,
        4,
        32
      ]),
      n: 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n
    };
    EC_P_384 = {
      namedCurve: "P-384",
      size: 48,
      bitmask: 255,
      // deno-fmt-ignore
      pkcs8AlgId: /* @__PURE__ */ new Uint8Array([
        48,
        78,
        2,
        1,
        0,
        48,
        16,
        6,
        7,
        42,
        134,
        72,
        206,
        61,
        2,
        1,
        6,
        5,
        43,
        129,
        4,
        0,
        34,
        4,
        55,
        48,
        53,
        2,
        1,
        1,
        4,
        48
      ]),
      n: 0xffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf581a0db248b0a77aecec196accc52973n
    };
    EC_P_521 = {
      namedCurve: "P-521",
      size: 66,
      bitmask: 1,
      // deno-fmt-ignore
      pkcs8AlgId: /* @__PURE__ */ new Uint8Array([
        48,
        96,
        2,
        1,
        0,
        48,
        16,
        6,
        7,
        42,
        134,
        72,
        206,
        61,
        2,
        1,
        6,
        5,
        43,
        129,
        4,
        0,
        35,
        4,
        73,
        48,
        71,
        2,
        1,
        1,
        4,
        66
      ]),
      n: 0x01fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffa51868783bf2f966b7fcc0148f709a5d03bb5c9b8899c47aebb6fb71e91386409n
    };
    EcDhkemPrimitives = class extends NativeAlgorithm {
      /**
       * @param curve The curve parameters ({@link EC_P_256}, {@link EC_P_384} or {@link EC_P_521}).
       * @param hkdf The KDF used for DeriveKeyPair.
       */
      constructor(curve, hkdf) {
        super();
        Object.defineProperty(this, "_hkdf", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_curve", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_alg", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_nPk", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_nSk", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        this._hkdf = hkdf;
        this._curve = curve;
        this._alg = { name: "ECDH", namedCurve: curve.namedCurve };
        this._nPk = 1 + curve.size * 2;
        this._nSk = curve.size;
      }
      async serializePublicKey(key) {
        await this._setup();
        try {
          return await this._api.exportKey("raw", key);
        } catch (e) {
          throw new SerializeError(e);
        }
      }
      async deserializePublicKey(key) {
        await this._setup();
        try {
          return await this._importRawKey(toArrayBuffer(key), true);
        } catch (e) {
          throw new DeserializeError(e);
        }
      }
      async serializePrivateKey(key) {
        await this._setup();
        try {
          const jwk = await this._api.exportKey("jwk", key);
          if (!("d" in jwk)) {
            throw new Error("Not private key");
          }
          return base64UrlToBytes(jwk["d"]).buffer;
        } catch (e) {
          throw new SerializeError(e);
        }
      }
      async deserializePrivateKey(key) {
        await this._setup();
        try {
          return await this._importRawKey(toArrayBuffer(key), false);
        } catch (e) {
          throw new DeserializeError(e);
        }
      }
      async importKey(format, key, isPublic) {
        await this._setup();
        try {
          if (format === "raw") {
            return await this._importRawKey(key, isPublic);
          }
          if (key instanceof ArrayBuffer) {
            throw new Error("Invalid jwk key format");
          }
          return await this._importJWK(key, isPublic);
        } catch (e) {
          throw new DeserializeError(e);
        }
      }
      async generateKeyPair() {
        await this._setup();
        try {
          return await this._api.generateKey(this._alg, true, KEM_USAGES);
        } catch (e) {
          throw new NotSupportedError(e);
        }
      }
      async deriveKeyPair(ikm) {
        await this._setup();
        try {
          const rawIkm = toArrayBuffer(ikm);
          const dkpPrk = await this._hkdf.labeledExtract(EMPTY, LABEL_DKP_PRK, new Uint8Array(rawIkm));
          const order = bigIntToBytes(this._curve.n, this._nSk);
          let sk;
          for (let counter = 0; sk === void 0; counter++) {
            if (counter > 255) {
              throw new Error("Faild to derive a key pair");
            }
            const bytes = new Uint8Array(await this._hkdf.labeledExpand(dkpPrk, LABEL_CANDIDATE, i2Osp(counter, 1), this._nSk));
            bytes[0] = bytes[0] & this._curve.bitmask;
            if (!isZero(bytes) && lessThan(bytes, order)) {
              sk = await this._deserializePkcs8Key(bytes);
            }
            bytes.fill(0);
          }
          return {
            privateKey: sk,
            publicKey: await this.derivePublicKey(sk)
          };
        } catch (e) {
          throw new DeriveKeyPairError(e);
        }
      }
      async derivePublicKey(key) {
        await this._setup();
        const api = this._api;
        try {
          let jwk;
          try {
            jwk = await api.exportKey("jwk", key);
          } catch {
            jwk = await api.exportKey("jwk", await api.importKey("pkcs8", await api.exportKey("pkcs8", key), this._alg, true, KEM_USAGES));
          }
          delete jwk["d"];
          delete jwk["key_ops"];
          return await api.importKey("jwk", jwk, this._alg, true, []);
        } catch (e) {
          throw new DeserializeError(e);
        }
      }
      async dh(sk, pk) {
        try {
          await this._setup();
          const bits = await this._api.deriveBits({
            name: "ECDH",
            public: pk
          }, sk, this._nSk * 8);
          return bits;
        } catch (e) {
          throw new SerializeError(e);
        }
      }
      async _importRawKey(key, isPublic) {
        if (isPublic && key.byteLength !== this._nPk) {
          throw new Error("Invalid public key for the ciphersuite");
        }
        if (!isPublic && key.byteLength !== this._nSk) {
          throw new Error("Invalid private key for the ciphersuite");
        }
        if (isPublic) {
          return await this._api.importKey("raw", key, this._alg, true, []);
        }
        return await this._deserializePkcs8Key(new Uint8Array(key));
      }
      async _importJWK(key, isPublic) {
        if (typeof key.crv === "undefined" || key.crv !== this._alg.namedCurve) {
          throw new Error(`Invalid crv: ${key.crv}`);
        }
        if (isPublic) {
          if (typeof key.d !== "undefined") {
            throw new Error("Invalid key: `d` should not be set");
          }
          return await this._api.importKey("jwk", key, this._alg, true, []);
        }
        if (typeof key.d === "undefined") {
          throw new Error("Invalid key: `d` not found");
        }
        return await this._api.importKey("jwk", key, this._alg, true, KEM_USAGES);
      }
      async _deserializePkcs8Key(k) {
        const algId = this._curve.pkcs8AlgId;
        const pkcs8Key = new Uint8Array(algId.length + k.length);
        pkcs8Key.set(algId, 0);
        pkcs8Key.set(k, algId.length);
        try {
          return await this._api.importKey("pkcs8", pkcs8Key, this._alg, true, KEM_USAGES);
        } finally {
          pkcs8Key.fill(0);
        }
      }
    };
  }
});

// ../../node_modules/@hpke/common/esm/src/kems/dhkemPrimitives/xCurveNative.js
var X_CURVE_X25519, XCurveNativeDhkemPrimitives;
var init_xCurveNative = __esm({
  "../../node_modules/@hpke/common/esm/src/kems/dhkemPrimitives/xCurveNative.js"() {
    "use strict";
    init_algorithm();
    init_consts();
    init_hkdf();
    init_errors();
    init_dhkemPrimitives();
    init_misc();
    X_CURVE_X25519 = {
      name: "X25519",
      size: 32,
      // deno-fmt-ignore
      pkcs8AlgId: /* @__PURE__ */ new Uint8Array([
        48,
        46,
        2,
        1,
        0,
        48,
        5,
        6,
        3,
        43,
        101,
        110,
        4,
        34,
        4,
        32
      ]),
      basePoint: /* @__PURE__ */ (() => {
        const p = new Uint8Array(32);
        p[0] = 9;
        return p;
      })()
    };
    XCurveNativeDhkemPrimitives = class extends NativeAlgorithm {
      /**
       * @param curve The curve parameters ({@link X_CURVE_X25519} or {@link X_CURVE_X448}).
       * @param hkdf The KDF used for DeriveKeyPair.
       */
      constructor(curve, hkdf) {
        super();
        Object.defineProperty(this, "_hkdf", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_alg", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_nPk", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_nSk", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_nDh", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_pkcs8AlgId", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_algName", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_basePoint", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        this._algName = curve.name;
        this._alg = { name: curve.name };
        this._hkdf = hkdf;
        this._nPk = curve.size;
        this._nSk = curve.size;
        this._nDh = curve.size;
        this._pkcs8AlgId = curve.pkcs8AlgId;
        this._basePoint = curve.basePoint;
      }
      async serializePublicKey(key) {
        await this._setup();
        try {
          return await this._api.exportKey("raw", key);
        } catch (e) {
          throw new SerializeError(e);
        }
      }
      async deserializePublicKey(key) {
        await this._setup();
        try {
          return await this._importRawKey(toArrayBuffer(key), true);
        } catch (e) {
          throw new DeserializeError(e);
        }
      }
      async serializePrivateKey(key) {
        await this._setup();
        try {
          const jwk = await this._api.exportKey("jwk", key);
          if (!("d" in jwk)) {
            throw new Error("Not private key");
          }
          return base64UrlToBytes(jwk["d"]).buffer;
        } catch (e) {
          throw new SerializeError(e);
        }
      }
      async deserializePrivateKey(key) {
        await this._setup();
        try {
          return await this._importRawKey(toArrayBuffer(key), false);
        } catch (e) {
          throw new DeserializeError(e);
        }
      }
      async importKey(format, key, isPublic) {
        await this._setup();
        try {
          if (format === "raw") {
            return await this._importRawKey(key, isPublic);
          }
          if (key instanceof ArrayBuffer) {
            throw new Error("Invalid jwk key format");
          }
          return await this._importJWK(key, isPublic);
        } catch (e) {
          throw new DeserializeError(e);
        }
      }
      async generateKeyPair() {
        await this._setup();
        try {
          return await this._api.generateKey(this._algName, true, KEM_USAGES);
        } catch (e) {
          throw new NotSupportedError(e);
        }
      }
      async deriveKeyPair(ikm) {
        await this._setup();
        try {
          const rawIkm = toArrayBuffer(ikm);
          const dkpPrk = await this._hkdf.labeledExtract(EMPTY, LABEL_DKP_PRK, new Uint8Array(rawIkm));
          const rawSk = await this._hkdf.labeledExpand(dkpPrk, LABEL_SK, EMPTY, this._nSk);
          const rawSkBytes = new Uint8Array(rawSk);
          const sk = await this._deserializePkcs8Key(rawSkBytes);
          rawSkBytes.fill(0);
          return {
            privateKey: sk,
            publicKey: await this.derivePublicKey(sk)
          };
        } catch (e) {
          throw new DeriveKeyPairError(e);
        }
      }
      async derivePublicKey(key) {
        await this._setup();
        try {
          const jwk = await this._api.exportKey("jwk", key);
          delete jwk["d"];
          delete jwk["key_ops"];
          return await this._api.importKey("jwk", jwk, this._alg, true, []);
        } catch {
          try {
            const bp = await this._api.importKey("raw", this._basePoint.buffer, this._alg, true, []);
            const bits = await this._api.deriveBits({
              name: this._algName,
              public: bp
            }, key, this._nPk * 8);
            return await this._api.importKey("raw", bits, this._alg, true, []);
          } catch (e) {
            throw new DeserializeError(e);
          }
        }
      }
      async dh(sk, pk) {
        await this._setup();
        try {
          const bits = await this._api.deriveBits({
            name: this._algName,
            public: pk
          }, sk, this._nDh * 8);
          return bits;
        } catch (e) {
          throw new SerializeError(e);
        }
      }
      async _importRawKey(key, isPublic) {
        if (isPublic && key.byteLength !== this._nPk) {
          throw new Error("Invalid public key for the ciphersuite");
        }
        if (!isPublic && key.byteLength !== this._nSk) {
          throw new Error("Invalid private key for the ciphersuite");
        }
        if (isPublic) {
          return await this._api.importKey("raw", key, this._alg, true, []);
        }
        return await this._deserializePkcs8Key(new Uint8Array(key));
      }
      async _importJWK(key, isPublic) {
        if (typeof key.kty === "undefined" || key.kty !== "OKP") {
          throw new Error(`Invalid kty: ${key.crv}`);
        }
        if (typeof key.crv === "undefined" || key.crv !== this._algName) {
          throw new Error(`Invalid crv: ${key.crv}`);
        }
        if (isPublic) {
          if (typeof key.d !== "undefined") {
            throw new Error("Invalid key: `d` should not be set");
          }
          return await this._api.importKey("jwk", key, this._alg, true, []);
        }
        if (typeof key.d === "undefined") {
          throw new Error("Invalid key: `d` not found");
        }
        return await this._api.importKey("jwk", key, this._alg, true, KEM_USAGES);
      }
      async _deserializePkcs8Key(k) {
        const pkcs8Key = new Uint8Array(this._pkcs8AlgId.length + k.length);
        pkcs8Key.set(this._pkcs8AlgId, 0);
        pkcs8Key.set(k, this._pkcs8AlgId.length);
        return await this._api.importKey("pkcs8", pkcs8Key, this._alg, true, KEM_USAGES);
      }
    };
  }
});

// ../../node_modules/@hpke/common/esm/src/interfaces/aeadEncryptionContext.js
var AEAD_USAGES;
var init_aeadEncryptionContext = __esm({
  "../../node_modules/@hpke/common/esm/src/interfaces/aeadEncryptionContext.js"() {
    "use strict";
    AEAD_USAGES = ["encrypt", "decrypt"];
  }
});

// ../../node_modules/@hpke/common/esm/mod.js
var init_mod = __esm({
  "../../node_modules/@hpke/common/esm/mod.js"() {
    "use strict";
    init_errors();
    init_algorithm();
    init_dhkem();
    init_ecDhkemPrimitives();
    init_xCurveNative();
    init_hkdf();
    init_aeadEncryptionContext();
    init_consts();
    init_misc();
  }
});

// ../../node_modules/@hpke/core/esm/src/aeads/aesGcm.js
var AesGcmContext, Aes128Gcm, Aes256Gcm;
var init_aesGcm = __esm({
  "../../node_modules/@hpke/core/esm/src/aeads/aesGcm.js"() {
    "use strict";
    init_mod();
    AesGcmContext = class extends NativeAlgorithm {
      constructor(key) {
        super();
        Object.defineProperty(this, "_rawKey", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_key", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        this._rawKey = toArrayBuffer(key);
      }
      async seal(iv, data, aad) {
        await this._setupKey();
        const alg = {
          name: "AES-GCM",
          iv: toArrayBuffer(iv),
          additionalData: toArrayBuffer(aad)
        };
        const ct = await this._api.encrypt(alg, this._key, toArrayBuffer(data));
        return ct;
      }
      async open(iv, data, aad) {
        await this._setupKey();
        const alg = {
          name: "AES-GCM",
          iv: toArrayBuffer(iv),
          additionalData: toArrayBuffer(aad)
        };
        const pt = await this._api.decrypt(alg, this._key, toArrayBuffer(data));
        return pt;
      }
      async _setupKey() {
        if (this._key !== void 0) {
          return;
        }
        await this._setup();
        const key = await this._importKey(this._rawKey);
        new Uint8Array(this._rawKey).fill(0);
        this._key = key;
        return;
      }
      async _importKey(key) {
        return await this._api.importKey("raw", key, { name: "AES-GCM" }, true, AEAD_USAGES);
      }
    };
    Aes128Gcm = class {
      constructor() {
        Object.defineProperty(this, "id", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 1
        });
        Object.defineProperty(this, "keySize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 16
        });
        Object.defineProperty(this, "nonceSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 12
        });
        Object.defineProperty(this, "tagSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 16
        });
      }
      createEncryptionContext(key) {
        return new AesGcmContext(key);
      }
    };
    Aes256Gcm = class extends Aes128Gcm {
      constructor() {
        super(...arguments);
        Object.defineProperty(this, "id", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 2
        });
        Object.defineProperty(this, "keySize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 32
        });
        Object.defineProperty(this, "nonceSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 12
        });
        Object.defineProperty(this, "tagSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 16
        });
      }
    };
  }
});

// ../../node_modules/@hpke/core/esm/src/exporterContext.js
var LABEL_SEC, ExporterContextImpl, RecipientExporterContextImpl, SenderExporterContextImpl;
var init_exporterContext = __esm({
  "../../node_modules/@hpke/core/esm/src/exporterContext.js"() {
    "use strict";
    init_mod();
    LABEL_SEC = new Uint8Array([115, 101, 99]);
    ExporterContextImpl = class {
      constructor(kdf, exporterSecret) {
        Object.defineProperty(this, "exporterSecret", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_kdf", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        this._kdf = kdf;
        this.exporterSecret = exporterSecret;
      }
      seal(_data, _aad) {
        return Promise.reject(new NotSupportedError("Not supported"));
      }
      open(_data, _aad) {
        return Promise.reject(new NotSupportedError("Not supported"));
      }
      async export(exporterContext, len) {
        const rawExporterContext = toArrayBuffer(exporterContext);
        if (rawExporterContext.byteLength > INPUT_LENGTH_LIMIT) {
          throw new InvalidParamError("Too long exporter context");
        }
        try {
          return await this._kdf.labeledExpand(this.exporterSecret, LABEL_SEC, new Uint8Array(rawExporterContext), len);
        } catch (e) {
          throw new ExportError(e);
        }
      }
    };
    RecipientExporterContextImpl = class extends ExporterContextImpl {
    };
    SenderExporterContextImpl = class extends ExporterContextImpl {
      constructor(kdf, exporterSecret, enc2) {
        super(kdf, exporterSecret);
        Object.defineProperty(this, "enc", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        this.enc = enc2;
      }
    };
  }
});

// ../../node_modules/@hpke/core/esm/src/encryptionContext.js
var EncryptionContextImpl;
var init_encryptionContext = __esm({
  "../../node_modules/@hpke/core/esm/src/encryptionContext.js"() {
    "use strict";
    init_mod();
    init_exporterContext();
    EncryptionContextImpl = class extends ExporterContextImpl {
      constructor(kdf, params) {
        super(kdf, params.exporterSecret);
        Object.defineProperty(this, "_ctx", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        this._ctx = {
          key: params.aead.createEncryptionContext(params.key),
          baseNonce: params.baseNonce,
          seq: params.seq
        };
      }
      computeNonce(k) {
        const seqBytes = i2Osp(k.seq, k.baseNonce.byteLength);
        return xor(k.baseNonce, seqBytes).buffer;
      }
      incrementSeq(k) {
        if (k.seq > Number.MAX_SAFE_INTEGER) {
          throw new MessageLimitReachedError("Message limit reached");
        }
        k.seq += 1;
        return;
      }
    };
  }
});

// ../../node_modules/@hpke/core/esm/src/mutex.js
var __classPrivateFieldGet, __classPrivateFieldSet, _Mutex_locked, Mutex;
var init_mutex = __esm({
  "../../node_modules/@hpke/core/esm/src/mutex.js"() {
    "use strict";
    __classPrivateFieldGet = function(receiver, state, kind, f) {
      if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a getter");
      if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot read private member from an object whose class did not declare it");
      return kind === "m" ? f : kind === "a" ? f.call(receiver) : f ? f.value : state.get(receiver);
    };
    __classPrivateFieldSet = function(receiver, state, value, kind, f) {
      if (kind === "m") throw new TypeError("Private method is not writable");
      if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a setter");
      if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot write private member to an object whose class did not declare it");
      return kind === "a" ? f.call(receiver, value) : f ? f.value = value : state.set(receiver, value), value;
    };
    Mutex = class {
      constructor() {
        _Mutex_locked.set(this, Promise.resolve());
      }
      async lock() {
        let releaseLock;
        const nextLock = new Promise((resolve) => {
          releaseLock = resolve;
        });
        const previousLock = __classPrivateFieldGet(this, _Mutex_locked, "f");
        __classPrivateFieldSet(this, _Mutex_locked, nextLock, "f");
        await previousLock;
        return releaseLock;
      }
    };
    _Mutex_locked = /* @__PURE__ */ new WeakMap();
  }
});

// ../../node_modules/@hpke/core/esm/src/recipientContext.js
var __classPrivateFieldGet2, __classPrivateFieldSet2, _RecipientContextImpl_mutex, RecipientContextImpl;
var init_recipientContext = __esm({
  "../../node_modules/@hpke/core/esm/src/recipientContext.js"() {
    "use strict";
    init_mod();
    init_encryptionContext();
    init_mutex();
    __classPrivateFieldGet2 = function(receiver, state, kind, f) {
      if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a getter");
      if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot read private member from an object whose class did not declare it");
      return kind === "m" ? f : kind === "a" ? f.call(receiver) : f ? f.value : state.get(receiver);
    };
    __classPrivateFieldSet2 = function(receiver, state, value, kind, f) {
      if (kind === "m") throw new TypeError("Private method is not writable");
      if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a setter");
      if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot write private member to an object whose class did not declare it");
      return kind === "a" ? f.call(receiver, value) : f ? f.value = value : state.set(receiver, value), value;
    };
    RecipientContextImpl = class extends EncryptionContextImpl {
      constructor() {
        super(...arguments);
        _RecipientContextImpl_mutex.set(this, void 0);
      }
      async open(data, aad = EMPTY.buffer) {
        __classPrivateFieldSet2(this, _RecipientContextImpl_mutex, __classPrivateFieldGet2(this, _RecipientContextImpl_mutex, "f") ?? new Mutex(), "f");
        const release = await __classPrivateFieldGet2(this, _RecipientContextImpl_mutex, "f").lock();
        let pt;
        try {
          pt = await this._ctx.key.open(this.computeNonce(this._ctx), toArrayBuffer(data), toArrayBuffer(aad));
        } catch (e) {
          throw new OpenError(e);
        } finally {
          release();
        }
        this.incrementSeq(this._ctx);
        return pt;
      }
    };
    _RecipientContextImpl_mutex = /* @__PURE__ */ new WeakMap();
  }
});

// ../../node_modules/@hpke/core/esm/src/senderContext.js
var __classPrivateFieldGet3, __classPrivateFieldSet3, _SenderContextImpl_mutex, SenderContextImpl;
var init_senderContext = __esm({
  "../../node_modules/@hpke/core/esm/src/senderContext.js"() {
    "use strict";
    init_mod();
    init_encryptionContext();
    init_mutex();
    __classPrivateFieldGet3 = function(receiver, state, kind, f) {
      if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a getter");
      if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot read private member from an object whose class did not declare it");
      return kind === "m" ? f : kind === "a" ? f.call(receiver) : f ? f.value : state.get(receiver);
    };
    __classPrivateFieldSet3 = function(receiver, state, value, kind, f) {
      if (kind === "m") throw new TypeError("Private method is not writable");
      if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a setter");
      if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot write private member to an object whose class did not declare it");
      return kind === "a" ? f.call(receiver, value) : f ? f.value = value : state.set(receiver, value), value;
    };
    SenderContextImpl = class extends EncryptionContextImpl {
      constructor(kdf, params, enc2) {
        super(kdf, params);
        Object.defineProperty(this, "enc", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        _SenderContextImpl_mutex.set(this, void 0);
        this.enc = enc2;
      }
      async seal(data, aad = EMPTY.buffer) {
        __classPrivateFieldSet3(this, _SenderContextImpl_mutex, __classPrivateFieldGet3(this, _SenderContextImpl_mutex, "f") ?? new Mutex(), "f");
        const release = await __classPrivateFieldGet3(this, _SenderContextImpl_mutex, "f").lock();
        let ct;
        try {
          ct = await this._ctx.key.seal(this.computeNonce(this._ctx), toArrayBuffer(data), toArrayBuffer(aad));
        } catch (e) {
          throw new SealError(e);
        } finally {
          release();
        }
        this.incrementSeq(this._ctx);
        return ct;
      }
    };
    _SenderContextImpl_mutex = /* @__PURE__ */ new WeakMap();
  }
});

// ../../node_modules/@hpke/core/esm/src/utils.js
function checkAuthSupport(kem) {
  if ("auth" in kem && kem.auth === false) {
    throw new NotSupportedError("Auth and AuthPSK modes are not supported by this KEM");
  }
}
var init_utils3 = __esm({
  "../../node_modules/@hpke/core/esm/src/utils.js"() {
    "use strict";
    init_mod();
  }
});

// ../../node_modules/@hpke/core/esm/src/cipherSuiteNative.js
var LABEL_BASE_NONCE, LABEL_EXP, LABEL_INFO_HASH, LABEL_KEY, LABEL_PSK_ID_HASH, LABEL_SECRET, SUITE_ID_HEADER_HPKE, CipherSuiteNative;
var init_cipherSuiteNative = __esm({
  "../../node_modules/@hpke/core/esm/src/cipherSuiteNative.js"() {
    "use strict";
    init_mod();
    init_exporterContext();
    init_recipientContext();
    init_senderContext();
    init_utils3();
    LABEL_BASE_NONCE = new Uint8Array([
      98,
      97,
      115,
      101,
      95,
      110,
      111,
      110,
      99,
      101
    ]);
    LABEL_EXP = new Uint8Array([101, 120, 112]);
    LABEL_INFO_HASH = new Uint8Array([
      105,
      110,
      102,
      111,
      95,
      104,
      97,
      115,
      104
    ]);
    LABEL_KEY = new Uint8Array([107, 101, 121]);
    LABEL_PSK_ID_HASH = new Uint8Array([
      112,
      115,
      107,
      95,
      105,
      100,
      95,
      104,
      97,
      115,
      104
    ]);
    LABEL_SECRET = new Uint8Array([115, 101, 99, 114, 101, 116]);
    SUITE_ID_HEADER_HPKE = new Uint8Array([
      72,
      80,
      75,
      69,
      0,
      0,
      0,
      0,
      0,
      0
    ]);
    CipherSuiteNative = class extends NativeAlgorithm {
      /**
       * @param params A set of parameters for building a cipher suite.
       *
       * If the error occurred, throws {@link InvalidParamError}.
       *
       * @throws {@link InvalidParamError}
       */
      constructor(params) {
        super();
        Object.defineProperty(this, "_kem", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_kdf", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_aead", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        Object.defineProperty(this, "_suiteId", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: void 0
        });
        if (typeof params.kem === "number") {
          throw new InvalidParamError("KemId cannot be used");
        }
        this._kem = params.kem;
        if (typeof params.kdf === "number") {
          throw new InvalidParamError("KdfId cannot be used");
        }
        this._kdf = params.kdf;
        if (typeof params.aead === "number") {
          throw new InvalidParamError("AeadId cannot be used");
        }
        this._aead = params.aead;
        this._suiteId = new Uint8Array(SUITE_ID_HEADER_HPKE);
        this._suiteId.set(i2Osp(this._kem.id, 2), 4);
        this._suiteId.set(i2Osp(this._kdf.id, 2), 6);
        this._suiteId.set(i2Osp(this._aead.id, 2), 8);
        this._kdf.init(this._suiteId);
      }
      /**
       * Gets the KEM context of the ciphersuite.
       */
      get kem() {
        return this._kem;
      }
      /**
       * Gets the KDF context of the ciphersuite.
       */
      get kdf() {
        return this._kdf;
      }
      /**
       * Gets the AEAD context of the ciphersuite.
       */
      get aead() {
        return this._aead;
      }
      /**
       * Creates an encryption context for a sender.
       *
       * If the error occurred, throws {@link DecapError} | {@link ValidationError}.
       *
       * @param params A set of parameters for the sender encryption context.
       * @returns A sender encryption context.
       * @throws {@link NotSupportedError} if the KEM does not support authentication.
       * @throws {@link EncapError}, {@link ValidationError}
       */
      async createSenderContext(params) {
        if (params.senderKey !== void 0) {
          checkAuthSupport(this._kem);
        }
        this._validateInputLength(params);
        await this._setup();
        const dh = await this._kem.encap(params);
        const mode = (params.psk !== void 0 ? 1 : 0) | (params.senderKey !== void 0 ? 2 : 0);
        return await this._keyScheduleS(mode, dh.sharedSecret, dh.enc, params);
      }
      /**
       * Creates an encryption context for a recipient.
       *
       * If the error occurred, throws {@link DecapError}
       * | {@link DeserializeError} | {@link ValidationError}.
       *
       * @param params A set of parameters for the recipient encryption context.
       * @returns A recipient encryption context.
       * @throws {@link NotSupportedError} if the KEM does not support authentication.
       * @throws {@link DecapError}, {@link DeserializeError}, {@link ValidationError}
       */
      async createRecipientContext(params) {
        if (params.senderPublicKey !== void 0) {
          checkAuthSupport(this._kem);
        }
        this._validateInputLength(params);
        await this._setup();
        const sharedSecret = await this._kem.decap(params);
        const mode = (params.psk !== void 0 ? 1 : 0) | (params.senderPublicKey !== void 0 ? 2 : 0);
        return await this._keyScheduleR(mode, sharedSecret, params);
      }
      /**
       * Encrypts a message to a recipient.
       *
       * If the error occurred, throws `EncapError` | `MessageLimitReachedError` | `SealError` | `ValidationError`.
       *
       * @param params A set of parameters for building a sender encryption context.
       * @param pt A plain text as bytes to be encrypted.
       * @param aad Additional authenticated data as bytes fed by an application.
       * @returns A cipher text and an encapsulated key as bytes.
       * @throws {@link EncapError}, {@link MessageLimitReachedError}, {@link SealError}, {@link ValidationError}
       */
      async seal(params, pt, aad = EMPTY.buffer) {
        const ctx = await this.createSenderContext(params);
        return {
          ct: await ctx.seal(pt, aad),
          enc: ctx.enc
        };
      }
      /**
       * Decrypts a message from a sender.
       *
       * If the error occurred, throws `DecapError` | `DeserializeError` | `OpenError` | `ValidationError`.
       *
       * @param params A set of parameters for building a recipient encryption context.
       * @param ct An encrypted text as bytes to be decrypted.
       * @param aad Additional authenticated data as bytes fed by an application.
       * @returns A decrypted plain text as bytes.
       * @throws {@link DecapError}, {@link DeserializeError}, {@link OpenError}, {@link ValidationError}
       */
      async open(params, ct, aad = EMPTY.buffer) {
        const ctx = await this.createRecipientContext(params);
        return await ctx.open(ct, aad);
      }
      // private verifyPskInputs(mode: Mode, params: KeyScheduleParams) {
      //   const gotPsk = (params.psk !== undefined);
      //   const gotPskId = (params.psk !== undefined && params.psk.id.byteLength > 0);
      //   if (gotPsk !== gotPskId) {
      //     throw new Error('Inconsistent PSK inputs');
      //   }
      //   if (gotPsk && (mode === Mode.Base || mode === Mode.Auth)) {
      //     throw new Error('PSK input provided when not needed');
      //   }
      //   if (!gotPsk && (mode === Mode.Psk || mode === Mode.AuthPsk)) {
      //     throw new Error('Missing required PSK input');
      //   }
      //   return;
      // }
      async _keySchedule(mode, sharedSecret, params) {
        const pskId = params.psk === void 0 ? EMPTY : toUint8Array(params.psk.id);
        const pskIdHash = await this._kdf.labeledExtract(EMPTY, LABEL_PSK_ID_HASH, pskId);
        const info = params.info === void 0 ? EMPTY : toUint8Array(params.info);
        const infoHash = await this._kdf.labeledExtract(EMPTY, LABEL_INFO_HASH, info);
        const keyScheduleContext = concat(new Uint8Array([mode]), new Uint8Array(pskIdHash), new Uint8Array(infoHash));
        const psk = params.psk === void 0 ? EMPTY : toUint8Array(params.psk.key);
        const ikm = this._kdf.buildLabeledIkm(LABEL_SECRET, psk);
        const exporterSecretInfo = this._kdf.buildLabeledInfo(LABEL_EXP, keyScheduleContext, this._kdf.hashSize);
        const exporterSecret = await this._kdf.extractAndExpand(sharedSecret, ikm, exporterSecretInfo, this._kdf.hashSize);
        if (this._aead.id === 65535) {
          return { aead: this._aead, exporterSecret };
        }
        const keyInfo = this._kdf.buildLabeledInfo(LABEL_KEY, keyScheduleContext, this._aead.keySize);
        const key = await this._kdf.extractAndExpand(sharedSecret, ikm, keyInfo, this._aead.keySize);
        const baseNonceInfo = this._kdf.buildLabeledInfo(LABEL_BASE_NONCE, keyScheduleContext, this._aead.nonceSize);
        const baseNonce = await this._kdf.extractAndExpand(sharedSecret, ikm, baseNonceInfo, this._aead.nonceSize);
        return {
          aead: this._aead,
          exporterSecret,
          key,
          baseNonce: new Uint8Array(baseNonce),
          seq: 0
        };
      }
      async _keyScheduleS(mode, sharedSecret, enc2, params) {
        const res = await this._keySchedule(mode, sharedSecret, params);
        if (res.key === void 0) {
          return new SenderExporterContextImpl(this._kdf, res.exporterSecret, enc2);
        }
        return new SenderContextImpl(this._kdf, res, enc2);
      }
      async _keyScheduleR(mode, sharedSecret, params) {
        const res = await this._keySchedule(mode, sharedSecret, params);
        if (res.key === void 0) {
          return new RecipientExporterContextImpl(this._kdf, res.exporterSecret);
        }
        return new RecipientContextImpl(this._kdf, res);
      }
      _validateInputLength(params) {
        if (params.info !== void 0 && params.info.byteLength > INFO_LENGTH_LIMIT) {
          throw new InvalidParamError("Too long info");
        }
        if (params.psk !== void 0) {
          if (params.psk.key.byteLength < MINIMUM_PSK_LENGTH) {
            throw new InvalidParamError(`PSK must have at least ${MINIMUM_PSK_LENGTH} bytes`);
          }
          if (params.psk.key.byteLength > INPUT_LENGTH_LIMIT) {
            throw new InvalidParamError("Too long psk.key");
          }
          if (params.psk.id.byteLength > INPUT_LENGTH_LIMIT) {
            throw new InvalidParamError("Too long psk.id");
          }
        }
        return;
      }
    };
  }
});

// ../../node_modules/@hpke/core/esm/src/kems/dhkemNative.js
var DhkemP256HkdfSha256Native, DhkemP384HkdfSha384Native, DhkemP521HkdfSha512Native;
var init_dhkemNative = __esm({
  "../../node_modules/@hpke/core/esm/src/kems/dhkemNative.js"() {
    "use strict";
    init_mod();
    DhkemP256HkdfSha256Native = class extends Dhkem {
      constructor() {
        const kdf = new HkdfSha256Native();
        const prim = new EcDhkemPrimitives(EC_P_256, kdf);
        super(16, prim, kdf);
        Object.defineProperty(this, "id", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 16
        });
        Object.defineProperty(this, "secretSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 32
        });
        Object.defineProperty(this, "encSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 65
        });
        Object.defineProperty(this, "publicKeySize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 65
        });
        Object.defineProperty(this, "privateKeySize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 32
        });
      }
    };
    DhkemP384HkdfSha384Native = class extends Dhkem {
      constructor() {
        const kdf = new HkdfSha384Native();
        const prim = new EcDhkemPrimitives(EC_P_384, kdf);
        super(17, prim, kdf);
        Object.defineProperty(this, "id", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 17
        });
        Object.defineProperty(this, "secretSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 48
        });
        Object.defineProperty(this, "encSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 97
        });
        Object.defineProperty(this, "publicKeySize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 97
        });
        Object.defineProperty(this, "privateKeySize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 48
        });
      }
    };
    DhkemP521HkdfSha512Native = class extends Dhkem {
      constructor() {
        const kdf = new HkdfSha512Native();
        const prim = new EcDhkemPrimitives(EC_P_521, kdf);
        super(18, prim, kdf);
        Object.defineProperty(this, "id", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 18
        });
        Object.defineProperty(this, "secretSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 64
        });
        Object.defineProperty(this, "encSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 133
        });
        Object.defineProperty(this, "publicKeySize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 133
        });
        Object.defineProperty(this, "privateKeySize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 64
        });
      }
    };
  }
});

// ../../node_modules/@hpke/core/esm/src/native.js
var CipherSuite, DhkemP256HkdfSha256, DhkemP384HkdfSha384, DhkemP521HkdfSha512, HkdfSha256, HkdfSha384, HkdfSha512;
var init_native = __esm({
  "../../node_modules/@hpke/core/esm/src/native.js"() {
    "use strict";
    init_mod();
    init_cipherSuiteNative();
    init_dhkemNative();
    CipherSuite = class extends CipherSuiteNative {
    };
    DhkemP256HkdfSha256 = class extends DhkemP256HkdfSha256Native {
    };
    DhkemP384HkdfSha384 = class extends DhkemP384HkdfSha384Native {
    };
    DhkemP521HkdfSha512 = class extends DhkemP521HkdfSha512Native {
    };
    HkdfSha256 = class extends HkdfSha256Native {
    };
    HkdfSha384 = class extends HkdfSha384Native {
    };
    HkdfSha512 = class extends HkdfSha512Native {
    };
  }
});

// ../../node_modules/@hpke/core/esm/src/kems/dhkemX25519.js
var DhkemX25519HkdfSha256;
var init_dhkemX25519 = __esm({
  "../../node_modules/@hpke/core/esm/src/kems/dhkemX25519.js"() {
    "use strict";
    init_mod();
    DhkemX25519HkdfSha256 = class extends Dhkem {
      constructor() {
        const kdf = new HkdfSha256Native();
        super(
          32,
          /* KemId.DhkemX25519HkdfSha256 */
          new XCurveNativeDhkemPrimitives(X_CURVE_X25519, kdf),
          kdf
        );
        Object.defineProperty(this, "id", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 32
        });
        Object.defineProperty(this, "secretSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 32
        });
        Object.defineProperty(this, "encSize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 32
        });
        Object.defineProperty(this, "publicKeySize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 32
        });
        Object.defineProperty(this, "privateKeySize", {
          enumerable: true,
          configurable: true,
          writable: true,
          value: 32
        });
      }
    };
  }
});

// ../../node_modules/@hpke/core/esm/mod.js
var init_mod2 = __esm({
  "../../node_modules/@hpke/core/esm/mod.js"() {
    "use strict";
    init_aesGcm();
    init_native();
    init_dhkemX25519();
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/implementation/hpke.js
async function makeGenericHpke(hpkealg, aead, cs) {
  return {
    async open(privateKey, kemOutput, ciphertext, info, aad) {
      const result = await cs.open({ recipientKey: privateKey, enc: bytesToArrayBuffer(kemOutput), info: bytesToArrayBuffer(info) }, bytesToArrayBuffer(ciphertext), aad ? bytesToArrayBuffer(aad) : new ArrayBuffer());
      return new Uint8Array(result);
    },
    async seal(publicKey, plaintext, info, aad) {
      const result = await cs.seal({ recipientPublicKey: publicKey, info: bytesToArrayBuffer(info) }, bytesToArrayBuffer(plaintext), aad ? bytesToArrayBuffer(aad) : new ArrayBuffer());
      return {
        ct: new Uint8Array(result.ct),
        enc: new Uint8Array(result.enc)
      };
    },
    async exportSecret(publicKey, exporterContext, length, info) {
      const context2 = await cs.createSenderContext({ recipientPublicKey: publicKey, info: bytesToArrayBuffer(info) });
      return {
        enc: new Uint8Array(context2.enc),
        secret: new Uint8Array(await context2.export(bytesToArrayBuffer(exporterContext), length))
      };
    },
    async importSecret(privateKey, exporterContext, kemOutput, length, info) {
      const context2 = await cs.createRecipientContext({
        recipientKey: privateKey,
        info: bytesToArrayBuffer(info),
        enc: bytesToArrayBuffer(kemOutput)
      });
      return new Uint8Array(await context2.export(bytesToArrayBuffer(exporterContext), length));
    },
    async importPrivateKey(k) {
      const key = hpkealg.kem === "DHKEM-P521-HKDF-SHA512" ? prepadPrivateKeyP521(k) : k;
      return await cs.kem.deserializePrivateKey(bytesToArrayBuffer(key));
    },
    async importPublicKey(k) {
      return await cs.kem.deserializePublicKey(bytesToArrayBuffer(k));
    },
    async exportPublicKey(k) {
      return new Uint8Array(await cs.kem.serializePublicKey(k));
    },
    async exportPrivateKey(k) {
      return new Uint8Array(await cs.kem.serializePrivateKey(k));
    },
    async encryptAead(key, nonce, aad, plaintext) {
      return aead.encrypt(key, nonce, aad ? aad : new Uint8Array(), plaintext);
    },
    async decryptAead(key, nonce, aad, ciphertext) {
      return await aead.decrypt(key, nonce, aad ? aad : new Uint8Array(), ciphertext);
    },
    async deriveKeyPair(ikm) {
      const kp = await cs.kem.deriveKeyPair(bytesToArrayBuffer(ikm));
      return { privateKey: kp.privateKey, publicKey: kp.publicKey };
    },
    async generateKeyPair() {
      const kp = await cs.kem.generateKeyPair();
      return { privateKey: kp.privateKey, publicKey: kp.publicKey };
    },
    keyLength: cs.aead.keySize,
    nonceLength: cs.aead.nonceSize
  };
}
function prepadPrivateKeyP521(k) {
  const lengthDifference = 66 - k.byteLength;
  return concatUint8Arrays(new Uint8Array(lengthDifference), k);
}
var init_hpke2 = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/implementation/hpke.js"() {
    "use strict";
    init_byteArray();
  }
});

// ../../node_modules/ts-mls/node_modules/@noble/ciphers/utils.js
function isBytes4(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array" && "BYTES_PER_ELEMENT" in a && a.BYTES_PER_ELEMENT === 1;
}
function abool2(value, title = "") {
  if (typeof value !== "boolean")
    throw new TypeError(atitle3(title) + "expected boolean, got type=" + typeof value);
  return value;
}
function anumber4(n, title = "") {
  if (typeof n !== "number")
    throw new TypeError(atitle3(title) + "expected number, got " + typeof n);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError(atitle3(title) + "expected integer >= 0, got " + n);
  return n;
}
function abytes3(value, length, title = "") {
  if (isBytes4(value) && (length === void 0 || value.length === length))
    return value;
  if (length !== void 0)
    anumber4(length, "length");
  const bytes = isBytes4(value);
  const ofLen = length !== void 0 ? ` of length ${length}` : "";
  const got = bytes ? `length=${value.length}` : `type=${typeof value}`;
  const message = atitle3(title) + "expected Uint8Array" + ofLen + ", got " + got;
  if (!bytes)
    throw new TypeError(message);
  throw new RangeError(message);
}
function aexists2(instance, checkFinished = true) {
  if (instance.destroyed)
    throw new Error("hash was destroyed");
  if (checkFinished && instance.finished)
    throw new Error("digest() was already called");
}
function aoutput2(out, instance) {
  abytes3(out, void 0, "output");
  const min = instance.outputLen;
  if (!(out.length >= min)) {
    throw new RangeError('"output" expected length >= ' + min);
  }
}
function u32(arr) {
  return new Uint32Array(arr.buffer, arr.byteOffset, Math.floor(arr.byteLength / 4));
}
function clean2(...arrays) {
  for (let i = 0; i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
function createView2(arr) {
  return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
function byteSwap(word) {
  return word << 24 & 4278190080 | word << 8 & 16711680 | word >>> 8 & 65280 | word >>> 24 & 255;
}
function byteSwap32(arr) {
  for (let i = 0; i < arr.length; i++) {
    arr[i] = byteSwap(arr[i]);
  }
  return arr;
}
function overlapBytes(a, b) {
  if (!a.byteLength || !b.byteLength)
    return false;
  return a.buffer === b.buffer && // best we can do, may fail with an obscure Proxy
  a.byteOffset < b.byteOffset + b.byteLength && // a starts before b end
  b.byteOffset < a.byteOffset + a.byteLength;
}
function complexOverlapBytes(input, output) {
  if (overlapBytes(input, output) && input.byteOffset < output.byteOffset)
    throw new Error("complex overlap of input and output is not supported");
}
function checkOpts2(defaults, opts) {
  aobject3(defaults, "defaults");
  aobject3(opts, "opts");
  const merged = Object.assign(defaults, opts);
  return merged;
}
function equalBytes(a, b) {
  a = abytes3(a);
  b = abytes3(b);
  if (a.length !== b.length)
    return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++)
    diff |= a[i] ^ b[i];
  return diff === 0;
}
function wrapMacConstructor(keyLen, macCons, fromMsg) {
  const mac = macCons;
  const getArgs = fromMsg || (() => []);
  const macC = (msg, key) => mac(key, ...getArgs(msg)).update(msg).digest();
  const tmp = mac(new Uint8Array(keyLen), ...getArgs(new Uint8Array(0)));
  macC.outputLen = tmp.outputLen;
  macC.blockLen = tmp.blockLen;
  macC.create = (key, ...args) => mac(key, ...args);
  return macC;
}
function getOutput(expectedLength, out, onlyAligned = true) {
  if (out === void 0)
    return new Uint8Array(expectedLength);
  abytes3(out, expectedLength, "output");
  if (onlyAligned && !isAligned32(out))
    throw new Error("invalid output, must be aligned");
  return out;
}
function u64Lengths(dataLength, aadLength, isLE3) {
  anumber4(dataLength);
  anumber4(aadLength);
  abool2(isLE3);
  const num = new Uint8Array(16);
  const view = createView2(num);
  view.setBigUint64(0, BigInt(aadLength), isLE3);
  view.setBigUint64(8, BigInt(dataLength), isLE3);
  return num;
}
function isAligned32(bytes) {
  return bytes.byteOffset % 4 === 0;
}
function copyBytes2(bytes) {
  return Uint8Array.from(abytes3(bytes));
}
function randomBytes3(bytesLength = 32) {
  anumber4(bytesLength, "bytesLength");
  const cr = typeof globalThis === "object" ? globalThis.crypto : null;
  if (typeof cr?.getRandomValues !== "function")
    throw new Error("crypto.getRandomValues must be defined");
  if (bytesLength > 65536)
    throw new RangeError(`"bytesLength" expected <= 65536, got ${bytesLength}`);
  return cr.getRandomValues(new Uint8Array(bytesLength));
}
var atitle3, aobject3, isLE, swap32IfBE, wrapCipher;
var init_utils4 = __esm({
  "../../node_modules/ts-mls/node_modules/@noble/ciphers/utils.js"() {
    "use strict";
    atitle3 = (title) => title ? `"${title}" ` : "";
    aobject3 = (value, label) => {
      if (value === null || typeof value !== "object" || Array.isArray(value))
        throw new TypeError(label === "object" ? "expected valid options object" : `"${label}" expected object, got type=${typeof value}`);
    };
    isLE = /* @__PURE__ */ (() => new Uint8Array(new Uint32Array([287454020]).buffer)[0] === 68)();
    swap32IfBE = isLE ? (u) => u : byteSwap32;
    wrapCipher = /* @__NO_SIDE_EFFECTS__ */ (params, constructor) => {
      function wrappedCipher(key, ...args) {
        abytes3(key, void 0, "key");
        if (params.nonceLength !== void 0) {
          const nonce = args[0];
          abytes3(nonce, params.varSizeNonce ? void 0 : params.nonceLength, "nonce");
        }
        const tagl = params.tagLength;
        const aadStart = params.nonceLength !== void 0 ? 1 : 0;
        if (!params.withAAD) {
          for (let i = aadStart; i < args.length; i++)
            if (isBytes4(args[i]))
              throw new Error("AAD not supported");
        }
        if (params.withAAD && args[aadStart] !== void 0)
          abytes3(args[aadStart], void 0, "AAD");
        const cipher = constructor(key, ...args);
        const checkOutput = (fnLength, output) => {
          if (output !== void 0) {
            if (fnLength !== 2)
              throw new Error("cipher output not supported");
            abytes3(output, void 0, "output");
          }
        };
        let called = false;
        const wrCipher = {
          encrypt(data, output) {
            if (called)
              throw new Error("cannot encrypt() twice with same key + nonce");
            called = true;
            abytes3(data, void 0, "data");
            checkOutput(cipher.encrypt.length, output);
            return cipher.encrypt(data, output);
          },
          decrypt(data, output) {
            abytes3(data, void 0, "data");
            if (tagl && data.length < tagl)
              throw new Error('"ciphertext" expected length >= tagLength=' + tagl);
            checkOutput(cipher.decrypt.length, output);
            return cipher.decrypt(data, output);
          }
        };
        return wrCipher;
      }
      Object.assign(wrappedCipher, params);
      return wrappedCipher;
    };
  }
});

// ../../node_modules/ts-mls/node_modules/@noble/ciphers/_arx.js
function rotl(a, b) {
  return a << b | a >>> 32 - b;
}
function runCipher(core, sigma, key, nonce, data, output, counter, rounds) {
  const len = data.length;
  const block = new Uint8Array(BLOCK_LEN);
  const b32 = u32(block);
  const isAligned = isLE && isAligned32(data) && isAligned32(output);
  const d32 = isAligned ? u32(data) : U32_EMPTY;
  const o32 = isAligned ? u32(output) : U32_EMPTY;
  if (!isLE) {
    for (let pos = 0; pos < len; counter++) {
      core(sigma, key, nonce, b32, counter, rounds);
      swap32IfBE(b32);
      if (counter >= MAX_COUNTER)
        throw new Error("arx: counter overflow");
      const take = Math.min(BLOCK_LEN, len - pos);
      for (let j = 0, posj; j < take; j++) {
        posj = pos + j;
        output[posj] = data[posj] ^ block[j];
      }
      pos += take;
    }
    return;
  }
  for (let pos = 0; pos < len; counter++) {
    core(sigma, key, nonce, b32, counter, rounds);
    if (counter >= MAX_COUNTER)
      throw new Error("arx: counter overflow");
    const take = Math.min(BLOCK_LEN, len - pos);
    if (isAligned && take === BLOCK_LEN) {
      const pos32 = pos / 4;
      if (pos % 4 !== 0)
        throw new Error("arx: invalid block position");
      for (let j = 0, posj; j < BLOCK_LEN32; j++) {
        posj = pos32 + j;
        o32[posj] = d32[posj] ^ b32[j];
      }
      pos += BLOCK_LEN;
      continue;
    }
    for (let j = 0, posj; j < take; j++) {
      posj = pos + j;
      output[posj] = data[posj] ^ block[j];
    }
    pos += take;
  }
}
function createCipher(core, opts) {
  const { allowShortKeys, extendNonceFn, counterLength, counterRight, rounds } = checkOpts2({ allowShortKeys: false, counterLength: 8, counterRight: false, rounds: 20 }, opts);
  if (typeof core !== "function")
    throw new Error("core must be a function");
  anumber4(counterLength);
  anumber4(rounds);
  abool2(counterRight);
  abool2(allowShortKeys);
  return (key, nonce, data, output, counter = 0) => {
    abytes3(key, void 0, "key");
    abytes3(nonce, void 0, "nonce");
    abytes3(data, void 0, "data");
    const len = data.length;
    const hasOutput = output !== void 0;
    output = getOutput(len, output, false);
    if (hasOutput)
      complexOverlapBytes(data, output);
    anumber4(counter);
    if (counter < 0 || counter >= MAX_COUNTER)
      throw new Error("arx: counter overflow");
    const toClean = [];
    let l = key.length;
    let k;
    let sigma;
    if (l === 32) {
      toClean.push(k = copyBytes2(key));
      sigma = sigma32_32;
    } else if (l === 16 && allowShortKeys) {
      k = new Uint8Array(32);
      k.set(key);
      k.set(key, 16);
      sigma = sigma16_32;
      toClean.push(k);
    } else {
      abytes3(key, 32, "arx key");
      throw new Error("invalid key size");
    }
    if (!isLE || !isAligned32(nonce))
      toClean.push(nonce = copyBytes2(nonce));
    let k32 = u32(k);
    if (extendNonceFn) {
      if (nonce.length !== 24)
        throw new Error("arx: extended nonce must be 24 bytes");
      const n16 = nonce.subarray(0, 16);
      if (isLE)
        extendNonceFn(sigma, k32, u32(n16), k32);
      else {
        const sigmaRaw = swap32IfBE(Uint32Array.from(sigma));
        extendNonceFn(sigmaRaw, k32, u32(n16), k32);
        clean2(sigmaRaw);
        swap32IfBE(k32);
      }
      nonce = nonce.subarray(16);
    } else if (!isLE)
      swap32IfBE(k32);
    const nonceNcLen = 16 - counterLength;
    if (nonceNcLen !== nonce.length)
      throw new Error(`arx: nonce must be ${nonceNcLen} or 16 bytes`);
    if (nonceNcLen !== 12) {
      const nc2 = new Uint8Array(12);
      nc2.set(nonce, counterRight ? 0 : 12 - nonce.length);
      nonce = nc2;
      toClean.push(nonce);
    }
    const n32 = swap32IfBE(u32(nonce));
    try {
      runCipher(core, sigma, k32, n32, data, output, counter, rounds);
      return output;
    } finally {
      clean2(...toClean);
    }
  };
}
var encodeStr, sigma16_32, sigma32_32, BLOCK_LEN, BLOCK_LEN32, MAX_COUNTER, U32_EMPTY, _XorStreamPRG, createPRG;
var init_arx = __esm({
  "../../node_modules/ts-mls/node_modules/@noble/ciphers/_arx.js"() {
    "use strict";
    init_utils4();
    encodeStr = (str) => Uint8Array.from(str.split(""), (c) => c.charCodeAt(0));
    sigma16_32 = /* @__PURE__ */ (() => swap32IfBE(u32(encodeStr("expand 16-byte k"))))();
    sigma32_32 = /* @__PURE__ */ (() => swap32IfBE(u32(encodeStr("expand 32-byte k"))))();
    BLOCK_LEN = 64;
    BLOCK_LEN32 = 16;
    MAX_COUNTER = /* @__PURE__ */ (() => 2 ** 32 - 1)();
    U32_EMPTY = /* @__PURE__ */ Uint32Array.of();
    _XorStreamPRG = class __XorStreamPRG {
      blockLen;
      keyLen;
      nonceLen;
      state;
      buf;
      key;
      nonce;
      pos;
      ctr;
      cipher;
      destroyed = false;
      constructor(cipher, blockLen, keyLen, nonceLen, seed) {
        this.cipher = cipher;
        this.blockLen = blockLen;
        this.keyLen = keyLen;
        this.nonceLen = nonceLen;
        this.state = new Uint8Array(this.keyLen + this.nonceLen);
        this.reseed(seed);
        this.ctr = 0;
        this.pos = this.blockLen;
        this.buf = new Uint8Array(this.blockLen);
        this.key = this.state.subarray(0, this.keyLen);
        this.nonce = this.state.subarray(this.keyLen);
      }
      reseed(seed) {
        abytes3(seed, void 0, "seed");
        if (!seed || seed.length === 0)
          throw new Error("entropy required");
        for (let i = 0; i < seed.length; i++)
          this.state[i % this.state.length] ^= seed[i];
        this.ctr = 0;
        this.pos = this.blockLen;
      }
      addEntropy(seed) {
        if (this.destroyed)
          throw new Error("cannot use destroyed PRG");
        abytes3(seed, void 0, "seed");
        if (seed.length === 0)
          throw new Error("entropy required");
        this.state.set(this.randomBytes(this.state.length));
        this.reseed(seed);
      }
      randomBytes(len) {
        if (this.destroyed)
          throw new Error("cannot use destroyed PRG");
        anumber4(len);
        if (len === 0)
          return new Uint8Array(0);
        const avail = this.pos < this.blockLen ? this.blockLen - this.pos : 0;
        const blocks = Math.ceil(Math.max(0, len - avail) / this.blockLen);
        if (blocks > 0 && this.ctr > MAX_COUNTER - blocks)
          throw new Error("arx: counter overflow");
        const out = new Uint8Array(len);
        let outPos = 0;
        if (this.pos < this.blockLen) {
          const take = Math.min(len, this.blockLen - this.pos);
          out.set(this.buf.subarray(this.pos, this.pos + take), 0);
          this.pos += take;
          outPos += take;
          if (outPos === len)
            return out;
        }
        const full = Math.floor((len - outPos) / this.blockLen);
        if (full > 0) {
          const blockBytes = full * this.blockLen;
          const b = out.subarray(outPos, outPos + blockBytes);
          this.cipher(this.key, this.nonce, b, b, this.ctr);
          this.ctr += full;
          outPos += blockBytes;
        }
        const left2 = len - outPos;
        if (left2 > 0) {
          this.buf.fill(0);
          this.cipher(this.key, this.nonce, this.buf, this.buf, this.ctr++);
          out.set(this.buf.subarray(0, left2), outPos);
          this.pos = left2;
        }
        return out;
      }
      // Clone seeds the new instance from this stream, so the source PRG advances too.
      clone() {
        if (this.destroyed)
          throw new Error("cannot use destroyed PRG");
        return new __XorStreamPRG(this.cipher, this.blockLen, this.keyLen, this.nonceLen, this.randomBytes(this.state.length));
      }
      // Zeroes the current state, leftover buffer, and marks the instance destroyed.
      // The instance fails closed: any later randomBytes()/addEntropy()/clone() throws instead
      // of silently continuing from zero key||nonce state (which would yield predictable output).
      clean() {
        this.pos = 0;
        this.ctr = 0;
        this.buf.fill(0);
        this.state.fill(0);
        this.destroyed = true;
      }
    };
    createPRG = (cipher, blockLen, keyLen, nonceLen) => {
      return ((seed = randomBytes3(32)) => new _XorStreamPRG(cipher, blockLen, keyLen, nonceLen, seed));
    };
  }
});

// ../../node_modules/ts-mls/node_modules/@noble/ciphers/_poly1305.js
function u8to16(a, i) {
  return a[i++] & 255 | (a[i++] & 255) << 8;
}
var Poly1305, poly1305;
var init_poly1305 = __esm({
  "../../node_modules/ts-mls/node_modules/@noble/ciphers/_poly1305.js"() {
    "use strict";
    init_utils4();
    Poly1305 = class {
      blockLen = 16;
      outputLen = 16;
      buffer = new Uint8Array(16);
      r = new Uint16Array(10);
      // Allocating 1 array with .subarray() here is slower than 3
      h = new Uint16Array(10);
      pad = new Uint16Array(8);
      pos = 0;
      finished = false;
      destroyed = false;
      // Can be speed-up using BigUint64Array, at the cost of complexity
      constructor(key) {
        key = copyBytes2(abytes3(key, 32, "key"));
        const t0 = u8to16(key, 0);
        const t1 = u8to16(key, 2);
        const t2 = u8to16(key, 4);
        const t3 = u8to16(key, 6);
        const t4 = u8to16(key, 8);
        const t5 = u8to16(key, 10);
        const t6 = u8to16(key, 12);
        const t7 = u8to16(key, 14);
        this.r[0] = t0 & 8191;
        this.r[1] = (t0 >>> 13 | t1 << 3) & 8191;
        this.r[2] = (t1 >>> 10 | t2 << 6) & 7939;
        this.r[3] = (t2 >>> 7 | t3 << 9) & 8191;
        this.r[4] = (t3 >>> 4 | t4 << 12) & 255;
        this.r[5] = t4 >>> 1 & 8190;
        this.r[6] = (t4 >>> 14 | t5 << 2) & 8191;
        this.r[7] = (t5 >>> 11 | t6 << 5) & 8065;
        this.r[8] = (t6 >>> 8 | t7 << 8) & 8191;
        this.r[9] = t7 >>> 5 & 127;
        for (let i = 0; i < 8; i++)
          this.pad[i] = u8to16(key, 16 + 2 * i);
      }
      process(data, offset, isLast = false) {
        const hibit = isLast ? 0 : 1 << 11;
        const { h, r } = this;
        const r0 = r[0];
        const r1 = r[1];
        const r2 = r[2];
        const r3 = r[3];
        const r4 = r[4];
        const r5 = r[5];
        const r6 = r[6];
        const r7 = r[7];
        const r8 = r[8];
        const r9 = r[9];
        const t0 = u8to16(data, offset + 0);
        const t1 = u8to16(data, offset + 2);
        const t2 = u8to16(data, offset + 4);
        const t3 = u8to16(data, offset + 6);
        const t4 = u8to16(data, offset + 8);
        const t5 = u8to16(data, offset + 10);
        const t6 = u8to16(data, offset + 12);
        const t7 = u8to16(data, offset + 14);
        let h0 = h[0] + (t0 & 8191);
        let h1 = h[1] + ((t0 >>> 13 | t1 << 3) & 8191);
        let h2 = h[2] + ((t1 >>> 10 | t2 << 6) & 8191);
        let h3 = h[3] + ((t2 >>> 7 | t3 << 9) & 8191);
        let h4 = h[4] + ((t3 >>> 4 | t4 << 12) & 8191);
        let h5 = h[5] + (t4 >>> 1 & 8191);
        let h6 = h[6] + ((t4 >>> 14 | t5 << 2) & 8191);
        let h7 = h[7] + ((t5 >>> 11 | t6 << 5) & 8191);
        let h8 = h[8] + ((t6 >>> 8 | t7 << 8) & 8191);
        let h9 = h[9] + (t7 >>> 5 | hibit);
        let c = 0;
        let d0 = c + h0 * r0 + h1 * (5 * r9) + h2 * (5 * r8) + h3 * (5 * r7) + h4 * (5 * r6);
        c = d0 >>> 13;
        d0 &= 8191;
        d0 += h5 * (5 * r5) + h6 * (5 * r4) + h7 * (5 * r3) + h8 * (5 * r2) + h9 * (5 * r1);
        c += d0 >>> 13;
        d0 &= 8191;
        let d1 = c + h0 * r1 + h1 * r0 + h2 * (5 * r9) + h3 * (5 * r8) + h4 * (5 * r7);
        c = d1 >>> 13;
        d1 &= 8191;
        d1 += h5 * (5 * r6) + h6 * (5 * r5) + h7 * (5 * r4) + h8 * (5 * r3) + h9 * (5 * r2);
        c += d1 >>> 13;
        d1 &= 8191;
        let d2 = c + h0 * r2 + h1 * r1 + h2 * r0 + h3 * (5 * r9) + h4 * (5 * r8);
        c = d2 >>> 13;
        d2 &= 8191;
        d2 += h5 * (5 * r7) + h6 * (5 * r6) + h7 * (5 * r5) + h8 * (5 * r4) + h9 * (5 * r3);
        c += d2 >>> 13;
        d2 &= 8191;
        let d3 = c + h0 * r3 + h1 * r2 + h2 * r1 + h3 * r0 + h4 * (5 * r9);
        c = d3 >>> 13;
        d3 &= 8191;
        d3 += h5 * (5 * r8) + h6 * (5 * r7) + h7 * (5 * r6) + h8 * (5 * r5) + h9 * (5 * r4);
        c += d3 >>> 13;
        d3 &= 8191;
        let d4 = c + h0 * r4 + h1 * r3 + h2 * r2 + h3 * r1 + h4 * r0;
        c = d4 >>> 13;
        d4 &= 8191;
        d4 += h5 * (5 * r9) + h6 * (5 * r8) + h7 * (5 * r7) + h8 * (5 * r6) + h9 * (5 * r5);
        c += d4 >>> 13;
        d4 &= 8191;
        let d5 = c + h0 * r5 + h1 * r4 + h2 * r3 + h3 * r2 + h4 * r1;
        c = d5 >>> 13;
        d5 &= 8191;
        d5 += h5 * r0 + h6 * (5 * r9) + h7 * (5 * r8) + h8 * (5 * r7) + h9 * (5 * r6);
        c += d5 >>> 13;
        d5 &= 8191;
        let d6 = c + h0 * r6 + h1 * r5 + h2 * r4 + h3 * r3 + h4 * r2;
        c = d6 >>> 13;
        d6 &= 8191;
        d6 += h5 * r1 + h6 * r0 + h7 * (5 * r9) + h8 * (5 * r8) + h9 * (5 * r7);
        c += d6 >>> 13;
        d6 &= 8191;
        let d7 = c + h0 * r7 + h1 * r6 + h2 * r5 + h3 * r4 + h4 * r3;
        c = d7 >>> 13;
        d7 &= 8191;
        d7 += h5 * r2 + h6 * r1 + h7 * r0 + h8 * (5 * r9) + h9 * (5 * r8);
        c += d7 >>> 13;
        d7 &= 8191;
        let d8 = c + h0 * r8 + h1 * r7 + h2 * r6 + h3 * r5 + h4 * r4;
        c = d8 >>> 13;
        d8 &= 8191;
        d8 += h5 * r3 + h6 * r2 + h7 * r1 + h8 * r0 + h9 * (5 * r9);
        c += d8 >>> 13;
        d8 &= 8191;
        let d9 = c + h0 * r9 + h1 * r8 + h2 * r7 + h3 * r6 + h4 * r5;
        c = d9 >>> 13;
        d9 &= 8191;
        d9 += h5 * r4 + h6 * r3 + h7 * r2 + h8 * r1 + h9 * r0;
        c += d9 >>> 13;
        d9 &= 8191;
        c = (c << 2) + c | 0;
        c = c + d0 | 0;
        d0 = c & 8191;
        c = c >>> 13;
        d1 += c;
        h[0] = d0;
        h[1] = d1;
        h[2] = d2;
        h[3] = d3;
        h[4] = d4;
        h[5] = d5;
        h[6] = d6;
        h[7] = d7;
        h[8] = d8;
        h[9] = d9;
      }
      finalize() {
        const { h, pad } = this;
        const g = new Uint16Array(10);
        let c = h[1] >>> 13;
        h[1] &= 8191;
        for (let i = 2; i < 10; i++) {
          h[i] += c;
          c = h[i] >>> 13;
          h[i] &= 8191;
        }
        h[0] += c * 5;
        c = h[0] >>> 13;
        h[0] &= 8191;
        h[1] += c;
        c = h[1] >>> 13;
        h[1] &= 8191;
        h[2] += c;
        g[0] = h[0] + 5;
        c = g[0] >>> 13;
        g[0] &= 8191;
        for (let i = 1; i < 10; i++) {
          g[i] = h[i] + c;
          c = g[i] >>> 13;
          g[i] &= 8191;
        }
        g[9] -= 1 << 13;
        let mask = (c ^ 1) - 1;
        for (let i = 0; i < 10; i++)
          g[i] &= mask;
        mask = ~mask;
        for (let i = 0; i < 10; i++)
          h[i] = h[i] & mask | g[i];
        h[0] = (h[0] | h[1] << 13) & 65535;
        h[1] = (h[1] >>> 3 | h[2] << 10) & 65535;
        h[2] = (h[2] >>> 6 | h[3] << 7) & 65535;
        h[3] = (h[3] >>> 9 | h[4] << 4) & 65535;
        h[4] = (h[4] >>> 12 | h[5] << 1 | h[6] << 14) & 65535;
        h[5] = (h[6] >>> 2 | h[7] << 11) & 65535;
        h[6] = (h[7] >>> 5 | h[8] << 8) & 65535;
        h[7] = (h[8] >>> 8 | h[9] << 5) & 65535;
        let f = h[0] + pad[0];
        h[0] = f & 65535;
        for (let i = 1; i < 8; i++) {
          f = (h[i] + pad[i] | 0) + (f >>> 16) | 0;
          h[i] = f & 65535;
        }
        clean2(g);
      }
      update(data) {
        aexists2(this);
        abytes3(data);
        data = copyBytes2(data);
        const { buffer, blockLen } = this;
        const len = data.length;
        for (let pos = 0; pos < len; ) {
          const take = Math.min(blockLen - this.pos, len - pos);
          if (take === blockLen) {
            for (; blockLen <= len - pos; pos += blockLen)
              this.process(data, pos);
            continue;
          }
          buffer.set(data.subarray(pos, pos + take), this.pos);
          this.pos += take;
          pos += take;
          if (this.pos === blockLen) {
            this.process(buffer, 0, false);
            this.pos = 0;
          }
        }
        return this;
      }
      destroy() {
        this.destroyed = true;
        clean2(this.h, this.r, this.buffer, this.pad);
      }
      digestInto(out) {
        aexists2(this);
        aoutput2(out, this);
        this.finished = true;
        const { buffer, h } = this;
        let { pos } = this;
        if (pos) {
          buffer[pos++] = 1;
          for (; pos < 16; pos++)
            buffer[pos] = 0;
          this.process(buffer, 0, true);
        }
        this.finalize();
        let opos = 0;
        for (let i = 0; i < 8; i++) {
          out[opos++] = h[i] >>> 0;
          out[opos++] = h[i] >>> 8;
        }
      }
      digest() {
        const { buffer, outputLen } = this;
        this.digestInto(buffer);
        const res = buffer.slice(0, outputLen);
        this.destroy();
        return res;
      }
    };
    poly1305 = /* @__PURE__ */ wrapMacConstructor(32, (key) => new Poly1305(key));
  }
});

// ../../node_modules/ts-mls/node_modules/@noble/ciphers/chacha.js
var chacha_exports = {};
__export(chacha_exports, {
  __TESTS: () => __TESTS,
  _poly1305_aead: () => _poly1305_aead,
  chacha12: () => chacha12,
  chacha20: () => chacha20,
  chacha20orig: () => chacha20orig,
  chacha20poly1305: () => chacha20poly1305,
  chacha8: () => chacha8,
  hchacha: () => hchacha,
  rngChacha20: () => rngChacha20,
  rngChacha8: () => rngChacha8,
  xchacha20: () => xchacha20,
  xchacha20poly1305: () => xchacha20poly1305
});
function chachaCore(s, k, n, out, cnt, rounds = 20) {
  let y00 = s[0], y01 = s[1], y02 = s[2], y03 = s[3], y04 = k[0], y05 = k[1], y06 = k[2], y07 = k[3], y08 = k[4], y09 = k[5], y10 = k[6], y11 = k[7], y12 = cnt, y13 = n[0], y14 = n[1], y15 = n[2];
  let x00 = y00, x01 = y01, x02 = y02, x03 = y03, x04 = y04, x05 = y05, x06 = y06, x07 = y07, x08 = y08, x09 = y09, x10 = y10, x11 = y11, x12 = y12, x13 = y13, x14 = y14, x15 = y15;
  for (let r = 0; r < rounds; r += 2) {
    x00 = x00 + x04 | 0;
    x12 = rotl(x12 ^ x00, 16);
    x08 = x08 + x12 | 0;
    x04 = rotl(x04 ^ x08, 12);
    x00 = x00 + x04 | 0;
    x12 = rotl(x12 ^ x00, 8);
    x08 = x08 + x12 | 0;
    x04 = rotl(x04 ^ x08, 7);
    x01 = x01 + x05 | 0;
    x13 = rotl(x13 ^ x01, 16);
    x09 = x09 + x13 | 0;
    x05 = rotl(x05 ^ x09, 12);
    x01 = x01 + x05 | 0;
    x13 = rotl(x13 ^ x01, 8);
    x09 = x09 + x13 | 0;
    x05 = rotl(x05 ^ x09, 7);
    x02 = x02 + x06 | 0;
    x14 = rotl(x14 ^ x02, 16);
    x10 = x10 + x14 | 0;
    x06 = rotl(x06 ^ x10, 12);
    x02 = x02 + x06 | 0;
    x14 = rotl(x14 ^ x02, 8);
    x10 = x10 + x14 | 0;
    x06 = rotl(x06 ^ x10, 7);
    x03 = x03 + x07 | 0;
    x15 = rotl(x15 ^ x03, 16);
    x11 = x11 + x15 | 0;
    x07 = rotl(x07 ^ x11, 12);
    x03 = x03 + x07 | 0;
    x15 = rotl(x15 ^ x03, 8);
    x11 = x11 + x15 | 0;
    x07 = rotl(x07 ^ x11, 7);
    x00 = x00 + x05 | 0;
    x15 = rotl(x15 ^ x00, 16);
    x10 = x10 + x15 | 0;
    x05 = rotl(x05 ^ x10, 12);
    x00 = x00 + x05 | 0;
    x15 = rotl(x15 ^ x00, 8);
    x10 = x10 + x15 | 0;
    x05 = rotl(x05 ^ x10, 7);
    x01 = x01 + x06 | 0;
    x12 = rotl(x12 ^ x01, 16);
    x11 = x11 + x12 | 0;
    x06 = rotl(x06 ^ x11, 12);
    x01 = x01 + x06 | 0;
    x12 = rotl(x12 ^ x01, 8);
    x11 = x11 + x12 | 0;
    x06 = rotl(x06 ^ x11, 7);
    x02 = x02 + x07 | 0;
    x13 = rotl(x13 ^ x02, 16);
    x08 = x08 + x13 | 0;
    x07 = rotl(x07 ^ x08, 12);
    x02 = x02 + x07 | 0;
    x13 = rotl(x13 ^ x02, 8);
    x08 = x08 + x13 | 0;
    x07 = rotl(x07 ^ x08, 7);
    x03 = x03 + x04 | 0;
    x14 = rotl(x14 ^ x03, 16);
    x09 = x09 + x14 | 0;
    x04 = rotl(x04 ^ x09, 12);
    x03 = x03 + x04 | 0;
    x14 = rotl(x14 ^ x03, 8);
    x09 = x09 + x14 | 0;
    x04 = rotl(x04 ^ x09, 7);
  }
  let oi = 0;
  out[oi++] = y00 + x00 | 0;
  out[oi++] = y01 + x01 | 0;
  out[oi++] = y02 + x02 | 0;
  out[oi++] = y03 + x03 | 0;
  out[oi++] = y04 + x04 | 0;
  out[oi++] = y05 + x05 | 0;
  out[oi++] = y06 + x06 | 0;
  out[oi++] = y07 + x07 | 0;
  out[oi++] = y08 + x08 | 0;
  out[oi++] = y09 + x09 | 0;
  out[oi++] = y10 + x10 | 0;
  out[oi++] = y11 + x11 | 0;
  out[oi++] = y12 + x12 | 0;
  out[oi++] = y13 + x13 | 0;
  out[oi++] = y14 + x14 | 0;
  out[oi++] = y15 + x15 | 0;
}
function hchacha(s, k, i, out) {
  const s2 = isLE ? s : swap32IfBE(s.slice(0, 4));
  const k2 = isLE ? k : swap32IfBE(k.slice(0, 8));
  const i2 = isLE ? i : swap32IfBE(i.slice(0, 4));
  const t = new Uint32Array(16);
  chachaCore(s2, k2, i2.subarray(1), t, i2[0]);
  let oi = 0;
  out[oi++] = t[0] - s2[0] | 0;
  out[oi++] = t[1] - s2[1] | 0;
  out[oi++] = t[2] - s2[2] | 0;
  out[oi++] = t[3] - s2[3] | 0;
  out[oi++] = t[12] - i2[0] | 0;
  out[oi++] = t[13] - i2[1] | 0;
  out[oi++] = t[14] - i2[2] | 0;
  out[oi++] = t[15] - i2[3] | 0;
  swap32IfBE(out);
  if (!isLE)
    clean2(s2, k2, i2);
  clean2(t);
}
function computeTag(fn2, key, nonce, ciphertext, AAD) {
  if (AAD !== void 0)
    abytes3(AAD, void 0, "AAD");
  const authKey = fn2(key, nonce, ZEROS32);
  const lengths = u64Lengths(ciphertext.length, AAD ? AAD.length : 0, true);
  const h = poly1305.create(authKey);
  if (AAD)
    updatePadded(h, AAD);
  updatePadded(h, ciphertext);
  h.update(lengths);
  const res = h.digest();
  clean2(authKey, lengths);
  return res;
}
var chacha20orig, chacha20, xchacha20, chacha8, chacha12, __TESTS, ZEROS16, updatePadded, ZEROS32, _poly1305_aead, chacha20poly1305, xchacha20poly1305, rngChacha20, rngChacha8;
var init_chacha = __esm({
  "../../node_modules/ts-mls/node_modules/@noble/ciphers/chacha.js"() {
    "use strict";
    init_arx();
    init_poly1305();
    init_utils4();
    chacha20orig = /* @__PURE__ */ createCipher(chachaCore, {
      counterRight: false,
      counterLength: 8,
      allowShortKeys: true
    });
    chacha20 = /* @__PURE__ */ createCipher(chachaCore, {
      counterRight: false,
      counterLength: 4,
      allowShortKeys: false
    });
    xchacha20 = /* @__PURE__ */ createCipher(chachaCore, {
      counterRight: false,
      counterLength: 8,
      extendNonceFn: hchacha,
      allowShortKeys: false
    });
    chacha8 = /* @__PURE__ */ createCipher(chachaCore, {
      counterRight: false,
      counterLength: 4,
      rounds: 8
    });
    chacha12 = /* @__PURE__ */ createCipher(chachaCore, {
      counterRight: false,
      counterLength: 4,
      rounds: 12
    });
    __TESTS = /* @__PURE__ */ Object.freeze({ chachaCore });
    ZEROS16 = /* @__PURE__ */ new Uint8Array(16);
    updatePadded = (h, msg) => {
      h.update(msg);
      const leftover = msg.length % 16;
      if (leftover)
        h.update(ZEROS16.subarray(leftover));
    };
    ZEROS32 = /* @__PURE__ */ new Uint8Array(32);
    _poly1305_aead = (xorStream) => (key, nonce, AAD) => {
      const tagLength = 16;
      return {
        encrypt(plaintext, output) {
          const plength = plaintext.length;
          output = getOutput(plength + tagLength, output, false);
          output.set(plaintext);
          const oPlain = output.subarray(0, -tagLength);
          xorStream(key, nonce, oPlain, oPlain, 1);
          const tag = computeTag(xorStream, key, nonce, oPlain, AAD);
          output.set(tag, plength);
          clean2(tag);
          return output;
        },
        decrypt(ciphertext, output) {
          output = getOutput(ciphertext.length - tagLength, output, false);
          const data = ciphertext.subarray(0, -tagLength);
          const passedTag = ciphertext.subarray(-tagLength);
          const tag = computeTag(xorStream, key, nonce, data, AAD);
          if (!equalBytes(passedTag, tag)) {
            clean2(tag);
            throw new Error("invalid tag");
          }
          output.set(ciphertext.subarray(0, -tagLength));
          xorStream(key, nonce, output, output, 1);
          clean2(tag);
          return output;
        }
      };
    };
    chacha20poly1305 = /* @__PURE__ */ wrapCipher(
      { blockSize: 64, nonceLength: 12, tagLength: 16, withAAD: true },
      /* @__PURE__ */ _poly1305_aead(chacha20)
    );
    xchacha20poly1305 = /* @__PURE__ */ wrapCipher(
      { blockSize: 64, nonceLength: 24, tagLength: 16, withAAD: true },
      /* @__PURE__ */ _poly1305_aead(xchacha20)
    );
    rngChacha20 = /* @__PURE__ */ createPRG(chacha20orig, 64, 32, 8);
    rngChacha8 = /* @__PURE__ */ createPRG(chacha8, 64, 32, 12);
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/implementation/default/makeAead.js
async function makeAead(aeadAlg) {
  switch (aeadAlg) {
    case "AES128GCM":
      return [
        {
          encrypt(key, nonce, aad, plaintext) {
            return encryptAesGcm(key, nonce, aad, plaintext);
          },
          decrypt(key, nonce, aad, ciphertext) {
            return decryptAesGcm(key, nonce, aad, ciphertext);
          }
        },
        new Aes128Gcm()
      ];
    case "AES256GCM":
      return [
        {
          encrypt(key, nonce, aad, plaintext) {
            return encryptAesGcm(key, nonce, aad, plaintext);
          },
          decrypt(key, nonce, aad, ciphertext) {
            return decryptAesGcm(key, nonce, aad, ciphertext);
          }
        },
        new Aes256Gcm()
      ];
    case "CHACHA20POLY1305":
      try {
        const { Chacha20Poly1305 } = await import("@hpke/chacha20poly1305");
        const { chacha20poly1305: chacha20poly13052 } = await Promise.resolve().then(() => (init_chacha(), chacha_exports));
        return [
          {
            async encrypt(key, nonce, aad, plaintext) {
              return chacha20poly13052(key, nonce, aad).encrypt(plaintext);
            },
            async decrypt(key, nonce, aad, ciphertext) {
              return chacha20poly13052(key, nonce, aad).decrypt(ciphertext);
            }
          },
          new Chacha20Poly1305()
        ];
      } catch (err) {
        throw new DependencyError("Optional dependency '@hpke/chacha20poly1305' is not installed. Please install it to use this feature.", { cause: err });
      }
  }
}
async function encryptAesGcm(key, nonce, aad, plaintext) {
  const cryptoKey = await crypto.subtle.importKey("raw", toBufferSource(key), { name: "AES-GCM" }, false, ["encrypt"]);
  const params = {
    name: "AES-GCM",
    iv: toBufferSource(nonce)
  };
  if (aad.length > 0) {
    params.additionalData = toBufferSource(aad);
  }
  const result = await crypto.subtle.encrypt(params, cryptoKey, toBufferSource(plaintext));
  return new Uint8Array(result);
}
async function decryptAesGcm(key, nonce, aad, ciphertext) {
  const cryptoKey = await crypto.subtle.importKey("raw", toBufferSource(key), { name: "AES-GCM" }, false, ["decrypt"]);
  const params = {
    name: "AES-GCM",
    iv: toBufferSource(nonce)
  };
  if (aad.length > 0) {
    params.additionalData = toBufferSource(aad);
  }
  const result = await crypto.subtle.decrypt(params, cryptoKey, toBufferSource(ciphertext));
  return new Uint8Array(result);
}
var init_makeAead = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/implementation/default/makeAead.js"() {
    "use strict";
    init_mod2();
    init_mlsError();
    init_byteArray();
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/implementation/default/makeKdfImpl.js
function makeKdfImpl(k) {
  return {
    async extract(salt, ikm) {
      const result = await k.extract(bytesToArrayBuffer(salt), bytesToArrayBuffer(ikm));
      return new Uint8Array(result);
    },
    async expand(prk, info, len) {
      const result = await k.expand(bytesToArrayBuffer(prk), bytesToArrayBuffer(info), len);
      return new Uint8Array(result);
    },
    size: k.hashSize
  };
}
function makeKdf(kdfAlg) {
  switch (kdfAlg) {
    case "HKDF-SHA256":
      return new HkdfSha256();
    case "HKDF-SHA384":
      return new HkdfSha384();
    case "HKDF-SHA512":
      return new HkdfSha512();
  }
}
var init_makeKdfImpl = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/implementation/default/makeKdfImpl.js"() {
    "use strict";
    init_mod2();
    init_byteArray();
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/implementation/default/makeDhKem.js
async function makeDhKem(kemAlg) {
  switch (kemAlg) {
    case "DHKEM-P256-HKDF-SHA256":
      return new DhkemP256HkdfSha256();
    case "DHKEM-X25519-HKDF-SHA256":
      return new DhkemX25519HkdfSha256();
    case "DHKEM-X448-HKDF-SHA512": {
      try {
        const { DhkemX448HkdfSha512 } = await import("@hpke/dhkem-x448");
        return new DhkemX448HkdfSha512();
      } catch (err) {
        throw new DependencyError("Optional dependency '@hpke/dhkem-x448' is not installed. Please install it to use this feature.", { cause: err });
      }
    }
    case "DHKEM-P521-HKDF-SHA512":
      return new DhkemP521HkdfSha512();
    case "DHKEM-P384-HKDF-SHA384":
      return new DhkemP384HkdfSha384();
    case "ML-KEM-512":
      try {
        const { MlKem512 } = await import("@hpke/ml-kem");
        return new MlKem512();
      } catch (err) {
        throw new DependencyError("Optional dependency '@hpke/ml-kem' is not installed. Please install it to use this feature.", { cause: err });
      }
    case "ML-KEM-768":
      try {
        const { MlKem768 } = await import("@hpke/ml-kem");
        return new MlKem768();
      } catch (err) {
        throw new DependencyError("Optional dependency '@hpke/ml-kem' is not installed. Please install it to use this feature.", { cause: err });
      }
    case "ML-KEM-1024":
      try {
        const { MlKem1024 } = await import("@hpke/ml-kem");
        return new MlKem1024();
      } catch (err) {
        throw new DependencyError("Optional dependency '@hpke/ml-kem' is not installed. Please install it to use this feature.", { cause: err });
      }
    case "X-Wing":
      try {
        const { XWing } = await import("@hpke/hybridkem-x-wing");
        return new XWing();
      } catch (err) {
        throw new DependencyError("Optional dependency '@hpke/hybridkem-x-wing' is not installed. Please install it to use this feature.", { cause: err });
      }
  }
}
var init_makeDhKem = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/implementation/default/makeDhKem.js"() {
    "use strict";
    init_mod2();
    init_mlsError();
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/implementation/default/makeHpke.js
async function makeHpke(hpkealg) {
  const [aead, aeadInterface] = await makeAead(hpkealg.aead);
  const cs = new CipherSuite({
    kem: await makeDhKem(hpkealg.kem),
    kdf: makeKdf(hpkealg.kdf),
    aead: aeadInterface
  });
  return makeGenericHpke(hpkealg, aead, cs);
}
var init_makeHpke = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/implementation/default/makeHpke.js"() {
    "use strict";
    init_mod2();
    init_hpke2();
    init_makeAead();
    init_makeKdfImpl();
    init_makeDhKem();
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/implementation/default/rng.js
var defaultRng;
var init_rng = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/implementation/default/rng.js"() {
    "use strict";
    defaultRng = {
      randomBytes(n) {
        return crypto.getRandomValues(new Uint8Array(n));
      }
    };
  }
});

// ../../node_modules/@noble/hashes/esm/cryptoNode.js
import * as nc from "crypto";
var crypto2;
var init_cryptoNode = __esm({
  "../../node_modules/@noble/hashes/esm/cryptoNode.js"() {
    "use strict";
    crypto2 = nc && typeof nc === "object" && "webcrypto" in nc ? nc.webcrypto : nc && typeof nc === "object" && "randomBytes" in nc ? nc : void 0;
  }
});

// ../../node_modules/@noble/hashes/esm/utils.js
function isBytes5(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
}
function anumber5(n) {
  if (!Number.isSafeInteger(n) || n < 0)
    throw new Error("positive integer expected, got " + n);
}
function abytes4(b, ...lengths) {
  if (!isBytes5(b))
    throw new Error("Uint8Array expected");
  if (lengths.length > 0 && !lengths.includes(b.length))
    throw new Error("Uint8Array expected of length " + lengths + ", got length=" + b.length);
}
function ahash(h) {
  if (typeof h !== "function" || typeof h.create !== "function")
    throw new Error("Hash should be wrapped by utils.createHasher");
  anumber5(h.outputLen);
  anumber5(h.blockLen);
}
function aexists3(instance, checkFinished = true) {
  if (instance.destroyed)
    throw new Error("Hash instance has been destroyed");
  if (checkFinished && instance.finished)
    throw new Error("Hash#digest() has already been called");
}
function aoutput3(out, instance) {
  abytes4(out);
  const min = instance.outputLen;
  if (out.length < min) {
    throw new Error("digestInto() expects output buffer of length at least " + min);
  }
}
function u322(arr) {
  return new Uint32Array(arr.buffer, arr.byteOffset, Math.floor(arr.byteLength / 4));
}
function clean3(...arrays) {
  for (let i = 0; i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
function createView3(arr) {
  return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
function rotr2(word, shift) {
  return word << 32 - shift | word >>> shift;
}
function byteSwap2(word) {
  return word << 24 & 4278190080 | word << 8 & 16711680 | word >>> 8 & 65280 | word >>> 24 & 255;
}
function byteSwap322(arr) {
  for (let i = 0; i < arr.length; i++) {
    arr[i] = byteSwap2(arr[i]);
  }
  return arr;
}
function bytesToHex3(bytes) {
  abytes4(bytes);
  if (hasHexBuiltin2)
    return bytes.toHex();
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += hexes2[bytes[i]];
  }
  return hex;
}
function asciiToBase162(ch) {
  if (ch >= asciis._0 && ch <= asciis._9)
    return ch - asciis._0;
  if (ch >= asciis.A && ch <= asciis.F)
    return ch - (asciis.A - 10);
  if (ch >= asciis.a && ch <= asciis.f)
    return ch - (asciis.a - 10);
  return;
}
function hexToBytes4(hex) {
  if (typeof hex !== "string")
    throw new Error("hex string expected, got " + typeof hex);
  if (hasHexBuiltin2)
    return Uint8Array.fromHex(hex);
  const hl = hex.length;
  const al = hl / 2;
  if (hl % 2)
    throw new Error("hex string expected, got unpadded hex of length " + hl);
  const array = new Uint8Array(al);
  for (let ai = 0, hi = 0; ai < al; ai++, hi += 2) {
    const n1 = asciiToBase162(hex.charCodeAt(hi));
    const n2 = asciiToBase162(hex.charCodeAt(hi + 1));
    if (n1 === void 0 || n2 === void 0) {
      const char = hex[hi] + hex[hi + 1];
      throw new Error('hex string expected, got non-hex character "' + char + '" at index ' + hi);
    }
    array[ai] = n1 * 16 + n2;
  }
  return array;
}
function utf8ToBytes(str) {
  if (typeof str !== "string")
    throw new Error("string expected");
  return new Uint8Array(new TextEncoder().encode(str));
}
function toBytes(data) {
  if (typeof data === "string")
    data = utf8ToBytes(data);
  abytes4(data);
  return data;
}
function concatBytes3(...arrays) {
  let sum = 0;
  for (let i = 0; i < arrays.length; i++) {
    const a = arrays[i];
    abytes4(a);
    sum += a.length;
  }
  const res = new Uint8Array(sum);
  for (let i = 0, pad = 0; i < arrays.length; i++) {
    const a = arrays[i];
    res.set(a, pad);
    pad += a.length;
  }
  return res;
}
function createHasher2(hashCons) {
  const hashC = (msg) => hashCons().update(toBytes(msg)).digest();
  const tmp = hashCons();
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.create = () => hashCons();
  return hashC;
}
function createXOFer(hashCons) {
  const hashC = (msg, opts) => hashCons(opts).update(toBytes(msg)).digest();
  const tmp = hashCons({});
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.create = (opts) => hashCons(opts);
  return hashC;
}
function randomBytes4(bytesLength = 32) {
  if (crypto2 && typeof crypto2.getRandomValues === "function") {
    return crypto2.getRandomValues(new Uint8Array(bytesLength));
  }
  if (crypto2 && typeof crypto2.randomBytes === "function") {
    return Uint8Array.from(crypto2.randomBytes(bytesLength));
  }
  throw new Error("crypto.getRandomValues must be defined");
}
var isLE2, swap32IfBE2, hasHexBuiltin2, hexes2, asciis, Hash;
var init_utils5 = __esm({
  "../../node_modules/@noble/hashes/esm/utils.js"() {
    "use strict";
    init_cryptoNode();
    isLE2 = /* @__PURE__ */ (() => new Uint8Array(new Uint32Array([287454020]).buffer)[0] === 68)();
    swap32IfBE2 = isLE2 ? (u) => u : byteSwap322;
    hasHexBuiltin2 = /* @__PURE__ */ (() => (
      // @ts-ignore
      typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
    ))();
    hexes2 = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
    asciis = { _0: 48, _9: 57, A: 65, F: 70, a: 97, f: 102 };
    Hash = class {
    };
  }
});

// ../../node_modules/@noble/hashes/esm/_md.js
function setBigUint64(view, byteOffset, value, isLE3) {
  if (typeof view.setBigUint64 === "function")
    return view.setBigUint64(byteOffset, value, isLE3);
  const _32n3 = BigInt(32);
  const _u32_max = BigInt(4294967295);
  const wh = Number(value >> _32n3 & _u32_max);
  const wl = Number(value & _u32_max);
  const h = isLE3 ? 4 : 0;
  const l = isLE3 ? 0 : 4;
  view.setUint32(byteOffset + h, wh, isLE3);
  view.setUint32(byteOffset + l, wl, isLE3);
}
function Chi2(a, b, c) {
  return a & b ^ ~a & c;
}
function Maj2(a, b, c) {
  return a & b ^ a & c ^ b & c;
}
var HashMD2, SHA256_IV2, SHA384_IV2, SHA512_IV2;
var init_md2 = __esm({
  "../../node_modules/@noble/hashes/esm/_md.js"() {
    "use strict";
    init_utils5();
    HashMD2 = class extends Hash {
      constructor(blockLen, outputLen, padOffset, isLE3) {
        super();
        this.finished = false;
        this.length = 0;
        this.pos = 0;
        this.destroyed = false;
        this.blockLen = blockLen;
        this.outputLen = outputLen;
        this.padOffset = padOffset;
        this.isLE = isLE3;
        this.buffer = new Uint8Array(blockLen);
        this.view = createView3(this.buffer);
      }
      update(data) {
        aexists3(this);
        data = toBytes(data);
        abytes4(data);
        const { view, buffer, blockLen } = this;
        const len = data.length;
        for (let pos = 0; pos < len; ) {
          const take = Math.min(blockLen - this.pos, len - pos);
          if (take === blockLen) {
            const dataView = createView3(data);
            for (; blockLen <= len - pos; pos += blockLen)
              this.process(dataView, pos);
            continue;
          }
          buffer.set(data.subarray(pos, pos + take), this.pos);
          this.pos += take;
          pos += take;
          if (this.pos === blockLen) {
            this.process(view, 0);
            this.pos = 0;
          }
        }
        this.length += data.length;
        this.roundClean();
        return this;
      }
      digestInto(out) {
        aexists3(this);
        aoutput3(out, this);
        this.finished = true;
        const { buffer, view, blockLen, isLE: isLE3 } = this;
        let { pos } = this;
        buffer[pos++] = 128;
        clean3(this.buffer.subarray(pos));
        if (this.padOffset > blockLen - pos) {
          this.process(view, 0);
          pos = 0;
        }
        for (let i = pos; i < blockLen; i++)
          buffer[i] = 0;
        setBigUint64(view, blockLen - 8, BigInt(this.length * 8), isLE3);
        this.process(view, 0);
        const oview = createView3(out);
        const len = this.outputLen;
        if (len % 4)
          throw new Error("_sha2: outputLen should be aligned to 32bit");
        const outLen = len / 4;
        const state = this.get();
        if (outLen > state.length)
          throw new Error("_sha2: outputLen bigger than state");
        for (let i = 0; i < outLen; i++)
          oview.setUint32(4 * i, state[i], isLE3);
      }
      digest() {
        const { buffer, outputLen } = this;
        this.digestInto(buffer);
        const res = buffer.slice(0, outputLen);
        this.destroy();
        return res;
      }
      _cloneInto(to) {
        to || (to = new this.constructor());
        to.set(...this.get());
        const { blockLen, buffer, length, finished, destroyed, pos } = this;
        to.destroyed = destroyed;
        to.finished = finished;
        to.length = length;
        to.pos = pos;
        if (length % blockLen)
          to.buffer.set(buffer);
        return to;
      }
      clone() {
        return this._cloneInto();
      }
    };
    SHA256_IV2 = /* @__PURE__ */ Uint32Array.from([
      1779033703,
      3144134277,
      1013904242,
      2773480762,
      1359893119,
      2600822924,
      528734635,
      1541459225
    ]);
    SHA384_IV2 = /* @__PURE__ */ Uint32Array.from([
      3418070365,
      3238371032,
      1654270250,
      914150663,
      2438529370,
      812702999,
      355462360,
      4144912697,
      1731405415,
      4290775857,
      2394180231,
      1750603025,
      3675008525,
      1694076839,
      1203062813,
      3204075428
    ]);
    SHA512_IV2 = /* @__PURE__ */ Uint32Array.from([
      1779033703,
      4089235720,
      3144134277,
      2227873595,
      1013904242,
      4271175723,
      2773480762,
      1595750129,
      1359893119,
      2917565137,
      2600822924,
      725511199,
      528734635,
      4215389547,
      1541459225,
      327033209
    ]);
  }
});

// ../../node_modules/@noble/hashes/esm/_u64.js
function fromBig2(n, le = false) {
  if (le)
    return { h: Number(n & U32_MASK642), l: Number(n >> _32n2 & U32_MASK642) };
  return { h: Number(n >> _32n2 & U32_MASK642) | 0, l: Number(n & U32_MASK642) | 0 };
}
function split2(lst, le = false) {
  const len = lst.length;
  let Ah = new Uint32Array(len);
  let Al = new Uint32Array(len);
  for (let i = 0; i < len; i++) {
    const { h, l } = fromBig2(lst[i], le);
    [Ah[i], Al[i]] = [h, l];
  }
  return [Ah, Al];
}
function add2(Ah, Al, Bh, Bl) {
  const l = (Al >>> 0) + (Bl >>> 0);
  return { h: Ah + Bh + (l / 2 ** 32 | 0) | 0, l: l | 0 };
}
var U32_MASK642, _32n2, shrSH2, shrSL2, rotrSH2, rotrSL2, rotrBH2, rotrBL2, rotlSH, rotlSL, rotlBH, rotlBL, add3L2, add3H2, add4L2, add4H2, add5L2, add5H2;
var init_u642 = __esm({
  "../../node_modules/@noble/hashes/esm/_u64.js"() {
    "use strict";
    U32_MASK642 = /* @__PURE__ */ BigInt(2 ** 32 - 1);
    _32n2 = /* @__PURE__ */ BigInt(32);
    shrSH2 = (h, _l, s) => h >>> s;
    shrSL2 = (h, l, s) => h << 32 - s | l >>> s;
    rotrSH2 = (h, l, s) => h >>> s | l << 32 - s;
    rotrSL2 = (h, l, s) => h << 32 - s | l >>> s;
    rotrBH2 = (h, l, s) => h << 64 - s | l >>> s - 32;
    rotrBL2 = (h, l, s) => h >>> s - 32 | l << 64 - s;
    rotlSH = (h, l, s) => h << s | l >>> 32 - s;
    rotlSL = (h, l, s) => l << s | h >>> 32 - s;
    rotlBH = (h, l, s) => l << s - 32 | h >>> 64 - s;
    rotlBL = (h, l, s) => h << s - 32 | l >>> 64 - s;
    add3L2 = (Al, Bl, Cl) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0);
    add3H2 = (low, Ah, Bh, Ch) => Ah + Bh + Ch + (low / 2 ** 32 | 0) | 0;
    add4L2 = (Al, Bl, Cl, Dl) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0) + (Dl >>> 0);
    add4H2 = (low, Ah, Bh, Ch, Dh) => Ah + Bh + Ch + Dh + (low / 2 ** 32 | 0) | 0;
    add5L2 = (Al, Bl, Cl, Dl, El) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0) + (Dl >>> 0) + (El >>> 0);
    add5H2 = (low, Ah, Bh, Ch, Dh, Eh) => Ah + Bh + Ch + Dh + Eh + (low / 2 ** 32 | 0) | 0;
  }
});

// ../../node_modules/@noble/hashes/esm/sha2.js
var SHA256_K, SHA256_W, SHA256, K5122, SHA512_Kh2, SHA512_Kl2, SHA512_W_H2, SHA512_W_L2, SHA512, SHA384, sha256, sha5122, sha384;
var init_sha22 = __esm({
  "../../node_modules/@noble/hashes/esm/sha2.js"() {
    "use strict";
    init_md2();
    init_u642();
    init_utils5();
    SHA256_K = /* @__PURE__ */ Uint32Array.from([
      1116352408,
      1899447441,
      3049323471,
      3921009573,
      961987163,
      1508970993,
      2453635748,
      2870763221,
      3624381080,
      310598401,
      607225278,
      1426881987,
      1925078388,
      2162078206,
      2614888103,
      3248222580,
      3835390401,
      4022224774,
      264347078,
      604807628,
      770255983,
      1249150122,
      1555081692,
      1996064986,
      2554220882,
      2821834349,
      2952996808,
      3210313671,
      3336571891,
      3584528711,
      113926993,
      338241895,
      666307205,
      773529912,
      1294757372,
      1396182291,
      1695183700,
      1986661051,
      2177026350,
      2456956037,
      2730485921,
      2820302411,
      3259730800,
      3345764771,
      3516065817,
      3600352804,
      4094571909,
      275423344,
      430227734,
      506948616,
      659060556,
      883997877,
      958139571,
      1322822218,
      1537002063,
      1747873779,
      1955562222,
      2024104815,
      2227730452,
      2361852424,
      2428436474,
      2756734187,
      3204031479,
      3329325298
    ]);
    SHA256_W = /* @__PURE__ */ new Uint32Array(64);
    SHA256 = class extends HashMD2 {
      constructor(outputLen = 32) {
        super(64, outputLen, 8, false);
        this.A = SHA256_IV2[0] | 0;
        this.B = SHA256_IV2[1] | 0;
        this.C = SHA256_IV2[2] | 0;
        this.D = SHA256_IV2[3] | 0;
        this.E = SHA256_IV2[4] | 0;
        this.F = SHA256_IV2[5] | 0;
        this.G = SHA256_IV2[6] | 0;
        this.H = SHA256_IV2[7] | 0;
      }
      get() {
        const { A, B, C, D, E, F, G, H } = this;
        return [A, B, C, D, E, F, G, H];
      }
      // prettier-ignore
      set(A, B, C, D, E, F, G, H) {
        this.A = A | 0;
        this.B = B | 0;
        this.C = C | 0;
        this.D = D | 0;
        this.E = E | 0;
        this.F = F | 0;
        this.G = G | 0;
        this.H = H | 0;
      }
      process(view, offset) {
        for (let i = 0; i < 16; i++, offset += 4)
          SHA256_W[i] = view.getUint32(offset, false);
        for (let i = 16; i < 64; i++) {
          const W15 = SHA256_W[i - 15];
          const W2 = SHA256_W[i - 2];
          const s0 = rotr2(W15, 7) ^ rotr2(W15, 18) ^ W15 >>> 3;
          const s1 = rotr2(W2, 17) ^ rotr2(W2, 19) ^ W2 >>> 10;
          SHA256_W[i] = s1 + SHA256_W[i - 7] + s0 + SHA256_W[i - 16] | 0;
        }
        let { A, B, C, D, E, F, G, H } = this;
        for (let i = 0; i < 64; i++) {
          const sigma1 = rotr2(E, 6) ^ rotr2(E, 11) ^ rotr2(E, 25);
          const T1 = H + sigma1 + Chi2(E, F, G) + SHA256_K[i] + SHA256_W[i] | 0;
          const sigma0 = rotr2(A, 2) ^ rotr2(A, 13) ^ rotr2(A, 22);
          const T2 = sigma0 + Maj2(A, B, C) | 0;
          H = G;
          G = F;
          F = E;
          E = D + T1 | 0;
          D = C;
          C = B;
          B = A;
          A = T1 + T2 | 0;
        }
        A = A + this.A | 0;
        B = B + this.B | 0;
        C = C + this.C | 0;
        D = D + this.D | 0;
        E = E + this.E | 0;
        F = F + this.F | 0;
        G = G + this.G | 0;
        H = H + this.H | 0;
        this.set(A, B, C, D, E, F, G, H);
      }
      roundClean() {
        clean3(SHA256_W);
      }
      destroy() {
        this.set(0, 0, 0, 0, 0, 0, 0, 0);
        clean3(this.buffer);
      }
    };
    K5122 = /* @__PURE__ */ (() => split2([
      "0x428a2f98d728ae22",
      "0x7137449123ef65cd",
      "0xb5c0fbcfec4d3b2f",
      "0xe9b5dba58189dbbc",
      "0x3956c25bf348b538",
      "0x59f111f1b605d019",
      "0x923f82a4af194f9b",
      "0xab1c5ed5da6d8118",
      "0xd807aa98a3030242",
      "0x12835b0145706fbe",
      "0x243185be4ee4b28c",
      "0x550c7dc3d5ffb4e2",
      "0x72be5d74f27b896f",
      "0x80deb1fe3b1696b1",
      "0x9bdc06a725c71235",
      "0xc19bf174cf692694",
      "0xe49b69c19ef14ad2",
      "0xefbe4786384f25e3",
      "0x0fc19dc68b8cd5b5",
      "0x240ca1cc77ac9c65",
      "0x2de92c6f592b0275",
      "0x4a7484aa6ea6e483",
      "0x5cb0a9dcbd41fbd4",
      "0x76f988da831153b5",
      "0x983e5152ee66dfab",
      "0xa831c66d2db43210",
      "0xb00327c898fb213f",
      "0xbf597fc7beef0ee4",
      "0xc6e00bf33da88fc2",
      "0xd5a79147930aa725",
      "0x06ca6351e003826f",
      "0x142929670a0e6e70",
      "0x27b70a8546d22ffc",
      "0x2e1b21385c26c926",
      "0x4d2c6dfc5ac42aed",
      "0x53380d139d95b3df",
      "0x650a73548baf63de",
      "0x766a0abb3c77b2a8",
      "0x81c2c92e47edaee6",
      "0x92722c851482353b",
      "0xa2bfe8a14cf10364",
      "0xa81a664bbc423001",
      "0xc24b8b70d0f89791",
      "0xc76c51a30654be30",
      "0xd192e819d6ef5218",
      "0xd69906245565a910",
      "0xf40e35855771202a",
      "0x106aa07032bbd1b8",
      "0x19a4c116b8d2d0c8",
      "0x1e376c085141ab53",
      "0x2748774cdf8eeb99",
      "0x34b0bcb5e19b48a8",
      "0x391c0cb3c5c95a63",
      "0x4ed8aa4ae3418acb",
      "0x5b9cca4f7763e373",
      "0x682e6ff3d6b2b8a3",
      "0x748f82ee5defb2fc",
      "0x78a5636f43172f60",
      "0x84c87814a1f0ab72",
      "0x8cc702081a6439ec",
      "0x90befffa23631e28",
      "0xa4506cebde82bde9",
      "0xbef9a3f7b2c67915",
      "0xc67178f2e372532b",
      "0xca273eceea26619c",
      "0xd186b8c721c0c207",
      "0xeada7dd6cde0eb1e",
      "0xf57d4f7fee6ed178",
      "0x06f067aa72176fba",
      "0x0a637dc5a2c898a6",
      "0x113f9804bef90dae",
      "0x1b710b35131c471b",
      "0x28db77f523047d84",
      "0x32caab7b40c72493",
      "0x3c9ebe0a15c9bebc",
      "0x431d67c49c100d4c",
      "0x4cc5d4becb3e42b6",
      "0x597f299cfc657e2a",
      "0x5fcb6fab3ad6faec",
      "0x6c44198c4a475817"
    ].map((n) => BigInt(n))))();
    SHA512_Kh2 = /* @__PURE__ */ (() => K5122[0])();
    SHA512_Kl2 = /* @__PURE__ */ (() => K5122[1])();
    SHA512_W_H2 = /* @__PURE__ */ new Uint32Array(80);
    SHA512_W_L2 = /* @__PURE__ */ new Uint32Array(80);
    SHA512 = class extends HashMD2 {
      constructor(outputLen = 64) {
        super(128, outputLen, 16, false);
        this.Ah = SHA512_IV2[0] | 0;
        this.Al = SHA512_IV2[1] | 0;
        this.Bh = SHA512_IV2[2] | 0;
        this.Bl = SHA512_IV2[3] | 0;
        this.Ch = SHA512_IV2[4] | 0;
        this.Cl = SHA512_IV2[5] | 0;
        this.Dh = SHA512_IV2[6] | 0;
        this.Dl = SHA512_IV2[7] | 0;
        this.Eh = SHA512_IV2[8] | 0;
        this.El = SHA512_IV2[9] | 0;
        this.Fh = SHA512_IV2[10] | 0;
        this.Fl = SHA512_IV2[11] | 0;
        this.Gh = SHA512_IV2[12] | 0;
        this.Gl = SHA512_IV2[13] | 0;
        this.Hh = SHA512_IV2[14] | 0;
        this.Hl = SHA512_IV2[15] | 0;
      }
      // prettier-ignore
      get() {
        const { Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl } = this;
        return [Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl];
      }
      // prettier-ignore
      set(Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl) {
        this.Ah = Ah | 0;
        this.Al = Al | 0;
        this.Bh = Bh | 0;
        this.Bl = Bl | 0;
        this.Ch = Ch | 0;
        this.Cl = Cl | 0;
        this.Dh = Dh | 0;
        this.Dl = Dl | 0;
        this.Eh = Eh | 0;
        this.El = El | 0;
        this.Fh = Fh | 0;
        this.Fl = Fl | 0;
        this.Gh = Gh | 0;
        this.Gl = Gl | 0;
        this.Hh = Hh | 0;
        this.Hl = Hl | 0;
      }
      process(view, offset) {
        for (let i = 0; i < 16; i++, offset += 4) {
          SHA512_W_H2[i] = view.getUint32(offset);
          SHA512_W_L2[i] = view.getUint32(offset += 4);
        }
        for (let i = 16; i < 80; i++) {
          const W15h = SHA512_W_H2[i - 15] | 0;
          const W15l = SHA512_W_L2[i - 15] | 0;
          const s0h = rotrSH2(W15h, W15l, 1) ^ rotrSH2(W15h, W15l, 8) ^ shrSH2(W15h, W15l, 7);
          const s0l = rotrSL2(W15h, W15l, 1) ^ rotrSL2(W15h, W15l, 8) ^ shrSL2(W15h, W15l, 7);
          const W2h = SHA512_W_H2[i - 2] | 0;
          const W2l = SHA512_W_L2[i - 2] | 0;
          const s1h = rotrSH2(W2h, W2l, 19) ^ rotrBH2(W2h, W2l, 61) ^ shrSH2(W2h, W2l, 6);
          const s1l = rotrSL2(W2h, W2l, 19) ^ rotrBL2(W2h, W2l, 61) ^ shrSL2(W2h, W2l, 6);
          const SUMl = add4L2(s0l, s1l, SHA512_W_L2[i - 7], SHA512_W_L2[i - 16]);
          const SUMh = add4H2(SUMl, s0h, s1h, SHA512_W_H2[i - 7], SHA512_W_H2[i - 16]);
          SHA512_W_H2[i] = SUMh | 0;
          SHA512_W_L2[i] = SUMl | 0;
        }
        let { Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl } = this;
        for (let i = 0; i < 80; i++) {
          const sigma1h = rotrSH2(Eh, El, 14) ^ rotrSH2(Eh, El, 18) ^ rotrBH2(Eh, El, 41);
          const sigma1l = rotrSL2(Eh, El, 14) ^ rotrSL2(Eh, El, 18) ^ rotrBL2(Eh, El, 41);
          const CHIh = Eh & Fh ^ ~Eh & Gh;
          const CHIl = El & Fl ^ ~El & Gl;
          const T1ll = add5L2(Hl, sigma1l, CHIl, SHA512_Kl2[i], SHA512_W_L2[i]);
          const T1h = add5H2(T1ll, Hh, sigma1h, CHIh, SHA512_Kh2[i], SHA512_W_H2[i]);
          const T1l = T1ll | 0;
          const sigma0h = rotrSH2(Ah, Al, 28) ^ rotrBH2(Ah, Al, 34) ^ rotrBH2(Ah, Al, 39);
          const sigma0l = rotrSL2(Ah, Al, 28) ^ rotrBL2(Ah, Al, 34) ^ rotrBL2(Ah, Al, 39);
          const MAJh = Ah & Bh ^ Ah & Ch ^ Bh & Ch;
          const MAJl = Al & Bl ^ Al & Cl ^ Bl & Cl;
          Hh = Gh | 0;
          Hl = Gl | 0;
          Gh = Fh | 0;
          Gl = Fl | 0;
          Fh = Eh | 0;
          Fl = El | 0;
          ({ h: Eh, l: El } = add2(Dh | 0, Dl | 0, T1h | 0, T1l | 0));
          Dh = Ch | 0;
          Dl = Cl | 0;
          Ch = Bh | 0;
          Cl = Bl | 0;
          Bh = Ah | 0;
          Bl = Al | 0;
          const All = add3L2(T1l, sigma0l, MAJl);
          Ah = add3H2(All, T1h, sigma0h, MAJh);
          Al = All | 0;
        }
        ({ h: Ah, l: Al } = add2(this.Ah | 0, this.Al | 0, Ah | 0, Al | 0));
        ({ h: Bh, l: Bl } = add2(this.Bh | 0, this.Bl | 0, Bh | 0, Bl | 0));
        ({ h: Ch, l: Cl } = add2(this.Ch | 0, this.Cl | 0, Ch | 0, Cl | 0));
        ({ h: Dh, l: Dl } = add2(this.Dh | 0, this.Dl | 0, Dh | 0, Dl | 0));
        ({ h: Eh, l: El } = add2(this.Eh | 0, this.El | 0, Eh | 0, El | 0));
        ({ h: Fh, l: Fl } = add2(this.Fh | 0, this.Fl | 0, Fh | 0, Fl | 0));
        ({ h: Gh, l: Gl } = add2(this.Gh | 0, this.Gl | 0, Gh | 0, Gl | 0));
        ({ h: Hh, l: Hl } = add2(this.Hh | 0, this.Hl | 0, Hh | 0, Hl | 0));
        this.set(Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl);
      }
      roundClean() {
        clean3(SHA512_W_H2, SHA512_W_L2);
      }
      destroy() {
        clean3(this.buffer);
        this.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      }
    };
    SHA384 = class extends SHA512 {
      constructor() {
        super(48);
        this.Ah = SHA384_IV2[0] | 0;
        this.Al = SHA384_IV2[1] | 0;
        this.Bh = SHA384_IV2[2] | 0;
        this.Bl = SHA384_IV2[3] | 0;
        this.Ch = SHA384_IV2[4] | 0;
        this.Cl = SHA384_IV2[5] | 0;
        this.Dh = SHA384_IV2[6] | 0;
        this.Dl = SHA384_IV2[7] | 0;
        this.Eh = SHA384_IV2[8] | 0;
        this.El = SHA384_IV2[9] | 0;
        this.Fh = SHA384_IV2[10] | 0;
        this.Fl = SHA384_IV2[11] | 0;
        this.Gh = SHA384_IV2[12] | 0;
        this.Gl = SHA384_IV2[13] | 0;
        this.Hh = SHA384_IV2[14] | 0;
        this.Hl = SHA384_IV2[15] | 0;
      }
    };
    sha256 = /* @__PURE__ */ createHasher2(() => new SHA256());
    sha5122 = /* @__PURE__ */ createHasher2(() => new SHA512());
    sha384 = /* @__PURE__ */ createHasher2(() => new SHA384());
  }
});

// ../../node_modules/@noble/curves/esm/utils.js
function _abool2(value, title = "") {
  if (typeof value !== "boolean") {
    const prefix = title && `"${title}"`;
    throw new Error(prefix + "expected boolean, got type=" + typeof value);
  }
  return value;
}
function _abytes2(value, length, title = "") {
  const bytes = isBytes5(value);
  const len = value?.length;
  const needsLen = length !== void 0;
  if (!bytes || needsLen && len !== length) {
    const prefix = title && `"${title}" `;
    const ofLen = needsLen ? ` of length ${length}` : "";
    const got = bytes ? `length=${len}` : `type=${typeof value}`;
    throw new Error(prefix + "expected Uint8Array" + ofLen + ", got " + got);
  }
  return value;
}
function numberToHexUnpadded(num) {
  const hex = num.toString(16);
  return hex.length & 1 ? "0" + hex : hex;
}
function hexToNumber2(hex) {
  if (typeof hex !== "string")
    throw new Error("hex string expected, got " + typeof hex);
  return hex === "" ? _0n5 : BigInt("0x" + hex);
}
function bytesToNumberBE2(bytes) {
  return hexToNumber2(bytesToHex3(bytes));
}
function bytesToNumberLE2(bytes) {
  abytes4(bytes);
  return hexToNumber2(bytesToHex3(Uint8Array.from(bytes).reverse()));
}
function numberToBytesBE2(n, len) {
  return hexToBytes4(n.toString(16).padStart(len * 2, "0"));
}
function numberToBytesLE2(n, len) {
  return numberToBytesBE2(n, len).reverse();
}
function ensureBytes(title, hex, expectedLength) {
  let res;
  if (typeof hex === "string") {
    try {
      res = hexToBytes4(hex);
    } catch (e) {
      throw new Error(title + " must be hex string or Uint8Array, cause: " + e);
    }
  } else if (isBytes5(hex)) {
    res = Uint8Array.from(hex);
  } else {
    throw new Error(title + " must be hex string or Uint8Array");
  }
  const len = res.length;
  if (typeof expectedLength === "number" && len !== expectedLength)
    throw new Error(title + " of length " + expectedLength + " expected, got " + len);
  return res;
}
function equalBytes2(a, b) {
  if (a.length !== b.length)
    return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++)
    diff |= a[i] ^ b[i];
  return diff === 0;
}
function copyBytes3(bytes) {
  return Uint8Array.from(bytes);
}
function asciiToBytes(ascii) {
  return Uint8Array.from(ascii, (c, i) => {
    const charCode = c.charCodeAt(0);
    if (c.length !== 1 || charCode > 127) {
      throw new Error(`string contains non-ASCII character "${ascii[i]}" with code ${charCode} at position ${i}`);
    }
    return charCode;
  });
}
function inRange2(n, min, max) {
  return isPosBig2(n) && isPosBig2(min) && isPosBig2(max) && min <= n && n < max;
}
function aInRange2(title, n, min, max) {
  if (!inRange2(n, min, max))
    throw new Error("expected valid " + title + ": " + min + " <= n < " + max + ", got " + n);
}
function bitLen2(n) {
  let len;
  for (len = 0; n > _0n5; n >>= _1n6, len += 1)
    ;
  return len;
}
function createHmacDrbg(hashLen, qByteLen, hmacFn) {
  if (typeof hashLen !== "number" || hashLen < 2)
    throw new Error("hashLen must be a number");
  if (typeof qByteLen !== "number" || qByteLen < 2)
    throw new Error("qByteLen must be a number");
  if (typeof hmacFn !== "function")
    throw new Error("hmacFn must be a function");
  const u8n = (len) => new Uint8Array(len);
  const u8of = (byte) => Uint8Array.of(byte);
  let v = u8n(hashLen);
  let k = u8n(hashLen);
  let i = 0;
  const reset = () => {
    v.fill(1);
    k.fill(0);
    i = 0;
  };
  const h = (...b) => hmacFn(k, v, ...b);
  const reseed = (seed = u8n(0)) => {
    k = h(u8of(0), seed);
    v = h();
    if (seed.length === 0)
      return;
    k = h(u8of(1), seed);
    v = h();
  };
  const gen = () => {
    if (i++ >= 1e3)
      throw new Error("drbg: tried 1000 values");
    let len = 0;
    const out = [];
    while (len < qByteLen) {
      v = h();
      const sl = v.slice();
      out.push(sl);
      len += v.length;
    }
    return concatBytes3(...out);
  };
  const genUntil = (seed, pred) => {
    reset();
    reseed(seed);
    let res = void 0;
    while (!(res = pred(gen())))
      reseed();
    reset();
    return res;
  };
  return genUntil;
}
function isHash(val) {
  return typeof val === "function" && Number.isSafeInteger(val.outputLen);
}
function _validateObject(object, fields, optFields = {}) {
  if (!object || typeof object !== "object")
    throw new Error("expected valid options object");
  function checkField(fieldName, expectedType, isOpt) {
    const val = object[fieldName];
    if (isOpt && val === void 0)
      return;
    const current = typeof val;
    if (current !== expectedType || val === null)
      throw new Error(`param "${fieldName}" is invalid: expected ${expectedType}, got ${current}`);
  }
  Object.entries(fields).forEach(([k, v]) => checkField(k, v, false));
  Object.entries(optFields).forEach(([k, v]) => checkField(k, v, true));
}
function memoized(fn2) {
  const map = /* @__PURE__ */ new WeakMap();
  return (arg, ...args) => {
    const val = map.get(arg);
    if (val !== void 0)
      return val;
    const computed = fn2(arg, ...args);
    map.set(arg, computed);
    return computed;
  };
}
var _0n5, _1n6, isPosBig2, bitMask2, notImplemented2;
var init_utils6 = __esm({
  "../../node_modules/@noble/curves/esm/utils.js"() {
    "use strict";
    init_utils5();
    init_utils5();
    _0n5 = /* @__PURE__ */ BigInt(0);
    _1n6 = /* @__PURE__ */ BigInt(1);
    isPosBig2 = (n) => typeof n === "bigint" && _0n5 <= n;
    bitMask2 = (n) => (_1n6 << BigInt(n)) - _1n6;
    notImplemented2 = () => {
      throw new Error("not implemented");
    };
  }
});

// ../../node_modules/@noble/curves/esm/abstract/modular.js
function mod2(a, b) {
  const result = a % b;
  return result >= _0n6 ? result : b + result;
}
function pow22(x, power, modulo) {
  let res = x;
  while (power-- > _0n6) {
    res *= res;
    res %= modulo;
  }
  return res;
}
function invert2(number, modulo) {
  if (number === _0n6)
    throw new Error("invert: expected non-zero number");
  if (modulo <= _0n6)
    throw new Error("invert: expected positive modulus, got " + modulo);
  let a = mod2(number, modulo);
  let b = modulo;
  let x = _0n6, y = _1n7, u = _1n7, v = _0n6;
  while (a !== _0n6) {
    const q = b / a;
    const r = b % a;
    const m = x - u * q;
    const n = y - v * q;
    b = a, a = r, x = u, y = v, u = m, v = n;
  }
  const gcd2 = b;
  if (gcd2 !== _1n7)
    throw new Error("invert: does not exist");
  return mod2(x, modulo);
}
function assertIsSquare2(Fp4, root3, n) {
  if (!Fp4.eql(Fp4.sqr(root3), n))
    throw new Error("Cannot find square root");
}
function sqrt3mod42(Fp4, n) {
  const p1div4 = (Fp4.ORDER + _1n7) / _4n4;
  const root3 = Fp4.pow(n, p1div4);
  assertIsSquare2(Fp4, root3, n);
  return root3;
}
function sqrt5mod82(Fp4, n) {
  const p5div8 = (Fp4.ORDER - _5n3) / _8n4;
  const n2 = Fp4.mul(n, _2n4);
  const v = Fp4.pow(n2, p5div8);
  const nv = Fp4.mul(n, v);
  const i = Fp4.mul(Fp4.mul(nv, _2n4), v);
  const root3 = Fp4.mul(nv, Fp4.sub(i, Fp4.ONE));
  assertIsSquare2(Fp4, root3, n);
  return root3;
}
function sqrt9mod162(P) {
  const Fp_ = Field2(P);
  const tn = tonelliShanks2(P);
  const c1 = tn(Fp_, Fp_.neg(Fp_.ONE));
  const c2 = tn(Fp_, c1);
  const c3 = tn(Fp_, Fp_.neg(c1));
  const c4 = (P + _7n2) / _16n2;
  return (Fp4, n) => {
    let tv1 = Fp4.pow(n, c4);
    let tv2 = Fp4.mul(tv1, c1);
    const tv3 = Fp4.mul(tv1, c2);
    const tv4 = Fp4.mul(tv1, c3);
    const e1 = Fp4.eql(Fp4.sqr(tv2), n);
    const e2 = Fp4.eql(Fp4.sqr(tv3), n);
    tv1 = Fp4.cmov(tv1, tv2, e1);
    tv2 = Fp4.cmov(tv4, tv3, e2);
    const e3 = Fp4.eql(Fp4.sqr(tv2), n);
    const root3 = Fp4.cmov(tv1, tv2, e3);
    assertIsSquare2(Fp4, root3, n);
    return root3;
  };
}
function tonelliShanks2(P) {
  if (P < _3n2)
    throw new Error("sqrt is not defined for small field");
  let Q = P - _1n7;
  let S = 0;
  while (Q % _2n4 === _0n6) {
    Q /= _2n4;
    S++;
  }
  let Z = _2n4;
  const _Fp = Field2(P);
  while (FpLegendre2(_Fp, Z) === 1) {
    if (Z++ > 1e3)
      throw new Error("Cannot find square root: probably non-prime P");
  }
  if (S === 1)
    return sqrt3mod42;
  let cc = _Fp.pow(Z, Q);
  const Q1div2 = (Q + _1n7) / _2n4;
  return function tonelliSlow(Fp4, n) {
    if (Fp4.is0(n))
      return n;
    if (FpLegendre2(Fp4, n) !== 1)
      throw new Error("Cannot find square root");
    let M = S;
    let c = Fp4.mul(Fp4.ONE, cc);
    let t = Fp4.pow(n, Q);
    let R = Fp4.pow(n, Q1div2);
    while (!Fp4.eql(t, Fp4.ONE)) {
      if (Fp4.is0(t))
        return Fp4.ZERO;
      let i = 1;
      let t_tmp = Fp4.sqr(t);
      while (!Fp4.eql(t_tmp, Fp4.ONE)) {
        i++;
        t_tmp = Fp4.sqr(t_tmp);
        if (i === M)
          throw new Error("Cannot find square root");
      }
      const exponent = _1n7 << BigInt(M - i - 1);
      const b = Fp4.pow(c, exponent);
      M = i;
      c = Fp4.sqr(b);
      t = Fp4.mul(t, c);
      R = Fp4.mul(R, b);
    }
    return R;
  };
}
function FpSqrt2(P) {
  if (P % _4n4 === _3n2)
    return sqrt3mod42;
  if (P % _8n4 === _5n3)
    return sqrt5mod82;
  if (P % _16n2 === _9n2)
    return sqrt9mod162(P);
  return tonelliShanks2(P);
}
function validateField2(field) {
  const initial = {
    ORDER: "bigint",
    MASK: "bigint",
    BYTES: "number",
    BITS: "number"
  };
  const opts = FIELD_FIELDS2.reduce((map, val) => {
    map[val] = "function";
    return map;
  }, initial);
  _validateObject(field, opts);
  return field;
}
function FpPow(Fp4, num, power) {
  if (power < _0n6)
    throw new Error("invalid exponent, negatives unsupported");
  if (power === _0n6)
    return Fp4.ONE;
  if (power === _1n7)
    return num;
  let p = Fp4.ONE;
  let d = num;
  while (power > _0n6) {
    if (power & _1n7)
      p = Fp4.mul(p, d);
    d = Fp4.sqr(d);
    power >>= _1n7;
  }
  return p;
}
function FpInvertBatch2(Fp4, nums, passZero = false) {
  const inverted = new Array(nums.length).fill(passZero ? Fp4.ZERO : void 0);
  const multipliedAcc = nums.reduce((acc, num, i) => {
    if (Fp4.is0(num))
      return acc;
    inverted[i] = acc;
    return Fp4.mul(acc, num);
  }, Fp4.ONE);
  const invertedAcc = Fp4.inv(multipliedAcc);
  nums.reduceRight((acc, num, i) => {
    if (Fp4.is0(num))
      return acc;
    inverted[i] = Fp4.mul(acc, inverted[i]);
    return Fp4.mul(acc, num);
  }, invertedAcc);
  return inverted;
}
function FpLegendre2(Fp4, n) {
  const p1mod2 = (Fp4.ORDER - _1n7) / _2n4;
  const powered = Fp4.pow(n, p1mod2);
  const yes = Fp4.eql(powered, Fp4.ONE);
  const zero = Fp4.eql(powered, Fp4.ZERO);
  const no = Fp4.eql(powered, Fp4.neg(Fp4.ONE));
  if (!yes && !zero && !no)
    throw new Error("invalid Legendre symbol result");
  return yes ? 1 : zero ? 0 : -1;
}
function nLength2(n, nBitLength) {
  if (nBitLength !== void 0)
    anumber5(nBitLength);
  const _nBitLength = nBitLength !== void 0 ? nBitLength : n.toString(2).length;
  const nByteLength = Math.ceil(_nBitLength / 8);
  return { nBitLength: _nBitLength, nByteLength };
}
function Field2(ORDER, bitLenOrOpts, isLE3 = false, opts = {}) {
  if (ORDER <= _0n6)
    throw new Error("invalid field: expected ORDER > 0, got " + ORDER);
  let _nbitLength = void 0;
  let _sqrt = void 0;
  let modFromBytes = false;
  let allowedLengths = void 0;
  if (typeof bitLenOrOpts === "object" && bitLenOrOpts != null) {
    if (opts.sqrt || isLE3)
      throw new Error("cannot specify opts in two arguments");
    const _opts = bitLenOrOpts;
    if (_opts.BITS)
      _nbitLength = _opts.BITS;
    if (_opts.sqrt)
      _sqrt = _opts.sqrt;
    if (typeof _opts.isLE === "boolean")
      isLE3 = _opts.isLE;
    if (typeof _opts.modFromBytes === "boolean")
      modFromBytes = _opts.modFromBytes;
    allowedLengths = _opts.allowedLengths;
  } else {
    if (typeof bitLenOrOpts === "number")
      _nbitLength = bitLenOrOpts;
    if (opts.sqrt)
      _sqrt = opts.sqrt;
  }
  const { nBitLength: BITS, nByteLength: BYTES } = nLength2(ORDER, _nbitLength);
  if (BYTES > 2048)
    throw new Error("invalid field: expected ORDER of <= 2048 bytes");
  let sqrtP;
  const f = Object.freeze({
    ORDER,
    isLE: isLE3,
    BITS,
    BYTES,
    MASK: bitMask2(BITS),
    ZERO: _0n6,
    ONE: _1n7,
    allowedLengths,
    create: (num) => mod2(num, ORDER),
    isValid: (num) => {
      if (typeof num !== "bigint")
        throw new Error("invalid field element: expected bigint, got " + typeof num);
      return _0n6 <= num && num < ORDER;
    },
    is0: (num) => num === _0n6,
    // is valid and invertible
    isValidNot0: (num) => !f.is0(num) && f.isValid(num),
    isOdd: (num) => (num & _1n7) === _1n7,
    neg: (num) => mod2(-num, ORDER),
    eql: (lhs, rhs) => lhs === rhs,
    sqr: (num) => mod2(num * num, ORDER),
    add: (lhs, rhs) => mod2(lhs + rhs, ORDER),
    sub: (lhs, rhs) => mod2(lhs - rhs, ORDER),
    mul: (lhs, rhs) => mod2(lhs * rhs, ORDER),
    pow: (num, power) => FpPow(f, num, power),
    div: (lhs, rhs) => mod2(lhs * invert2(rhs, ORDER), ORDER),
    // Same as above, but doesn't normalize
    sqrN: (num) => num * num,
    addN: (lhs, rhs) => lhs + rhs,
    subN: (lhs, rhs) => lhs - rhs,
    mulN: (lhs, rhs) => lhs * rhs,
    inv: (num) => invert2(num, ORDER),
    sqrt: _sqrt || ((n) => {
      if (!sqrtP)
        sqrtP = FpSqrt2(ORDER);
      return sqrtP(f, n);
    }),
    toBytes: (num) => isLE3 ? numberToBytesLE2(num, BYTES) : numberToBytesBE2(num, BYTES),
    fromBytes: (bytes, skipValidation = true) => {
      if (allowedLengths) {
        if (!allowedLengths.includes(bytes.length) || bytes.length > BYTES) {
          throw new Error("Field.fromBytes: expected " + allowedLengths + " bytes, got " + bytes.length);
        }
        const padded = new Uint8Array(BYTES);
        padded.set(bytes, isLE3 ? 0 : padded.length - bytes.length);
        bytes = padded;
      }
      if (bytes.length !== BYTES)
        throw new Error("Field.fromBytes: expected " + BYTES + " bytes, got " + bytes.length);
      let scalar = isLE3 ? bytesToNumberLE2(bytes) : bytesToNumberBE2(bytes);
      if (modFromBytes)
        scalar = mod2(scalar, ORDER);
      if (!skipValidation) {
        if (!f.isValid(scalar))
          throw new Error("invalid field element: outside of range 0..ORDER");
      }
      return scalar;
    },
    // TODO: we don't need it here, move out to separate fn
    invertBatch: (lst) => FpInvertBatch2(f, lst),
    // We can't move this out because Fp6, Fp12 implement it
    // and it's unclear what to return in there.
    cmov: (a, b, c) => c ? b : a
  });
  return Object.freeze(f);
}
function FpSqrtEven2(Fp4, elm) {
  if (!Fp4.isOdd)
    throw new Error("Field doesn't have isOdd");
  const root3 = Fp4.sqrt(elm);
  return Fp4.isOdd(root3) ? Fp4.neg(root3) : root3;
}
function getFieldBytesLength(fieldOrder) {
  if (typeof fieldOrder !== "bigint")
    throw new Error("field order must be bigint");
  const bitLength = fieldOrder.toString(2).length;
  return Math.ceil(bitLength / 8);
}
function getMinHashLength(fieldOrder) {
  const length = getFieldBytesLength(fieldOrder);
  return length + Math.ceil(length / 2);
}
function mapHashToField(key, fieldOrder, isLE3 = false) {
  const len = key.length;
  const fieldLen = getFieldBytesLength(fieldOrder);
  const minLen = getMinHashLength(fieldOrder);
  if (len < 16 || len < minLen || len > 1024)
    throw new Error("expected " + minLen + "-1024 bytes of input, got " + len);
  const num = isLE3 ? bytesToNumberLE2(key) : bytesToNumberBE2(key);
  const reduced = mod2(num, fieldOrder - _1n7) + _1n7;
  return isLE3 ? numberToBytesLE2(reduced, fieldLen) : numberToBytesBE2(reduced, fieldLen);
}
var _0n6, _1n7, _2n4, _3n2, _4n4, _5n3, _7n2, _8n4, _9n2, _16n2, isNegativeLE2, FIELD_FIELDS2;
var init_modular2 = __esm({
  "../../node_modules/@noble/curves/esm/abstract/modular.js"() {
    "use strict";
    init_utils6();
    _0n6 = BigInt(0);
    _1n7 = BigInt(1);
    _2n4 = /* @__PURE__ */ BigInt(2);
    _3n2 = /* @__PURE__ */ BigInt(3);
    _4n4 = /* @__PURE__ */ BigInt(4);
    _5n3 = /* @__PURE__ */ BigInt(5);
    _7n2 = /* @__PURE__ */ BigInt(7);
    _8n4 = /* @__PURE__ */ BigInt(8);
    _9n2 = /* @__PURE__ */ BigInt(9);
    _16n2 = /* @__PURE__ */ BigInt(16);
    isNegativeLE2 = (num, modulo) => (mod2(num, modulo) & _1n7) === _1n7;
    FIELD_FIELDS2 = [
      "create",
      "isValid",
      "is0",
      "neg",
      "inv",
      "sqrt",
      "sqr",
      "eql",
      "add",
      "sub",
      "mul",
      "pow",
      "div",
      "addN",
      "subN",
      "mulN",
      "sqrN"
    ];
  }
});

// ../../node_modules/@noble/curves/esm/abstract/curve.js
function negateCt(condition, item) {
  const neg = item.negate();
  return condition ? neg : item;
}
function normalizeZ2(c, points) {
  const invertedZs = FpInvertBatch2(c.Fp, points.map((p) => p.Z));
  return points.map((p, i) => c.fromAffine(p.toAffine(invertedZs[i])));
}
function validateW2(W, bits) {
  if (!Number.isSafeInteger(W) || W <= 0 || W > bits)
    throw new Error("invalid window size, expected [1.." + bits + "], got W=" + W);
}
function calcWOpts(W, scalarBits) {
  validateW2(W, scalarBits);
  const windows = Math.ceil(scalarBits / W) + 1;
  const windowSize = 2 ** (W - 1);
  const maxNumber = 2 ** W;
  const mask = bitMask2(W);
  const shiftBy = BigInt(W);
  return { windows, windowSize, mask, maxNumber, shiftBy };
}
function calcOffsets(n, window, wOpts) {
  const { windowSize, mask, maxNumber, shiftBy } = wOpts;
  let wbits = Number(n & mask);
  let nextN = n >> shiftBy;
  if (wbits > windowSize) {
    wbits -= maxNumber;
    nextN += _1n8;
  }
  const offsetStart = window * windowSize;
  const offset = offsetStart + Math.abs(wbits) - 1;
  const isZero2 = wbits === 0;
  const isNeg = wbits < 0;
  const isNegF = window % 2 !== 0;
  const offsetF = offsetStart;
  return { nextN, offset, isZero: isZero2, isNeg, isNegF, offsetF };
}
function validateMSMPoints2(points, c) {
  if (!Array.isArray(points))
    throw new Error("array expected");
  points.forEach((p, i) => {
    if (!(p instanceof c))
      throw new Error("invalid point at index " + i);
  });
}
function validateMSMScalars2(scalars, field) {
  if (!Array.isArray(scalars))
    throw new Error("array of scalars expected");
  scalars.forEach((s, i) => {
    if (!field.isValid(s))
      throw new Error("invalid scalar at index " + i);
  });
}
function getW(P) {
  return pointWindowSizes2.get(P) || 1;
}
function assert0(n) {
  if (n !== _0n7)
    throw new Error("invalid wNAF");
}
function mulEndoUnsafe(Point, point, k1, k2) {
  let acc = point;
  let p1 = Point.ZERO;
  let p2 = Point.ZERO;
  while (k1 > _0n7 || k2 > _0n7) {
    if (k1 & _1n8)
      p1 = p1.add(acc);
    if (k2 & _1n8)
      p2 = p2.add(acc);
    acc = acc.double();
    k1 >>= _1n8;
    k2 >>= _1n8;
  }
  return { p1, p2 };
}
function pippenger(c, fieldN, points, scalars) {
  validateMSMPoints2(points, c);
  validateMSMScalars2(scalars, fieldN);
  const plength = points.length;
  const slength = scalars.length;
  if (plength !== slength)
    throw new Error("arrays of points and scalars must have equal length");
  const zero = c.ZERO;
  const wbits = bitLen2(BigInt(plength));
  let windowSize = 1;
  if (wbits > 12)
    windowSize = wbits - 3;
  else if (wbits > 4)
    windowSize = wbits - 2;
  else if (wbits > 0)
    windowSize = 2;
  const MASK = bitMask2(windowSize);
  const buckets = new Array(Number(MASK) + 1).fill(zero);
  const lastBits = Math.floor((fieldN.BITS - 1) / windowSize) * windowSize;
  let sum = zero;
  for (let i = lastBits; i >= 0; i -= windowSize) {
    buckets.fill(zero);
    for (let j = 0; j < slength; j++) {
      const scalar = scalars[j];
      const wbits2 = Number(scalar >> BigInt(i) & MASK);
      buckets[wbits2] = buckets[wbits2].add(points[j]);
    }
    let resI = zero;
    for (let j = buckets.length - 1, sumI = zero; j > 0; j--) {
      sumI = sumI.add(buckets[j]);
      resI = resI.add(sumI);
    }
    sum = sum.add(resI);
    if (i !== 0)
      for (let j = 0; j < windowSize; j++)
        sum = sum.double();
  }
  return sum;
}
function createField2(order, field, isLE3) {
  if (field) {
    if (field.ORDER !== order)
      throw new Error("Field.ORDER must match order: Fp == p, Fn == n");
    validateField2(field);
    return field;
  } else {
    return Field2(order, { isLE: isLE3 });
  }
}
function _createCurveFields(type, CURVE, curveOpts = {}, FpFnLE) {
  if (FpFnLE === void 0)
    FpFnLE = type === "edwards";
  if (!CURVE || typeof CURVE !== "object")
    throw new Error(`expected valid ${type} CURVE object`);
  for (const p of ["p", "n", "h"]) {
    const val = CURVE[p];
    if (!(typeof val === "bigint" && val > _0n7))
      throw new Error(`CURVE.${p} must be positive bigint`);
  }
  const Fp4 = createField2(CURVE.p, curveOpts.Fp, FpFnLE);
  const Fn3 = createField2(CURVE.n, curveOpts.Fn, FpFnLE);
  const _b = type === "weierstrass" ? "b" : "d";
  const params = ["Gx", "Gy", "a", _b];
  for (const p of params) {
    if (!Fp4.isValid(CURVE[p]))
      throw new Error(`CURVE.${p} must be valid field element of CURVE.Fp`);
  }
  CURVE = Object.freeze(Object.assign({}, CURVE));
  return { CURVE, Fp: Fp4, Fn: Fn3 };
}
var _0n7, _1n8, pointPrecomputes, pointWindowSizes2, wNAF;
var init_curve2 = __esm({
  "../../node_modules/@noble/curves/esm/abstract/curve.js"() {
    "use strict";
    init_utils6();
    init_modular2();
    _0n7 = BigInt(0);
    _1n8 = BigInt(1);
    pointPrecomputes = /* @__PURE__ */ new WeakMap();
    pointWindowSizes2 = /* @__PURE__ */ new WeakMap();
    wNAF = class {
      // Parametrized with a given Point class (not individual point)
      constructor(Point, bits) {
        this.BASE = Point.BASE;
        this.ZERO = Point.ZERO;
        this.Fn = Point.Fn;
        this.bits = bits;
      }
      // non-const time multiplication ladder
      _unsafeLadder(elm, n, p = this.ZERO) {
        let d = elm;
        while (n > _0n7) {
          if (n & _1n8)
            p = p.add(d);
          d = d.double();
          n >>= _1n8;
        }
        return p;
      }
      /**
       * Creates a wNAF precomputation window. Used for caching.
       * Default window size is set by `utils.precompute()` and is equal to 8.
       * Number of precomputed points depends on the curve size:
       * 2^(𝑊−1) * (Math.ceil(𝑛 / 𝑊) + 1), where:
       * - 𝑊 is the window size
       * - 𝑛 is the bitlength of the curve order.
       * For a 256-bit curve and window size 8, the number of precomputed points is 128 * 33 = 4224.
       * @param point Point instance
       * @param W window size
       * @returns precomputed point tables flattened to a single array
       */
      precomputeWindow(point, W) {
        const { windows, windowSize } = calcWOpts(W, this.bits);
        const points = [];
        let p = point;
        let base = p;
        for (let window = 0; window < windows; window++) {
          base = p;
          points.push(base);
          for (let i = 1; i < windowSize; i++) {
            base = base.add(p);
            points.push(base);
          }
          p = base.double();
        }
        return points;
      }
      /**
       * Implements ec multiplication using precomputed tables and w-ary non-adjacent form.
       * More compact implementation:
       * https://github.com/paulmillr/noble-secp256k1/blob/47cb1669b6e506ad66b35fe7d76132ae97465da2/index.ts#L502-L541
       * @returns real and fake (for const-time) points
       */
      wNAF(W, precomputes, n) {
        if (!this.Fn.isValid(n))
          throw new Error("invalid scalar");
        let p = this.ZERO;
        let f = this.BASE;
        const wo = calcWOpts(W, this.bits);
        for (let window = 0; window < wo.windows; window++) {
          const { nextN, offset, isZero: isZero2, isNeg, isNegF, offsetF } = calcOffsets(n, window, wo);
          n = nextN;
          if (isZero2) {
            f = f.add(negateCt(isNegF, precomputes[offsetF]));
          } else {
            p = p.add(negateCt(isNeg, precomputes[offset]));
          }
        }
        assert0(n);
        return { p, f };
      }
      /**
       * Implements ec unsafe (non const-time) multiplication using precomputed tables and w-ary non-adjacent form.
       * @param acc accumulator point to add result of multiplication
       * @returns point
       */
      wNAFUnsafe(W, precomputes, n, acc = this.ZERO) {
        const wo = calcWOpts(W, this.bits);
        for (let window = 0; window < wo.windows; window++) {
          if (n === _0n7)
            break;
          const { nextN, offset, isZero: isZero2, isNeg } = calcOffsets(n, window, wo);
          n = nextN;
          if (isZero2) {
            continue;
          } else {
            const item = precomputes[offset];
            acc = acc.add(isNeg ? item.negate() : item);
          }
        }
        assert0(n);
        return acc;
      }
      getPrecomputes(W, point, transform) {
        let comp = pointPrecomputes.get(point);
        if (!comp) {
          comp = this.precomputeWindow(point, W);
          if (W !== 1) {
            if (typeof transform === "function")
              comp = transform(comp);
            pointPrecomputes.set(point, comp);
          }
        }
        return comp;
      }
      cached(point, scalar, transform) {
        const W = getW(point);
        return this.wNAF(W, this.getPrecomputes(W, point, transform), scalar);
      }
      unsafe(point, scalar, transform, prev) {
        const W = getW(point);
        if (W === 1)
          return this._unsafeLadder(point, scalar, prev);
        return this.wNAFUnsafe(W, this.getPrecomputes(W, point, transform), scalar, prev);
      }
      // We calculate precomputes for elliptic curve point multiplication
      // using windowed method. This specifies window size and
      // stores precomputed values. Usually only base point would be precomputed.
      createCache(P, W) {
        validateW2(W, this.bits);
        pointWindowSizes2.set(P, W);
        pointPrecomputes.delete(P);
      }
      hasCache(elm) {
        return getW(elm) !== 1;
      }
    };
  }
});

// ../../node_modules/@noble/curves/esm/abstract/edwards.js
function isEdValidXY2(Fp4, CURVE, x, y) {
  const x2 = Fp4.sqr(x);
  const y2 = Fp4.sqr(y);
  const left2 = Fp4.add(Fp4.mul(CURVE.a, x2), y2);
  const right2 = Fp4.add(Fp4.ONE, Fp4.mul(CURVE.d, Fp4.mul(x2, y2)));
  return Fp4.eql(left2, right2);
}
function edwards2(params, extraOpts = {}) {
  const validated = _createCurveFields("edwards", params, extraOpts, extraOpts.FpFnLE);
  const { Fp: Fp4, Fn: Fn3 } = validated;
  let CURVE = validated.CURVE;
  const { h: cofactor } = CURVE;
  _validateObject(extraOpts, {}, { uvRatio: "function" });
  const MASK = _2n5 << BigInt(Fn3.BYTES * 8) - _1n9;
  const modP = (n) => Fp4.create(n);
  const uvRatio4 = extraOpts.uvRatio || ((u, v) => {
    try {
      return { isValid: true, value: Fp4.sqrt(Fp4.div(u, v)) };
    } catch (e) {
      return { isValid: false, value: _0n8 };
    }
  });
  if (!isEdValidXY2(Fp4, CURVE, CURVE.Gx, CURVE.Gy))
    throw new Error("bad curve params: generator point");
  function acoord(title, n, banZero = false) {
    const min = banZero ? _1n9 : _0n8;
    aInRange2("coordinate " + title, n, min, MASK);
    return n;
  }
  function aextpoint(other) {
    if (!(other instanceof Point))
      throw new Error("ExtendedPoint expected");
  }
  const toAffineMemo = memoized((p, iz) => {
    const { X, Y, Z } = p;
    const is0 = p.is0();
    if (iz == null)
      iz = is0 ? _8n5 : Fp4.inv(Z);
    const x = modP(X * iz);
    const y = modP(Y * iz);
    const zz = Fp4.mul(Z, iz);
    if (is0)
      return { x: _0n8, y: _1n9 };
    if (zz !== _1n9)
      throw new Error("invZ was invalid");
    return { x, y };
  });
  const assertValidMemo = memoized((p) => {
    const { a, d } = CURVE;
    if (p.is0())
      throw new Error("bad point: ZERO");
    const { X, Y, Z, T } = p;
    const X2 = modP(X * X);
    const Y2 = modP(Y * Y);
    const Z2 = modP(Z * Z);
    const Z4 = modP(Z2 * Z2);
    const aX2 = modP(X2 * a);
    const left2 = modP(Z2 * modP(aX2 + Y2));
    const right2 = modP(Z4 + modP(d * modP(X2 * Y2)));
    if (left2 !== right2)
      throw new Error("bad point: equation left != right (1)");
    const XY = modP(X * Y);
    const ZT = modP(Z * T);
    if (XY !== ZT)
      throw new Error("bad point: equation left != right (2)");
    return true;
  });
  class Point {
    constructor(X, Y, Z, T) {
      this.X = acoord("x", X);
      this.Y = acoord("y", Y);
      this.Z = acoord("z", Z, true);
      this.T = acoord("t", T);
      Object.freeze(this);
    }
    static CURVE() {
      return CURVE;
    }
    static fromAffine(p) {
      if (p instanceof Point)
        throw new Error("extended point not allowed");
      const { x, y } = p || {};
      acoord("x", x);
      acoord("y", y);
      return new Point(x, y, _1n9, modP(x * y));
    }
    // Uses algo from RFC8032 5.1.3.
    static fromBytes(bytes, zip215 = false) {
      const len = Fp4.BYTES;
      const { a, d } = CURVE;
      bytes = copyBytes3(_abytes2(bytes, len, "point"));
      _abool2(zip215, "zip215");
      const normed = copyBytes3(bytes);
      const lastByte = bytes[len - 1];
      normed[len - 1] = lastByte & ~128;
      const y = bytesToNumberLE2(normed);
      const max = zip215 ? MASK : Fp4.ORDER;
      aInRange2("point.y", y, _0n8, max);
      const y2 = modP(y * y);
      const u = modP(y2 - _1n9);
      const v = modP(d * y2 - a);
      let { isValid, value: x } = uvRatio4(u, v);
      if (!isValid)
        throw new Error("bad point: invalid y coordinate");
      const isXOdd = (x & _1n9) === _1n9;
      const isLastByteOdd = (lastByte & 128) !== 0;
      if (!zip215 && x === _0n8 && isLastByteOdd)
        throw new Error("bad point: x=0 and x_0=1");
      if (isLastByteOdd !== isXOdd)
        x = modP(-x);
      return Point.fromAffine({ x, y });
    }
    static fromHex(bytes, zip215 = false) {
      return Point.fromBytes(ensureBytes("point", bytes), zip215);
    }
    get x() {
      return this.toAffine().x;
    }
    get y() {
      return this.toAffine().y;
    }
    precompute(windowSize = 8, isLazy = true) {
      wnaf.createCache(this, windowSize);
      if (!isLazy)
        this.multiply(_2n5);
      return this;
    }
    // Useful in fromAffine() - not for fromBytes(), which always created valid points.
    assertValidity() {
      assertValidMemo(this);
    }
    // Compare one point to another.
    equals(other) {
      aextpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      const X1Z2 = modP(X1 * Z2);
      const X2Z1 = modP(X2 * Z1);
      const Y1Z2 = modP(Y1 * Z2);
      const Y2Z1 = modP(Y2 * Z1);
      return X1Z2 === X2Z1 && Y1Z2 === Y2Z1;
    }
    is0() {
      return this.equals(Point.ZERO);
    }
    negate() {
      return new Point(modP(-this.X), this.Y, this.Z, modP(-this.T));
    }
    // Fast algo for doubling Extended Point.
    // https://hyperelliptic.org/EFD/g1p/auto-twisted-extended.html#doubling-dbl-2008-hwcd
    // Cost: 4M + 4S + 1*a + 6add + 1*2.
    double() {
      const { a } = CURVE;
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const A = modP(X1 * X1);
      const B = modP(Y1 * Y1);
      const C = modP(_2n5 * modP(Z1 * Z1));
      const D = modP(a * A);
      const x1y1 = X1 + Y1;
      const E = modP(modP(x1y1 * x1y1) - A - B);
      const G = D + B;
      const F = G - C;
      const H = D - B;
      const X3 = modP(E * F);
      const Y3 = modP(G * H);
      const T3 = modP(E * H);
      const Z3 = modP(F * G);
      return new Point(X3, Y3, Z3, T3);
    }
    // Fast algo for adding 2 Extended Points.
    // https://hyperelliptic.org/EFD/g1p/auto-twisted-extended.html#addition-add-2008-hwcd
    // Cost: 9M + 1*a + 1*d + 7add.
    add(other) {
      aextpoint(other);
      const { a, d } = CURVE;
      const { X: X1, Y: Y1, Z: Z1, T: T1 } = this;
      const { X: X2, Y: Y2, Z: Z2, T: T2 } = other;
      const A = modP(X1 * X2);
      const B = modP(Y1 * Y2);
      const C = modP(T1 * d * T2);
      const D = modP(Z1 * Z2);
      const E = modP((X1 + Y1) * (X2 + Y2) - A - B);
      const F = D - C;
      const G = D + C;
      const H = modP(B - a * A);
      const X3 = modP(E * F);
      const Y3 = modP(G * H);
      const T3 = modP(E * H);
      const Z3 = modP(F * G);
      return new Point(X3, Y3, Z3, T3);
    }
    subtract(other) {
      return this.add(other.negate());
    }
    // Constant-time multiplication.
    multiply(scalar) {
      if (!Fn3.isValidNot0(scalar))
        throw new Error("invalid scalar: expected 1 <= sc < curve.n");
      const { p, f } = wnaf.cached(this, scalar, (p2) => normalizeZ2(Point, p2));
      return normalizeZ2(Point, [p, f])[0];
    }
    // Non-constant-time multiplication. Uses double-and-add algorithm.
    // It's faster, but should only be used when you don't care about
    // an exposed private key e.g. sig verification.
    // Does NOT allow scalars higher than CURVE.n.
    // Accepts optional accumulator to merge with multiply (important for sparse scalars)
    multiplyUnsafe(scalar, acc = Point.ZERO) {
      if (!Fn3.isValid(scalar))
        throw new Error("invalid scalar: expected 0 <= sc < curve.n");
      if (scalar === _0n8)
        return Point.ZERO;
      if (this.is0() || scalar === _1n9)
        return this;
      return wnaf.unsafe(this, scalar, (p) => normalizeZ2(Point, p), acc);
    }
    // Checks if point is of small order.
    // If you add something to small order point, you will have "dirty"
    // point with torsion component.
    // Multiplies point by cofactor and checks if the result is 0.
    isSmallOrder() {
      return this.multiplyUnsafe(cofactor).is0();
    }
    // Multiplies point by curve order and checks if the result is 0.
    // Returns `false` is the point is dirty.
    isTorsionFree() {
      return wnaf.unsafe(this, CURVE.n).is0();
    }
    // Converts Extended point to default (x, y) coordinates.
    // Can accept precomputed Z^-1 - for example, from invertBatch.
    toAffine(invertedZ) {
      return toAffineMemo(this, invertedZ);
    }
    clearCofactor() {
      if (cofactor === _1n9)
        return this;
      return this.multiplyUnsafe(cofactor);
    }
    toBytes() {
      const { x, y } = this.toAffine();
      const bytes = Fp4.toBytes(y);
      bytes[bytes.length - 1] |= x & _1n9 ? 128 : 0;
      return bytes;
    }
    toHex() {
      return bytesToHex3(this.toBytes());
    }
    toString() {
      return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
    }
    // TODO: remove
    get ex() {
      return this.X;
    }
    get ey() {
      return this.Y;
    }
    get ez() {
      return this.Z;
    }
    get et() {
      return this.T;
    }
    static normalizeZ(points) {
      return normalizeZ2(Point, points);
    }
    static msm(points, scalars) {
      return pippenger(Point, Fn3, points, scalars);
    }
    _setWindowSize(windowSize) {
      this.precompute(windowSize);
    }
    toRawBytes() {
      return this.toBytes();
    }
  }
  Point.BASE = new Point(CURVE.Gx, CURVE.Gy, _1n9, modP(CURVE.Gx * CURVE.Gy));
  Point.ZERO = new Point(_0n8, _1n9, _1n9, _0n8);
  Point.Fp = Fp4;
  Point.Fn = Fn3;
  const wnaf = new wNAF(Point, Fn3.BITS);
  Point.BASE.precompute(8);
  return Point;
}
function eddsa2(Point, cHash, eddsaOpts = {}) {
  if (typeof cHash !== "function")
    throw new Error('"hash" function param is required');
  _validateObject(eddsaOpts, {}, {
    adjustScalarBytes: "function",
    randomBytes: "function",
    domain: "function",
    prehash: "function",
    mapToCurve: "function"
  });
  const { prehash } = eddsaOpts;
  const { BASE, Fp: Fp4, Fn: Fn3 } = Point;
  const randomBytes6 = eddsaOpts.randomBytes || randomBytes4;
  const adjustScalarBytes4 = eddsaOpts.adjustScalarBytes || ((bytes) => bytes);
  const domain = eddsaOpts.domain || ((data, ctx, phflag) => {
    _abool2(phflag, "phflag");
    if (ctx.length || phflag)
      throw new Error("Contexts/pre-hash are not supported");
    return data;
  });
  function modN_LE(hash) {
    return Fn3.create(bytesToNumberLE2(hash));
  }
  function getPrivateScalar(key) {
    const len = lengths.secretKey;
    key = ensureBytes("private key", key, len);
    const hashed = ensureBytes("hashed private key", cHash(key), 2 * len);
    const head = adjustScalarBytes4(hashed.slice(0, len));
    const prefix = hashed.slice(len, 2 * len);
    const scalar = modN_LE(head);
    return { head, prefix, scalar };
  }
  function getExtendedPublicKey(secretKey) {
    const { head, prefix, scalar } = getPrivateScalar(secretKey);
    const point = BASE.multiply(scalar);
    const pointBytes = point.toBytes();
    return { head, prefix, scalar, point, pointBytes };
  }
  function getPublicKey(secretKey) {
    return getExtendedPublicKey(secretKey).pointBytes;
  }
  function hashDomainToScalar(context2 = Uint8Array.of(), ...msgs) {
    const msg = concatBytes3(...msgs);
    return modN_LE(cHash(domain(msg, ensureBytes("context", context2), !!prehash)));
  }
  function sign2(msg, secretKey, options = {}) {
    msg = ensureBytes("message", msg);
    if (prehash)
      msg = prehash(msg);
    const { prefix, scalar, pointBytes } = getExtendedPublicKey(secretKey);
    const r = hashDomainToScalar(options.context, prefix, msg);
    const R = BASE.multiply(r).toBytes();
    const k = hashDomainToScalar(options.context, R, pointBytes, msg);
    const s = Fn3.create(r + k * scalar);
    if (!Fn3.isValid(s))
      throw new Error("sign failed: invalid s");
    const rs = concatBytes3(R, Fn3.toBytes(s));
    return _abytes2(rs, lengths.signature, "result");
  }
  const verifyOpts = { zip215: true };
  function verify2(sig, msg, publicKey, options = verifyOpts) {
    const { context: context2, zip215 } = options;
    const len = lengths.signature;
    sig = ensureBytes("signature", sig, len);
    msg = ensureBytes("message", msg);
    publicKey = ensureBytes("publicKey", publicKey, lengths.publicKey);
    if (zip215 !== void 0)
      _abool2(zip215, "zip215");
    if (prehash)
      msg = prehash(msg);
    const mid = len / 2;
    const r = sig.subarray(0, mid);
    const s = bytesToNumberLE2(sig.subarray(mid, len));
    let A, R, SB;
    try {
      A = Point.fromBytes(publicKey, zip215);
      R = Point.fromBytes(r, zip215);
      SB = BASE.multiplyUnsafe(s);
    } catch (error) {
      return false;
    }
    if (!zip215 && A.isSmallOrder())
      return false;
    const k = hashDomainToScalar(context2, R.toBytes(), A.toBytes(), msg);
    const RkA = R.add(A.multiplyUnsafe(k));
    return RkA.subtract(SB).clearCofactor().is0();
  }
  const _size = Fp4.BYTES;
  const lengths = {
    secretKey: _size,
    publicKey: _size,
    signature: 2 * _size,
    seed: _size
  };
  function randomSecretKey(seed = randomBytes6(lengths.seed)) {
    return _abytes2(seed, lengths.seed, "seed");
  }
  function keygen(seed) {
    const secretKey = utils.randomSecretKey(seed);
    return { secretKey, publicKey: getPublicKey(secretKey) };
  }
  function isValidSecretKey(key) {
    return isBytes5(key) && key.length === Fn3.BYTES;
  }
  function isValidPublicKey(key, zip215) {
    try {
      return !!Point.fromBytes(key, zip215);
    } catch (error) {
      return false;
    }
  }
  const utils = {
    getExtendedPublicKey,
    randomSecretKey,
    isValidSecretKey,
    isValidPublicKey,
    /**
     * Converts ed public key to x public key. Uses formula:
     * - ed25519:
     *   - `(u, v) = ((1+y)/(1-y), sqrt(-486664)*u/x)`
     *   - `(x, y) = (sqrt(-486664)*u/v, (u-1)/(u+1))`
     * - ed448:
     *   - `(u, v) = ((y-1)/(y+1), sqrt(156324)*u/x)`
     *   - `(x, y) = (sqrt(156324)*u/v, (1+u)/(1-u))`
     */
    toMontgomery(publicKey) {
      const { y } = Point.fromBytes(publicKey);
      const size = lengths.publicKey;
      const is25519 = size === 32;
      if (!is25519 && size !== 57)
        throw new Error("only defined for 25519 and 448");
      const u = is25519 ? Fp4.div(_1n9 + y, _1n9 - y) : Fp4.div(y - _1n9, y + _1n9);
      return Fp4.toBytes(u);
    },
    toMontgomerySecret(secretKey) {
      const size = lengths.secretKey;
      _abytes2(secretKey, size);
      const hashed = cHash(secretKey.subarray(0, size));
      return adjustScalarBytes4(hashed).subarray(0, size);
    },
    /** @deprecated */
    randomPrivateKey: randomSecretKey,
    /** @deprecated */
    precompute(windowSize = 8, point = Point.BASE) {
      return point.precompute(windowSize, false);
    }
  };
  return Object.freeze({
    keygen,
    getPublicKey,
    sign: sign2,
    verify: verify2,
    utils,
    Point,
    lengths
  });
}
function _eddsa_legacy_opts_to_new(c) {
  const CURVE = {
    a: c.a,
    d: c.d,
    p: c.Fp.ORDER,
    n: c.n,
    h: c.h,
    Gx: c.Gx,
    Gy: c.Gy
  };
  const Fp4 = c.Fp;
  const Fn3 = Field2(CURVE.n, c.nBitLength, true);
  const curveOpts = { Fp: Fp4, Fn: Fn3, uvRatio: c.uvRatio };
  const eddsaOpts = {
    randomBytes: c.randomBytes,
    adjustScalarBytes: c.adjustScalarBytes,
    domain: c.domain,
    prehash: c.prehash,
    mapToCurve: c.mapToCurve
  };
  return { CURVE, curveOpts, hash: c.hash, eddsaOpts };
}
function _eddsa_new_output_to_legacy(c, eddsa3) {
  const Point = eddsa3.Point;
  const legacy = Object.assign({}, eddsa3, {
    ExtendedPoint: Point,
    CURVE: c,
    nBitLength: Point.Fn.BITS,
    nByteLength: Point.Fn.BYTES
  });
  return legacy;
}
function twistedEdwards(c) {
  const { CURVE, curveOpts, hash, eddsaOpts } = _eddsa_legacy_opts_to_new(c);
  const Point = edwards2(CURVE, curveOpts);
  const EDDSA = eddsa2(Point, hash, eddsaOpts);
  return _eddsa_new_output_to_legacy(c, EDDSA);
}
var _0n8, _1n9, _2n5, _8n5, PrimeEdwardsPoint2;
var init_edwards2 = __esm({
  "../../node_modules/@noble/curves/esm/abstract/edwards.js"() {
    "use strict";
    init_utils6();
    init_curve2();
    init_modular2();
    _0n8 = BigInt(0);
    _1n9 = BigInt(1);
    _2n5 = BigInt(2);
    _8n5 = BigInt(8);
    PrimeEdwardsPoint2 = class {
      constructor(ep) {
        this.ep = ep;
      }
      // Static methods that must be implemented by subclasses
      static fromBytes(_bytes) {
        notImplemented2();
      }
      static fromHex(_hex) {
        notImplemented2();
      }
      get x() {
        return this.toAffine().x;
      }
      get y() {
        return this.toAffine().y;
      }
      // Common implementations
      clearCofactor() {
        return this;
      }
      assertValidity() {
        this.ep.assertValidity();
      }
      toAffine(invertedZ) {
        return this.ep.toAffine(invertedZ);
      }
      toHex() {
        return bytesToHex3(this.toBytes());
      }
      toString() {
        return this.toHex();
      }
      isTorsionFree() {
        return true;
      }
      isSmallOrder() {
        return false;
      }
      add(other) {
        this.assertSame(other);
        return this.init(this.ep.add(other.ep));
      }
      subtract(other) {
        this.assertSame(other);
        return this.init(this.ep.subtract(other.ep));
      }
      multiply(scalar) {
        return this.init(this.ep.multiply(scalar));
      }
      multiplyUnsafe(scalar) {
        return this.init(this.ep.multiplyUnsafe(scalar));
      }
      double() {
        return this.init(this.ep.double());
      }
      negate() {
        return this.init(this.ep.negate());
      }
      precompute(windowSize, isLazy) {
        return this.init(this.ep.precompute(windowSize, isLazy));
      }
      /** @deprecated use `toBytes` */
      toRawBytes() {
        return this.toBytes();
      }
    };
  }
});

// ../../node_modules/@noble/curves/esm/abstract/hash-to-curve.js
function i2osp(value, length) {
  anum(value);
  anum(length);
  if (value < 0 || value >= 1 << 8 * length)
    throw new Error("invalid I2OSP input: " + value);
  const res = Array.from({ length }).fill(0);
  for (let i = length - 1; i >= 0; i--) {
    res[i] = value & 255;
    value >>>= 8;
  }
  return new Uint8Array(res);
}
function strxor(a, b) {
  const arr = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) {
    arr[i] = a[i] ^ b[i];
  }
  return arr;
}
function anum(item) {
  if (!Number.isSafeInteger(item))
    throw new Error("number expected");
}
function normDST(DST) {
  if (!isBytes5(DST) && typeof DST !== "string")
    throw new Error("DST must be Uint8Array or string");
  return typeof DST === "string" ? utf8ToBytes(DST) : DST;
}
function expand_message_xmd(msg, DST, lenInBytes, H) {
  abytes4(msg);
  anum(lenInBytes);
  DST = normDST(DST);
  if (DST.length > 255)
    DST = H(concatBytes3(utf8ToBytes("H2C-OVERSIZE-DST-"), DST));
  const { outputLen: b_in_bytes, blockLen: r_in_bytes } = H;
  const ell = Math.ceil(lenInBytes / b_in_bytes);
  if (lenInBytes > 65535 || ell > 255)
    throw new Error("expand_message_xmd: invalid lenInBytes");
  const DST_prime = concatBytes3(DST, i2osp(DST.length, 1));
  const Z_pad = i2osp(0, r_in_bytes);
  const l_i_b_str = i2osp(lenInBytes, 2);
  const b = new Array(ell);
  const b_0 = H(concatBytes3(Z_pad, msg, l_i_b_str, i2osp(0, 1), DST_prime));
  b[0] = H(concatBytes3(b_0, i2osp(1, 1), DST_prime));
  for (let i = 1; i <= ell; i++) {
    const args = [strxor(b_0, b[i - 1]), i2osp(i + 1, 1), DST_prime];
    b[i] = H(concatBytes3(...args));
  }
  const pseudo_random_bytes = concatBytes3(...b);
  return pseudo_random_bytes.slice(0, lenInBytes);
}
function expand_message_xof(msg, DST, lenInBytes, k, H) {
  abytes4(msg);
  anum(lenInBytes);
  DST = normDST(DST);
  if (DST.length > 255) {
    const dkLen = Math.ceil(2 * k / 8);
    DST = H.create({ dkLen }).update(utf8ToBytes("H2C-OVERSIZE-DST-")).update(DST).digest();
  }
  if (lenInBytes > 65535 || DST.length > 255)
    throw new Error("expand_message_xof: invalid lenInBytes");
  return H.create({ dkLen: lenInBytes }).update(msg).update(i2osp(lenInBytes, 2)).update(DST).update(i2osp(DST.length, 1)).digest();
}
function hash_to_field(msg, count, options) {
  _validateObject(options, {
    p: "bigint",
    m: "number",
    k: "number",
    hash: "function"
  });
  const { p, k, m, hash, expand, DST } = options;
  if (!isHash(options.hash))
    throw new Error("expected valid hash");
  abytes4(msg);
  anum(count);
  const log2p = p.toString(2).length;
  const L = Math.ceil((log2p + k) / 8);
  const len_in_bytes = count * m * L;
  let prb;
  if (expand === "xmd") {
    prb = expand_message_xmd(msg, DST, len_in_bytes, hash);
  } else if (expand === "xof") {
    prb = expand_message_xof(msg, DST, len_in_bytes, k, hash);
  } else if (expand === "_internal_pass") {
    prb = msg;
  } else {
    throw new Error('expand must be "xmd" or "xof"');
  }
  const u = new Array(count);
  for (let i = 0; i < count; i++) {
    const e = new Array(m);
    for (let j = 0; j < m; j++) {
      const elm_offset = L * (j + i * m);
      const tv = prb.subarray(elm_offset, elm_offset + L);
      e[j] = mod2(os2ip(tv), p);
    }
    u[i] = e;
  }
  return u;
}
function createHasher3(Point, mapToCurve, defaults) {
  if (typeof mapToCurve !== "function")
    throw new Error("mapToCurve() must be defined");
  function map(num) {
    return Point.fromAffine(mapToCurve(num));
  }
  function clear(initial) {
    const P = initial.clearCofactor();
    if (P.equals(Point.ZERO))
      return Point.ZERO;
    P.assertValidity();
    return P;
  }
  return {
    defaults,
    hashToCurve(msg, options) {
      const opts = Object.assign({}, defaults, options);
      const u = hash_to_field(msg, 2, opts);
      const u0 = map(u[0]);
      const u1 = map(u[1]);
      return clear(u0.add(u1));
    },
    encodeToCurve(msg, options) {
      const optsDst = defaults.encodeDST ? { DST: defaults.encodeDST } : {};
      const opts = Object.assign({}, defaults, optsDst, options);
      const u = hash_to_field(msg, 1, opts);
      const u0 = map(u[0]);
      return clear(u0);
    },
    /** See {@link H2CHasher} */
    mapToCurve(scalars) {
      if (!Array.isArray(scalars))
        throw new Error("expected array of bigints");
      for (const i of scalars)
        if (typeof i !== "bigint")
          throw new Error("expected array of bigints");
      return clear(map(scalars));
    },
    // hash_to_scalar can produce 0: https://www.rfc-editor.org/errata/eid8393
    // RFC 9380, draft-irtf-cfrg-bbs-signatures-08
    hashToScalar(msg, options) {
      const N = Point.Fn.ORDER;
      const opts = Object.assign({}, defaults, { p: N, m: 1, DST: _DST_scalar }, options);
      return hash_to_field(msg, 1, opts)[0][0];
    }
  };
}
var os2ip, _DST_scalar;
var init_hash_to_curve = __esm({
  "../../node_modules/@noble/curves/esm/abstract/hash-to-curve.js"() {
    "use strict";
    init_utils6();
    init_modular2();
    os2ip = bytesToNumberBE2;
    _DST_scalar = utf8ToBytes("HashToScalar-");
  }
});

// ../../node_modules/@noble/curves/esm/abstract/montgomery.js
function validateOpts(curve) {
  _validateObject(curve, {
    adjustScalarBytes: "function",
    powPminus2: "function"
  });
  return Object.freeze({ ...curve });
}
function montgomery(curveDef) {
  const CURVE = validateOpts(curveDef);
  const { P, type, adjustScalarBytes: adjustScalarBytes4, powPminus2, randomBytes: rand } = CURVE;
  const is25519 = type === "x25519";
  if (!is25519 && type !== "x448")
    throw new Error("invalid type");
  const randomBytes_ = rand || randomBytes4;
  const montgomeryBits = is25519 ? 255 : 448;
  const fieldLen = is25519 ? 32 : 56;
  const Gu = is25519 ? BigInt(9) : BigInt(5);
  const a24 = is25519 ? BigInt(121665) : BigInt(39081);
  const minScalar = is25519 ? _2n6 ** BigInt(254) : _2n6 ** BigInt(447);
  const maxAdded = is25519 ? BigInt(8) * _2n6 ** BigInt(251) - _1n10 : BigInt(4) * _2n6 ** BigInt(445) - _1n10;
  const maxScalar = minScalar + maxAdded + _1n10;
  const modP = (n) => mod2(n, P);
  const GuBytes = encodeU(Gu);
  function encodeU(u) {
    return numberToBytesLE2(modP(u), fieldLen);
  }
  function decodeU(u) {
    const _u = ensureBytes("u coordinate", u, fieldLen);
    if (is25519)
      _u[31] &= 127;
    return modP(bytesToNumberLE2(_u));
  }
  function decodeScalar(scalar) {
    return bytesToNumberLE2(adjustScalarBytes4(ensureBytes("scalar", scalar, fieldLen)));
  }
  function scalarMult(scalar, u) {
    const pu = montgomeryLadder(decodeU(u), decodeScalar(scalar));
    if (pu === _0n9)
      throw new Error("invalid private or public key received");
    return encodeU(pu);
  }
  function scalarMultBase(scalar) {
    return scalarMult(scalar, GuBytes);
  }
  function cswap(swap, x_2, x_3) {
    const dummy = modP(swap * (x_2 - x_3));
    x_2 = modP(x_2 - dummy);
    x_3 = modP(x_3 + dummy);
    return { x_2, x_3 };
  }
  function montgomeryLadder(u, scalar) {
    aInRange2("u", u, _0n9, P);
    aInRange2("scalar", scalar, minScalar, maxScalar);
    const k = scalar;
    const x_1 = u;
    let x_2 = _1n10;
    let z_2 = _0n9;
    let x_3 = u;
    let z_3 = _1n10;
    let swap = _0n9;
    for (let t = BigInt(montgomeryBits - 1); t >= _0n9; t--) {
      const k_t = k >> t & _1n10;
      swap ^= k_t;
      ({ x_2, x_3 } = cswap(swap, x_2, x_3));
      ({ x_2: z_2, x_3: z_3 } = cswap(swap, z_2, z_3));
      swap = k_t;
      const A = x_2 + z_2;
      const AA = modP(A * A);
      const B = x_2 - z_2;
      const BB = modP(B * B);
      const E = AA - BB;
      const C = x_3 + z_3;
      const D = x_3 - z_3;
      const DA = modP(D * A);
      const CB = modP(C * B);
      const dacb = DA + CB;
      const da_cb = DA - CB;
      x_3 = modP(dacb * dacb);
      z_3 = modP(x_1 * modP(da_cb * da_cb));
      x_2 = modP(AA * BB);
      z_2 = modP(E * (AA + modP(a24 * E)));
    }
    ({ x_2, x_3 } = cswap(swap, x_2, x_3));
    ({ x_2: z_2, x_3: z_3 } = cswap(swap, z_2, z_3));
    const z2 = powPminus2(z_2);
    return modP(x_2 * z2);
  }
  const lengths = {
    secretKey: fieldLen,
    publicKey: fieldLen,
    seed: fieldLen
  };
  const randomSecretKey = (seed = randomBytes_(fieldLen)) => {
    abytes4(seed, lengths.seed);
    return seed;
  };
  function keygen(seed) {
    const secretKey = randomSecretKey(seed);
    return { secretKey, publicKey: scalarMultBase(secretKey) };
  }
  const utils = {
    randomSecretKey,
    randomPrivateKey: randomSecretKey
  };
  return {
    keygen,
    getSharedSecret: (secretKey, publicKey) => scalarMult(secretKey, publicKey),
    getPublicKey: (secretKey) => scalarMultBase(secretKey),
    scalarMult,
    scalarMultBase,
    utils,
    GuBytes: GuBytes.slice(),
    lengths
  };
}
var _0n9, _1n10, _2n6;
var init_montgomery = __esm({
  "../../node_modules/@noble/curves/esm/abstract/montgomery.js"() {
    "use strict";
    init_utils6();
    init_modular2();
    _0n9 = BigInt(0);
    _1n10 = BigInt(1);
    _2n6 = BigInt(2);
  }
});

// ../../node_modules/@noble/curves/esm/ed25519.js
var ed25519_exports = {};
__export(ed25519_exports, {
  ED25519_TORSION_SUBGROUP: () => ED25519_TORSION_SUBGROUP,
  RistrettoPoint: () => RistrettoPoint,
  ed25519: () => ed255192,
  ed25519_hasher: () => ed25519_hasher,
  ed25519ctx: () => ed25519ctx,
  ed25519ph: () => ed25519ph,
  edwardsToMontgomery: () => edwardsToMontgomery,
  edwardsToMontgomeryPriv: () => edwardsToMontgomeryPriv,
  edwardsToMontgomeryPub: () => edwardsToMontgomeryPub,
  encodeToCurve: () => encodeToCurve,
  hashToCurve: () => hashToCurve,
  hashToRistretto255: () => hashToRistretto255,
  hash_to_ristretto255: () => hash_to_ristretto255,
  ristretto255: () => ristretto255,
  ristretto255_hasher: () => ristretto255_hasher,
  x25519: () => x25519
});
function ed25519_pow_2_252_32(x) {
  const _10n = BigInt(10), _20n = BigInt(20), _40n = BigInt(40), _80n = BigInt(80);
  const P = ed25519_CURVE_p2;
  const x2 = x * x % P;
  const b2 = x2 * x % P;
  const b4 = pow22(b2, _2n7, P) * b2 % P;
  const b5 = pow22(b4, _1n11, P) * x % P;
  const b10 = pow22(b5, _5n4, P) * b5 % P;
  const b20 = pow22(b10, _10n, P) * b10 % P;
  const b40 = pow22(b20, _20n, P) * b20 % P;
  const b80 = pow22(b40, _40n, P) * b40 % P;
  const b160 = pow22(b80, _80n, P) * b80 % P;
  const b240 = pow22(b160, _80n, P) * b80 % P;
  const b250 = pow22(b240, _10n, P) * b10 % P;
  const pow_p_5_8 = pow22(b250, _2n7, P) * x % P;
  return { pow_p_5_8, b2 };
}
function adjustScalarBytes2(bytes) {
  bytes[0] &= 248;
  bytes[31] &= 127;
  bytes[31] |= 64;
  return bytes;
}
function uvRatio2(u, v) {
  const P = ed25519_CURVE_p2;
  const v3 = mod2(v * v * v, P);
  const v7 = mod2(v3 * v3 * v, P);
  const pow3 = ed25519_pow_2_252_32(u * v7).pow_p_5_8;
  let x = mod2(u * v3 * pow3, P);
  const vx2 = mod2(v * x * x, P);
  const root1 = x;
  const root22 = mod2(x * ED25519_SQRT_M12, P);
  const useRoot1 = vx2 === u;
  const useRoot2 = vx2 === mod2(-u, P);
  const noRoot = vx2 === mod2(-u * ED25519_SQRT_M12, P);
  if (useRoot1)
    x = root1;
  if (useRoot2 || noRoot)
    x = root22;
  if (isNegativeLE2(x, P))
    x = mod2(-x, P);
  return { isValid: useRoot1 || useRoot2, value: x };
}
function ed25519_domain(data, ctx, phflag) {
  if (ctx.length > 255)
    throw new Error("Context is too big");
  return concatBytes3(utf8ToBytes("SigEd25519 no Ed25519 collisions"), new Uint8Array([phflag ? 1 : 0, ctx.length]), ctx, data);
}
function map_to_curve_elligator2_curve25519(u) {
  const ELL2_C4 = (ed25519_CURVE_p2 - _5n4) / _8n6;
  const ELL2_J2 = BigInt(486662);
  let tv1 = Fp2.sqr(u);
  tv1 = Fp2.mul(tv1, _2n7);
  let xd = Fp2.add(tv1, Fp2.ONE);
  let x1n = Fp2.neg(ELL2_J2);
  let tv2 = Fp2.sqr(xd);
  let gxd = Fp2.mul(tv2, xd);
  let gx1 = Fp2.mul(tv1, ELL2_J2);
  gx1 = Fp2.mul(gx1, x1n);
  gx1 = Fp2.add(gx1, tv2);
  gx1 = Fp2.mul(gx1, x1n);
  let tv3 = Fp2.sqr(gxd);
  tv2 = Fp2.sqr(tv3);
  tv3 = Fp2.mul(tv3, gxd);
  tv3 = Fp2.mul(tv3, gx1);
  tv2 = Fp2.mul(tv2, tv3);
  let y11 = Fp2.pow(tv2, ELL2_C4);
  y11 = Fp2.mul(y11, tv3);
  let y12 = Fp2.mul(y11, ELL2_C3);
  tv2 = Fp2.sqr(y11);
  tv2 = Fp2.mul(tv2, gxd);
  let e1 = Fp2.eql(tv2, gx1);
  let y1 = Fp2.cmov(y12, y11, e1);
  let x2n = Fp2.mul(x1n, tv1);
  let y21 = Fp2.mul(y11, u);
  y21 = Fp2.mul(y21, ELL2_C2);
  let y22 = Fp2.mul(y21, ELL2_C3);
  let gx2 = Fp2.mul(gx1, tv1);
  tv2 = Fp2.sqr(y21);
  tv2 = Fp2.mul(tv2, gxd);
  let e2 = Fp2.eql(tv2, gx2);
  let y2 = Fp2.cmov(y22, y21, e2);
  tv2 = Fp2.sqr(y1);
  tv2 = Fp2.mul(tv2, gxd);
  let e3 = Fp2.eql(tv2, gx1);
  let xn = Fp2.cmov(x2n, x1n, e3);
  let y = Fp2.cmov(y2, y1, e3);
  let e4 = Fp2.isOdd(y);
  y = Fp2.cmov(y, Fp2.neg(y), e3 !== e4);
  return { xMn: xn, xMd: xd, yMn: y, yMd: _1n11 };
}
function map_to_curve_elligator2_edwards25519(u) {
  const { xMn, xMd, yMn, yMd } = map_to_curve_elligator2_curve25519(u);
  let xn = Fp2.mul(xMn, yMd);
  xn = Fp2.mul(xn, ELL2_C1_EDWARDS);
  let xd = Fp2.mul(xMd, yMn);
  let yn = Fp2.sub(xMn, xMd);
  let yd = Fp2.add(xMn, xMd);
  let tv1 = Fp2.mul(xd, yd);
  let e = Fp2.eql(tv1, Fp2.ZERO);
  xn = Fp2.cmov(xn, Fp2.ZERO, e);
  xd = Fp2.cmov(xd, Fp2.ONE, e);
  yn = Fp2.cmov(yn, Fp2.ONE, e);
  yd = Fp2.cmov(yd, Fp2.ONE, e);
  const [xd_inv, yd_inv] = FpInvertBatch2(Fp2, [xd, yd], true);
  return { x: Fp2.mul(xn, xd_inv), y: Fp2.mul(yn, yd_inv) };
}
function calcElligatorRistrettoMap(r0) {
  const { d } = ed25519_CURVE2;
  const P = ed25519_CURVE_p2;
  const mod3 = (n) => Fp2.create(n);
  const r = mod3(SQRT_M1 * r0 * r0);
  const Ns = mod3((r + _1n11) * ONE_MINUS_D_SQ);
  let c = BigInt(-1);
  const D = mod3((c - d * r) * mod3(r + d));
  let { isValid: Ns_D_is_sq, value: s } = uvRatio2(Ns, D);
  let s_ = mod3(s * r0);
  if (!isNegativeLE2(s_, P))
    s_ = mod3(-s_);
  if (!Ns_D_is_sq)
    s = s_;
  if (!Ns_D_is_sq)
    c = r;
  const Nt = mod3(c * (r - _1n11) * D_MINUS_ONE_SQ - D);
  const s2 = s * s;
  const W0 = mod3((s + s) * D);
  const W1 = mod3(Nt * SQRT_AD_MINUS_ONE);
  const W2 = mod3(_1n11 - s2);
  const W3 = mod3(_1n11 + s2);
  return new ed255192.Point(mod3(W0 * W3), mod3(W2 * W1), mod3(W1 * W3), mod3(W0 * W2));
}
function ristretto255_map(bytes) {
  abytes4(bytes, 64);
  const r1 = bytes255ToNumberLE(bytes.subarray(0, 32));
  const R1 = calcElligatorRistrettoMap(r1);
  const r2 = bytes255ToNumberLE(bytes.subarray(32, 64));
  const R2 = calcElligatorRistrettoMap(r2);
  return new _RistrettoPoint(R1.add(R2));
}
function edwardsToMontgomeryPub(edwardsPub) {
  return ed255192.utils.toMontgomery(ensureBytes("pub", edwardsPub));
}
function edwardsToMontgomeryPriv(edwardsPriv) {
  return ed255192.utils.toMontgomerySecret(ensureBytes("pub", edwardsPriv));
}
var _0n10, _1n11, _2n7, _3n3, _5n4, _8n6, ed25519_CURVE_p2, ed25519_CURVE2, ED25519_SQRT_M12, Fp2, Fn, ed25519Defaults, ed255192, ed25519ctx, ed25519ph, x25519, ELL2_C1, ELL2_C2, ELL2_C3, ELL2_C1_EDWARDS, ed25519_hasher, SQRT_M1, SQRT_AD_MINUS_ONE, INVSQRT_A_MINUS_D, ONE_MINUS_D_SQ, D_MINUS_ONE_SQ, invertSqrt, MAX_255B, bytes255ToNumberLE, _RistrettoPoint, ristretto255, ristretto255_hasher, ED25519_TORSION_SUBGROUP, edwardsToMontgomery, RistrettoPoint, hashToCurve, encodeToCurve, hashToRistretto255, hash_to_ristretto255;
var init_ed255192 = __esm({
  "../../node_modules/@noble/curves/esm/ed25519.js"() {
    "use strict";
    init_sha22();
    init_utils5();
    init_curve2();
    init_edwards2();
    init_hash_to_curve();
    init_modular2();
    init_montgomery();
    init_utils6();
    _0n10 = /* @__PURE__ */ BigInt(0);
    _1n11 = BigInt(1);
    _2n7 = BigInt(2);
    _3n3 = BigInt(3);
    _5n4 = BigInt(5);
    _8n6 = BigInt(8);
    ed25519_CURVE_p2 = BigInt("0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffed");
    ed25519_CURVE2 = /* @__PURE__ */ (() => ({
      p: ed25519_CURVE_p2,
      n: BigInt("0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3ed"),
      h: _8n6,
      a: BigInt("0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffec"),
      d: BigInt("0x52036cee2b6ffe738cc740797779e89800700a4d4141d8ab75eb4dca135978a3"),
      Gx: BigInt("0x216936d3cd6e53fec0a4e231fdd6dc5c692cc7609525a7b2c9562d608f25d51a"),
      Gy: BigInt("0x6666666666666666666666666666666666666666666666666666666666666658")
    }))();
    ED25519_SQRT_M12 = /* @__PURE__ */ BigInt("19681161376707505956807079304988542015446066515923890162744021073123829784752");
    Fp2 = /* @__PURE__ */ (() => Field2(ed25519_CURVE2.p, { isLE: true }))();
    Fn = /* @__PURE__ */ (() => Field2(ed25519_CURVE2.n, { isLE: true }))();
    ed25519Defaults = /* @__PURE__ */ (() => ({
      ...ed25519_CURVE2,
      Fp: Fp2,
      hash: sha5122,
      adjustScalarBytes: adjustScalarBytes2,
      // dom2
      // Ratio of u to v. Allows us to combine inversion and square root. Uses algo from RFC8032 5.1.3.
      // Constant-time, u/√v
      uvRatio: uvRatio2
    }))();
    ed255192 = /* @__PURE__ */ (() => twistedEdwards(ed25519Defaults))();
    ed25519ctx = /* @__PURE__ */ (() => twistedEdwards({
      ...ed25519Defaults,
      domain: ed25519_domain
    }))();
    ed25519ph = /* @__PURE__ */ (() => twistedEdwards(Object.assign({}, ed25519Defaults, {
      domain: ed25519_domain,
      prehash: sha5122
    })))();
    x25519 = /* @__PURE__ */ (() => {
      const P = Fp2.ORDER;
      return montgomery({
        P,
        type: "x25519",
        powPminus2: (x) => {
          const { pow_p_5_8, b2 } = ed25519_pow_2_252_32(x);
          return mod2(pow22(pow_p_5_8, _3n3, P) * b2, P);
        },
        adjustScalarBytes: adjustScalarBytes2
      });
    })();
    ELL2_C1 = /* @__PURE__ */ (() => (ed25519_CURVE_p2 + _3n3) / _8n6)();
    ELL2_C2 = /* @__PURE__ */ (() => Fp2.pow(_2n7, ELL2_C1))();
    ELL2_C3 = /* @__PURE__ */ (() => Fp2.sqrt(Fp2.neg(Fp2.ONE)))();
    ELL2_C1_EDWARDS = /* @__PURE__ */ (() => FpSqrtEven2(Fp2, Fp2.neg(BigInt(486664))))();
    ed25519_hasher = /* @__PURE__ */ (() => createHasher3(ed255192.Point, (scalars) => map_to_curve_elligator2_edwards25519(scalars[0]), {
      DST: "edwards25519_XMD:SHA-512_ELL2_RO_",
      encodeDST: "edwards25519_XMD:SHA-512_ELL2_NU_",
      p: ed25519_CURVE_p2,
      m: 1,
      k: 128,
      expand: "xmd",
      hash: sha5122
    }))();
    SQRT_M1 = ED25519_SQRT_M12;
    SQRT_AD_MINUS_ONE = /* @__PURE__ */ BigInt("25063068953384623474111414158702152701244531502492656460079210482610430750235");
    INVSQRT_A_MINUS_D = /* @__PURE__ */ BigInt("54469307008909316920995813868745141605393597292927456921205312896311721017578");
    ONE_MINUS_D_SQ = /* @__PURE__ */ BigInt("1159843021668779879193775521855586647937357759715417654439879720876111806838");
    D_MINUS_ONE_SQ = /* @__PURE__ */ BigInt("40440834346308536858101042469323190826248399146238708352240133220865137265952");
    invertSqrt = (number) => uvRatio2(_1n11, number);
    MAX_255B = /* @__PURE__ */ BigInt("0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff");
    bytes255ToNumberLE = (bytes) => ed255192.Point.Fp.create(bytesToNumberLE2(bytes) & MAX_255B);
    _RistrettoPoint = class __RistrettoPoint extends PrimeEdwardsPoint2 {
      constructor(ep) {
        super(ep);
      }
      static fromAffine(ap) {
        return new __RistrettoPoint(ed255192.Point.fromAffine(ap));
      }
      assertSame(other) {
        if (!(other instanceof __RistrettoPoint))
          throw new Error("RistrettoPoint expected");
      }
      init(ep) {
        return new __RistrettoPoint(ep);
      }
      /** @deprecated use `import { ristretto255_hasher } from '@noble/curves/ed25519.js';` */
      static hashToCurve(hex) {
        return ristretto255_map(ensureBytes("ristrettoHash", hex, 64));
      }
      static fromBytes(bytes) {
        abytes4(bytes, 32);
        const { a, d } = ed25519_CURVE2;
        const P = ed25519_CURVE_p2;
        const mod3 = (n) => Fp2.create(n);
        const s = bytes255ToNumberLE(bytes);
        if (!equalBytes2(Fp2.toBytes(s), bytes) || isNegativeLE2(s, P))
          throw new Error("invalid ristretto255 encoding 1");
        const s2 = mod3(s * s);
        const u1 = mod3(_1n11 + a * s2);
        const u2 = mod3(_1n11 - a * s2);
        const u1_2 = mod3(u1 * u1);
        const u2_2 = mod3(u2 * u2);
        const v = mod3(a * d * u1_2 - u2_2);
        const { isValid, value: I } = invertSqrt(mod3(v * u2_2));
        const Dx = mod3(I * u2);
        const Dy = mod3(I * Dx * v);
        let x = mod3((s + s) * Dx);
        if (isNegativeLE2(x, P))
          x = mod3(-x);
        const y = mod3(u1 * Dy);
        const t = mod3(x * y);
        if (!isValid || isNegativeLE2(t, P) || y === _0n10)
          throw new Error("invalid ristretto255 encoding 2");
        return new __RistrettoPoint(new ed255192.Point(x, y, _1n11, t));
      }
      /**
       * Converts ristretto-encoded string to ristretto point.
       * Described in [RFC9496](https://www.rfc-editor.org/rfc/rfc9496#name-decode).
       * @param hex Ristretto-encoded 32 bytes. Not every 32-byte string is valid ristretto encoding
       */
      static fromHex(hex) {
        return __RistrettoPoint.fromBytes(ensureBytes("ristrettoHex", hex, 32));
      }
      static msm(points, scalars) {
        return pippenger(__RistrettoPoint, ed255192.Point.Fn, points, scalars);
      }
      /**
       * Encodes ristretto point to Uint8Array.
       * Described in [RFC9496](https://www.rfc-editor.org/rfc/rfc9496#name-encode).
       */
      toBytes() {
        let { X, Y, Z, T } = this.ep;
        const P = ed25519_CURVE_p2;
        const mod3 = (n) => Fp2.create(n);
        const u1 = mod3(mod3(Z + Y) * mod3(Z - Y));
        const u2 = mod3(X * Y);
        const u2sq = mod3(u2 * u2);
        const { value: invsqrt } = invertSqrt(mod3(u1 * u2sq));
        const D1 = mod3(invsqrt * u1);
        const D2 = mod3(invsqrt * u2);
        const zInv = mod3(D1 * D2 * T);
        let D;
        if (isNegativeLE2(T * zInv, P)) {
          let _x = mod3(Y * SQRT_M1);
          let _y = mod3(X * SQRT_M1);
          X = _x;
          Y = _y;
          D = mod3(D1 * INVSQRT_A_MINUS_D);
        } else {
          D = D2;
        }
        if (isNegativeLE2(X * zInv, P))
          Y = mod3(-Y);
        let s = mod3((Z - Y) * D);
        if (isNegativeLE2(s, P))
          s = mod3(-s);
        return Fp2.toBytes(s);
      }
      /**
       * Compares two Ristretto points.
       * Described in [RFC9496](https://www.rfc-editor.org/rfc/rfc9496#name-equals).
       */
      equals(other) {
        this.assertSame(other);
        const { X: X1, Y: Y1 } = this.ep;
        const { X: X2, Y: Y2 } = other.ep;
        const mod3 = (n) => Fp2.create(n);
        const one = mod3(X1 * Y2) === mod3(Y1 * X2);
        const two = mod3(Y1 * Y2) === mod3(X1 * X2);
        return one || two;
      }
      is0() {
        return this.equals(__RistrettoPoint.ZERO);
      }
    };
    _RistrettoPoint.BASE = /* @__PURE__ */ (() => new _RistrettoPoint(ed255192.Point.BASE))();
    _RistrettoPoint.ZERO = /* @__PURE__ */ (() => new _RistrettoPoint(ed255192.Point.ZERO))();
    _RistrettoPoint.Fp = /* @__PURE__ */ (() => Fp2)();
    _RistrettoPoint.Fn = /* @__PURE__ */ (() => Fn)();
    ristretto255 = { Point: _RistrettoPoint };
    ristretto255_hasher = {
      hashToCurve(msg, options) {
        const DST = options?.DST || "ristretto255_XMD:SHA-512_R255MAP_RO_";
        const xmd = expand_message_xmd(msg, DST, 64, sha5122);
        return ristretto255_map(xmd);
      },
      hashToScalar(msg, options = { DST: _DST_scalar }) {
        const xmd = expand_message_xmd(msg, options.DST, 64, sha5122);
        return Fn.create(bytesToNumberLE2(xmd));
      }
    };
    ED25519_TORSION_SUBGROUP = [
      "0100000000000000000000000000000000000000000000000000000000000000",
      "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a",
      "0000000000000000000000000000000000000000000000000000000000000080",
      "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05",
      "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
      "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85",
      "0000000000000000000000000000000000000000000000000000000000000000",
      "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa"
    ];
    edwardsToMontgomery = edwardsToMontgomeryPub;
    RistrettoPoint = _RistrettoPoint;
    hashToCurve = /* @__PURE__ */ (() => ed25519_hasher.hashToCurve)();
    encodeToCurve = /* @__PURE__ */ (() => ed25519_hasher.encodeToCurve)();
    hashToRistretto255 = /* @__PURE__ */ (() => ristretto255_hasher.hashToCurve)();
    hash_to_ristretto255 = /* @__PURE__ */ (() => ristretto255_hasher.hashToCurve)();
  }
});

// ../../node_modules/@noble/hashes/esm/sha3.js
function keccakP(s, rounds = 24) {
  const B = new Uint32Array(5 * 2);
  for (let round = 24 - rounds; round < 24; round++) {
    for (let x = 0; x < 10; x++)
      B[x] = s[x] ^ s[x + 10] ^ s[x + 20] ^ s[x + 30] ^ s[x + 40];
    for (let x = 0; x < 10; x += 2) {
      const idx1 = (x + 8) % 10;
      const idx0 = (x + 2) % 10;
      const B0 = B[idx0];
      const B1 = B[idx0 + 1];
      const Th = rotlH(B0, B1, 1) ^ B[idx1];
      const Tl = rotlL(B0, B1, 1) ^ B[idx1 + 1];
      for (let y = 0; y < 50; y += 10) {
        s[x + y] ^= Th;
        s[x + y + 1] ^= Tl;
      }
    }
    let curH = s[2];
    let curL = s[3];
    for (let t = 0; t < 24; t++) {
      const shift = SHA3_ROTL[t];
      const Th = rotlH(curH, curL, shift);
      const Tl = rotlL(curH, curL, shift);
      const PI = SHA3_PI[t];
      curH = s[PI];
      curL = s[PI + 1];
      s[PI] = Th;
      s[PI + 1] = Tl;
    }
    for (let y = 0; y < 50; y += 10) {
      for (let x = 0; x < 10; x++)
        B[x] = s[y + x];
      for (let x = 0; x < 10; x++)
        s[y + x] ^= ~B[(x + 2) % 10] & B[(x + 4) % 10];
    }
    s[0] ^= SHA3_IOTA_H[round];
    s[1] ^= SHA3_IOTA_L[round];
  }
  clean3(B);
}
var _0n11, _1n12, _2n8, _7n3, _256n, _0x71n, SHA3_PI, SHA3_ROTL, _SHA3_IOTA, IOTAS, SHA3_IOTA_H, SHA3_IOTA_L, rotlH, rotlL, Keccak, genShake, shake256;
var init_sha3 = __esm({
  "../../node_modules/@noble/hashes/esm/sha3.js"() {
    "use strict";
    init_u642();
    init_utils5();
    _0n11 = BigInt(0);
    _1n12 = BigInt(1);
    _2n8 = BigInt(2);
    _7n3 = BigInt(7);
    _256n = BigInt(256);
    _0x71n = BigInt(113);
    SHA3_PI = [];
    SHA3_ROTL = [];
    _SHA3_IOTA = [];
    for (let round = 0, R = _1n12, x = 1, y = 0; round < 24; round++) {
      [x, y] = [y, (2 * x + 3 * y) % 5];
      SHA3_PI.push(2 * (5 * y + x));
      SHA3_ROTL.push((round + 1) * (round + 2) / 2 % 64);
      let t = _0n11;
      for (let j = 0; j < 7; j++) {
        R = (R << _1n12 ^ (R >> _7n3) * _0x71n) % _256n;
        if (R & _2n8)
          t ^= _1n12 << (_1n12 << /* @__PURE__ */ BigInt(j)) - _1n12;
      }
      _SHA3_IOTA.push(t);
    }
    IOTAS = split2(_SHA3_IOTA, true);
    SHA3_IOTA_H = IOTAS[0];
    SHA3_IOTA_L = IOTAS[1];
    rotlH = (h, l, s) => s > 32 ? rotlBH(h, l, s) : rotlSH(h, l, s);
    rotlL = (h, l, s) => s > 32 ? rotlBL(h, l, s) : rotlSL(h, l, s);
    Keccak = class _Keccak extends Hash {
      // NOTE: we accept arguments in bytes instead of bits here.
      constructor(blockLen, suffix, outputLen, enableXOF = false, rounds = 24) {
        super();
        this.pos = 0;
        this.posOut = 0;
        this.finished = false;
        this.destroyed = false;
        this.enableXOF = false;
        this.blockLen = blockLen;
        this.suffix = suffix;
        this.outputLen = outputLen;
        this.enableXOF = enableXOF;
        this.rounds = rounds;
        anumber5(outputLen);
        if (!(0 < blockLen && blockLen < 200))
          throw new Error("only keccak-f1600 function is supported");
        this.state = new Uint8Array(200);
        this.state32 = u322(this.state);
      }
      clone() {
        return this._cloneInto();
      }
      keccak() {
        swap32IfBE2(this.state32);
        keccakP(this.state32, this.rounds);
        swap32IfBE2(this.state32);
        this.posOut = 0;
        this.pos = 0;
      }
      update(data) {
        aexists3(this);
        data = toBytes(data);
        abytes4(data);
        const { blockLen, state } = this;
        const len = data.length;
        for (let pos = 0; pos < len; ) {
          const take = Math.min(blockLen - this.pos, len - pos);
          for (let i = 0; i < take; i++)
            state[this.pos++] ^= data[pos++];
          if (this.pos === blockLen)
            this.keccak();
        }
        return this;
      }
      finish() {
        if (this.finished)
          return;
        this.finished = true;
        const { state, suffix, pos, blockLen } = this;
        state[pos] ^= suffix;
        if ((suffix & 128) !== 0 && pos === blockLen - 1)
          this.keccak();
        state[blockLen - 1] ^= 128;
        this.keccak();
      }
      writeInto(out) {
        aexists3(this, false);
        abytes4(out);
        this.finish();
        const bufferOut = this.state;
        const { blockLen } = this;
        for (let pos = 0, len = out.length; pos < len; ) {
          if (this.posOut >= blockLen)
            this.keccak();
          const take = Math.min(blockLen - this.posOut, len - pos);
          out.set(bufferOut.subarray(this.posOut, this.posOut + take), pos);
          this.posOut += take;
          pos += take;
        }
        return out;
      }
      xofInto(out) {
        if (!this.enableXOF)
          throw new Error("XOF is not possible for this instance");
        return this.writeInto(out);
      }
      xof(bytes) {
        anumber5(bytes);
        return this.xofInto(new Uint8Array(bytes));
      }
      digestInto(out) {
        aoutput3(out, this);
        if (this.finished)
          throw new Error("digest() was already called");
        this.writeInto(out);
        this.destroy();
        return out;
      }
      digest() {
        return this.digestInto(new Uint8Array(this.outputLen));
      }
      destroy() {
        this.destroyed = true;
        clean3(this.state);
      }
      _cloneInto(to) {
        const { blockLen, suffix, outputLen, rounds, enableXOF } = this;
        to || (to = new _Keccak(blockLen, suffix, outputLen, enableXOF, rounds));
        to.state32.set(this.state32);
        to.pos = this.pos;
        to.posOut = this.posOut;
        to.finished = this.finished;
        to.rounds = rounds;
        to.suffix = suffix;
        to.outputLen = outputLen;
        to.enableXOF = enableXOF;
        to.destroyed = this.destroyed;
        return to;
      }
    };
    genShake = (suffix, blockLen, outputLen) => createXOFer((opts = {}) => new Keccak(blockLen, suffix, opts.dkLen === void 0 ? outputLen : opts.dkLen, true));
    shake256 = /* @__PURE__ */ (() => genShake(31, 136, 256 / 8))();
  }
});

// ../../node_modules/@noble/curves/esm/ed448.js
var ed448_exports = {};
__export(ed448_exports, {
  DecafPoint: () => DecafPoint,
  E448: () => E448,
  ED448_TORSION_SUBGROUP: () => ED448_TORSION_SUBGROUP,
  decaf448: () => decaf448,
  decaf448_hasher: () => decaf448_hasher,
  ed448: () => ed448,
  ed448_hasher: () => ed448_hasher,
  ed448ph: () => ed448ph,
  edwardsToMontgomery: () => edwardsToMontgomery2,
  edwardsToMontgomeryPub: () => edwardsToMontgomeryPub2,
  encodeToCurve: () => encodeToCurve2,
  hashToCurve: () => hashToCurve2,
  hashToDecaf448: () => hashToDecaf448,
  hash_to_decaf448: () => hash_to_decaf448,
  x448: () => x448
});
function ed448_pow_Pminus3div4(x) {
  const P = ed448_CURVE.p;
  const b2 = x * x * x % P;
  const b3 = b2 * b2 * x % P;
  const b6 = pow22(b3, _3n4, P) * b3 % P;
  const b9 = pow22(b6, _3n4, P) * b3 % P;
  const b11 = pow22(b9, _2n9, P) * b2 % P;
  const b22 = pow22(b11, _11n, P) * b11 % P;
  const b44 = pow22(b22, _22n, P) * b22 % P;
  const b88 = pow22(b44, _44n, P) * b44 % P;
  const b176 = pow22(b88, _88n, P) * b88 % P;
  const b220 = pow22(b176, _44n, P) * b44 % P;
  const b222 = pow22(b220, _2n9, P) * b2 % P;
  const b223 = pow22(b222, _1n13, P) * x % P;
  return pow22(b223, _223n, P) * b222 % P;
}
function adjustScalarBytes3(bytes) {
  bytes[0] &= 252;
  bytes[55] |= 128;
  bytes[56] = 0;
  return bytes;
}
function uvRatio3(u, v) {
  const P = ed448_CURVE.p;
  const u2v = mod2(u * u * v, P);
  const u3v = mod2(u2v * u, P);
  const u5v3 = mod2(u3v * u2v * v, P);
  const root3 = ed448_pow_Pminus3div4(u5v3);
  const x = mod2(u3v * root3, P);
  const x2 = mod2(x * x, P);
  return { isValid: mod2(x2 * v, P) === u, value: x };
}
function dom4(data, ctx, phflag) {
  if (ctx.length > 255)
    throw new Error("context must be smaller than 255, got: " + ctx.length);
  return concatBytes3(asciiToBytes("SigEd448"), new Uint8Array([phflag ? 1 : 0, ctx.length]), ctx, data);
}
function map_to_curve_elligator2_curve448(u) {
  let tv1 = Fp3.sqr(u);
  let e1 = Fp3.eql(tv1, Fp3.ONE);
  tv1 = Fp3.cmov(tv1, Fp3.ZERO, e1);
  let xd = Fp3.sub(Fp3.ONE, tv1);
  let x1n = Fp3.neg(ELL2_J);
  let tv2 = Fp3.sqr(xd);
  let gxd = Fp3.mul(tv2, xd);
  let gx1 = Fp3.mul(tv1, Fp3.neg(ELL2_J));
  gx1 = Fp3.mul(gx1, x1n);
  gx1 = Fp3.add(gx1, tv2);
  gx1 = Fp3.mul(gx1, x1n);
  let tv3 = Fp3.sqr(gxd);
  tv2 = Fp3.mul(gx1, gxd);
  tv3 = Fp3.mul(tv3, tv2);
  let y1 = Fp3.pow(tv3, ELL2_C12);
  y1 = Fp3.mul(y1, tv2);
  let x2n = Fp3.mul(x1n, Fp3.neg(tv1));
  let y2 = Fp3.mul(y1, u);
  y2 = Fp3.cmov(y2, Fp3.ZERO, e1);
  tv2 = Fp3.sqr(y1);
  tv2 = Fp3.mul(tv2, gxd);
  let e2 = Fp3.eql(tv2, gx1);
  let xn = Fp3.cmov(x2n, x1n, e2);
  let y = Fp3.cmov(y2, y1, e2);
  let e3 = Fp3.isOdd(y);
  y = Fp3.cmov(y, Fp3.neg(y), e2 !== e3);
  return { xn, xd, yn: y, yd: Fp3.ONE };
}
function map_to_curve_elligator2_edwards448(u) {
  let { xn, xd, yn, yd } = map_to_curve_elligator2_curve448(u);
  let xn2 = Fp3.sqr(xn);
  let xd2 = Fp3.sqr(xd);
  let xd4 = Fp3.sqr(xd2);
  let yn2 = Fp3.sqr(yn);
  let yd2 = Fp3.sqr(yd);
  let xEn = Fp3.sub(xn2, xd2);
  let tv2 = Fp3.sub(xEn, xd2);
  xEn = Fp3.mul(xEn, xd2);
  xEn = Fp3.mul(xEn, yd);
  xEn = Fp3.mul(xEn, yn);
  xEn = Fp3.mul(xEn, _4n5);
  tv2 = Fp3.mul(tv2, xn2);
  tv2 = Fp3.mul(tv2, yd2);
  let tv3 = Fp3.mul(yn2, _4n5);
  let tv1 = Fp3.add(tv3, yd2);
  tv1 = Fp3.mul(tv1, xd4);
  let xEd = Fp3.add(tv1, tv2);
  tv2 = Fp3.mul(tv2, xn);
  let tv4 = Fp3.mul(xn, xd4);
  let yEn = Fp3.sub(tv3, yd2);
  yEn = Fp3.mul(yEn, tv4);
  yEn = Fp3.sub(yEn, tv2);
  tv1 = Fp3.add(xn2, xd2);
  tv1 = Fp3.mul(tv1, xd2);
  tv1 = Fp3.mul(tv1, xd);
  tv1 = Fp3.mul(tv1, yn2);
  tv1 = Fp3.mul(tv1, BigInt(-2));
  let yEd = Fp3.add(tv2, tv1);
  tv4 = Fp3.mul(tv4, yd2);
  yEd = Fp3.add(yEd, tv4);
  tv1 = Fp3.mul(xEd, yEd);
  let e = Fp3.eql(tv1, Fp3.ZERO);
  xEn = Fp3.cmov(xEn, Fp3.ZERO, e);
  xEd = Fp3.cmov(xEd, Fp3.ONE, e);
  yEn = Fp3.cmov(yEn, Fp3.ONE, e);
  yEd = Fp3.cmov(yEd, Fp3.ONE, e);
  const inv = FpInvertBatch2(Fp3, [xEd, yEd], true);
  return { x: Fp3.mul(xEn, inv[0]), y: Fp3.mul(yEn, inv[1]) };
}
function calcElligatorDecafMap(r0) {
  const { d } = ed448_CURVE;
  const P = Fp3.ORDER;
  const mod3 = (n) => Fp3.create(n);
  const r = mod3(-(r0 * r0));
  const u0 = mod3(d * (r - _1n13));
  const u1 = mod3((u0 + _1n13) * (u0 - r));
  const { isValid: was_square, value: v } = uvRatio3(ONE_MINUS_TWO_D, mod3((r + _1n13) * u1));
  let v_prime = v;
  if (!was_square)
    v_prime = mod3(r0 * v);
  let sgn = _1n13;
  if (!was_square)
    sgn = mod3(-_1n13);
  const s = mod3(v_prime * (r + _1n13));
  let s_abs = s;
  if (isNegativeLE2(s, P))
    s_abs = mod3(-s);
  const s2 = s * s;
  const W0 = mod3(s_abs * _2n9);
  const W1 = mod3(s2 + _1n13);
  const W2 = mod3(s2 - _1n13);
  const W3 = mod3(v_prime * s * (r - _1n13) * ONE_MINUS_TWO_D + sgn);
  return new ed448.Point(mod3(W0 * W3), mod3(W2 * W1), mod3(W1 * W3), mod3(W0 * W2));
}
function decaf448_map(bytes) {
  abytes4(bytes, 112);
  const skipValidation = true;
  const r1 = Fp448.create(Fp448.fromBytes(bytes.subarray(0, 56), skipValidation));
  const R1 = calcElligatorDecafMap(r1);
  const r2 = Fp448.create(Fp448.fromBytes(bytes.subarray(56, 112), skipValidation));
  const R2 = calcElligatorDecafMap(r2);
  return new _DecafPoint(R1.add(R2));
}
function edwardsToMontgomeryPub2(edwardsPub) {
  return ed448.utils.toMontgomery(ensureBytes("pub", edwardsPub));
}
var ed448_CURVE, E448_CURVE, shake256_114, shake256_64, _1n13, _2n9, _3n4, _4n5, _11n, _22n, _44n, _88n, _223n, Fp3, Fn2, Fp448, Fn448, ED448_DEF, ed448, ed448ph, E448, x448, ELL2_C12, ELL2_J, ed448_hasher, ONE_MINUS_D, ONE_MINUS_TWO_D, SQRT_MINUS_D, INVSQRT_MINUS_D, invertSqrt2, _DecafPoint, decaf448, decaf448_hasher, ED448_TORSION_SUBGROUP, DecafPoint, hashToCurve2, encodeToCurve2, hashToDecaf448, hash_to_decaf448, edwardsToMontgomery2;
var init_ed448 = __esm({
  "../../node_modules/@noble/curves/esm/ed448.js"() {
    "use strict";
    init_sha3();
    init_utils5();
    init_curve2();
    init_edwards2();
    init_hash_to_curve();
    init_modular2();
    init_montgomery();
    init_utils6();
    ed448_CURVE = {
      p: BigInt("0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffffffffffffffffffffffffffffffffffffffffffffffffffff"),
      n: BigInt("0x3fffffffffffffffffffffffffffffffffffffffffffffffffffffff7cca23e9c44edb49aed63690216cc2728dc58f552378c292ab5844f3"),
      h: BigInt(4),
      a: BigInt(1),
      d: BigInt("0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffffffffffffffffffffffffffffffffffffffffffffffff6756"),
      Gx: BigInt("0x4f1970c66bed0ded221d15a622bf36da9e146570470f1767ea6de324a3d3a46412ae1af72ab66511433b80e18b00938e2626a82bc70cc05e"),
      Gy: BigInt("0x693f46716eb6bc248876203756c9c7624bea73736ca3984087789c1e05a0c2d73ad3ff1ce67c39c4fdbd132c4ed7c8ad9808795bf230fa14")
    };
    E448_CURVE = Object.assign({}, ed448_CURVE, {
      d: BigInt("0xd78b4bdc7f0daf19f24f38c29373a2ccad46157242a50f37809b1da3412a12e79ccc9c81264cfe9ad080997058fb61c4243cc32dbaa156b9"),
      Gx: BigInt("0x79a70b2b70400553ae7c9df416c792c61128751ac92969240c25a07d728bdc93e21f7787ed6972249de732f38496cd11698713093e9c04fc"),
      Gy: BigInt("0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffff80000000000000000000000000000000000000000000000000000001")
    });
    shake256_114 = /* @__PURE__ */ createHasher2(() => shake256.create({ dkLen: 114 }));
    shake256_64 = /* @__PURE__ */ createHasher2(() => shake256.create({ dkLen: 64 }));
    _1n13 = BigInt(1);
    _2n9 = BigInt(2);
    _3n4 = BigInt(3);
    _4n5 = BigInt(4);
    _11n = BigInt(11);
    _22n = BigInt(22);
    _44n = BigInt(44);
    _88n = BigInt(88);
    _223n = BigInt(223);
    Fp3 = /* @__PURE__ */ (() => Field2(ed448_CURVE.p, { BITS: 456, isLE: true }))();
    Fn2 = /* @__PURE__ */ (() => Field2(ed448_CURVE.n, { BITS: 456, isLE: true }))();
    Fp448 = /* @__PURE__ */ (() => Field2(ed448_CURVE.p, { BITS: 448, isLE: true }))();
    Fn448 = /* @__PURE__ */ (() => Field2(ed448_CURVE.n, { BITS: 448, isLE: true }))();
    ED448_DEF = /* @__PURE__ */ (() => ({
      ...ed448_CURVE,
      Fp: Fp3,
      Fn: Fn2,
      nBitLength: Fn2.BITS,
      hash: shake256_114,
      adjustScalarBytes: adjustScalarBytes3,
      domain: dom4,
      uvRatio: uvRatio3
    }))();
    ed448 = twistedEdwards(ED448_DEF);
    ed448ph = /* @__PURE__ */ (() => twistedEdwards({
      ...ED448_DEF,
      prehash: shake256_64
    }))();
    E448 = edwards2(E448_CURVE);
    x448 = /* @__PURE__ */ (() => {
      const P = ed448_CURVE.p;
      return montgomery({
        P,
        type: "x448",
        powPminus2: (x) => {
          const Pminus3div4 = ed448_pow_Pminus3div4(x);
          const Pminus3 = pow22(Pminus3div4, _2n9, P);
          return mod2(Pminus3 * x, P);
        },
        adjustScalarBytes: adjustScalarBytes3
      });
    })();
    ELL2_C12 = /* @__PURE__ */ (() => (Fp3.ORDER - BigInt(3)) / BigInt(4))();
    ELL2_J = /* @__PURE__ */ BigInt(156326);
    ed448_hasher = /* @__PURE__ */ (() => createHasher3(ed448.Point, (scalars) => map_to_curve_elligator2_edwards448(scalars[0]), {
      DST: "edwards448_XOF:SHAKE256_ELL2_RO_",
      encodeDST: "edwards448_XOF:SHAKE256_ELL2_NU_",
      p: Fp3.ORDER,
      m: 1,
      k: 224,
      expand: "xof",
      hash: shake256
    }))();
    ONE_MINUS_D = /* @__PURE__ */ BigInt("39082");
    ONE_MINUS_TWO_D = /* @__PURE__ */ BigInt("78163");
    SQRT_MINUS_D = /* @__PURE__ */ BigInt("98944233647732219769177004876929019128417576295529901074099889598043702116001257856802131563896515373927712232092845883226922417596214");
    INVSQRT_MINUS_D = /* @__PURE__ */ BigInt("315019913931389607337177038330951043522456072897266928557328499619017160722351061360252776265186336876723201881398623946864393857820716");
    invertSqrt2 = (number) => uvRatio3(_1n13, number);
    _DecafPoint = class __DecafPoint extends PrimeEdwardsPoint2 {
      constructor(ep) {
        super(ep);
      }
      static fromAffine(ap) {
        return new __DecafPoint(ed448.Point.fromAffine(ap));
      }
      assertSame(other) {
        if (!(other instanceof __DecafPoint))
          throw new Error("DecafPoint expected");
      }
      init(ep) {
        return new __DecafPoint(ep);
      }
      /** @deprecated use `import { decaf448_hasher } from '@noble/curves/ed448.js';` */
      static hashToCurve(hex) {
        return decaf448_map(ensureBytes("decafHash", hex, 112));
      }
      static fromBytes(bytes) {
        abytes4(bytes, 56);
        const { d } = ed448_CURVE;
        const P = Fp3.ORDER;
        const mod3 = (n) => Fp448.create(n);
        const s = Fp448.fromBytes(bytes);
        if (!equalBytes2(Fn448.toBytes(s), bytes) || isNegativeLE2(s, P))
          throw new Error("invalid decaf448 encoding 1");
        const s2 = mod3(s * s);
        const u1 = mod3(_1n13 + s2);
        const u1sq = mod3(u1 * u1);
        const u2 = mod3(u1sq - _4n5 * d * s2);
        const { isValid, value: invsqrt } = invertSqrt2(mod3(u2 * u1sq));
        let u3 = mod3((s + s) * invsqrt * u1 * SQRT_MINUS_D);
        if (isNegativeLE2(u3, P))
          u3 = mod3(-u3);
        const x = mod3(u3 * invsqrt * u2 * INVSQRT_MINUS_D);
        const y = mod3((_1n13 - s2) * invsqrt * u1);
        const t = mod3(x * y);
        if (!isValid)
          throw new Error("invalid decaf448 encoding 2");
        return new __DecafPoint(new ed448.Point(x, y, _1n13, t));
      }
      /**
       * Converts decaf-encoded string to decaf point.
       * Described in [RFC9496](https://www.rfc-editor.org/rfc/rfc9496#name-decode-2).
       * @param hex Decaf-encoded 56 bytes. Not every 56-byte string is valid decaf encoding
       */
      static fromHex(hex) {
        return __DecafPoint.fromBytes(ensureBytes("decafHex", hex, 56));
      }
      /** @deprecated use `import { pippenger } from '@noble/curves/abstract/curve.js';` */
      static msm(points, scalars) {
        return pippenger(__DecafPoint, Fn2, points, scalars);
      }
      /**
       * Encodes decaf point to Uint8Array.
       * Described in [RFC9496](https://www.rfc-editor.org/rfc/rfc9496#name-encode-2).
       */
      toBytes() {
        const { X, Z, T } = this.ep;
        const P = Fp3.ORDER;
        const mod3 = (n) => Fp3.create(n);
        const u1 = mod3(mod3(X + T) * mod3(X - T));
        const x2 = mod3(X * X);
        const { value: invsqrt } = invertSqrt2(mod3(u1 * ONE_MINUS_D * x2));
        let ratio = mod3(invsqrt * u1 * SQRT_MINUS_D);
        if (isNegativeLE2(ratio, P))
          ratio = mod3(-ratio);
        const u2 = mod3(INVSQRT_MINUS_D * ratio * Z - T);
        let s = mod3(ONE_MINUS_D * invsqrt * X * u2);
        if (isNegativeLE2(s, P))
          s = mod3(-s);
        return Fn448.toBytes(s);
      }
      /**
       * Compare one point to another.
       * Described in [RFC9496](https://www.rfc-editor.org/rfc/rfc9496#name-equals-2).
       */
      equals(other) {
        this.assertSame(other);
        const { X: X1, Y: Y1 } = this.ep;
        const { X: X2, Y: Y2 } = other.ep;
        return Fp3.create(X1 * Y2) === Fp3.create(Y1 * X2);
      }
      is0() {
        return this.equals(__DecafPoint.ZERO);
      }
    };
    _DecafPoint.BASE = /* @__PURE__ */ (() => new _DecafPoint(ed448.Point.BASE).multiplyUnsafe(_2n9))();
    _DecafPoint.ZERO = /* @__PURE__ */ (() => new _DecafPoint(ed448.Point.ZERO))();
    _DecafPoint.Fp = /* @__PURE__ */ (() => Fp448)();
    _DecafPoint.Fn = /* @__PURE__ */ (() => Fn448)();
    decaf448 = { Point: _DecafPoint };
    decaf448_hasher = {
      hashToCurve(msg, options) {
        const DST = options?.DST || "decaf448_XOF:SHAKE256_D448MAP_RO_";
        return decaf448_map(expand_message_xof(msg, DST, 112, 224, shake256));
      },
      // Warning: has big modulo bias of 2^-64.
      // RFC is invalid. RFC says "use 64-byte xof", while for 2^-112 bias
      // it must use 84-byte xof (56+56/2), not 64.
      hashToScalar(msg, options = { DST: _DST_scalar }) {
        const xof = expand_message_xof(msg, options.DST, 64, 256, shake256);
        return Fn448.create(bytesToNumberLE2(xof));
      }
    };
    ED448_TORSION_SUBGROUP = [
      "010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
      "fefffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffffffffffffffffffffffffffffffffffffffffffffffffff00",
      "000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
      "000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000080"
    ];
    DecafPoint = _DecafPoint;
    hashToCurve2 = /* @__PURE__ */ (() => ed448_hasher.hashToCurve)();
    encodeToCurve2 = /* @__PURE__ */ (() => ed448_hasher.encodeToCurve)();
    hashToDecaf448 = /* @__PURE__ */ (() => decaf448_hasher.hashToCurve)();
    hash_to_decaf448 = /* @__PURE__ */ (() => decaf448_hasher.hashToCurve)();
    edwardsToMontgomery2 = edwardsToMontgomeryPub2;
  }
});

// ../../node_modules/@noble/hashes/esm/hmac.js
var HMAC, hmac;
var init_hmac = __esm({
  "../../node_modules/@noble/hashes/esm/hmac.js"() {
    "use strict";
    init_utils5();
    HMAC = class extends Hash {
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
        clean3(pad);
      }
      update(buf) {
        aexists3(this);
        this.iHash.update(buf);
        return this;
      }
      digestInto(out) {
        aexists3(this);
        abytes4(out, this.outputLen);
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
    hmac = (hash, key, message) => new HMAC(hash, key).update(message).digest();
    hmac.create = (hash, key) => new HMAC(hash, key);
  }
});

// ../../node_modules/@noble/curves/esm/abstract/weierstrass.js
function _splitEndoScalar(k, basis, n) {
  const [[a1, b1], [a2, b2]] = basis;
  const c1 = divNearest(b2 * k, n);
  const c2 = divNearest(-b1 * k, n);
  let k1 = k - c1 * a1 - c2 * a2;
  let k2 = -c1 * b1 - c2 * b2;
  const k1neg = k1 < _0n12;
  const k2neg = k2 < _0n12;
  if (k1neg)
    k1 = -k1;
  if (k2neg)
    k2 = -k2;
  const MAX_NUM = bitMask2(Math.ceil(bitLen2(n) / 2)) + _1n14;
  if (k1 < _0n12 || k1 >= MAX_NUM || k2 < _0n12 || k2 >= MAX_NUM) {
    throw new Error("splitScalar (endomorphism): failed, k=" + k);
  }
  return { k1neg, k1, k2neg, k2 };
}
function validateSigFormat(format) {
  if (!["compact", "recovered", "der"].includes(format))
    throw new Error('Signature format must be "compact", "recovered", or "der"');
  return format;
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
function _normFnElement(Fn3, key) {
  const { BYTES: expected2 } = Fn3;
  let num;
  if (typeof key === "bigint") {
    num = key;
  } else {
    let bytes = ensureBytes("private key", key);
    try {
      num = Fn3.fromBytes(bytes);
    } catch (error) {
      throw new Error(`invalid private key: expected ui8a of size ${expected2}, got ${typeof key}`);
    }
  }
  if (!Fn3.isValidNot0(num))
    throw new Error("invalid private key: out of range [1..N-1]");
  return num;
}
function weierstrassN(params, extraOpts = {}) {
  const validated = _createCurveFields("weierstrass", params, extraOpts);
  const { Fp: Fp4, Fn: Fn3 } = validated;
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
    if (!Fp4.is0(CURVE.a) || typeof endo.beta !== "bigint" || !Array.isArray(endo.basises)) {
      throw new Error('invalid endo: expected "beta": bigint and "basises": array');
    }
  }
  const lengths = getWLengths(Fp4, Fn3);
  function assertCompressionIsSupported() {
    if (!Fp4.isOdd)
      throw new Error("compression is not supported: Field does not have .isOdd()");
  }
  function pointToBytes(_c, point, isCompressed) {
    const { x, y } = point.toAffine();
    const bx = Fp4.toBytes(x);
    _abool2(isCompressed, "isCompressed");
    if (isCompressed) {
      assertCompressionIsSupported();
      const hasEvenY = !Fp4.isOdd(y);
      return concatBytes3(pprefix(hasEvenY), bx);
    } else {
      return concatBytes3(Uint8Array.of(4), bx, Fp4.toBytes(y));
    }
  }
  function pointFromBytes(bytes) {
    _abytes2(bytes, void 0, "Point");
    const { publicKey: comp, publicKeyUncompressed: uncomp } = lengths;
    const length = bytes.length;
    const head = bytes[0];
    const tail = bytes.subarray(1);
    if (length === comp && (head === 2 || head === 3)) {
      const x = Fp4.fromBytes(tail);
      if (!Fp4.isValid(x))
        throw new Error("bad point: is not on curve, wrong x");
      const y2 = weierstrassEquation(x);
      let y;
      try {
        y = Fp4.sqrt(y2);
      } catch (sqrtError) {
        const err = sqrtError instanceof Error ? ": " + sqrtError.message : "";
        throw new Error("bad point: is not on curve, sqrt error" + err);
      }
      assertCompressionIsSupported();
      const isYOdd = Fp4.isOdd(y);
      const isHeadOdd = (head & 1) === 1;
      if (isHeadOdd !== isYOdd)
        y = Fp4.neg(y);
      return { x, y };
    } else if (length === uncomp && head === 4) {
      const L = Fp4.BYTES;
      const x = Fp4.fromBytes(tail.subarray(0, L));
      const y = Fp4.fromBytes(tail.subarray(L, L * 2));
      if (!isValidXY(x, y))
        throw new Error("bad point: is not on curve");
      return { x, y };
    } else {
      throw new Error(`bad point: got length ${length}, expected compressed=${comp} or uncompressed=${uncomp}`);
    }
  }
  const encodePoint = extraOpts.toBytes || pointToBytes;
  const decodePoint = extraOpts.fromBytes || pointFromBytes;
  function weierstrassEquation(x) {
    const x2 = Fp4.sqr(x);
    const x3 = Fp4.mul(x2, x);
    return Fp4.add(Fp4.add(x3, Fp4.mul(x, CURVE.a)), CURVE.b);
  }
  function isValidXY(x, y) {
    const left2 = Fp4.sqr(y);
    const right2 = weierstrassEquation(x);
    return Fp4.eql(left2, right2);
  }
  if (!isValidXY(CURVE.Gx, CURVE.Gy))
    throw new Error("bad curve params: generator point");
  const _4a3 = Fp4.mul(Fp4.pow(CURVE.a, _3n5), _4n6);
  const _27b2 = Fp4.mul(Fp4.sqr(CURVE.b), BigInt(27));
  if (Fp4.is0(Fp4.add(_4a3, _27b2)))
    throw new Error("bad curve params: a or b");
  function acoord(title, n, banZero = false) {
    if (!Fp4.isValid(n) || banZero && Fp4.is0(n))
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
    return _splitEndoScalar(k, endo.basises, Fn3.ORDER);
  }
  const toAffineMemo = memoized((p, iz) => {
    const { X, Y, Z } = p;
    if (Fp4.eql(Z, Fp4.ONE))
      return { x: X, y: Y };
    const is0 = p.is0();
    if (iz == null)
      iz = is0 ? Fp4.ONE : Fp4.inv(Z);
    const x = Fp4.mul(X, iz);
    const y = Fp4.mul(Y, iz);
    const zz = Fp4.mul(Z, iz);
    if (is0)
      return { x: Fp4.ZERO, y: Fp4.ZERO };
    if (!Fp4.eql(zz, Fp4.ONE))
      throw new Error("invZ was invalid");
    return { x, y };
  });
  const assertValidMemo = memoized((p) => {
    if (p.is0()) {
      if (extraOpts.allowInfinityPoint && !Fp4.is0(p.Y))
        return;
      throw new Error("bad point: ZERO");
    }
    const { x, y } = p.toAffine();
    if (!Fp4.isValid(x) || !Fp4.isValid(y))
      throw new Error("bad point: x or y not field elements");
    if (!isValidXY(x, y))
      throw new Error("bad point: equation left != right");
    if (!p.isTorsionFree())
      throw new Error("bad point: not in prime-order subgroup");
    return true;
  });
  function finishEndo(endoBeta, k1p, k2p, k1neg, k2neg) {
    k2p = new Point(Fp4.mul(k2p.X, endoBeta), k2p.Y, k2p.Z);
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
      if (!p || !Fp4.isValid(x) || !Fp4.isValid(y))
        throw new Error("invalid affine point");
      if (p instanceof Point)
        throw new Error("projective point not allowed");
      if (Fp4.is0(x) && Fp4.is0(y))
        return Point.ZERO;
      return new Point(x, y, Fp4.ONE);
    }
    static fromBytes(bytes) {
      const P = Point.fromAffine(decodePoint(_abytes2(bytes, void 0, "point")));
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
        this.multiply(_3n5);
      return this;
    }
    // TODO: return `this`
    /** A point on curve is valid if it conforms to equation. */
    assertValidity() {
      assertValidMemo(this);
    }
    hasEvenY() {
      const { y } = this.toAffine();
      if (!Fp4.isOdd)
        throw new Error("Field doesn't support isOdd");
      return !Fp4.isOdd(y);
    }
    /** Compare one point to another. */
    equals(other) {
      aprjpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      const U1 = Fp4.eql(Fp4.mul(X1, Z2), Fp4.mul(X2, Z1));
      const U2 = Fp4.eql(Fp4.mul(Y1, Z2), Fp4.mul(Y2, Z1));
      return U1 && U2;
    }
    /** Flips point to one corresponding to (x, -y) in Affine coordinates. */
    negate() {
      return new Point(this.X, Fp4.neg(this.Y), this.Z);
    }
    // Renes-Costello-Batina exception-free doubling formula.
    // There is 30% faster Jacobian formula, but it is not complete.
    // https://eprint.iacr.org/2015/1060, algorithm 3
    // Cost: 8M + 3S + 3*a + 2*b3 + 15add.
    double() {
      const { a, b } = CURVE;
      const b3 = Fp4.mul(b, _3n5);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      let X3 = Fp4.ZERO, Y3 = Fp4.ZERO, Z3 = Fp4.ZERO;
      let t0 = Fp4.mul(X1, X1);
      let t1 = Fp4.mul(Y1, Y1);
      let t2 = Fp4.mul(Z1, Z1);
      let t3 = Fp4.mul(X1, Y1);
      t3 = Fp4.add(t3, t3);
      Z3 = Fp4.mul(X1, Z1);
      Z3 = Fp4.add(Z3, Z3);
      X3 = Fp4.mul(a, Z3);
      Y3 = Fp4.mul(b3, t2);
      Y3 = Fp4.add(X3, Y3);
      X3 = Fp4.sub(t1, Y3);
      Y3 = Fp4.add(t1, Y3);
      Y3 = Fp4.mul(X3, Y3);
      X3 = Fp4.mul(t3, X3);
      Z3 = Fp4.mul(b3, Z3);
      t2 = Fp4.mul(a, t2);
      t3 = Fp4.sub(t0, t2);
      t3 = Fp4.mul(a, t3);
      t3 = Fp4.add(t3, Z3);
      Z3 = Fp4.add(t0, t0);
      t0 = Fp4.add(Z3, t0);
      t0 = Fp4.add(t0, t2);
      t0 = Fp4.mul(t0, t3);
      Y3 = Fp4.add(Y3, t0);
      t2 = Fp4.mul(Y1, Z1);
      t2 = Fp4.add(t2, t2);
      t0 = Fp4.mul(t2, t3);
      X3 = Fp4.sub(X3, t0);
      Z3 = Fp4.mul(t2, t1);
      Z3 = Fp4.add(Z3, Z3);
      Z3 = Fp4.add(Z3, Z3);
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
      let X3 = Fp4.ZERO, Y3 = Fp4.ZERO, Z3 = Fp4.ZERO;
      const a = CURVE.a;
      const b3 = Fp4.mul(CURVE.b, _3n5);
      let t0 = Fp4.mul(X1, X2);
      let t1 = Fp4.mul(Y1, Y2);
      let t2 = Fp4.mul(Z1, Z2);
      let t3 = Fp4.add(X1, Y1);
      let t4 = Fp4.add(X2, Y2);
      t3 = Fp4.mul(t3, t4);
      t4 = Fp4.add(t0, t1);
      t3 = Fp4.sub(t3, t4);
      t4 = Fp4.add(X1, Z1);
      let t5 = Fp4.add(X2, Z2);
      t4 = Fp4.mul(t4, t5);
      t5 = Fp4.add(t0, t2);
      t4 = Fp4.sub(t4, t5);
      t5 = Fp4.add(Y1, Z1);
      X3 = Fp4.add(Y2, Z2);
      t5 = Fp4.mul(t5, X3);
      X3 = Fp4.add(t1, t2);
      t5 = Fp4.sub(t5, X3);
      Z3 = Fp4.mul(a, t4);
      X3 = Fp4.mul(b3, t2);
      Z3 = Fp4.add(X3, Z3);
      X3 = Fp4.sub(t1, Z3);
      Z3 = Fp4.add(t1, Z3);
      Y3 = Fp4.mul(X3, Z3);
      t1 = Fp4.add(t0, t0);
      t1 = Fp4.add(t1, t0);
      t2 = Fp4.mul(a, t2);
      t4 = Fp4.mul(b3, t4);
      t1 = Fp4.add(t1, t2);
      t2 = Fp4.sub(t0, t2);
      t2 = Fp4.mul(a, t2);
      t4 = Fp4.add(t4, t2);
      t0 = Fp4.mul(t1, t4);
      Y3 = Fp4.add(Y3, t0);
      t0 = Fp4.mul(t5, t4);
      X3 = Fp4.mul(t3, X3);
      X3 = Fp4.sub(X3, t0);
      t0 = Fp4.mul(t3, t1);
      Z3 = Fp4.mul(t5, Z3);
      Z3 = Fp4.add(Z3, t0);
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
      if (!Fn3.isValidNot0(scalar))
        throw new Error("invalid scalar: out of range");
      let point, fake;
      const mul = (n) => wnaf.cached(this, n, (p) => normalizeZ2(Point, p));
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
      return normalizeZ2(Point, [point, fake])[0];
    }
    /**
     * Non-constant-time multiplication. Uses double-and-add algorithm.
     * It's faster, but should only be used when you don't care about
     * an exposed secret key e.g. sig verification, which works over *public* keys.
     */
    multiplyUnsafe(sc) {
      const { endo: endo2 } = extraOpts;
      const p = this;
      if (!Fn3.isValid(sc))
        throw new Error("invalid scalar: out of range");
      if (sc === _0n12 || p.is0())
        return Point.ZERO;
      if (sc === _1n14)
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
      if (cofactor === _1n14)
        return true;
      if (isTorsionFree)
        return isTorsionFree(Point, this);
      return wnaf.unsafe(this, CURVE_ORDER).is0();
    }
    clearCofactor() {
      const { clearCofactor } = extraOpts;
      if (cofactor === _1n14)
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
      return bytesToHex3(this.toBytes(isCompressed));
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
      return normalizeZ2(Point, points);
    }
    static msm(points, scalars) {
      return pippenger(Point, Fn3, points, scalars);
    }
    static fromPrivateKey(privateKey) {
      return Point.BASE.multiply(_normFnElement(Fn3, privateKey));
    }
  }
  Point.BASE = new Point(CURVE.Gx, CURVE.Gy, Fp4.ONE);
  Point.ZERO = new Point(Fp4.ZERO, Fp4.ONE, Fp4.ZERO);
  Point.Fp = Fp4;
  Point.Fn = Fn3;
  const bits = Fn3.BITS;
  const wnaf = new wNAF(Point, extraOpts.endo ? Math.ceil(bits / 2) : bits);
  Point.BASE.precompute(8);
  return Point;
}
function pprefix(hasEvenY) {
  return Uint8Array.of(hasEvenY ? 2 : 3);
}
function SWUFpSqrtRatio(Fp4, Z) {
  const q = Fp4.ORDER;
  let l = _0n12;
  for (let o = q - _1n14; o % _2n10 === _0n12; o /= _2n10)
    l += _1n14;
  const c1 = l;
  const _2n_pow_c1_1 = _2n10 << c1 - _1n14 - _1n14;
  const _2n_pow_c1 = _2n_pow_c1_1 * _2n10;
  const c2 = (q - _1n14) / _2n_pow_c1;
  const c3 = (c2 - _1n14) / _2n10;
  const c4 = _2n_pow_c1 - _1n14;
  const c5 = _2n_pow_c1_1;
  const c6 = Fp4.pow(Z, c2);
  const c7 = Fp4.pow(Z, (c2 + _1n14) / _2n10);
  let sqrtRatio = (u, v) => {
    let tv1 = c6;
    let tv2 = Fp4.pow(v, c4);
    let tv3 = Fp4.sqr(tv2);
    tv3 = Fp4.mul(tv3, v);
    let tv5 = Fp4.mul(u, tv3);
    tv5 = Fp4.pow(tv5, c3);
    tv5 = Fp4.mul(tv5, tv2);
    tv2 = Fp4.mul(tv5, v);
    tv3 = Fp4.mul(tv5, u);
    let tv4 = Fp4.mul(tv3, tv2);
    tv5 = Fp4.pow(tv4, c5);
    let isQR = Fp4.eql(tv5, Fp4.ONE);
    tv2 = Fp4.mul(tv3, c7);
    tv5 = Fp4.mul(tv4, tv1);
    tv3 = Fp4.cmov(tv2, tv3, isQR);
    tv4 = Fp4.cmov(tv5, tv4, isQR);
    for (let i = c1; i > _1n14; i--) {
      let tv52 = i - _2n10;
      tv52 = _2n10 << tv52 - _1n14;
      let tvv5 = Fp4.pow(tv4, tv52);
      const e1 = Fp4.eql(tvv5, Fp4.ONE);
      tv2 = Fp4.mul(tv3, tv1);
      tv1 = Fp4.mul(tv1, tv1);
      tvv5 = Fp4.mul(tv4, tv1);
      tv3 = Fp4.cmov(tv2, tv3, e1);
      tv4 = Fp4.cmov(tvv5, tv4, e1);
    }
    return { isValid: isQR, value: tv3 };
  };
  if (Fp4.ORDER % _4n6 === _3n5) {
    const c12 = (Fp4.ORDER - _3n5) / _4n6;
    const c22 = Fp4.sqrt(Fp4.neg(Z));
    sqrtRatio = (u, v) => {
      let tv1 = Fp4.sqr(v);
      const tv2 = Fp4.mul(u, v);
      tv1 = Fp4.mul(tv1, tv2);
      let y1 = Fp4.pow(tv1, c12);
      y1 = Fp4.mul(y1, tv2);
      const y2 = Fp4.mul(y1, c22);
      const tv3 = Fp4.mul(Fp4.sqr(y1), v);
      const isQR = Fp4.eql(tv3, u);
      let y = Fp4.cmov(y2, y1, isQR);
      return { isValid: isQR, value: y };
    };
  }
  return sqrtRatio;
}
function mapToCurveSimpleSWU(Fp4, opts) {
  validateField2(Fp4);
  const { A, B, Z } = opts;
  if (!Fp4.isValid(A) || !Fp4.isValid(B) || !Fp4.isValid(Z))
    throw new Error("mapToCurveSimpleSWU: invalid opts");
  const sqrtRatio = SWUFpSqrtRatio(Fp4, Z);
  if (!Fp4.isOdd)
    throw new Error("Field does not have .isOdd()");
  return (u) => {
    let tv1, tv2, tv3, tv4, tv5, tv6, x, y;
    tv1 = Fp4.sqr(u);
    tv1 = Fp4.mul(tv1, Z);
    tv2 = Fp4.sqr(tv1);
    tv2 = Fp4.add(tv2, tv1);
    tv3 = Fp4.add(tv2, Fp4.ONE);
    tv3 = Fp4.mul(tv3, B);
    tv4 = Fp4.cmov(Z, Fp4.neg(tv2), !Fp4.eql(tv2, Fp4.ZERO));
    tv4 = Fp4.mul(tv4, A);
    tv2 = Fp4.sqr(tv3);
    tv6 = Fp4.sqr(tv4);
    tv5 = Fp4.mul(tv6, A);
    tv2 = Fp4.add(tv2, tv5);
    tv2 = Fp4.mul(tv2, tv3);
    tv6 = Fp4.mul(tv6, tv4);
    tv5 = Fp4.mul(tv6, B);
    tv2 = Fp4.add(tv2, tv5);
    x = Fp4.mul(tv1, tv3);
    const { isValid, value } = sqrtRatio(tv2, tv6);
    y = Fp4.mul(tv1, u);
    y = Fp4.mul(y, value);
    x = Fp4.cmov(x, tv3, isValid);
    y = Fp4.cmov(y, value, isValid);
    const e1 = Fp4.isOdd(u) === Fp4.isOdd(y);
    y = Fp4.cmov(Fp4.neg(y), y, e1);
    const tv4_inv = FpInvertBatch2(Fp4, [tv4], true)[0];
    x = Fp4.mul(x, tv4_inv);
    return { x, y };
  };
}
function getWLengths(Fp4, Fn3) {
  return {
    secretKey: Fn3.BYTES,
    publicKey: 1 + Fp4.BYTES,
    publicKeyUncompressed: 1 + 2 * Fp4.BYTES,
    publicKeyHasPrefix: true,
    signature: 2 * Fn3.BYTES
  };
}
function ecdh(Point, ecdhOpts = {}) {
  const { Fn: Fn3 } = Point;
  const randomBytes_ = ecdhOpts.randomBytes || randomBytes4;
  const lengths = Object.assign(getWLengths(Point.Fp, Fn3), { seed: getMinHashLength(Fn3.ORDER) });
  function isValidSecretKey(secretKey) {
    try {
      return !!_normFnElement(Fn3, secretKey);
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
    return mapHashToField(_abytes2(seed, lengths.seed, "seed"), Fn3.ORDER);
  }
  function getPublicKey(secretKey, isCompressed = true) {
    return Point.BASE.multiply(_normFnElement(Fn3, secretKey)).toBytes(isCompressed);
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
    if (Fn3.allowedLengths || secretKey === publicKey)
      return void 0;
    const l = ensureBytes("key", item).length;
    return l === publicKey || l === publicKeyUncompressed;
  }
  function getSharedSecret(secretKeyA, publicKeyB, isCompressed = true) {
    if (isProbPub(secretKeyA) === true)
      throw new Error("first arg must be private key");
    if (isProbPub(publicKeyB) === false)
      throw new Error("second arg must be public key");
    const s = _normFnElement(Fn3, secretKeyA);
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
    normPrivateKeyToScalar: (key) => _normFnElement(Fn3, key),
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
  const randomBytes6 = ecdsaOpts.randomBytes || randomBytes4;
  const hmac2 = ecdsaOpts.hmac || ((key, ...msgs) => hmac(hash, key, concatBytes3(...msgs)));
  const { Fp: Fp4, Fn: Fn3 } = Point;
  const { ORDER: CURVE_ORDER, BITS: fnBits } = Fn3;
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
    const HALF = CURVE_ORDER >> _1n14;
    return number > HALF;
  }
  function validateRS(title, num) {
    if (!Fn3.isValidNot0(num))
      throw new Error(`invalid signature ${title}: out of range 1..Point.Fn.ORDER`);
    return num;
  }
  function validateSigLength(bytes, format) {
    validateSigFormat(format);
    const size = lengths.signature;
    const sizer = format === "compact" ? size : format === "recovered" ? size + 1 : void 0;
    return _abytes2(bytes, sizer, `${format} signature`);
  }
  class Signature {
    constructor(r, s, recovery) {
      this.r = validateRS("r", r);
      this.s = validateRS("s", s);
      if (recovery != null)
        this.recovery = recovery;
      Object.freeze(this);
    }
    static fromBytes(bytes, format = defaultSigOpts_format) {
      validateSigLength(bytes, format);
      let recid;
      if (format === "der") {
        const { r: r2, s: s2 } = DER.toSig(_abytes2(bytes));
        return new Signature(r2, s2);
      }
      if (format === "recovered") {
        recid = bytes[0];
        format = "compact";
        bytes = bytes.subarray(1);
      }
      const L = Fn3.BYTES;
      const r = bytes.subarray(0, L);
      const s = bytes.subarray(L, L * 2);
      return new Signature(Fn3.fromBytes(r), Fn3.fromBytes(s), recid);
    }
    static fromHex(hex, format) {
      return this.fromBytes(hexToBytes4(hex), format);
    }
    addRecoveryBit(recovery) {
      return new Signature(this.r, this.s, recovery);
    }
    recoverPublicKey(messageHash) {
      const FIELD_ORDER = Fp4.ORDER;
      const { r, s, recovery: rec } = this;
      if (rec == null || ![0, 1, 2, 3].includes(rec))
        throw new Error("recovery id invalid");
      const hasCofactor = CURVE_ORDER * _2n10 < FIELD_ORDER;
      if (hasCofactor && rec > 1)
        throw new Error("recovery id is ambiguous for h>1 curve");
      const radj = rec === 2 || rec === 3 ? r + CURVE_ORDER : r;
      if (!Fp4.isValid(radj))
        throw new Error("recovery id 2 or 3 invalid");
      const x = Fp4.toBytes(radj);
      const R = Point.fromBytes(concatBytes3(pprefix((rec & 1) === 0), x));
      const ir = Fn3.inv(radj);
      const h = bits2int_modN(ensureBytes("msgHash", messageHash));
      const u1 = Fn3.create(-h * ir);
      const u2 = Fn3.create(s * ir);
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
    toBytes(format = defaultSigOpts_format) {
      validateSigFormat(format);
      if (format === "der")
        return hexToBytes4(DER.hexFromSig(this));
      const r = Fn3.toBytes(this.r);
      const s = Fn3.toBytes(this.s);
      if (format === "recovered") {
        if (this.recovery == null)
          throw new Error("recovery bit must be present");
        return concatBytes3(Uint8Array.of(this.recovery), r, s);
      }
      return concatBytes3(r, s);
    }
    toHex(format) {
      return bytesToHex3(this.toBytes(format));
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
      return this.hasHighS() ? new Signature(this.r, Fn3.neg(this.s), this.recovery) : this;
    }
    toDERRawBytes() {
      return this.toBytes("der");
    }
    toDERHex() {
      return bytesToHex3(this.toBytes("der"));
    }
    toCompactRawBytes() {
      return this.toBytes("compact");
    }
    toCompactHex() {
      return bytesToHex3(this.toBytes("compact"));
    }
  }
  const bits2int = ecdsaOpts.bits2int || function bits2int_def(bytes) {
    if (bytes.length > 8192)
      throw new Error("input is too large");
    const num = bytesToNumberBE2(bytes);
    const delta = bytes.length * 8 - fnBits;
    return delta > 0 ? num >> BigInt(delta) : num;
  };
  const bits2int_modN = ecdsaOpts.bits2int_modN || function bits2int_modN_def(bytes) {
    return Fn3.create(bits2int(bytes));
  };
  const ORDER_MASK = bitMask2(fnBits);
  function int2octets(num) {
    aInRange2("num < 2^" + fnBits, num, _0n12, ORDER_MASK);
    return Fn3.toBytes(num);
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
    const d = _normFnElement(Fn3, privateKey);
    const seedArgs = [int2octets(d), int2octets(h1int)];
    if (extraEntropy != null && extraEntropy !== false) {
      const e = extraEntropy === true ? randomBytes6(lengths.secretKey) : extraEntropy;
      seedArgs.push(ensureBytes("extraEntropy", e));
    }
    const seed = concatBytes3(...seedArgs);
    const m = h1int;
    function k2sig(kBytes) {
      const k = bits2int(kBytes);
      if (!Fn3.isValidNot0(k))
        return;
      const ik = Fn3.inv(k);
      const q = Point.BASE.multiply(k).toAffine();
      const r = Fn3.create(q.x);
      if (r === _0n12)
        return;
      const s = Fn3.create(ik * Fn3.create(m + r * d));
      if (s === _0n12)
        return;
      let recovery = (q.x === r ? 0 : 2) | Number(q.y & _1n14);
      let normS = s;
      if (lowS && isBiggerThanHalfOrder(s)) {
        normS = Fn3.neg(s);
        recovery ^= 1;
      }
      return new Signature(r, normS, recovery);
    }
    return { seed, k2sig };
  }
  function sign2(message, secretKey, opts = {}) {
    message = ensureBytes("message", message);
    const { seed, k2sig } = prepSig(message, secretKey, opts);
    const drbg = createHmacDrbg(hash.outputLen, Fn3.BYTES, hmac2);
    const sig = drbg(seed, k2sig);
    return sig;
  }
  function tryParsingSig(sg) {
    let sig = void 0;
    const isHex = typeof sg === "string" || isBytes5(sg);
    const isObj2 = !isHex && sg !== null && typeof sg === "object" && typeof sg.r === "bigint" && typeof sg.s === "bigint";
    if (!isHex && !isObj2)
      throw new Error("invalid signature, expected Uint8Array, hex string or Signature instance");
    if (isObj2) {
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
  function verify2(signature, message, publicKey, opts = {}) {
    const { lowS, prehash, format } = validateSigOpts(opts, defaultSigOpts);
    publicKey = ensureBytes("publicKey", publicKey);
    message = validateMsgAndHash(ensureBytes("message", message), prehash);
    if ("strict" in opts)
      throw new Error("options.strict was renamed to lowS");
    const sig = format === void 0 ? tryParsingSig(signature) : Signature.fromBytes(ensureBytes("sig", signature), format);
    if (sig === false)
      return false;
    try {
      const P = Point.fromBytes(publicKey);
      if (lowS && sig.hasHighS())
        return false;
      const { r, s } = sig;
      const h = bits2int_modN(message);
      const is = Fn3.inv(s);
      const u1 = Fn3.create(h * is);
      const u2 = Fn3.create(r * is);
      const R = Point.BASE.multiplyUnsafe(u1).add(P.multiplyUnsafe(u2));
      if (R.is0())
        return false;
      const v = Fn3.create(R.x);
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
    sign: sign2,
    verify: verify2,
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
  const Fp4 = c.Fp;
  let allowedLengths = c.allowedPrivateKeyLengths ? Array.from(new Set(c.allowedPrivateKeyLengths.map((l) => Math.ceil(l / 2)))) : void 0;
  const Fn3 = Field2(CURVE.n, {
    BITS: c.nBitLength,
    allowedLengths,
    modFromBytes: c.wrapPrivateKey
  });
  const curveOpts = {
    Fp: Fp4,
    Fn: Fn3,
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
    CURVE: Object.assign({}, c, nLength2(Point.Fn.ORDER, Point.Fn.BITS))
  });
}
function weierstrass(c) {
  const { CURVE, curveOpts, hash, ecdsaOpts } = _ecdsa_legacy_opts_to_new(c);
  const Point = weierstrassN(CURVE, curveOpts);
  const signs = ecdsa(Point, hash, ecdsaOpts);
  return _ecdsa_new_output_to_legacy(c, signs);
}
var divNearest, DERErr, DER, _0n12, _1n14, _2n10, _3n5, _4n6;
var init_weierstrass = __esm({
  "../../node_modules/@noble/curves/esm/abstract/weierstrass.js"() {
    "use strict";
    init_hmac();
    init_utils5();
    init_utils6();
    init_curve2();
    init_modular2();
    divNearest = (num, den) => (num + (num >= 0 ? den : -den) / _2n10) / den;
    DERErr = class extends Error {
      constructor(m = "") {
        super(m);
      }
    };
    DER = {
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
          let length = 0;
          if (!isLong)
            length = first;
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
              length = length << 8 | b;
            pos += lenLen;
            if (length < 128)
              throw new E("tlv.decode(long): not minimal encoding");
          }
          const v = data.subarray(pos, pos + length);
          if (v.length !== length)
            throw new E("tlv.decode: wrong value length");
          return { v, l: data.subarray(pos + length) };
        }
      },
      // https://crypto.stackexchange.com/a/57734 Leftmost bit of first byte is 'negative' flag,
      // since we always use positive integers here. It must always be empty:
      // - add zero byte if exists
      // - if next byte doesn't have a flag, leading zero is not allowed (minimal encoding)
      _int: {
        encode(num) {
          const { Err: E } = DER;
          if (num < _0n12)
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
          return bytesToNumberBE2(data);
        }
      },
      toSig(hex) {
        const { Err: E, _int: int2, _tlv: tlv } = DER;
        const data = ensureBytes("signature", hex);
        const { v: seqBytes, l: seqLeftBytes } = tlv.decode(48, data);
        if (seqLeftBytes.length)
          throw new E("invalid signature: left bytes after parsing");
        const { v: rBytes, l: rLeftBytes } = tlv.decode(2, seqBytes);
        const { v: sBytes, l: sLeftBytes } = tlv.decode(2, rLeftBytes);
        if (sLeftBytes.length)
          throw new E("invalid signature: left bytes after parsing");
        return { r: int2.decode(rBytes), s: int2.decode(sBytes) };
      },
      hexFromSig(sig) {
        const { _tlv: tlv, _int: int2 } = DER;
        const rs = tlv.encode(2, int2.encode(sig.r));
        const ss = tlv.encode(2, int2.encode(sig.s));
        const seq = rs + ss;
        return tlv.encode(48, seq);
      }
    };
    _0n12 = BigInt(0);
    _1n14 = BigInt(1);
    _2n10 = BigInt(2);
    _3n5 = BigInt(3);
    _4n6 = BigInt(4);
  }
});

// ../../node_modules/@noble/curves/esm/_shortw_utils.js
function createCurve(curveDef, defHash) {
  const create = (hash) => weierstrass({ ...curveDef, hash });
  return { ...create(defHash), create };
}
var init_shortw_utils = __esm({
  "../../node_modules/@noble/curves/esm/_shortw_utils.js"() {
    "use strict";
    init_weierstrass();
  }
});

// ../../node_modules/@noble/curves/esm/nist.js
var nist_exports = {};
__export(nist_exports, {
  p256: () => p256,
  p256_hasher: () => p256_hasher,
  p384: () => p384,
  p384_hasher: () => p384_hasher,
  p521: () => p521,
  p521_hasher: () => p521_hasher,
  secp256r1: () => secp256r1,
  secp384r1: () => secp384r1,
  secp521r1: () => secp521r1
});
function createSWU(Point, opts) {
  const map = mapToCurveSimpleSWU(Point.Fp, opts);
  return (scalars) => map(scalars[0]);
}
var p256_CURVE, p384_CURVE, p521_CURVE, Fp256, Fp384, Fp521, p256, p256_hasher, p384, p384_hasher, p521, secp256r1, secp384r1, secp521r1, p521_hasher;
var init_nist = __esm({
  "../../node_modules/@noble/curves/esm/nist.js"() {
    "use strict";
    init_sha22();
    init_shortw_utils();
    init_hash_to_curve();
    init_modular2();
    init_weierstrass();
    p256_CURVE = {
      p: BigInt("0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff"),
      n: BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551"),
      h: BigInt(1),
      a: BigInt("0xffffffff00000001000000000000000000000000fffffffffffffffffffffffc"),
      b: BigInt("0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b"),
      Gx: BigInt("0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296"),
      Gy: BigInt("0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5")
    };
    p384_CURVE = {
      p: BigInt("0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffff0000000000000000ffffffff"),
      n: BigInt("0xffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf581a0db248b0a77aecec196accc52973"),
      h: BigInt(1),
      a: BigInt("0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffff0000000000000000fffffffc"),
      b: BigInt("0xb3312fa7e23ee7e4988e056be3f82d19181d9c6efe8141120314088f5013875ac656398d8a2ed19d2a85c8edd3ec2aef"),
      Gx: BigInt("0xaa87ca22be8b05378eb1c71ef320ad746e1d3b628ba79b9859f741e082542a385502f25dbf55296c3a545e3872760ab7"),
      Gy: BigInt("0x3617de4a96262c6f5d9e98bf9292dc29f8f41dbd289a147ce9da3113b5f0b8c00a60b1ce1d7e819d7a431d7c90ea0e5f")
    };
    p521_CURVE = {
      p: BigInt("0x1ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"),
      n: BigInt("0x01fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffa51868783bf2f966b7fcc0148f709a5d03bb5c9b8899c47aebb6fb71e91386409"),
      h: BigInt(1),
      a: BigInt("0x1fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffc"),
      b: BigInt("0x0051953eb9618e1c9a1f929a21a0b68540eea2da725b99b315f3b8b489918ef109e156193951ec7e937b1652c0bd3bb1bf073573df883d2c34f1ef451fd46b503f00"),
      Gx: BigInt("0x00c6858e06b70404e9cd9e3ecb662395b4429c648139053fb521f828af606b4d3dbaa14b5e77efe75928fe1dc127a2ffa8de3348b3c1856a429bf97e7e31c2e5bd66"),
      Gy: BigInt("0x011839296a789a3bc0045c8a5fb42c7d1bd998f54449579b446817afbd17273e662c97ee72995ef42640c550b9013fad0761353c7086a272c24088be94769fd16650")
    };
    Fp256 = Field2(p256_CURVE.p);
    Fp384 = Field2(p384_CURVE.p);
    Fp521 = Field2(p521_CURVE.p);
    p256 = createCurve({ ...p256_CURVE, Fp: Fp256, lowS: false }, sha256);
    p256_hasher = /* @__PURE__ */ (() => {
      return createHasher3(p256.Point, createSWU(p256.Point, {
        A: p256_CURVE.a,
        B: p256_CURVE.b,
        Z: p256.Point.Fp.create(BigInt("-10"))
      }), {
        DST: "P256_XMD:SHA-256_SSWU_RO_",
        encodeDST: "P256_XMD:SHA-256_SSWU_NU_",
        p: p256_CURVE.p,
        m: 1,
        k: 128,
        expand: "xmd",
        hash: sha256
      });
    })();
    p384 = createCurve({ ...p384_CURVE, Fp: Fp384, lowS: false }, sha384);
    p384_hasher = /* @__PURE__ */ (() => {
      return createHasher3(p384.Point, createSWU(p384.Point, {
        A: p384_CURVE.a,
        B: p384_CURVE.b,
        Z: p384.Point.Fp.create(BigInt("-12"))
      }), {
        DST: "P384_XMD:SHA-384_SSWU_RO_",
        encodeDST: "P384_XMD:SHA-384_SSWU_NU_",
        p: p384_CURVE.p,
        m: 1,
        k: 192,
        expand: "xmd",
        hash: sha384
      });
    })();
    p521 = createCurve({ ...p521_CURVE, Fp: Fp521, lowS: false, allowedPrivateKeyLengths: [130, 131, 132] }, sha5122);
    secp256r1 = p256;
    secp384r1 = p384;
    secp521r1 = p521;
    p521_hasher = /* @__PURE__ */ (() => {
      return createHasher3(p521.Point, createSWU(p521.Point, {
        A: p521_CURVE.a,
        B: p521_CURVE.b,
        Z: p521.Point.Fp.create(BigInt("-4"))
      }), {
        DST: "P521_XMD:SHA-512_SSWU_RO_",
        encodeDST: "P521_XMD:SHA-512_SSWU_NU_",
        p: p521_CURVE.p,
        m: 1,
        k: 256,
        expand: "xmd",
        hash: sha5122
      });
    })();
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/implementation/default/makeNobleSignatureImpl.js
function leftPad(key, length) {
  if (key.length === length)
    return key;
  if (key.length > length)
    return key;
  const padded = new Uint8Array(length);
  padded.set(key, length - key.length);
  return padded;
}
function rawEd25519ToPKCS8(rawKey) {
  const oid = new Uint8Array([6, 3, 43, 101, 112]);
  const innerOctetString = new Uint8Array([4, 32, ...rawKey]);
  const privateKeyField = new Uint8Array([4, 34, ...innerOctetString]);
  const algorithmSeq = new Uint8Array([48, 5, ...oid]);
  const version = new Uint8Array([2, 1, 0]);
  const content = new Uint8Array([...version, ...algorithmSeq, ...privateKeyField]);
  return new Uint8Array([48, content.length, ...content]);
}
async function makeNobleSignatureImpl(alg) {
  switch (alg) {
    case "Ed25519": {
      const subtle = globalThis.crypto?.subtle;
      if (subtle !== void 0) {
        return {
          async sign(signKey, message) {
            const keyData = signKey.length === 32 ? rawEd25519ToPKCS8(signKey) : signKey;
            const key = await subtle.importKey("pkcs8", toBufferSource(keyData), "Ed25519", false, ["sign"]);
            const sig = await subtle.sign("Ed25519", key, toBufferSource(message));
            return new Uint8Array(sig);
          },
          async verify(publicKey, message, signature) {
            const key = await subtle.importKey("raw", toBufferSource(publicKey), "Ed25519", false, ["verify"]);
            return subtle.verify("Ed25519", key, toBufferSource(signature), toBufferSource(message));
          },
          async keygen() {
            const keyPair = await subtle.generateKey("Ed25519", true, ["sign", "verify"]);
            const publicKeyBuffer = await subtle.exportKey("raw", keyPair.publicKey);
            const privateKeyBuffer = await subtle.exportKey("pkcs8", keyPair.privateKey);
            const publicKey = new Uint8Array(publicKeyBuffer);
            const signKey = new Uint8Array(privateKeyBuffer);
            return { signKey, publicKey };
          }
        };
      }
      try {
        const { ed25519: ed255193 } = await Promise.resolve().then(() => (init_ed255192(), ed25519_exports));
        return {
          async sign(signKey, message) {
            return ed255193.sign(message, signKey);
          },
          async verify(publicKey, message, signature) {
            return ed255193.verify(signature, message, publicKey);
          },
          async keygen() {
            const signKey = ed255193.utils.randomSecretKey();
            return { signKey, publicKey: ed255193.getPublicKey(signKey) };
          }
        };
      } catch (err) {
        throw new DependencyError("Optional dependency '@noble/curves' is not installed. Please install it to use this feature.", { cause: err });
      }
    }
    case "Ed448":
      try {
        const { ed448: ed4482 } = await Promise.resolve().then(() => (init_ed448(), ed448_exports));
        return {
          async sign(signKey, message) {
            return ed4482.sign(message, signKey);
          },
          async verify(publicKey, message, signature) {
            return ed4482.verify(signature, message, publicKey);
          },
          async keygen() {
            const signKey = ed4482.utils.randomSecretKey();
            return { signKey, publicKey: ed4482.getPublicKey(signKey) };
          }
        };
      } catch (err) {
        throw new DependencyError("Optional dependency '@noble/curves' is not installed. Please install it to use this feature.", { cause: err });
      }
    case "P256":
      try {
        const { p256: p2562 } = await Promise.resolve().then(() => (init_nist(), nist_exports));
        return {
          async sign(signKey, message) {
            return p2562.sign(message, leftPad(signKey, 32), { prehash: true, format: "der", lowS: false });
          },
          async verify(publicKey, message, signature) {
            return p2562.verify(signature, message, publicKey, { prehash: true, format: "der", lowS: false });
          },
          async keygen() {
            const signKey = p2562.utils.randomSecretKey();
            return { signKey, publicKey: p2562.getPublicKey(signKey) };
          }
        };
      } catch (err) {
        throw new DependencyError("Optional dependency '@noble/curves' is not installed. Please install it to use this feature.", { cause: err });
      }
    case "P384":
      try {
        const { p384: p3842 } = await Promise.resolve().then(() => (init_nist(), nist_exports));
        return {
          async sign(signKey, message) {
            return p3842.sign(message, leftPad(signKey, 48), { prehash: true, format: "der", lowS: false });
          },
          async verify(publicKey, message, signature) {
            return p3842.verify(signature, message, publicKey, { prehash: true, format: "der", lowS: false });
          },
          async keygen() {
            const signKey = p3842.utils.randomSecretKey();
            return { signKey, publicKey: p3842.getPublicKey(signKey) };
          }
        };
      } catch (err) {
        throw new DependencyError("Optional dependency '@noble/curves' is not installed. Please install it to use this feature.", { cause: err });
      }
    case "P521":
      try {
        const { p521: p5212 } = await Promise.resolve().then(() => (init_nist(), nist_exports));
        return {
          async sign(signKey, message) {
            return p5212.sign(message, leftPad(signKey, 66), { prehash: true, format: "der", lowS: false });
          },
          async verify(publicKey, message, signature) {
            return p5212.verify(signature, message, publicKey, { prehash: true, format: "der", lowS: false });
          },
          async keygen() {
            const signKey = p5212.utils.randomSecretKey();
            return { signKey, publicKey: p5212.getPublicKey(signKey) };
          }
        };
      } catch (err) {
        throw new DependencyError("Optional dependency '@noble/curves' is not installed. Please install it to use this feature.", { cause: err });
      }
    case "ML-DSA-87":
      try {
        const { ml_dsa87 } = await import("@noble/post-quantum/ml-dsa.js");
        return {
          async sign(signKey, message) {
            return ml_dsa87.sign(message, signKey);
          },
          async verify(publicKey, message, signature) {
            return ml_dsa87.verify(signature, message, publicKey);
          },
          async keygen() {
            const keys = ml_dsa87.keygen(crypto.getRandomValues(new Uint8Array(32)));
            return { signKey: keys.secretKey, publicKey: keys.publicKey };
          }
        };
      } catch (err) {
        throw new DependencyError("Optional dependency '@noble/post-quantum' is not installed. Please install it to use this feature.", { cause: err });
      }
    case "ML-DSA-65":
      try {
        const { ml_dsa65 } = await import("@noble/post-quantum/ml-dsa.js");
        return {
          async sign(signKey, message) {
            return ml_dsa65.sign(message, signKey);
          },
          async verify(publicKey, message, signature) {
            return ml_dsa65.verify(signature, message, publicKey);
          },
          async keygen() {
            const keys = ml_dsa65.keygen(crypto.getRandomValues(new Uint8Array(32)));
            return { signKey: keys.secretKey, publicKey: keys.publicKey };
          }
        };
      } catch (err) {
        throw new DependencyError("Optional dependency '@noble/post-quantum' is not installed. Please install it to use this feature.", { cause: err });
      }
    case "ML-DSA-44":
      try {
        const { ml_dsa44 } = await import("@noble/post-quantum/ml-dsa.js");
        return {
          async sign(signKey, message) {
            return ml_dsa44.sign(message, signKey);
          },
          async verify(publicKey, message, signature) {
            return ml_dsa44.verify(signature, message, publicKey);
          },
          async keygen() {
            const keys = ml_dsa44.keygen(crypto.getRandomValues(new Uint8Array(32)));
            return { signKey: keys.secretKey, publicKey: keys.publicKey };
          }
        };
      } catch (err) {
        throw new DependencyError("Optional dependency '@noble/post-quantum' is not installed. Please install it to use this feature.", { cause: err });
      }
  }
}
var init_makeNobleSignatureImpl = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/implementation/default/makeNobleSignatureImpl.js"() {
    "use strict";
    init_mlsError();
    init_byteArray();
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/errors.js
function rethrowCryptoError(operation, cause) {
  if (cause instanceof MlsError)
    throw cause;
  throw new CryptoError(`${operation} failed`, { cause });
}
async function runCryptoOperation(operation, run2) {
  try {
    return await run2();
  } catch (cause) {
    rethrowCryptoError(operation, cause);
  }
}
function wrapHpkeErrors(hpke) {
  return {
    open: (...args) => runCryptoOperation("HPKE open", () => hpke.open(...args)),
    seal: (...args) => runCryptoOperation("HPKE seal", () => hpke.seal(...args)),
    importSecret: (...args) => runCryptoOperation("HPKE importSecret", () => hpke.importSecret(...args)),
    exportSecret: (...args) => runCryptoOperation("HPKE exportSecret", () => hpke.exportSecret(...args)),
    importPrivateKey: (...args) => runCryptoOperation("HPKE importPrivateKey", () => hpke.importPrivateKey(...args)),
    importPublicKey: (...args) => runCryptoOperation("HPKE importPublicKey", () => hpke.importPublicKey(...args)),
    exportPrivateKey: (...args) => runCryptoOperation("HPKE exportPrivateKey", () => hpke.exportPrivateKey(...args)),
    exportPublicKey: (...args) => runCryptoOperation("HPKE exportPublicKey", () => hpke.exportPublicKey(...args)),
    encryptAead: (...args) => runCryptoOperation("AEAD encrypt", () => hpke.encryptAead(...args)),
    decryptAead: (...args) => runCryptoOperation("AEAD decrypt", () => hpke.decryptAead(...args)),
    deriveKeyPair: (...args) => runCryptoOperation("HPKE deriveKeyPair", () => hpke.deriveKeyPair(...args)),
    generateKeyPair: (...args) => runCryptoOperation("HPKE generateKeyPair", () => hpke.generateKeyPair(...args)),
    keyLength: hpke.keyLength,
    nonceLength: hpke.nonceLength
  };
}
function wrapCiphersuiteErrors(impl) {
  return {
    id: impl.id,
    hpke: wrapHpkeErrors(impl.hpke),
    hash: {
      digest: (...args) => runCryptoOperation("Hash digest", () => impl.hash.digest(...args)),
      mac: (...args) => runCryptoOperation("MAC generation", () => impl.hash.mac(...args)),
      verifyMac: (...args) => runCryptoOperation("MAC verification", () => impl.hash.verifyMac(...args))
    },
    kdf: {
      extract: (...args) => runCryptoOperation("KDF extract", () => impl.kdf.extract(...args)),
      expand: (...args) => runCryptoOperation("KDF expand", () => impl.kdf.expand(...args)),
      size: impl.kdf.size
    },
    signature: {
      sign: (...args) => runCryptoOperation("Signature generation", () => impl.signature.sign(...args)),
      verify: (...args) => runCryptoOperation("Signature verification", () => impl.signature.verify(...args)),
      keygen: (...args) => runCryptoOperation("Signature key generation", () => impl.signature.keygen(...args))
    },
    rng: {
      randomBytes: (length) => {
        try {
          return impl.rng.randomBytes(length);
        } catch (cause) {
          rethrowCryptoError("Random byte generation", cause);
        }
      }
    }
  };
}
var init_errors2 = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/errors.js"() {
    "use strict";
    init_mlsError();
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/implementation/default/provider.js
var defaultCryptoProvider;
var init_provider = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/implementation/default/provider.js"() {
    "use strict";
    init_ciphersuite();
    init_makeHashImpl();
    init_makeHpke();
    init_makeKdfImpl();
    init_makeKdfImpl();
    init_rng();
    init_makeNobleSignatureImpl();
    init_mlsError();
    init_errors2();
    defaultCryptoProvider = {
      getCiphersuiteImpl(id) {
        return runCryptoOperation("Ciphersuite initialization", async () => {
          if (isDefaultCiphersuiteId(id)) {
            const cs = ciphersuiteValues[id];
            const sc = crypto.subtle;
            return wrapCiphersuiteErrors({
              kdf: makeKdfImpl(makeKdf(cs.hpke.kdf)),
              hash: makeHashImpl(sc, cs.hash),
              signature: await makeNobleSignatureImpl(cs.signature),
              hpke: await makeHpke(cs.hpke),
              rng: defaultRng,
              id
            });
          } else {
            throw new DependencyError(`Unrecognized ciphersuite: ${id}`);
          }
        });
      }
    };
  }
});

// ../../node_modules/ts-mls/dist/src/crypto/getCiphersuiteImpl.js
async function getCiphersuiteImpl(cs, provider = defaultCryptoProvider) {
  return provider.getCiphersuiteImpl(ciphersuites[cs]);
}
var init_getCiphersuiteImpl = __esm({
  "../../node_modules/ts-mls/dist/src/crypto/getCiphersuiteImpl.js"() {
    "use strict";
    init_ciphersuite();
    init_provider();
  }
});

// ../../node_modules/ts-mls/dist/src/message.js
var mlsPublicMessageEncoder, mlsWelcomeEncoder, mlsPrivateMessageEncoder, mlsGroupInfoEncoder, mlsKeyPackageEncoder, mlsMessageEncoder, mlsMessageDecoder;
var init_message = __esm({
  "../../node_modules/ts-mls/dist/src/message.js"() {
    "use strict";
    init_tlsDecoder();
    init_tlsEncoder();
    init_groupInfo();
    init_keyPackage();
    init_privateMessage();
    init_protocolVersion();
    init_publicMessage();
    init_welcome();
    init_wireformat();
    mlsPublicMessageEncoder = contramapBufferEncoders([protocolVersionEncoder, wireformatEncoder, publicMessageEncoder], (msg) => [msg.version, msg.wireformat, msg.publicMessage]);
    mlsWelcomeEncoder = contramapBufferEncoders([protocolVersionEncoder, wireformatEncoder, welcomeEncoder], (wm) => [wm.version, wm.wireformat, wm.welcome]);
    mlsPrivateMessageEncoder = contramapBufferEncoders([protocolVersionEncoder, wireformatEncoder, privateMessageEncoder], (pm) => [pm.version, pm.wireformat, pm.privateMessage]);
    mlsGroupInfoEncoder = contramapBufferEncoders([protocolVersionEncoder, wireformatEncoder, groupInfoEncoder], (gi) => [gi.version, gi.wireformat, gi.groupInfo]);
    mlsKeyPackageEncoder = contramapBufferEncoders([protocolVersionEncoder, wireformatEncoder, keyPackageEncoder], (kp) => [kp.version, kp.wireformat, kp.keyPackage]);
    mlsMessageEncoder = (mc) => {
      switch (mc.wireformat) {
        case wireformats.mls_public_message:
          return mlsPublicMessageEncoder(mc);
        case wireformats.mls_welcome:
          return mlsWelcomeEncoder(mc);
        case wireformats.mls_private_message:
          return mlsPrivateMessageEncoder(mc);
        case wireformats.mls_group_info:
          return mlsGroupInfoEncoder(mc);
        case wireformats.mls_key_package:
          return mlsKeyPackageEncoder(mc);
      }
    };
    mlsMessageDecoder = flatMapDecoder(protocolVersionDecoder, (version) => flatMapDecoder(wireformatDecoder, (wireformat) => {
      switch (wireformat) {
        case wireformats.mls_public_message:
          return mapDecoder(publicMessageDecoder, (publicMessage) => ({ version, wireformat, publicMessage }));
        case wireformats.mls_welcome:
          return mapDecoder(welcomeDecoder, (welcome) => ({ version, wireformat, welcome }));
        case wireformats.mls_private_message:
          return mapDecoder(privateMessageDecoder, (privateMessage) => ({ version, wireformat, privateMessage }));
        case wireformats.mls_group_info:
          return mapDecoder(groupInfoDecoder, (groupInfo) => ({ version, wireformat, groupInfo }));
        case wireformats.mls_key_package:
          return mapDecoder(keyPackageDecoder, (keyPackage) => ({ version, wireformat, keyPackage }));
      }
    }));
  }
});

// ../../node_modules/ts-mls/dist/src/index.js
var init_src = __esm({
  "../../node_modules/ts-mls/dist/src/index.js"() {
    "use strict";
    init_clientState();
    init_createCommit();
    init_createMessage();
    init_processMessages();
    init_defaultProposalType();
    init_defaultCredentialType();
    init_tlsEncoder();
    init_tlsDecoder();
    init_byteArray();
    init_extension();
    init_message();
    init_contentType();
    init_protocolVersion();
    init_wireformat();
    init_nodeType();
    init_leafNodeSource();
    init_keyPackage();
    init_getCiphersuiteImpl();
  }
});

// ../courier-channels/dist/mls.js
function eq(a, b) {
  if (a.length !== b.length)
    return false;
  let d = 0;
  for (let i = 0; i < a.length; i++)
    d |= a[i] ^ b[i];
  return d === 0;
}
function concat2(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
function u64(n) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n);
  return b;
}
function lp(b) {
  const l = new Uint8Array(4);
  new DataView(l.buffer).setUint32(0, b.length);
  return concat2(l, b);
}
function wire(kind, bytes) {
  return WIRE[kind] + b64(bytes);
}
function unwire(kind, s) {
  if (typeof s !== "string" || !s.startsWith(WIRE[kind]))
    return fail(`expected ${kind}`);
  return unb64(s.slice(WIRE[kind].length));
}
function decodeMessage(kind, s) {
  const m = decode(mlsMessageDecoder, unwire(kind, s));
  if (!m || m.version !== protocolVersions.mls10)
    return fail(`malformed ${kind}`);
  return m;
}
function parseJson(s, kind) {
  if (typeof s !== "string")
    return fail(`malformed ${kind}`);
  let o;
  try {
    o = JSON.parse(s);
  } catch {
    return fail(`malformed ${kind}`);
  }
  if (!o || typeof o !== "object" || o.v !== 1 || o.kind !== kind)
    return fail(`malformed ${kind}`);
  return o;
}
async function digest(s) {
  return b64(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
}
function didFromPublicKey(pub) {
  if (pub.length !== 32)
    return fail("bad ed25519 key");
  return "did:key:z" + base58.encode(concat2(ED_PREFIX, pub));
}
function publicKeyFromDid(did) {
  if (typeof did !== "string" || !did.startsWith("did:key:z") || did.length > 80)
    return void 0;
  let raw;
  try {
    raw = base58.decode(did.slice(9));
  } catch {
    return void 0;
  }
  if (raw.length !== 34 || raw[0] !== 237 || raw[1] !== 1)
    return void 0;
  const pub = raw.slice(2);
  return didFromPublicKey(pub) === did ? pub : void 0;
}
function identityOf(c) {
  if (c.credentialType !== defaultCredentialTypes.basic || !("identity" in c))
    return void 0;
  try {
    return dec.decode(c.identity);
  } catch {
    return void 0;
  }
}
async function context() {
  suite ??= getCiphersuiteImpl(SUITE);
  return { cipherSuite: await suite, authService };
}
async function groupIdFor(owner, channel) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(JSON.stringify(["xyz.tinycloud.courier/mls/v1/group", owner, channel]))));
}
function epochKey(state) {
  return `${b64(state.groupContext.groupId)}|${state.groupContext.epoch}`;
}
function floorKey(w, state) {
  return `${b64(state.groupContext.groupId)}|${w.me}`;
}
function requireUncommitted(state) {
  if (committedEpochs.has(epochKey(state)))
    fail("stale group state: epoch already committed");
}
function markSpent(hash) {
  spentStates.add(hash);
  while (spentStates.size > MAX_SPENT_STATES) {
    const oldest = spentStates.values().next().value;
    if (oldest === void 0)
      break;
    spentStates.delete(oldest);
  }
}
function setFloor(key, epoch, hash) {
  epochFloor.delete(key);
  epochFloor.set(key, { epoch, hash });
  while (epochFloor.size > MAX_TRACKED_GROUPS) {
    const oldest = epochFloor.keys().next().value;
    if (oldest === void 0)
      break;
    epochFloor.delete(oldest);
  }
}
function requireCurrentEpoch(w, state, hash) {
  const floor = epochFloor.get(floorKey(w, state));
  if (!floor)
    return;
  if (state.groupContext.epoch < floor.epoch)
    fail("stale group state: superseded epoch");
  if (hash !== floor.hash)
    fail("stale group state: resync required");
}
function stateDigest(w) {
  return digest(JSON.stringify([w.owner, w.me, w.channel, w.client, w.used]));
}
function deviceSecret(me) {
  const s = parseJson(me?.secret, "device");
  const seed = unb64(s.seed);
  if (seed.length !== 32)
    fail("malformed device");
  const pub = ed25519.getPublicKey(seed);
  if (didFromPublicKey(pub) !== s.id || me.id !== s.id)
    fail("device id does not match its key");
  return { s, seed, pub };
}
function credentialFor(id) {
  return { credentialType: defaultCredentialTypes.basic, identity: enc.encode(id) };
}
async function freshPackage(id, seed, pub) {
  const ctx = await context();
  return generateKeyPackageWithKey({ credential: credentialFor(id), signatureKeyPair: { signKey: seed.slice(), publicKey: pub }, cipherSuite: ctx.cipherSuite });
}
async function device(count) {
  if (!Number.isInteger(count) || count < 0 || count > MAX_PACKAGES)
    fail("invalid key package count");
  const ctx = await context();
  const seed = ed25519.utils.randomSecretKey();
  const pub = ed25519.getPublicKey(seed);
  const id = didFromPublicKey(pub);
  const stored = [];
  for (let i = 0; i < count; i++) {
    const kp = await freshPackage(id, seed, pub);
    const ref = b64(await makeKeyPackageRef(kp.publicPackage, ctx.cipherSuite.hash));
    const pubWire = wire("keyPackage", encode(mlsMessageEncoder, { wireformat: wireformats.mls_key_package, version: protocolVersions.mls10, keyPackage: kp.publicPackage }));
    stored.push({ ref, pub: pubWire, priv: b64(encode(privateKeyPackageEncoder, kp.privatePackage)) });
  }
  const secret = { v: 1, kind: "device", id, seed: b64(seed), packages: stored };
  return { id, secret: JSON.stringify(secret), packages: stored.map((p) => p.pub) };
}
function mlsVarint(n) {
  if (n < 64)
    return new Uint8Array([n]);
  if (n < 16384)
    return new Uint8Array([64 | n >> 8, n & 255]);
  return new Uint8Array([128 | n >>> 24 & 63, n >>> 16 & 255, n >>> 8 & 255, n & 255]);
}
function keyPackageSignatureOk(bytes, pub) {
  const n = bytes.length;
  if (n < 4 + 66 || bytes[n - 66] !== 64 || bytes[n - 65] !== 64)
    return false;
  const tbs = bytes.subarray(4, n - 66), sig = bytes.subarray(n - 64);
  const label = enc.encode("MLS 1.0 KeyPackageTBS");
  try {
    return ed25519.verify(sig, concat2(mlsVarint(label.length), label, mlsVarint(tbs.length), tbs), pub);
  } catch {
    return false;
  }
}
async function checkPackage(id, pkg, minRemaining) {
  try {
    const pub = publicKeyFromDid(id);
    if (!pub || typeof pkg !== "string" || pkg.length > 16384)
      return void 0;
    const bytes = unwire("keyPackage", pkg);
    const m = decode(mlsMessageDecoder, bytes);
    if (!m || m.version !== protocolVersions.mls10 || m.wireformat !== wireformats.mls_key_package)
      return void 0;
    const kp = m.keyPackage;
    if (!eq(encode(mlsMessageEncoder, m), bytes))
      return void 0;
    const ctx = await context();
    if (kp.cipherSuite !== ctx.cipherSuite.id || kp.version !== protocolVersions.mls10)
      return void 0;
    const leaf = kp.leafNode;
    if (identityOf(leaf.credential) !== id || !eq(leaf.signaturePublicKey, pub))
      return void 0;
    if (leaf.leafNodeSource !== leafNodeSources.key_package || !("lifetime" in leaf))
      return void 0;
    const nb = Number(leaf.lifetime.notBefore), na = Number(leaf.lifetime.notAfter), now = nowSec();
    if (!Number.isSafeInteger(nb) || !Number.isSafeInteger(na) || na < nb || na - nb > MAX_LIFETIME)
      return void 0;
    if (nb > now + CLOCK_SKEW || na < now + minRemaining)
      return void 0;
    if (eq(kp.initKey, leaf.hpkePublicKey))
      return void 0;
    if (!keyPackageSignatureOk(bytes, pub))
      return void 0;
    return { kp, notAfter: na };
  } catch {
    return void 0;
  }
}
async function usablePackage(id, pkg) {
  return await checkPackage(id, pkg, MIN_REMAINING) !== void 0;
}
async function replenish(me, count) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_PACKAGES)
    fail("invalid key package count");
  const { s, seed, pub } = deviceSecret(me);
  if (!Array.isArray(s.packages))
    fail("malformed device");
  const kept = [];
  for (const p of s.packages) {
    if (!p || typeof p.ref !== "string" || typeof p.pub !== "string" || typeof p.priv !== "string")
      fail("malformed device");
    if (spentPackages.has(p.ref))
      continue;
    if (await checkPackage(s.id, p.pub, MIN_REMAINING))
      kept.push(p);
  }
  if (kept.length + count > MAX_PACKAGES)
    fail("too many key packages");
  const ctx = await context();
  const known = new Set(kept.map((p) => p.ref));
  const fresh = [];
  for (let i = 0; i < count; i++) {
    const kp = await freshPackage(s.id, seed, pub);
    const ref = b64(await makeKeyPackageRef(kp.publicPackage, ctx.cipherSuite.hash));
    if (known.has(ref) || spentPackages.has(ref))
      fail("key package collision");
    known.add(ref);
    const pubWire = wire("keyPackage", encode(mlsMessageEncoder, { wireformat: wireformats.mls_key_package, version: protocolVersions.mls10, keyPackage: kp.publicPackage }));
    if (!await checkPackage(s.id, pubWire, MIN_REMAINING))
      fail("generated key package failed validation");
    fresh.push({ ref, pub: pubWire, priv: b64(encode(privateKeyPackageEncoder, kp.privatePackage)) });
  }
  const next = { ...s, packages: [...kept, ...fresh] };
  me.secret = JSON.stringify(next);
  me.packages = next.packages.map((p) => p.pub);
  return fresh.map((p) => p.pub);
}
function parseGroupSecret(g) {
  if (!g || typeof g.state !== "string")
    fail("malformed group");
  const w = parseJson(g.state, "group");
  if (typeof w.owner !== "string" || typeof w.me !== "string" || typeof w.client !== "string" || !Array.isArray(w.used))
    fail("malformed group");
  return w;
}
async function decodeGroup(g, w) {
  if (w.channel !== g.channel)
    fail("group channel mismatch");
  const state = decode(clientStateDecoder, unb64(w.client));
  if (!state)
    return fail("malformed group state");
  if (!eq(state.groupContext.groupId, await groupIdFor(w.owner, w.channel)))
    fail("group binding mismatch");
  return state;
}
async function load(g) {
  const w = parseGroupSecret(g);
  const hash = await stateDigest(w);
  if (spentStates.has(hash))
    fail("stale group state");
  const state = await decodeGroup(g, w);
  requireCurrentEpoch(w, state, hash);
  return { w, state, hash };
}
function leaves(tree) {
  const out = [];
  for (let n = 0; n < tree.length; n += 2) {
    const node = tree[n];
    if (!node || node.nodeType !== nodeTypes.leaf)
      continue;
    const id = identityOf(node.leaf.credential);
    const pub = id === void 0 ? void 0 : publicKeyFromDid(id);
    if (id === void 0 || !pub || !eq(pub, node.leaf.signaturePublicKey))
      fail("unauthenticated leaf in tree");
    out.push({ index: n / 2, id, key: node.leaf.signaturePublicKey });
  }
  return out;
}
function leafOf(tree, id) {
  return leaves(tree).find((l) => l.id === id);
}
async function save(w, state, spent) {
  const members = state.groupActiveState.kind === "active" ? leaves(state.ratchetTree).map((l) => l.id) : [];
  const next = { ...w, client: b64(encode(clientStateEncoder, state)) };
  const hash = await stateDigest(next);
  if (spent)
    markSpent(spent);
  setFloor(floorKey(w, state), state.groupContext.epoch, hash);
  return { state: JSON.stringify(next), channel: w.channel, members, epoch: Number(state.groupContext.epoch) };
}
function requireActive(state) {
  if (state.groupActiveState.kind !== "active")
    fail("not an active member of this group");
}
function requireOwner(w) {
  if (w.me !== w.owner)
    fail("only the owner may change membership");
}
function validChannel(channel) {
  return typeof channel === "string" && channel.length > 0 && channel.length <= 256;
}
async function createGroup2(me, channel) {
  if (!validChannel(channel))
    fail("invalid channel");
  const { s, seed, pub } = deviceSecret(me);
  const ctx = await context();
  const kp = await freshPackage(s.id, seed, pub);
  const state = await createGroup({ context: ctx, groupId: await groupIdFor(s.id, channel), keyPackage: kp.publicPackage, privateKeyPackage: kp.privatePackage });
  return save({ v: 1, kind: "group", owner: s.id, me: s.id, channel, client: "", used: [] }, state);
}
function attestation(groupId, epoch, ref) {
  return concat2(enc.encode("xyz.tinycloud.courier/mls/v1/welcome"), lp(groupId), u64(epoch), lp(ref));
}
function ownerSeed(w, state) {
  const own = state.signaturePrivateKey;
  const seed = own.length === 32 ? own : fail("unsupported owner key encoding");
  if (didFromPublicKey(ed25519.getPublicKey(seed)) !== w.owner)
    fail("owner key mismatch");
  return seed;
}
async function add3(group, id, keyPackage) {
  const { w, state, hash } = await load(group);
  requireOwner(w);
  requireActive(state);
  requireUncommitted(state);
  if (!publicKeyFromDid(id))
    fail("invalid member id");
  if (leafOf(state.ratchetTree, id))
    fail("already a member");
  const m = decodeMessage("keyPackage", keyPackage);
  if (m.wireformat !== wireformats.mls_key_package)
    return fail("expected key package");
  const kp = m.keyPackage;
  if (identityOf(kp.leafNode.credential) !== id)
    fail("key package is not bound to this id");
  const ctx = await context();
  const ref = await makeKeyPackageRef(kp, ctx.cipherSuite.hash);
  if (w.used.includes(b64(ref)))
    fail("key package already used");
  const proposal = await processKeyPackage({ context: ctx, state, keyPackage: kp });
  const epoch = state.groupContext.epoch + 1n;
  const sig = ed25519.sign(attestation(state.groupContext.groupId, epoch, ref), ownerSeed(w, state));
  const r = await createCommit({
    context: ctx,
    state,
    extraProposals: [proposal],
    ratchetTreeExtension: true,
    groupInfoExtensions: [makeCustomExtension({ extensionType: ATTEST_EXT, extensionData: sig })]
  });
  if (!r.welcome)
    fail("no welcome produced");
  if (r.newState.groupContext.epoch !== epoch)
    fail("unexpected epoch");
  wipe(r.consumed);
  committedEpochs.add(epochKey(state));
  const out = await save({ ...w, used: [...w.used, b64(ref)] }, r.newState, hash);
  return { group: out, commit: wire("commit", encode(mlsMessageEncoder, r.commit)), welcome: wire("welcome", encode(mlsMessageEncoder, r.welcome)) };
}
async function remove(group, id) {
  const { w, state, hash } = await load(group);
  requireOwner(w);
  requireActive(state);
  requireUncommitted(state);
  if (id === w.owner)
    fail("owner cannot remove itself");
  const leaf = leafOf(state.ratchetTree, id) ?? fail("not a member");
  const ctx = await context();
  const r = await createCommit({ context: ctx, state, extraProposals: [{ proposalType: defaultProposalTypes.remove, remove: { removed: leaf.index } }] });
  wipe(r.consumed);
  committedEpochs.add(epochKey(state));
  return { group: await save(w, r.newState, hash), commit: wire("commit", encode(mlsMessageEncoder, r.commit)) };
}
async function join2(me, owner, channel, welcome) {
  if (!validChannel(channel))
    fail("invalid channel");
  const ownerKey = publicKeyFromDid(owner) ?? fail("invalid owner");
  const { s } = deviceSecret(me);
  if (s.id === owner)
    fail("owner cannot join its own group");
  const m = decodeMessage("welcome", welcome);
  if (m.wireformat !== wireformats.mls_welcome)
    return fail("expected welcome");
  const ctx = await context();
  if (m.welcome.cipherSuite !== ctx.cipherSuite.id)
    fail("unexpected ciphersuite");
  const targets = m.welcome.secrets.map((x) => b64(x.newMember));
  const pkg = s.packages.find((p) => targets.includes(p.ref)) ?? fail("welcome is not for any unused key package of this device");
  if (spentPackages.has(pkg.ref))
    fail("key package already used");
  const pm = decodeMessage("keyPackage", pkg.pub);
  if (pm.wireformat !== wireformats.mls_key_package)
    return fail("malformed device package");
  const priv = decode(privateKeyPackageDecoder, unb64(pkg.priv));
  if (!priv)
    return fail("malformed device package");
  const { state, groupInfoExtensions } = await joinGroupWithExtensions({ context: ctx, welcome: m.welcome, keyPackage: pm.keyPackage, privateKeys: priv });
  if (!eq(state.groupContext.groupId, await groupIdFor(owner, channel)))
    fail("welcome is for a different group");
  const tree = leaves(state.ratchetTree);
  const ownerLeaf = tree.find((l) => l.id === owner);
  if (!ownerLeaf || ownerLeaf.index !== 0 || !eq(ownerLeaf.key, ownerKey))
    fail("pinned owner is not the group creator");
  if (!tree.some((l) => l.id === s.id))
    fail("device is not in the welcomed group");
  const ext = groupInfoExtensions.find((e) => e.extensionType === ATTEST_EXT);
  const ok = !!ext && ed25519.verify(ext.extensionData, attestation(state.groupContext.groupId, state.groupContext.epoch, unb64(pkg.ref)), ownerKey);
  if (!ok)
    fail("welcome not authorized by pinned owner");
  spentPackages.add(pkg.ref);
  const rest = { ...s, packages: s.packages.filter((p) => p.ref !== pkg.ref) };
  me.secret = JSON.stringify(rest);
  me.packages = rest.packages.map((p) => p.pub);
  return save({ v: 1, kind: "group", owner, me: s.id, channel, client: "", used: [] }, state);
}
async function seal(group, body) {
  if (typeof body !== "string")
    fail("body must be a string");
  const { w, state: loaded, hash } = await load(group);
  let state = loaded;
  requireActive(state);
  const ctx = await context();
  const key = sendKey(state);
  const high = sendHigh.get(key);
  if (high !== void 0) {
    const gap = high - sendGeneration(state);
    if (gap > MAX_SEND_SKIP)
      fail("restored group state is too far behind; resync");
    for (let i = 0; i < gap; i++) {
      const d = await createApplicationMessage({ context: ctx, state, message: new Uint8Array(0) });
      wipe(d.consumed);
      state = d.newState;
    }
    if (sendGeneration(state) < high)
      fail("cannot advance send ratchet");
  }
  const r = await createApplicationMessage({ context: ctx, state, message: enc.encode(body) });
  wipe(r.consumed);
  sendHigh.set(key, Math.max(high ?? 0, sendGeneration(r.newState)));
  return { group: await save(w, r.newState, hash), packet: wire("packet", encode(mlsMessageEncoder, r.message)) };
}
function ownLeafIndex(state) {
  return state.privatePath.leafIndex;
}
function sendGeneration(state) {
  return state.secretTree.leafNodes[ownLeafIndex(state) * 2]?.application.generation ?? 0;
}
function sendKey(state) {
  return `${b64(state.groupContext.groupId)}|${state.groupContext.epoch}|${ownLeafIndex(state)}`;
}
async function open(group, packet) {
  const { w, state, hash } = await load(group);
  requireActive(state);
  const m = decodeMessage("packet", packet);
  if (m.wireformat !== wireformats.mls_private_message)
    return fail("expected encrypted application packet");
  const pm = m.privateMessage;
  if (!eq(pm.groupId, state.groupContext.groupId))
    fail("packet is for a different group");
  if (pm.contentType !== contentTypes.application)
    fail("expected application content");
  if (pm.epoch !== state.groupContext.epoch)
    fail("packet outside current epoch");
  const tree = state.ratchetTree;
  const r = await processMessage({ context: await context(), state, message: m, callback: rejectAllHandshakes });
  if (r.kind !== "applicationMessage")
    return fail("expected application message");
  wipe(r.consumed);
  const node = tree[r.senderLeafIndex * 2];
  if (!node || node.nodeType !== nodeTypes.leaf)
    return fail("unknown sender");
  const sender = identityOf(node.leaf.credential);
  const key = sender === void 0 ? void 0 : publicKeyFromDid(sender);
  if (!sender || !key || !eq(key, node.leaf.signaturePublicKey))
    return fail("unauthenticated sender");
  let body;
  try {
    body = dec.decode(r.message);
  } catch {
    return fail("body is not utf-8");
  }
  return { group: await save(w, r.newState, hash), sender, body };
}
async function advance(group, owner, commit) {
  const { w, state, hash } = await load(group);
  if (owner !== w.owner)
    fail("owner does not match pinned owner");
  requireActive(state);
  if (w.me === w.owner)
    fail("owner applies its own commits locally");
  const m = decodeMessage("commit", commit);
  if (m.wireformat !== wireformats.mls_private_message)
    return fail("expected encrypted commit");
  const pm = m.privateMessage;
  if (!eq(pm.groupId, state.groupContext.groupId))
    fail("commit is for a different group");
  if (pm.contentType !== contentTypes.commit)
    fail("expected commit content");
  if (pm.epoch !== state.groupContext.epoch)
    fail(pm.epoch < state.groupContext.epoch ? "stale commit" : "commit from a future epoch");
  const ownerLeaf = leafOf(state.ratchetTree, owner)?.index ?? fail("owner not in group");
  const callback = (incoming) => {
    if (incoming.kind !== "commit" || incoming.senderLeafIndex !== ownerLeaf)
      return "reject";
    for (const p of incoming.proposals) {
      if (p.senderLeafIndex !== ownerLeaf)
        return "reject";
      const t = p.proposal.proposalType;
      if (t !== defaultProposalTypes.add && t !== defaultProposalTypes.remove)
        return "reject";
      if (t === defaultProposalTypes.remove && p.proposal.remove.removed === ownerLeaf)
        return "reject";
    }
    return "accept";
  };
  const r = await processMessage({ context: await context(), state, message: m, callback });
  if (r.kind !== "newState" || r.actionTaken !== "accept")
    return fail("unexpected commit rejected");
  if (r.senderLeafIndex !== ownerLeaf)
    fail("commit not from owner");
  wipe(r.consumed);
  const removed = r.newState.groupActiveState.kind === "removedFromGroup";
  if (!removed && r.newState.groupContext.epoch !== state.groupContext.epoch + 1n)
    fail("unexpected epoch");
  return save(w, r.newState, hash);
}
async function sign(me, body) {
  if (typeof body !== "string")
    fail("body must be a string");
  const { seed } = deviceSecret(me);
  return wire("signature", ed25519.sign(concat2(SIGN_LABEL, enc.encode(body)), seed));
}
async function verify(id, body, signature) {
  try {
    const pub = publicKeyFromDid(id);
    if (!pub || typeof body !== "string")
      return false;
    const sig = unwire("signature", signature);
    return sig.length === 64 && ed25519.verify(sig, concat2(SIGN_LABEL, enc.encode(body)), pub);
  } catch {
    return false;
  }
}
async function restoreUnpublished(group) {
  let w;
  try {
    w = parseGroupSecret(group);
  } catch {
    return;
  }
  const hash = await stateDigest(w);
  if (!spentStates.delete(hash))
    return;
  const state = await decodeGroup(group, w);
  if (w.owner === w.me)
    committedEpochs.delete(epochKey(state));
  setFloor(floorKey(w, state), state.groupContext.epoch, hash);
}
function restoreUnpublishedDevice(before, after) {
  if (before.id !== after.id)
    fail("device mismatch");
  const { s } = deviceSecret(before);
  const keep = new Set(deviceSecret(after).s.packages.map((p) => p.ref));
  for (const p of s.packages)
    if (!keep.has(p.ref))
      spentPackages.delete(p.ref);
}
var SUITE, ATTEST_EXT, MAX_PACKAGES, MIN_REMAINING, MAX_LIFETIME, CLOCK_SKEW, MAX_SEND_SKIP, enc, dec, WIRE, MlsFailure, fail, b64, unb64, ED_PREFIX, authService, suite, MAX_SPENT_STATES, MAX_TRACKED_GROUPS, spentStates, spentPackages, epochFloor, sendHigh, committedEpochs, nowSec, wipe, rejectAllHandshakes, SIGN_LABEL;
var init_mls = __esm({
  "../courier-channels/dist/mls.js"() {
    "use strict";
    init_ed25519();
    init_base();
    init_src();
    SUITE = "MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519";
    ATTEST_EXT = 61633;
    MAX_PACKAGES = 256;
    MIN_REMAINING = 2 * 86400;
    MAX_LIFETIME = 40 * 86400;
    CLOCK_SKEW = 300;
    MAX_SEND_SKIP = 150;
    enc = new TextEncoder();
    dec = new TextDecoder("utf-8", { fatal: true });
    WIRE = { keyPackage: "ckp1.", welcome: "cwl1.", commit: "ccm1.", packet: "cpk1.", signature: "csg1." };
    MlsFailure = class extends Error {
      constructor(message) {
        super(`mls: ${message}`);
        this.name = "MlsFailure";
      }
    };
    fail = (message) => {
      throw new MlsFailure(message);
    };
    b64 = (b) => base64urlnopad.encode(b);
    unb64 = (s) => {
      try {
        return base64urlnopad.decode(s);
      } catch {
        return fail("malformed base64");
      }
    };
    ED_PREFIX = new Uint8Array([237, 1]);
    authService = {
      batchSize: 64,
      async validateCredentialBatch(batches) {
        for (const batch of batches)
          for (const item of batch) {
            const id = identityOf(item.credential);
            const pub = id === void 0 ? void 0 : publicKeyFromDid(id);
            if (!pub || !eq(pub, item.signaturePublicKey))
              return { kind: "error", error: "credential is not bound to its did:key" };
            if (item.oldCredential && identityOf(item.oldCredential.credential) !== id)
              return { kind: "error", error: "identity change" };
          }
        return { kind: "ok" };
      }
    };
    MAX_SPENT_STATES = 1e4;
    MAX_TRACKED_GROUPS = 1e4;
    spentStates = /* @__PURE__ */ new Set();
    spentPackages = /* @__PURE__ */ new Set();
    epochFloor = /* @__PURE__ */ new Map();
    sendHigh = /* @__PURE__ */ new Map();
    committedEpochs = /* @__PURE__ */ new Set();
    nowSec = () => Math.floor(Date.now() / 1e3);
    wipe = (xs) => xs.forEach(zeroOutUint8Array);
    rejectAllHandshakes = () => "reject";
    SIGN_LABEL = enc.encode("xyz.tinycloud.courier/sign/v1\n");
  }
});

// ../courier-channels/dist/engine.js
var engine_exports = {};
__export(engine_exports, {
  CourierError: () => CourierError,
  TASK_STATES: () => TASK_STATES,
  agentWorkspace: () => agentWorkspace,
  ownerWorkspace: () => ownerWorkspace,
  parseInvitation: () => parseInvitation
});
async function net(fn2) {
  try {
    return await fn2();
  } catch (e) {
    if (e instanceof Retry)
      throw e;
    throw new Retry("network unavailable");
  }
}
function rid(prefix) {
  const b = new Uint8Array(12);
  globalThis.crypto.getRandomValues(b);
  return prefix + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
function cleanLabel(x, what) {
  if (!isStr(x))
    throw new CourierError("invalid-input", what + " must be a string");
  const v = x.trim();
  if (!v || v.length > 80 || /[\u0000-\u001f\u007f]/.test(v))
    throw new CourierError("invalid-input", what + " must be 1-80 printable characters");
  return v;
}
function parseJson2(s) {
  try {
    return JSON.parse(s);
  } catch {
    return void 0;
  }
}
function connectedOf(t) {
  const c = t;
  return isObj(c.access) && isObj(c.delivery) ? t : void 0;
}
function seqSet(prefix, keys) {
  const out = /* @__PURE__ */ new Set();
  for (const k of keys) {
    if (!k.startsWith(prefix))
      continue;
    const rest = k.slice(prefix.length);
    if (/^\d{12}$/.test(rest))
      out.add(Number(rest));
  }
  return out;
}
async function encodeFrame(me, head, body) {
  const p = JSON.stringify({ v: V, ...head, body });
  return JSON.stringify({ p, s: await sign(me, p) });
}
async function decodeFrame(value, head) {
  const outer = parseJson2(value);
  if (!isObj(outer) || !isStr(outer.p) || !isStr(outer.s))
    return void 0;
  const f = parseJson2(outer.p);
  if (!isObj(f) || f.v !== V || f.from !== head.from || f.to !== head.to || f.dir !== head.dir || f.seq !== head.seq || !isObj(f.body))
    return void 0;
  if (!await verify(head.from, outer.p, outer.s))
    return void 0;
  return f.body;
}
function parseTicket(x, channel) {
  if (!isObj(x))
    return void 0;
  const { cid, subject, expires, wire: wire2 } = x;
  if (!isStr(cid) || !isStr(subject) || !isStr(wire2) || x.channel !== channel || !Number.isSafeInteger(expires))
    return void 0;
  if (cid.length > 512 || subject.length > 512 || wire2.length > 65536)
    return void 0;
  return { cid, channel, subject, expires, wire: wire2 };
}
function checkOwnerBody(b) {
  const ch = b.channel;
  switch (b.kind) {
    case "revoked":
      return { kind: "revoked" };
    case "removed":
      return isStr(ch) ? { kind: "removed", channel: ch } : void 0;
    case "commit":
      return isStr(ch) && isStr(b.commit) && Number.isSafeInteger(b.epoch) ? { kind: "commit", channel: ch, epoch: b.epoch, commit: b.commit } : void 0;
    case "welcome": {
      if (!isStr(ch) || !isStr(b.welcome))
        return void 0;
      const ticket = parseTicket(b.ticket, ch);
      return ticket && { kind: "welcome", channel: ch, welcome: b.welcome, ticket };
    }
    case "ticket": {
      if (!isStr(ch))
        return void 0;
      const ticket = parseTicket(b.ticket, ch);
      return ticket && { kind: "ticket", channel: ch, ticket };
    }
    case "meta":
      return isStr(ch) && isStr(b.packet) && b.packet.length < 1 << 20 && Number.isSafeInteger(b.epoch) ? { kind: "meta", channel: ch, epoch: b.epoch, packet: b.packet } : void 0;
    default:
      return void 0;
  }
}
function parseTask(x) {
  if (x === void 0)
    return void 0;
  if (!isObj(x) || !isStr(x.id) || !TASK_ID.test(x.id) || !isStr(x.contextId) || !TASK_ID.test(x.contextId))
    return false;
  if (!TASK_STATES.includes(x.state))
    return false;
  const task = { id: x.id, state: x.state, contextId: x.contextId };
  if (x.artifacts !== void 0) {
    if (!Array.isArray(x.artifacts) || x.artifacts.length > 16)
      return false;
    const arts = [];
    for (const a of x.artifacts) {
      if (!isObj(a) || !isStr(a.name) || a.name.length > 200 || !isStr(a.text) || a.text.length > 64e3)
        return false;
      arts.push({ name: a.name, text: a.text });
    }
    task.artifacts = arts;
  }
  return task;
}
function parsePost(raw, ch, sender) {
  if (!isObj(raw) || raw.t !== "post" || raw.channel !== ch.id)
    return void 0;
  const { id, text, at, mentions, replyTo } = raw;
  if (!isStr(id) || !ID.test(id) || !isStr(text) || text.length > MAX_TEXT)
    return void 0;
  if (typeof at !== "number" || !Number.isSafeInteger(at) || !Number.isFinite(new Date(at).getTime()))
    return void 0;
  if (!Array.isArray(mentions) || mentions.length > MAX_MENTIONS)
    return void 0;
  if (!mentions.every((m) => isStr(m) && ch.members.includes(m)) || unique(mentions).length !== mentions.length)
    return void 0;
  if (replyTo !== void 0 && (!isStr(replyTo) || !ID.test(replyTo)))
    return void 0;
  const task = parseTask(raw.task);
  if (task === false)
    return void 0;
  if (!text && !task)
    return void 0;
  const post2 = { id, channel: ch.id, sender, text, at, mentions: [...mentions] };
  if (replyTo !== void 0)
    post2.replyTo = replyTo;
  if (task)
    post2.task = task;
  return post2;
}
function parseMember(x) {
  if (!isObj(x) || !isStr(x.id) || !DID.test(x.id) || !isStr(x.name) || x.name.length > 80)
    return void 0;
  if (x.role !== "human" && x.role !== "agent" || typeof x.paused !== "boolean")
    return void 0;
  return { id: x.id, name: x.name, role: x.role, paused: x.paused };
}
function parseChannel(x, id) {
  if (!isObj(x) || x.id !== id || !isStr(x.room) || !isStr(x.name) || x.room.length > 80 || x.name.length > 80)
    return void 0;
  if (x.visibility !== "room" && x.visibility !== "private")
    return void 0;
  if (!Array.isArray(x.members) || !x.members.every((m) => isStr(m) && DID.test(m)))
    return void 0;
  return { id, room: x.room, name: x.name, visibility: x.visibility, members: unique(x.members) };
}
async function parseInvitation(text) {
  const o = isStr(text) ? parseJson2(text.trim()) : void 0;
  const bad = () => new CourierError("invalid-input", "invalid agent invitation");
  if (!isObj(o) || o.v !== V || o.kind !== INVITE_KIND || !isStr(o.id) || !DID.test(o.id) || !isStr(o.session) || !SESSION.test(o.session) || !isStr(o.sig))
    throw bad();
  if (!/^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/.test(o.session))
    throw bad();
  const pk = o.packages;
  if (!Array.isArray(pk) || pk.length < 1 || pk.length > MAX_HELD_PACKAGES || !pk.every((p) => isStr(p) && p.length > 0 && p.length < 65536))
    throw bad();
  const packages = pk;
  if (unique(packages).length !== packages.length)
    throw bad();
  if (!await verify(o.id, inviteCanon(o.id, o.session, packages), o.sig))
    throw bad();
  return { id: o.id, session: o.session, packages };
}
function loadState(raw, kind) {
  if (raw === void 0)
    return void 0;
  const o = parseJson2(raw);
  if (!isObj(o) || o.v !== V || o.kind !== kind || !isObj(o.device) || !Array.isArray(o.pending) || !Array.isArray(o.ctl))
    throw new CourierError("corrupt-vault", "vault does not hold a v3 " + kind + " workspace");
  return o;
}
async function ownerWorkspace(transport, vault) {
  if (!connectedOf(transport))
    throw new CourierError("not-ready", "owner workspace requires a connected transport");
  let s = loadState(await vault.load(), "owner");
  let fresh = false;
  if (!s) {
    const device3 = await device(1);
    const general = rid("ch_");
    s = {
      v: V,
      kind: "owner",
      device: device3,
      pending: [],
      ctl: [],
      rejected: 0,
      tails: {},
      seqs: {},
      tickets: {},
      removals: [],
      members: [{ id: device3.id, name: "Owner", role: "human", paused: false }],
      channels: [{ id: general, room: "Home", name: "general", visibility: "room", members: [device3.id] }],
      groups: { [general]: await createGroup2(device3, general) },
      messages: [],
      agents: {}
    };
    fresh = true;
  }
  const ws = new OwnerEngine(transport, vault, s);
  try {
    await ws.boot(fresh);
  } catch (e) {
    ws.close();
    throw e;
  }
  return ws;
}
async function agentWorkspace(transport, vault, sessionDid) {
  let s = loadState(await vault.load(), "agent");
  const session = sessionDid ?? connectedOf(transport)?.access.session;
  if (session !== void 0 && (!isStr(session) || !SESSION.test(session)))
    throw new CourierError("invalid-input", "invalid session DID");
  if (s) {
    if (session !== void 0 && session !== s.session)
      throw new CourierError("conflict", "session DID does not match this agent identity");
  } else {
    if (session === void 0)
      throw new CourierError("invalid-input", "sessionDid is required for agent enrollment");
    const device3 = await device(AGENT_PACKAGES);
    if (!DID.test(device3.id))
      throw new CourierError("invalid-input", "device id is not a did:key");
    const sig = await sign(device3, inviteCanon(device3.id, session, device3.packages));
    const invitation = JSON.stringify({ v: V, kind: INVITE_KIND, id: device3.id, session, packages: device3.packages, sig });
    s = {
      v: V,
      kind: "agent",
      device: device3,
      invitation,
      session,
      status: "unpinned",
      pending: [],
      ctl: [],
      rejected: 0,
      inCursor: 0,
      outSeq: 0,
      groups: {},
      tails: {},
      seqs: {},
      tickets: {},
      channels: [],
      members: [],
      messages: [],
      wakes: [],
      woken: []
    };
    await vault.save(JSON.stringify(s));
  }
  return new AgentEngine(transport, vault, s);
}
var CourierError, Retry, V, AGENT_PACKAGES, LOW_PACKAGES, MAX_HELD_PACKAGES, BASE_MS, MAX_BACKOFF_MS, MAX_TEXT, MAX_MENTIONS, MAX_MESSAGES, MAX_WOKEN, MAX_WAKES, MAX_PENDING, MAX_CTL, LOOP_CAP, RENEW_BEFORE_MS, RENEW_GAP_MS, EXPIRED_MS, CHECK_MS, CHECK_RETRY_MS, LOOKAHEAD, TASK_STATES, DID, SESSION, ID, TASK_ID, INVITE_KIND, isStr, isObj, clone, unique, sameSet, inbox, outbox, seqKey, inviteCanon, Serial, Core, pairKey, OwnerEngine, AgentEngine;
var init_engine = __esm({
  "../courier-channels/dist/engine.js"() {
    "use strict";
    init_mls();
    init_contract();
    CourierError = class extends Error {
      code;
      constructor(code, message) {
        super(message);
        this.code = code;
        this.name = "CourierError";
      }
    };
    Retry = class extends Error {
    };
    V = 3;
    AGENT_PACKAGES = 12;
    LOW_PACKAGES = 6;
    MAX_HELD_PACKAGES = 64;
    BASE_MS = 2e3;
    MAX_BACKOFF_MS = 3e4;
    MAX_TEXT = 16e3;
    MAX_MENTIONS = 32;
    MAX_MESSAGES = 5e3;
    MAX_WOKEN = 4e3;
    MAX_WAKES = 1e3;
    MAX_PENDING = 256;
    MAX_CTL = 4096;
    LOOP_CAP = 5;
    RENEW_BEFORE_MS = 24 * 36e5;
    RENEW_GAP_MS = 36e5;
    EXPIRED_MS = 5 * 6e4;
    CHECK_MS = 15 * 6e4;
    CHECK_RETRY_MS = 6e4;
    LOOKAHEAD = 64;
    TASK_STATES = ["submitted", "working", "input-required", "completed", "canceled", "failed", "rejected", "auth-required", "unknown"];
    DID = /^did:key:z[1-9A-HJ-NP-Za-km-z]{16,128}$/;
    SESSION = /^did:[a-z0-9]{1,16}:[A-Za-z0-9._:%-]{1,256}$/;
    ID = /^[A-Za-z0-9_-]{8,64}$/;
    TASK_ID = /^[A-Za-z0-9_.:-]{1,128}$/;
    INVITE_KIND = "courier-agent-invitation";
    isStr = (x) => typeof x === "string";
    isObj = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
    clone = (x) => structuredClone(x);
    unique = (xs) => [...new Set(xs)];
    sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
    inbox = (id) => ROOT + "devices/" + id + "/in/";
    outbox = (id) => ROOT + "devices/" + id + "/out/";
    seqKey = (n) => String(n).padStart(12, "0");
    inviteCanon = (id, session, packages) => JSON.stringify({ v: V, kind: INVITE_KIND, id, session, packages });
    Serial = class {
      tail = Promise.resolve();
      run(fn2) {
        const r = this.tail.then(fn2, fn2);
        this.tail = r.catch(() => void 0);
        return r;
      }
    };
    Core = class {
      t;
      vault;
      s;
      serial = new Serial();
      listeners = /* @__PURE__ */ new Set();
      online = false;
      closed = false;
      committed = false;
      saved;
      constructor(t, vault, s) {
        this.t = t;
        this.vault = vault;
        this.s = s;
      }
      get me() {
        return this.s.device.id;
      }
      onPost(_p) {
      }
      /** Channels this member may append to / drain right now. */
      canUse(_channel) {
        return true;
      }
      emit() {
        if (!this.listeners.size)
          return;
        const snap = this.snapshot();
        for (const l of [...this.listeners]) {
          try {
            l(snap);
          } catch {
          }
        }
      }
      /** Serialized operation. In-memory state rolls back unless already persisted. */
      op(fn2, mutating = true) {
        return this.serial.run(async () => {
          if (this.closed)
            throw new CourierError("closed", "workspace closed");
          if (mutating && this.s.fault)
            throw new CourierError("conflict", "workspace halted (fail closed): " + this.s.fault);
          const backup = clone(this.s);
          this.committed = false;
          try {
            return await fn2();
          } catch (e) {
            const durable = this.committed && this.saved !== void 0 ? JSON.parse(this.saved) : backup;
            await this.restore(durable);
            if (e instanceof Retry) {
              this.online = false;
              throw new CourierError("not-ready", "network unavailable; retry later");
            }
            throw e;
          } finally {
            this.emit();
          }
        });
      }
      async restore(durable) {
        for (const [id, g] of Object.entries(durable.groups)) {
          if (g.state !== this.s.groups[id]?.state)
            await restoreUnpublished(g);
        }
        if (durable.device.secret !== this.s.device.secret)
          restoreUnpublishedDevice(durable.device, this.s.device);
        this.s = durable;
      }
      async persist() {
        const j = JSON.stringify(this.s);
        await this.vault.save(j);
        this.saved = j;
        this.committed = true;
      }
      conn() {
        const c = connectedOf(this.t);
        if (!c)
          throw new CourierError("not-ready", "not connected");
        return c;
      }
      enqueueCtl(key, value) {
        if (this.s.ctl.length >= MAX_CTL)
          throw new CourierError("exhausted", "control queue full; reconnect to drain it");
        this.s.ctl.push({ key, value });
      }
      /** Publishes persisted control frames in order. Conflicting existing frames halt the workspace. */
      async flushCtl() {
        if (!connectedOf(this.t))
          return;
        while (this.s.ctl.length && !this.s.fault) {
          const w = this.s.ctl[0];
          try {
            await this.t.create(w.key, w.value);
          } catch {
            let cur;
            try {
              cur = await this.t.read(w.key);
            } catch {
              this.online = false;
              return;
            }
            if (cur === void 0) {
              this.online = false;
              return;
            }
            if (cur !== w.value) {
              this.s.fault = "control conflict";
              this.online = false;
              return;
            }
          }
          this.s.ctl.shift();
          this.online = true;
        }
      }
      /** Unsent posts sealed for an epoch that has since changed are dropped, never re-encrypted. */
      dropStale() {
        const stale = this.s.pending.filter((p) => this.s.groups[p.channel]?.epoch !== p.epoch);
        if (!stale.length)
          return;
        const ids = new Set(stale.map((p) => p.channel + "\n" + p.post));
        this.s.pending = this.s.pending.filter((p) => !stale.includes(p));
        this.s.messages = this.s.messages.filter((m) => !(m.sender === this.me && ids.has(m.channel + "\n" + m.id)));
        this.s.rejected += stale.length;
      }
      async flushPosts() {
        this.dropStale();
        const c = connectedOf(this.t);
        if (!c || this.s.fault)
          return;
        for (let i = 0; i < this.s.pending.length; ) {
          const p = this.s.pending[i];
          if (!this.canUse(p.channel) || this.s.pending.slice(0, i).some((q) => q.channel === p.channel)) {
            i++;
            continue;
          }
          try {
            const owner = this.s.groups[p.channel].members[0];
            const fenced = () => owner !== this.me && c.delivery.closed(p.channel, p.epoch, owner);
            if (await fenced()) {
              i++;
              continue;
            }
            await c.delivery.append(p.channel, p.epoch, this.me, p.seq, p.value);
            if (await fenced()) {
              i++;
              continue;
            }
          } catch {
            this.online = false;
            i++;
            continue;
          }
          this.s.pending.splice(i, 1);
          this.online = true;
        }
      }
      view(c, members) {
        const ch = this.s.channels.find((x) => x.id === c);
        return ch ? { ...ch, members: [...members] } : { id: c, room: "", name: "", visibility: "private", members: [...members] };
      }
      /** Seal locally; the exact ciphertext is persisted before any append is attempted. */
      async sealPost(ch, post2) {
        if (this.s.pending.length >= MAX_PENDING)
          throw new CourierError("exhausted", "too many unsent messages; reconnect first");
        const g = this.s.groups[ch.id];
        const E = g.epoch;
        const { sender: _s, ...rest } = post2;
        const r = await seal(g, JSON.stringify({ t: "post", v: V, e: E, sender: this.me, ...rest }));
        this.s.groups[ch.id] = r.group;
        let sq = this.s.seqs[ch.id];
        if (!sq || sq.epoch !== E)
          sq = this.s.seqs[ch.id] = { epoch: E, next: 0 };
        const seq = sq.next++;
        this.s.pending.push({ channel: ch.id, epoch: E, seq, value: r.packet, post: post2.id });
        this.s.messages.push(post2);
        this.trimMessages(this.s.messages);
      }
      /** Drains the channel's current epoch directly from Delivery. Network errors throw Retry. */
      async drain(c) {
        const g = this.s.groups[c];
        const conn = connectedOf(this.t);
        if (!g || !conn || !this.canUse(c))
          return;
        const E = g.epoch;
        let tail = this.s.tails[c];
        if (!tail || tail.epoch !== E) {
          const token = tail && tail.epoch < E ? tail.cursor.token : void 0;
          tail = { epoch: E, cursor: isStr(token) ? { seen: {}, token } : { seen: {} } };
          this.s.tails[c] = tail;
        }
        const senders = g.members.filter((m) => m !== this.me);
        if (!senders.length)
          return;
        const cursor = tail.cursor;
        await net(() => conn.delivery.drain(c, E, senders, cursor, (item) => this.receive(c, E, item)));
        this.online = true;
      }
      async receive(c, E, item) {
        const g = this.s.groups[c];
        if (!g || g.epoch !== E || !isObj(item) || item.epoch !== E || item.sender === this.me || !g.members.includes(item.sender) || !isStr(item.value)) {
          this.s.rejected++;
          return false;
        }
        let r;
        try {
          r = await open(g, item.value);
        } catch {
          this.s.rejected++;
          return false;
        }
        if (r.sender !== item.sender) {
          await restoreUnpublished(g);
          this.s.rejected++;
          return false;
        }
        this.s.groups[c] = r.group;
        const raw = parseJson2(r.body);
        if (!isObj(raw) || raw.v !== V || raw.e !== E || raw.sender !== item.sender || raw.channel !== c) {
          this.s.rejected++;
          return false;
        }
        const post2 = parsePost(raw, this.view(c, r.group.members), item.sender);
        if (!post2) {
          this.s.rejected++;
          return false;
        }
        if (this.s.messages.some((m) => m.id === post2.id && m.channel === c))
          return true;
        this.s.messages.push(post2);
        this.trimMessages(this.s.messages);
        this.onPost(post2);
        return true;
      }
      async listSeqs(prefix) {
        const keys = await net(() => this.t.list(prefix));
        this.online = true;
        return seqSet(prefix, keys);
      }
      base() {
        return { me: this.me, connected: this.online && !this.s.fault && !this.closed, pending: this.s.pending.length + this.s.ctl.length };
      }
      trimMessages(list) {
        if (list.length > MAX_MESSAGES)
          list.splice(0, list.length - MAX_MESSAGES);
      }
      async saveIfChanged(before) {
        if (JSON.stringify(this.s) !== before)
          await this.persist();
      }
    };
    pairKey = (channel, agent) => channel + "\n" + agent;
    OwnerEngine = class extends Core {
      timer;
      delay = BASE_MS;
      unlisten;
      /** Next host status sweep of held tickets. 0 forces one on boot (e.g. after re-sign-in). */
      checkAt = 0;
      /** In-memory backoff per (channel, agent) after a failed renewal step. */
      retryAt = /* @__PURE__ */ new Map();
      async boot(fresh) {
        const c = this.conn();
        if (fresh)
          await this.persist();
        await c.access.bind(this.me);
        this.online = true;
        await this.refresh().catch(() => void 0);
        try {
          this.unlisten = c.delivery.listen?.(() => this.schedule(50));
        } catch {
        }
        this.schedule(this.delay);
      }
      schedule(ms) {
        if (this.closed)
          return;
        if (this.timer)
          clearTimeout(this.timer);
        this.timer = setTimeout(() => {
          this.timer = void 0;
          this.refresh().catch(() => void 0).finally(() => {
            this.delay = this.online ? BASE_MS : Math.min(this.delay * 2, MAX_BACKOFF_MS);
            if (!this.timer)
              this.schedule(this.delay);
          });
        }, ms);
        this.timer.unref?.();
      }
      snapshot() {
        return clone({ ...this.base(), members: this.s.members, channels: this.s.channels, messages: this.s.messages });
      }
      subscribe(listener) {
        this.listeners.add(listener);
        return () => {
          this.listeners.delete(listener);
        };
      }
      close() {
        if (this.closed)
          return;
        this.closed = true;
        if (this.timer)
          clearTimeout(this.timer);
        try {
          this.unlisten?.();
        } catch {
        }
        this.listeners.clear();
        this.vault.close();
      }
      channel(id) {
        const ch = this.s.channels.find((c) => c.id === id);
        if (!ch)
          throw new CourierError("not-found", "unknown channel");
        return ch;
      }
      activeAgent(id) {
        const a = this.s.agents[id];
        if (!a || a.status !== "active")
          throw new CourierError("not-found", "unknown agent");
        return a;
      }
      agentMembers(ch) {
        return ch.members.filter((m) => m !== this.me && this.s.agents[m]?.status === "active");
      }
      roster(room) {
        const home = room === "Home" ? this.s.channels.find((c) => c.room === "Home" && c.name === "general" && c.visibility === "room") : void 0;
        const anchor = home ?? this.s.channels.find((c) => c.room === room && c.visibility === "room");
        return anchor && [...anchor.members];
      }
      wanted(members) {
        if (!Array.isArray(members) || !members.every(isStr))
          throw new CourierError("invalid-input", "members must be ids");
        const want = unique([this.me, ...members]);
        for (const id of want)
          if (id !== this.me)
            this.activeAgent(id);
        return want;
      }
      async toAgent(id, body) {
        const link = this.s.agents[id];
        if (!link || link.status === "revoked")
          throw new CourierError("not-found", "unknown agent");
        const seq = link.inSeq++;
        this.enqueueCtl(inbox(id) + seqKey(seq), await encodeFrame(this.s.device, { from: this.me, to: id, dir: "in", seq }, body));
      }
      /** Commits spend group state; ensure their control frames fit before committing. */
      ctlRoom(n) {
        if (this.s.ctl.length + n > MAX_CTL)
          throw new CourierError("exhausted", "control queue full; reconnect to drain it");
      }
      /** Metadata is MLS-sealed once in the current epoch; every agent member gets the identical ciphertext. */
      async sendMeta(ch) {
        const to = this.agentMembers(ch);
        if (!to.length)
          return;
        const members = ch.members.map((id) => this.s.members.find((m) => m.id === id)).filter((m) => !!m);
        const g = this.s.groups[ch.id], E = g.epoch;
        const r = await seal(g, JSON.stringify({ t: "meta", v: V, e: E, channel: ch, members }));
        this.s.groups[ch.id] = r.group;
        for (const a of to)
          await this.toAgent(a, { kind: "meta", channel: ch.id, epoch: E, packet: r.packet });
      }
      get adds() {
        return this.s.additions ??= [];
      }
      get renews() {
        return this.s.renewals ??= [];
      }
      removing(c, agent) {
        return this.s.removals.some((r) => r.channel === c && r.agent === agent);
      }
      /**
       * M2: plans ticket replacements for current members. Expiry is checked locally on every refresh
       * (no network); host status (revoked or expired) is checked on boot and then only every
       * CHECK_MS, sequentially, stopping at the first transient failure.
       */
      async planRenewals() {
        const now = Date.now(), a = this.conn().access;
        const host = now >= this.checkAt && typeof a.active === "function";
        let failed = false, planned = false;
        for (const ch of this.s.channels) {
          for (const [agent, t] of Object.entries(this.s.tickets[ch.id] ?? {})) {
            if (!ch.members.includes(agent) || this.s.agents[agent]?.status !== "active")
              continue;
            if (this.removing(ch.id, agent) || this.renews.some((r) => r.channel === ch.id && r.agent === agent))
              continue;
            const lapsed = t.expires <= now + EXPIRED_MS;
            let stale = t.expires <= now;
            let need = lapsed || t.expires - now < RENEW_BEFORE_MS && now - (this.s.renewedAt?.[pairKey(ch.id, agent)] ?? 0) >= RENEW_GAP_MS;
            if (!need && host && !failed) {
              try {
                stale = !await a.active(t);
                need = stale;
                this.online = true;
              } catch {
                failed = true;
                this.online = false;
              }
            }
            if (!need)
              continue;
            this.renews.push(stale ? { channel: ch.id, agent, old: t, stale: true } : { channel: ch.id, agent, old: t });
            planned = true;
          }
        }
        if (host)
          this.checkAt = Date.now() + (failed ? CHECK_RETRY_MS : CHECK_MS);
        if (planned)
          await this.persist();
      }
      /** Replays renewal intents independently; a failing one backs off without blocking the others. */
      async completeRenewals() {
        for (let i = 0; i < this.renews.length; ) {
          const r = this.renews[i], k = pairKey(r.channel, r.agent);
          if ((this.retryAt.get(k) ?? 0) > Date.now()) {
            i++;
            continue;
          }
          let done;
          try {
            done = await this.renewOne(r);
          } catch (e) {
            if (!(e instanceof Retry) && !(e instanceof CourierError))
              throw e;
            if (e instanceof Retry)
              this.online = false;
            this.retryAt.set(k, Date.now() + CHECK_RETRY_MS);
            i++;
            continue;
          }
          this.retryAt.delete(k);
          if (!done) {
            i++;
            continue;
          }
          const at = this.renews.indexOf(r);
          if (at >= 0)
            this.renews.splice(at, 1);
          await this.persist();
        }
      }
      /** One renewal step sequence. Returns true when the intent is finished. */
      async renewOne(r) {
        const k = pairKey(r.channel, r.agent);
        const ch = this.s.channels.find((c) => c.id === r.channel), link = this.s.agents[r.agent];
        if (!ch || !link || link.status !== "active" || !ch.members.includes(r.agent) || this.removing(r.channel, r.agent)) {
          const minted = [r.ticket, r.prepared, r.stale ? void 0 : r.old].filter((t) => !!t);
          if (minted.length) {
            const cur = this.s.removals.find((x) => x.channel === r.channel && x.agent === r.agent);
            if (cur)
              this.addExtra(cur, minted);
            else {
              const x = { channel: r.channel, agent: r.agent };
              this.addExtra(x, minted);
              this.s.removals.push(x);
            }
          }
          return true;
        }
        const a = this.conn().access;
        if (!r.ticket) {
          const old = r.old, resume = r.prepared;
          const t = await net(() => a.issue(ch.id, r.agent, link.session, async (p) => {
            r.prepared = p;
            await this.persist();
          }, resume, old));
          const ok = parseTicket(t, ch.id);
          if (!ok || ok.subject !== r.agent || ok.expires <= Date.now() + EXPIRED_MS)
            throw new CourierError("conflict", "node issued an invalid or stale replacement grant");
          if (ok.cid === old.cid) {
            (this.s.renewedAt ??= {})[k] = Date.now();
            return true;
          }
          r.ticket = ok;
          delete r.prepared;
          await this.persist();
        }
        if (!r.frame) {
          this.ctlRoom(1);
          const key = inbox(r.agent) + seqKey(link.inSeq);
          (this.s.tickets[ch.id] ??= {})[r.agent] = r.ticket;
          await this.toAgent(r.agent, { kind: "ticket", channel: ch.id, ticket: r.ticket });
          r.frame = key;
          (this.s.renewedAt ??= {})[k] = Date.now();
          await this.persist();
        }
        await this.flushCtl();
        if (this.s.ctl.some((w) => w.key === r.frame))
          return false;
        if (!r.stale)
          await this.retire(r.old);
        return true;
      }
      busy(c) {
        return this.s.removals.some((r) => r.channel === c) || this.adds.some((a) => a.channel === c);
      }
      /** Before an epoch change, publish our own posts and collect peers' posts for the old epoch. */
      async settle(c) {
        await this.flushPosts();
        if (this.s.pending.some((p) => p.channel === c))
          throw new Retry("unsent posts must be published before the epoch changes");
        const g = this.s.groups[c];
        if (g.members.length > 1)
          await net(() => this.conn().delivery.fence(c, g.epoch, this.me));
        await this.drain(c);
        if (this.s.tails[c]?.cursor.more) {
          await this.persist();
          throw new Retry("old epoch is still catching up");
        }
      }
      async usablePackage(id, link) {
        while (link.packages.length) {
          const p = link.packages[0];
          if (await usablePackage(id, p))
            return p;
          link.packages.shift();
        }
        throw new CourierError("exhausted", "agent has no usable key packages; let it refresh to replenish");
      }
      async intendAddition(ch, id) {
        this.activeAgent(id);
        if (ch.members.includes(id) || this.adds.some((a) => a.channel === ch.id && a.agent === id))
          return;
        this.adds.push({ channel: ch.id, agent: id });
      }
      /** Replays addition intents in order. A receipt is persisted before the commit; stale ones are reissued. */
      async completeAdditions() {
        while (this.adds.length) {
          const a = this.adds[0];
          const ch = this.s.channels.find((c) => c.id === a.channel);
          const link = this.s.agents[a.agent];
          if (!ch || !link || link.status !== "active" || ch.members.includes(a.agent)) {
            if (a.ticket && !ch?.members.includes(a.agent))
              this.s.removals.push({ channel: a.channel, agent: a.agent, ticket: a.ticket });
            this.adds.shift();
            await this.persist();
            continue;
          }
          await this.addMember(ch, a);
          this.adds.shift();
          await this.sendMeta(ch);
          await this.persist();
        }
      }
      /** Adds one agent: node grant first, then the (state-spending) commit, persisted immediately. */
      async addMember(ch, a) {
        const id = a.agent, link = this.activeAgent(id);
        await this.usablePackage(id, link);
        this.ctlRoom(2 * ch.members.length + 3);
        if (!a.ticket || a.ticket.expires <= Date.now() + 6e4) {
          const t = await net(() => this.conn().access.issue(ch.id, id, link.session, async (ticket2) => {
            a.prepared = ticket2;
            await this.persist();
          }, a.prepared));
          const ok = parseTicket(t, ch.id);
          if (!ok || ok.subject !== id || ok.expires <= Date.now() + 6e4)
            throw new CourierError("conflict", "node issued an invalid or stale grant");
          a.ticket = ok;
          delete a.prepared;
          await this.persist();
        }
        await this.settle(ch.id);
        const ticket = a.ticket;
        const pkg = link.packages.shift();
        const from = this.s.groups[ch.id].epoch;
        const r = await add3(this.s.groups[ch.id], id, pkg);
        this.s.groups[ch.id] = r.group;
        for (const a2 of this.agentMembers(ch))
          await this.toAgent(a2, { kind: "commit", channel: ch.id, epoch: from, commit: r.commit });
        ch.members.push(id);
        (this.s.tickets[ch.id] ??= {})[id] = ticket;
        (this.s.renewedAt ??= {})[pairKey(ch.id, id)] = Date.now();
        await this.toAgent(id, { kind: "welcome", channel: ch.id, welcome: r.welcome, ticket });
      }
      /** Records durable removal intents; completeRemovals performs them. An in-flight renewal is
       *  absorbed: every grant minted for the member (old, journaled, issued) is revoked, never delivered. */
      async intendRemoval(ch, id) {
        let ticket = this.s.tickets[ch.id]?.[id];
        const ai = this.adds.findIndex((a) => a.channel === ch.id && a.agent === id);
        if (ai >= 0) {
          ticket ??= this.adds[ai].ticket ?? this.adds[ai].prepared;
          this.adds.splice(ai, 1);
        }
        const minted = [];
        const ri = this.renews.findIndex((r) => r.channel === ch.id && r.agent === id);
        if (ri >= 0) {
          const r = this.renews[ri];
          for (const t of [r.ticket, r.prepared, r.stale ? void 0 : r.old])
            if (t)
              minted.push(t);
          this.renews.splice(ri, 1);
        }
        const cur = this.s.removals.find((r) => r.channel === ch.id && r.agent === id);
        if (cur) {
          this.addExtra(cur, minted);
          return;
        }
        if (ch.members.includes(id) || ticket || minted.length) {
          const r = { channel: ch.id, agent: id, ticket };
          this.addExtra(r, minted);
          this.s.removals.push(r);
        }
      }
      addExtra(r, ts) {
        for (const t of ts) {
          if (t.cid === r.ticket?.cid || r.extra?.some((x) => x.cid === t.cid))
            continue;
          (r.extra ??= []).push(t);
        }
      }
      /** Revokes a grant unless the host already reports it inactive (journaled-only, revoked, expired). */
      async retire(t) {
        const a = this.conn().access;
        if (typeof a.active === "function" && !await net(() => a.active(t)))
          return;
        await net(() => a.revoke(t));
      }
      /** Replays removal intents: revoke on the node (confirmed), then commit, then finalize revocations. */
      async completeRemovals() {
        while (this.s.removals.length) {
          const r = this.s.removals[0];
          if (r.ticket)
            await this.retire(r.ticket);
          for (const t of r.extra ?? [])
            await this.retire(t);
          const ch = this.s.channels.find((c) => c.id === r.channel);
          if (ch && ch.members.includes(r.agent)) {
            this.ctlRoom(2 * ch.members.length + 2);
            await this.settle(ch.id);
            const from = this.s.groups[ch.id].epoch;
            const x = await remove(this.s.groups[ch.id], r.agent);
            this.s.groups[ch.id] = x.group;
            ch.members = ch.members.filter((m) => m !== r.agent);
            for (const a of this.agentMembers(ch))
              await this.toAgent(a, { kind: "commit", channel: ch.id, epoch: from, commit: x.commit });
            if (this.s.agents[r.agent] && this.s.agents[r.agent].status !== "revoked")
              await this.toAgent(r.agent, { kind: "removed", channel: ch.id });
            await this.sendMeta(ch);
          }
          if (this.s.tickets[r.channel])
            delete this.s.tickets[r.channel][r.agent];
          if (this.s.renewedAt)
            delete this.s.renewedAt[pairKey(r.channel, r.agent)];
          this.s.removals.shift();
          await this.persist();
        }
        for (const [id, link] of Object.entries(this.s.agents)) {
          if (link.status !== "revoking")
            continue;
          await this.toAgent(id, { kind: "revoked" });
          this.s.agents[id] = { ...link, packages: [], status: "revoked" };
          this.s.members = this.s.members.filter((m) => m.id !== id);
          await this.persist();
        }
      }
      /** Persisted changes are published; completion is reported only once the node confirmed them. */
      async publish(confirm) {
        await this.persist();
        this.emit();
        await this.flushCtl();
        await this.flushPosts();
        await this.persist();
        if (confirm && this.s.ctl.length)
          throw new CourierError("not-ready", "change saved; delivery to the node is pending and will retry");
      }
      async begin() {
        this.conn();
        await this.completeRemovals();
        await this.completeAdditions();
      }
      addAgent(name, invitation) {
        return this.op(async () => {
          await this.begin();
          const label = cleanLabel(name, "agent name");
          const inv = await parseInvitation(invitation);
          if (inv.id === this.me)
            throw new CourierError("forbidden", "owner cannot be added as agent");
          if (this.s.agents[inv.id] || this.s.members.some((m) => m.id === inv.id))
            throw new CourierError("conflict", "agent already added or revoked; create a fresh agent identity");
          const home = this.s.channels.filter((c) => c.room === "Home" && c.visibility === "room");
          const usable = [];
          for (const p of inv.packages)
            if (await usablePackage(inv.id, p))
              usable.push(p);
          if (home.length > usable.length)
            throw new CourierError("exhausted", "not enough usable agent key packages");
          this.s.members.push({ id: inv.id, name: label, role: "agent", paused: false });
          this.s.agents[inv.id] = { session: inv.session, packages: usable, inSeq: 0, outCursor: 0, status: "active" };
          for (const ch of home)
            await this.intendAddition(ch, inv.id);
          await this.persist();
          await this.completeAdditions();
          await this.publish(false);
        });
      }
      removeAgent(id) {
        return this.op(async () => {
          if (id === this.me)
            throw new CourierError("forbidden", "owner cannot be removed");
          this.conn();
          const link = this.s.agents[id];
          if (!link || link.status === "revoked")
            throw new CourierError("not-found", "unknown agent");
          for (const ch of this.s.channels)
            await this.intendRemoval(ch, id);
          link.status = "revoking";
          await this.persist();
          await this.completeRemovals();
          await this.publish(true);
        });
      }
      pause(id, paused) {
        return this.op(async () => {
          if (typeof paused !== "boolean")
            throw new CourierError("invalid-input", "paused must be boolean");
          await this.begin();
          this.activeAgent(id);
          const m = this.s.members.find((x) => x.id === id);
          if (m.paused === paused)
            return;
          m.paused = paused;
          for (const ch of this.s.channels)
            if (ch.members.includes(id))
              await this.sendMeta(ch);
          await this.publish(false);
        });
      }
      createChannel(room, name, visibility, members) {
        return this.op(async () => {
          await this.begin();
          const r = cleanLabel(room, "room"), n = cleanLabel(name, "channel name");
          if (visibility !== "room" && visibility !== "private")
            throw new CourierError("invalid-input", "visibility must be room or private");
          const supplied = this.wanted(members);
          if (this.s.channels.some((c) => c.room === r && c.name === n))
            throw new CourierError("conflict", "channel already exists in room");
          const roster = this.roster(r);
          let want;
          if (visibility === "room")
            want = roster ?? supplied;
          else {
            const allowed = roster ?? [this.me];
            if (!supplied.every((m) => allowed.includes(m)))
              throw new CourierError("forbidden", "private channel members must belong to the room");
            want = supplied;
          }
          for (const id2 of want)
            if (id2 !== this.me && !this.s.agents[id2].packages.length)
              throw new CourierError("exhausted", "agent has no unused key packages");
          const id = rid("ch_");
          this.s.groups[id] = await createGroup2(this.s.device, id);
          const ch = { id, room: r, name: n, visibility, members: [this.me] };
          this.s.channels.push(ch);
          for (const m of want)
            if (m !== this.me)
              await this.intendAddition(ch, m);
          await this.persist();
          await this.completeAdditions();
          await this.publish(false);
          return id;
        });
      }
      setMembers(channel, members) {
        return this.op(async () => {
          await this.begin();
          const ch = this.channel(channel);
          if (ch.visibility !== "private")
            throw new CourierError("forbidden", "room-wide membership follows the room; use setRoomMembers");
          const want = this.wanted(members);
          const allowed = this.roster(ch.room) ?? [this.me];
          if (!want.every((m) => allowed.includes(m)))
            throw new CourierError("forbidden", "private channel members must belong to the room");
          const removed = unique([...ch.members, ...this.adds.filter((a) => a.channel === ch.id).map((a) => a.agent)]).filter((m) => !want.includes(m)), added = want.filter((m) => !ch.members.includes(m));
          if (!removed.length && !added.length)
            return;
          for (const id of removed)
            await this.intendRemoval(ch, id);
          for (const id of added)
            await this.intendAddition(ch, id);
          await this.persist();
          await this.completeRemovals();
          await this.completeAdditions();
          await this.publish(removed.length > 0);
        });
      }
      setRoomMembers(room, members) {
        return this.op(async () => {
          await this.begin();
          const r = cleanLabel(room, "room");
          const rooms = this.s.channels.filter((c) => c.room === r && c.visibility === "room");
          if (!rooms.length)
            throw new CourierError("not-found", "unknown room");
          const want = this.wanted(members);
          const inRoom = this.s.channels.filter((c) => c.room === r);
          let removing = false;
          for (const ch of inRoom) {
            const ids = unique([...ch.members, ...this.adds.filter((a) => a.channel === ch.id).map((a) => a.agent)]);
            for (const id of ids)
              if (!want.includes(id)) {
                await this.intendRemoval(ch, id);
                removing = true;
              }
          }
          for (const ch of rooms)
            for (const id of want)
              if (!ch.members.includes(id))
                await this.intendAddition(ch, id);
          await this.persist();
          await this.completeRemovals();
          await this.completeAdditions();
          await this.publish(removing);
        });
      }
      send(channel, text, mentions, replyTo) {
        return this.op(async () => {
          const ch = this.channel(channel);
          const post2 = parsePost({ t: "post", id: rid("m_"), channel, text, at: Date.now(), mentions, replyTo }, ch, this.me);
          if (!post2)
            throw new CourierError("invalid-input", "invalid message: text, mentions must be channel members");
          if (replyTo !== void 0 && !this.s.messages.some((m) => m.id === replyTo && m.channel === channel))
            throw new CourierError("invalid-input", "reply target not in channel");
          if (this.busy(channel)) {
            try {
              await this.begin();
            } catch (e) {
              if (!(e instanceof Retry))
                throw e;
              this.online = false;
            }
            if (this.busy(channel))
              throw new CourierError("not-ready", "membership change pending; retry later");
          }
          await this.sealPost(ch, post2);
          await this.publish(false);
        });
      }
      refresh() {
        return this.op(async () => {
          if (this.s.fault || !connectedOf(this.t))
            return;
          const before = JSON.stringify(this.s);
          try {
            await this.completeRemovals();
          } catch (e) {
            if (!(e instanceof Retry))
              throw e;
            this.online = false;
          }
          await this.flushCtl();
          await this.flushPosts();
          for (const id of Object.keys(this.s.agents)) {
            if (this.s.agents[id].status !== "active")
              continue;
            try {
              await this.pullAgent(id);
            } catch (e) {
              if (!(e instanceof Retry))
                throw e;
              this.online = false;
            }
          }
          if (!this.s.removals.length)
            try {
              await this.completeAdditions();
              await this.flushCtl();
            } catch (e) {
              if (!(e instanceof Retry) && !(e instanceof CourierError && e.code === "exhausted"))
                throw e;
              this.online = false;
            }
          try {
            await this.planRenewals();
            await this.completeRenewals();
          } catch (e) {
            if (!(e instanceof Retry))
              throw e;
            this.online = false;
          }
          for (const ch of this.s.channels) {
            try {
              await this.drain(ch.id);
            } catch (e) {
              if (!(e instanceof Retry))
                throw e;
              this.online = false;
            }
          }
          await this.saveIfChanged(before);
        }, false);
      }
      /** Agent outbox: signed key package batches, read in order; gaps are retried, never skipped. */
      async pullAgent(id) {
        const link = this.s.agents[id];
        const prefix = outbox(id);
        const seqs = await this.listSeqs(prefix);
        while (seqs.has(link.outCursor)) {
          const seq = link.outCursor;
          const value = await net(() => this.t.read(prefix + seqKey(seq)));
          if (value === void 0)
            return;
          const b = await decodeFrame(value, { from: id, to: this.me, dir: "out", seq });
          const pk = b?.kind === "packages" && Array.isArray(b.packages) && b.packages.length <= MAX_HELD_PACKAGES ? b.packages : void 0;
          if (!pk || !pk.every(isStr)) {
            link.stalled = true;
            this.s.rejected++;
            return;
          }
          link.packages = (await Promise.all(link.packages.map(async (p) => await usablePackage(id, p) ? p : ""))).filter(Boolean);
          for (const p of pk) {
            if (link.packages.length >= MAX_HELD_PACKAGES)
              break;
            if (!link.packages.includes(p) && await usablePackage(id, p))
              link.packages.push(p);
          }
          delete link.stalled;
          link.outCursor++;
        }
      }
    };
    AgentEngine = class extends Core {
      verified = false;
      /** Ticket currently installed in this process's Access, per channel. */
      installed = /* @__PURE__ */ new Map();
      get id() {
        return this.me;
      }
      invitation() {
        return this.s.invitation;
      }
      snapshot() {
        return clone({ ...this.base(), connected: this.base().connected && this.s.inCursor > 0 && this.s.status === "active" && !this.s.halt, members: this.s.members, channels: this.s.channels, messages: this.s.messages });
      }
      close() {
        if (this.closed)
          return;
        this.closed = true;
        this.vault.close();
      }
      canUse(c) {
        return this.installed.has(c);
      }
      /** Installs `ticket`, atomically replacing whatever this process holds for the channel. */
      async install(c, channel, ticket) {
        await c.access.accept(ticket, this.me, this.installed.get(channel));
        this.installed.set(channel, ticket);
      }
      uninstall(channel) {
        this.installed.delete(channel);
        try {
          this.conn().access.forget?.(channel);
        } catch {
        }
      }
      /** A later frame may replace or withdraw a candidate before it is needed.
       * On a failed activation keep the current ticket. Transient errors retain
       * the candidate too, so no additional owner action is required. */
      async activateCandidate(channel) {
        const ticket = this.s.replacements?.[channel];
        if (!ticket)
          return;
        if (ticket.expires > Date.now() + EXPIRED_MS) {
          try {
            await this.install(this.conn(), channel, ticket);
            this.s.tickets[channel] = ticket;
          } catch (e) {
            const code = e?.code;
            if (code === "invalid-input" || code === "conflict" || code === "forbidden")
              this.s.rejected++;
            else if (code !== "revoked")
              return;
          }
        }
        delete this.s.replacements[channel];
      }
      /** Pin the owner only from the node's trusted authority record; install every held ticket. */
      async ready() {
        const c = connectedOf(this.t);
        if (!c || this.s.status === "revoked")
          return void 0;
        if (!this.verified) {
          const auth = await net(() => c.access.authority());
          if (!isStr(auth) || !DID.test(auth))
            throw new Retry("owner authority not published yet");
          if (this.s.owner === void 0) {
            this.s.owner = auth;
            this.s.status = "active";
            await this.persist();
          } else if (this.s.owner !== auth) {
            this.s.fault = "owner authority changed";
            throw new CourierError("conflict", "owner authority does not match the pinned owner");
          }
          this.verified = true;
        }
        for (const ch of Object.keys(this.s.replacements ?? {}))
          await this.activateCandidate(ch);
        for (const [ch, ticket] of Object.entries(this.s.tickets)) {
          if (this.installed.get(ch)?.cid === ticket.cid || ticket.expires <= Date.now() + EXPIRED_MS)
            continue;
          try {
            await this.install(c, ch, ticket);
          } catch {
          }
        }
        return c;
      }
      async sync() {
        if (this.s.fault)
          return;
        const c = await this.ready();
        if (!c)
          return;
        await this.flushCtl();
        await this.pull();
        if (this.s.fault || this.s.halt || this.s.status !== "active")
          return;
        await this.ready();
        await this.flushPosts();
        for (const ch of Object.keys(this.s.groups)) {
          try {
            await this.drain(ch);
          } catch (e) {
            if (!(e instanceof Retry))
              throw e;
            this.online = false;
          }
        }
        await this.replenish();
      }
      refresh() {
        return this.op(async () => {
          if (!connectedOf(this.t))
            throw new CourierError("not-ready", "not connected");
          const before = JSON.stringify(this.s);
          try {
            await this.sync();
          } catch (e) {
            if (!(e instanceof Retry))
              throw e;
            this.online = false;
          } finally {
            await this.saveIfChanged(before);
          }
        }, false);
      }
      takeWakes() {
        return this.op(async () => {
          const w = this.s.wakes;
          if (!w.length)
            return [];
          this.s.wakes = [];
          await this.persist();
          return w;
        }, false);
      }
      send(channel, text, mentions, replyTo, task) {
        return this.op(async () => {
          if (connectedOf(this.t)) {
            const before = JSON.stringify(this.s);
            try {
              await this.sync();
            } catch (e) {
              if (!(e instanceof Retry))
                throw e;
              this.online = false;
            }
            await this.saveIfChanged(before);
          }
          if (this.s.status === "revoked")
            throw new CourierError("revoked", "agent was removed by the owner");
          if (this.s.status !== "active" || !this.s.owner || !this.s.inCursor)
            throw new CourierError("not-ready", "agent has not been added by an owner yet");
          if (this.s.halt)
            throw new CourierError("not-ready", "owner control log halted: " + this.s.halt);
          const ch = this.s.channels.find((c) => c.id === channel);
          const g = this.s.groups[channel];
          if (!ch || !g)
            throw new CourierError("not-found", "unknown channel");
          if (!this.canUse(channel) || this.s.tickets[channel]?.expires <= Date.now())
            throw new CourierError("not-ready", "channel authority unavailable");
          if (!sameSet(ch.members, g.members))
            throw new CourierError("not-ready", "membership update pending");
          if (this.s.members.find((m) => m.id === this.me)?.paused)
            throw new CourierError("paused", "agent is paused by the owner");
          const post2 = parsePost({ t: "post", id: rid("m_"), channel, text, at: Date.now(), mentions, replyTo, task }, ch, this.me);
          if (!post2 || new TextEncoder().encode(JSON.stringify(post2)).length > 256 * 1024)
            throw new CourierError("invalid-input", "invalid or oversized message");
          if (replyTo !== void 0 && !this.s.messages.some((m) => m.id === replyTo && m.channel === channel))
            throw new CourierError("invalid-input", "reply target not in channel");
          await this.sealPost(ch, post2);
          await this.persist();
          this.emit();
          try {
            if (await this.ready())
              await this.flushPosts();
          } catch (e) {
            if (!(e instanceof Retry))
              throw e;
            this.online = false;
          }
          await this.persist();
        });
      }
      /** Owner control log: strictly in order, gaps retried, corrupt frames halt (never skipped). */
      async pull() {
        const owner = this.s.owner;
        const prefix = inbox(this.me);
        const seqs = await this.listSeqs(prefix);
        while (seqs.has(this.s.inCursor) && this.s.status === "active" && !this.s.fault) {
          const seq = this.s.inCursor;
          const value = await net(() => this.t.read(prefix + seqKey(seq)));
          if (value === void 0) {
            this.s.halt = "missing control record";
            return;
          }
          const raw = await decodeFrame(value, { from: owner, to: this.me, dir: "in", seq });
          const body = raw && checkOwnerBody(raw);
          if (!body) {
            this.s.halt = "corrupt control frame " + seq;
            return;
          }
          const bk = clone(this.s), acc = new Map(this.installed);
          try {
            await this.apply(body, owner, seq);
          } catch (e) {
            if (e instanceof Retry)
              throw e;
            await this.restore(bk);
            this.installed = acc;
            this.s.halt = "control frame " + seq + " could not be applied";
            return;
          }
          delete this.s.halt;
          this.s.inCursor++;
          await this.persist();
        }
        if ([...seqs].some((n) => n > this.s.inCursor))
          this.s.halt = "control gap";
      }
      /** True only when Access definitively refuses the held grant (revoked/expired/dropped), not on network errors. */
      async lostAuthority(c) {
        if (!this.installed.has(c))
          return false;
        try {
          await this.conn().access.kv(c);
          return false;
        } catch (e) {
          const code = e?.code;
          return code === "revoked" || code === "forbidden";
        }
      }
      /**
       * Scans a bounded window of the ordered control log past the cursor for the newest owner-signed
       * replacement ticket for `c` and installs it. Stops at a corrupt frame, a removal of `c` or a
       * revocation: authority that is about to be withdrawn is never installed early.
       */
      async installAhead(c, owner) {
        const conn = this.conn(), prefix = inbox(this.me);
        const seqs = await this.listSeqs(prefix);
        const at = this.s.inCursor;
        if (this.s.lookup?.at !== at)
          this.s.lookup = { at, next: at + 1 };
        const scan = this.s.lookup;
        for (let i = 0; i < LOOKAHEAD && seqs.has(scan.next); i++) {
          const seq = scan.next;
          const value = await net(() => this.t.read(prefix + seqKey(seq)));
          if (value === void 0)
            throw new Retry("waiting for control record");
          const raw = await decodeFrame(value, { from: owner, to: this.me, dir: "in", seq });
          const body = raw && checkOwnerBody(raw);
          if (!body)
            throw new Retry("waiting for valid control record");
          if (body.kind === "revoked" || body.kind === "removed" && body.channel === c) {
            delete this.s.lookup;
            return false;
          }
          if (body.kind === "ticket" && body.channel === c && body.ticket.subject === this.me && body.ticket.expires > Date.now() + EXPIRED_MS)
            scan.found = { seq, ticket: body.ticket };
          scan.next++;
        }
        if (seqs.has(scan.next))
          throw new Retry("continuing grant lookup");
        const found = scan.found;
        if (!found)
          throw new Retry("waiting for a replacement grant");
        try {
          await this.install(conn, c, found.ticket);
        } catch {
          throw new Retry("replacement grant pending acceptance");
        }
        delete this.s.lookup;
        if (this.s.replacements)
          delete this.s.replacements[c];
        this.s.tickets[c] = found.ticket;
        (this.s.ahead ??= {})[c] = found.seq;
        return true;
      }
      dropChannel(id) {
        delete this.s.groups[id];
        delete this.s.tails[id];
        delete this.s.seqs[id];
        delete this.s.tickets[id];
        if (this.s.replacements)
          delete this.s.replacements[id];
        if (this.s.ahead)
          delete this.s.ahead[id];
        this.installed.delete(id);
        this.conn().access.forget?.(id);
        this.s.pending = this.s.pending.filter((p) => p.channel !== id);
        this.s.channels = this.s.channels.filter((c) => c.id !== id);
        this.s.messages = this.s.messages.filter((m) => m.channel !== id);
        this.s.wakes = this.s.wakes.filter((m) => m.channel !== id);
      }
      async apply(b, owner, seq) {
        switch (b.kind) {
          case "revoked":
            for (const id of this.installed.keys())
              this.conn().access.forget?.(id);
            this.s.status = "revoked";
            this.s.groups = {};
            this.s.channels = [];
            this.s.wakes = [];
            this.s.messages = [];
            this.s.pending = [];
            this.s.tickets = {};
            this.s.tails = {};
            this.s.seqs = {};
            this.installed.clear();
            delete this.s.ahead;
            delete this.s.replacements;
            delete this.s.lookup;
            return;
          case "removed":
            return this.dropChannel(b.channel);
          case "welcome": {
            if (this.s.groups[b.channel])
              throw new Error("duplicate welcome");
            const c = this.conn();
            this.s.groups[b.channel] = await join2(this.s.device, owner, b.channel, b.welcome);
            try {
              await this.install(c, b.channel, b.ticket);
            } catch {
            }
            this.s.tickets[b.channel] = b.ticket;
            delete this.s.tails[b.channel];
            delete this.s.seqs[b.channel];
            return;
          }
          case "ticket": {
            if (!this.s.groups[b.channel] || b.ticket.subject !== this.me) {
              this.s.rejected++;
              return;
            }
            const ahead = this.s.ahead?.[b.channel];
            if (ahead !== void 0) {
              if (seq < ahead)
                return;
              delete this.s.ahead[b.channel];
            }
            if (this.s.tickets[b.channel]?.cid === b.ticket.cid)
              return;
            (this.s.replacements ??= {})[b.channel] = b.ticket;
            return;
          }
          case "commit": {
            const g = this.s.groups[b.channel];
            if (!g || g.epoch !== b.epoch)
              throw new Error("commit does not follow the current epoch");
            await this.activateCandidate(b.channel);
            try {
              if (!this.canUse(b.channel))
                throw new Retry("reinstall channel authority");
              await this.drain(b.channel);
            } catch (e) {
              if (!(e instanceof Retry) || this.canUse(b.channel) && !await this.lostAuthority(b.channel))
                throw e;
              if (await this.installAhead(b.channel, owner))
                await this.drain(b.channel);
              else
                this.uninstall(b.channel);
            }
            delete this.s.lookup;
            if (this.canUse(b.channel) && this.s.tails[b.channel]?.cursor.more)
              throw new Retry("replaying previous epoch");
            const next = await advance(this.s.groups[b.channel], owner, b.commit);
            if (!next.members.includes(this.me))
              return this.dropChannel(b.channel);
            this.s.groups[b.channel] = next;
            this.dropStale();
            return;
          }
          case "meta": {
            const g = this.s.groups[b.channel];
            if (!g || g.epoch !== b.epoch)
              throw new Error("metadata out of sequence");
            const r = await open(g, b.packet);
            const inner = parseJson2(r.body);
            if (r.sender !== owner || !isObj(inner) || inner.t !== "meta" || inner.v !== V || inner.e !== b.epoch || !Array.isArray(inner.members))
              throw new Error("bad metadata");
            const ch = parseChannel(inner.channel, b.channel);
            const ms = inner.members.map(parseMember);
            if (!ch || ms.some((m) => !m || !ch.members.includes(m.id)))
              throw new Error("bad metadata");
            if (!ch.members.includes(this.me) || !ch.members.includes(owner) || !sameSet(ch.members, r.group.members))
              throw new Error("bad meta membership");
            this.s.groups[b.channel] = r.group;
            const members = ms;
            const idx = this.s.channels.findIndex((c) => c.id === ch.id);
            if (idx < 0)
              this.s.channels.push(ch);
            else
              this.s.channels[idx] = ch;
            for (const r2 of members) {
              const i = this.s.members.findIndex((m) => m.id === r2.id);
              if (i < 0)
                this.s.members.push(r2);
              else
                this.s.members[i] = r2;
            }
            const known = new Set(this.s.channels.flatMap((c) => c.members));
            this.s.members = this.s.members.filter((m) => known.has(m.id));
            return;
          }
        }
      }
      /** Keep enough single-use packages published; persist the device before publishing the batch. */
      async replenish() {
        if (this.s.status !== "active" || !this.s.inCursor)
          return;
        const d = this.s.device;
        if (d.packages.length >= LOW_PACKAGES && (this.s.nextCheck ?? 0) > Date.now())
          return;
        const usable = (await Promise.all(d.packages.map((p) => usablePackage(d.id, p)))).filter(Boolean).length;
        this.s.nextCheck = Date.now() + 36e5;
        if (usable >= LOW_PACKAGES)
          return;
        if (this.s.ctl.some((w) => w.key.startsWith(outbox(this.me))))
          return;
        const fresh = await replenish(this.s.device, AGENT_PACKAGES - usable);
        if (!fresh.length)
          return;
        const seq = this.s.outSeq++;
        this.enqueueCtl(outbox(this.me) + seqKey(seq), await encodeFrame(this.s.device, { from: this.me, to: this.s.owner, dir: "out", seq }, { kind: "packages", packages: fresh }));
        await this.persist();
        await this.flushCtl();
      }
      onPost(post2) {
        this.maybeWake(post2);
      }
      role(id) {
        return this.s.members.find((m) => m.id === id)?.role;
      }
      maybeWake(post2) {
        if (post2.sender === this.me || !post2.mentions.includes(this.me))
          return;
        if (this.s.members.find((m) => m.id === this.me)?.paused)
          return;
        if (this.s.woken.includes(post2.id))
          return;
        if (this.role(post2.sender) === "agent" && this.agentDepth(post2) >= LOOP_CAP)
          return;
        this.s.wakes.push(post2);
        if (this.s.wakes.length > MAX_WAKES)
          this.s.wakes.splice(0, this.s.wakes.length - MAX_WAKES);
        this.s.woken.push(post2.id);
        if (this.s.woken.length > MAX_WOKEN)
          this.s.woken.splice(0, this.s.woken.length - MAX_WOKEN);
      }
      /** Longest run of agent-authored posts via reply chain or channel tail. */
      agentDepth(post2) {
        let chain2 = 0;
        const seen = /* @__PURE__ */ new Set();
        for (let p = post2; p && !seen.has(p.id) && this.role(p.sender) === "agent"; ) {
          chain2++;
          seen.add(p.id);
          const parent2 = p.replyTo;
          p = parent2 ? this.s.messages.find((m) => m.id === parent2) : void 0;
        }
        let tail = 0;
        const list = this.s.messages.filter((m) => m.channel === post2.channel);
        for (let i = list.length - 1; i >= 0 && this.role(list[i].sender) === "agent"; i--)
          tail++;
        return Math.max(chain2, tail);
      }
    };
  }
});

// ../courier-channels/dist/transport.js
var transport_exports = {};
__export(transport_exports, {
  kvTransport: () => kvTransport
});
function kvTransport(service, agentId) {
  const kv = service;
  if (agentId !== void 0 && !device2.test(agentId))
    throw Error("Invalid channel identity");
  function check(key, listing = false, write = false) {
    if (!key.startsWith(root2))
      throw Error("Invalid channel root");
    const parts = key.slice(root2.length).split("/");
    const [id, dir, file] = parts;
    if (parts.length !== 3 || !device2.test(id) || dir !== "in" && dir !== "out" || (listing ? file !== "" : !/^[a-zA-Z0-9_-]{1,128}(?:\.json)?$/.test(file)) || agentId !== void 0 && id !== agentId || write && dir !== (agentId ? "out" : "in"))
      throw Error("Invalid channel path");
  }
  async function read(key) {
    check(key);
    const r = await kv.get(key, { ...common, maxResponseBytes: maxBytes });
    if (!r.ok) {
      if (r.error.code === "KV_NOT_FOUND" || Number(r.error.meta?.status) === 404)
        return void 0;
      throw Error("Channel read refused or unavailable");
    }
    const raw = r.data.data;
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!data || typeof data.frame !== "string" || Object.keys(data).length !== 1 || data.frame.length > maxBytes)
      throw Error("Invalid delivery record");
    return data.frame;
  }
  return {
    read,
    async create(key, frame) {
      check(key, false, true);
      const value = JSON.stringify({ frame });
      if (new TextEncoder().encode(value).length > maxBytes)
        throw Error("Channel packet too large");
      try {
        const r = await kv.put(key, value, { ...common, contentType: "application/json", ifNoneMatch: "*" });
        if (r.ok)
          return;
      } catch {
      }
      if (await read(key) !== frame)
        throw Error("Channel write unconfirmed or conflicting");
    },
    async list(prefix) {
      check(prefix, true);
      const keys = /* @__PURE__ */ new Set(), cursors = /* @__PURE__ */ new Set();
      let cursor;
      for (let page = 0; page < 100; page++) {
        const r = await kv.list({ ...common, prefix, limit: 1e3, ...cursor ? { cursor } : {} });
        if (!r.ok)
          throw Error("Channel listing unavailable");
        for (const key of r.data.keys) {
          if (!key.startsWith(prefix))
            throw Error("Invalid channel listing");
          check(key);
          keys.add(key);
        }
        if (!r.data.truncated)
          return [...keys].sort();
        cursor = r.data.nextCursor;
        if (!cursor || cursors.has(cursor))
          break;
        cursors.add(cursor);
      }
      throw Error("Incomplete channel listing");
    }
  };
}
var maxBytes, device2, root2, common;
var init_transport = __esm({
  "../courier-channels/dist/transport.js"() {
    "use strict";
    init_contract();
    maxBytes = 1024 * 1024;
    device2 = /^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/;
    root2 = ROOT + "devices/";
    common = { prefix: "", timeout: 8e3 };
  }
});

// ../courier-channels/dist/agent.js
init_contract();
init_engine();
import { parseArgs } from "util";
import { homedir } from "os";
import { join as join4 } from "path";

// ../courier-channels/dist/access.js
init_ed25519();
init_base();

// ../courier-channels/dist/space.js
var SPACE_ID = /^tinycloud:pkh:eip155:([1-9]\d*):(0x[0-9a-fA-F]{40}):agents$/;
function spaceKey(spaceId) {
  if (typeof spaceId !== "string")
    return void 0;
  const m = SPACE_ID.exec(spaceId);
  return m ? `tinycloud:pkh:eip155:${m[1]}:${m[2].toLowerCase()}:agents` : void 0;
}
function sameSpace(a, b) {
  const ka = spaceKey(a);
  return ka !== void 0 && ka === spaceKey(b);
}

// ../courier-channels/dist/ports.js
var STREAM = "xyz.tinycloud.channels/streams/";
var AUTH = "xyz.tinycloud.channels/authority/owner";

// ../courier-channels/dist/access.js
var AccessError = class extends Error {
  code;
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "AccessError";
  }
};
var fail2 = (code, m) => {
  throw new AccessError(code, m);
};
var GRANT_EXPIRY_MS = 7 * 864e5;
var MIN_GRANT_MS = 2 * 864e5;
var STATUS_TTL_MS = 3e4;
var MARGIN_MS = 6e4;
var RETRIES = 4;
var ACCOUNT = /^did:pkh:eip155:(\d{1,12}):(0x[0-9a-f]{40})$/;
var DEVICE = /^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/;
var CHANNEL = /^[A-Za-z0-9_-]{1,128}$/;
var GET = "tinycloud.kv/get";
var LIST = "tinycloud.kv/list";
var PUT = "tinycloud.kv/put";
var SYNC = "tinycloud.kv/sync";
var fn = (o, names, what) => {
  if (!o || typeof o !== "object")
    fail2("invalid-input", `${what} is required`);
  for (const n of names)
    if (typeof o[n] !== "function")
      fail2("invalid-input", `${what} lacks ${n}()`);
};
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function retry(op) {
  let last;
  for (let i = 0; i < RETRIES; i++) {
    try {
      return await op();
    } catch (e) {
      if (e instanceof AccessError && e.code !== "unavailable")
        throw e;
      last = e;
    }
    await sleep(50 * 2 ** i);
  }
  throw last instanceof AccessError ? last : new AccessError("unavailable", "TinyCloud host unavailable");
}
var unwrap = (r, what) => {
  if (!r || typeof r !== "object")
    fail2("unavailable", `${what}: no result`);
  if (!r.ok)
    fail2("unavailable", `${what} failed${r.error?.code ? ` (${r.error.code})` : ""}`);
  return r.data;
};
function parseAccount(account, spaceId) {
  const m = ACCOUNT.exec(account) ?? fail2("invalid-input", "account must be a lower-case did:pkh:eip155 account");
  if (!sameSpace(spaceId, `tinycloud:pkh:eip155:${m[1]}:${m[2]}:agents`))
    fail2("forbidden", "space is not the account agents space");
  return { chain: Number(m[1]), address: m[2] };
}
var originOf = (host) => {
  let u;
  try {
    u = new URL(String(host));
  } catch {
    return fail2("invalid-input", "invalid host");
  }
  if (typeof host !== "string" || u.protocol !== "https:" && u.protocol !== "http:")
    fail2("invalid-input", "invalid host");
  return u.origin;
};
function verifyHost(host, expected2) {
  let actual;
  try {
    actual = originOf(host);
  } catch {
    return fail2("forbidden", "grant host is malformed");
  }
  if (actual !== expected2)
    fail2("forbidden", "grant is for another host");
}
var checkChannel = (c) => {
  if (typeof c !== "string" || !CHANNEL.test(c))
    fail2("invalid-input", "invalid channel id");
};
var checkDevice = (d, what) => {
  if (typeof d !== "string" || !DEVICE.test(d))
    fail2("invalid-input", `${what} must be an Ed25519 did:key`);
};
var expected = (channel, agent) => /* @__PURE__ */ new Map([
  [`${STREAM}${channel}/`, [GET, LIST, SYNC]],
  [`${STREAM}${channel}/${agent}/`, [PUT]]
]);
var fullAction = (a) => typeof a === "string" ? a.includes("/") ? a : `tinycloud.kv/${a}` : fail2("forbidden", "grant action is malformed");
function exactScope(entries, channel, agent, spaceId) {
  if (!Array.isArray(entries))
    fail2("forbidden", "grant lacks resource breakdown");
  const want = expected(channel, agent), seen = /* @__PURE__ */ new Set();
  for (const r of entries) {
    if (!r || typeof r !== "object")
      fail2("forbidden", "grant resource is malformed");
    const svc = String(r.service).replace(/^tinycloud\./, "");
    if (svc !== "kv" || !sameSpace(r.space, spaceId))
      fail2("forbidden", "grant names another service or space");
    if (r.caveats !== void 0 && !(Array.isArray(r.caveats) && r.caveats.length === 0))
      fail2("forbidden", "grant carries caveats");
    const acts = want.get(r.path) ?? fail2("forbidden", "grant names an unexpected path");
    if (!Array.isArray(r.actions))
      fail2("forbidden", "grant actions are malformed");
    const got = [...new Set(r.actions.map(fullAction))].sort();
    if (seen.has(r.path) || got.join() !== [...acts].sort().join())
      fail2("forbidden", "grant actions differ from the channel scope");
    seen.add(r.path);
  }
  if (seen.size !== want.size)
    fail2("forbidden", "grant is missing a required scope");
}
function verifyGrant(d, o) {
  const now = o.now ?? Date.now();
  const { address, chain: chain2 } = parseAccount(o.account, o.spaceId);
  if (!d || typeof d !== "object" || typeof d.cid !== "string" || !d.cid || typeof d.delegationHeader?.Authorization !== "string")
    fail2("forbidden", "malformed grant");
  if (d.delegateDID !== o.session)
    fail2("forbidden", "grant is not for this session");
  if (!sameSpace(d.spaceId, o.spaceId))
    fail2("forbidden", "grant is for another space");
  if (String(d.ownerAddress).toLowerCase() !== address || Number(d.chainId) !== chain2)
    fail2("forbidden", "grant is from another account");
  verifyHost(d.host, originOf(o.host));
  if (d.disableSubDelegation !== true)
    fail2("forbidden", "grant must be terminal");
  const exp = d.expiry instanceof Date ? d.expiry.getTime() : NaN;
  if (!Number.isFinite(exp) || exp <= now + MARGIN_MS)
    fail2("forbidden", "grant expired");
  if (exp > now + GRANT_EXPIRY_MS + MARGIN_MS)
    fail2("forbidden", "grant expiry too long");
  exactScope(d.resources, o.channel, o.agent, o.spaceId);
  return exp;
}
var MAX_WIRE = 64e3;
function decodeDelegation(wire2) {
  if (typeof wire2 !== "string" || wire2.length > MAX_WIRE)
    fail2("invalid-input", "malformed ticket");
  let p;
  try {
    p = JSON.parse(wire2);
  } catch {
    return fail2("invalid-input", "malformed ticket");
  }
  if (!p || typeof p !== "object" || Array.isArray(p) || typeof p.cid !== "string" || typeof p.expiry !== "string")
    fail2("invalid-input", "malformed ticket");
  const expiry = new Date(p.expiry);
  if (Number.isNaN(expiry.getTime()) || expiry.toISOString() !== p.expiry)
    fail2("invalid-input", "malformed ticket expiry");
  return { ...p, expiry };
}
function decode2(t) {
  if (!t || typeof t !== "object")
    fail2("invalid-input", "malformed ticket");
  const d = decodeDelegation(t.wire);
  if (d.cid !== t.cid || d.expiry.getTime() !== t.expires)
    fail2("forbidden", "ticket header does not match its grant");
  return d;
}
async function status(c, cid) {
  const s = unwrap(await c.getDelegationStatus(cid), "delegation status");
  if (!s || typeof s !== "object" || s.cid !== cid)
    fail2("forbidden", "status for another delegation");
  return s;
}
var isActive = (s) => s.status === "active" && s.active === true && s.revoked === false && s.expired === false && s.exists === true;
function readAuth(v, account) {
  let r;
  try {
    r = typeof v === "string" ? JSON.parse(v) : v;
  } catch {
    return fail2("forbidden", "authority record invalid");
  }
  if (r?.v !== 1 || r.account !== account || typeof r.owner !== "string" || !DEVICE.test(r.owner))
    fail2("forbidden", "authority record invalid or for another account");
  return r.owner;
}
async function getAuthority(kv, account) {
  const r = await retry(async () => {
    const x = await kv.get(AUTH, { prefix: "", source: "network" });
    if (!x || typeof x !== "object" || !x.ok && x.error?.code !== "KV_NOT_FOUND" && x.error?.code !== "NOT_FOUND")
      fail2("unavailable", "authority read failed");
    return x;
  });
  if (!r.ok)
    return void 0;
  return readAuth(r.data?.data, account);
}
function jwkDid(key) {
  const j = key;
  if (j?.kty !== "OKP" || j.crv !== "Ed25519" || typeof j.x !== "string" || typeof j.d !== "string")
    fail2("invalid-input", "session key must be a private Ed25519 JWK");
  let pub;
  try {
    pub = ed25519.getPublicKey(base64urlnopad.decode(j.d));
  } catch {
    return fail2("invalid-input", "session key is malformed");
  }
  if (base64urlnopad.encode(pub) !== j.x)
    fail2("invalid-input", "session key is inconsistent");
  return `did:key:z${base58.encode(Uint8Array.from([237, 1, ...pub]))}`;
}
function agentAccessWith(activate, node, kv, account, spaceId, session, agent, host, key, fresh) {
  if (typeof activate !== "function")
    fail2("invalid-input", "activation is required");
  if (typeof fresh !== "function")
    fail2("invalid-input", "fresh node factory is required");
  fn(kv, ["get"], "agent session kv");
  parseAccount(account, spaceId);
  checkDevice(agent, "agent");
  checkDevice(session, "session");
  const origin = originOf(host);
  const holder = (n) => n?.credentialHolderDid;
  if (jwkDid(key) !== session || holder(node) !== session)
    fail2("forbidden", "node is not running the session key");
  const authKv = kv;
  const channels = /* @__PURE__ */ new Map(), pending = /* @__PURE__ */ new Set();
  const drop = (channel, ch, code, m) => {
    if (channels.get(channel) === ch)
      channels.delete(channel);
    return fail2(code, m);
  };
  const active = async (channel) => {
    const ch = channels.get(channel) ?? fail2("forbidden", "no accepted grant for this channel");
    const now = Date.now();
    if (ch.expires <= now + MARGIN_MS)
      drop(channel, ch, "revoked", "channel grant expired");
    if (now - ch.checked >= STATUS_TTL_MS) {
      const s = await retry(() => status(ch.node, ch.cid));
      if (!isActive(s))
        drop(channel, ch, "revoked", "channel grant is no longer active");
      if (channels.get(channel) === ch)
        ch.checked = Date.now();
    }
    return channels.get(channel) === ch ? ch : channels.get(channel) ?? fail2("forbidden", "no accepted grant for this channel");
  };
  return {
    account,
    session,
    forget(channel) {
      channels.delete(channel);
    },
    async active() {
      return fail2("forbidden", "agents cannot query grant status");
    },
    async issue() {
      return fail2("forbidden", "agents cannot issue grants");
    },
    async revoke() {
      fail2("forbidden", "agents cannot revoke grants");
    },
    async accept(ticket, who, replace) {
      if (who !== agent || ticket?.subject !== agent)
        fail2("forbidden", "ticket is for another agent");
      checkChannel(ticket.channel);
      const d = decode2(ticket), channel = ticket.channel;
      let replaced;
      if (replace !== void 0) {
        if (!replace || typeof replace !== "object" || replace.channel !== channel || replace.subject !== agent)
          fail2("invalid-input", "replaced ticket is for another channel or agent");
        replaced = decode2(replace).cid;
        if (replaced === d.cid)
          fail2("invalid-input", "a ticket cannot replace itself");
      }
      const prev = channels.get(channel);
      if (prev) {
        if (prev.cid === d.cid) {
          if (prev.wire !== ticket.wire)
            fail2("forbidden", "grant does not match the installed ticket");
          return;
        }
        if (prev.cid !== replaced && !(d.expiry.getTime() > prev.expires))
          fail2("conflict", "channel already has a newer accepted grant");
      }
      if (pending.has(channel))
        fail2("conflict", "channel grant is being accepted");
      pending.add(channel);
      try {
        const expires = verifyGrant(d, { channel, agent, session, account, spaceId, host: origin });
        const f = await fresh();
        fn(f, ["getDelegationStatus", "kvForSpace"], "fresh node");
        if (holder(f) !== session)
          fail2("forbidden", "fresh node is not running the session key");
        let a;
        try {
          a = await activate(f, d, { host: origin, authorize: (p) => {
            try {
              exactScope(p, channel, agent, spaceId);
              return true;
            } catch {
              return false;
            }
          } });
        } catch (e) {
          if (e instanceof AccessError)
            throw e;
          return fail2("forbidden", "grant activation refused");
        }
        if (!a || a.cid !== d.cid || a.audience?.split("#", 1)[0] !== session || !(a.expiry instanceof Date) || a.expiry.getTime() !== expires)
          fail2("forbidden", "activated grant does not match the ticket");
        exactScope(a.effectivePermissions, channel, agent, spaceId);
        const s = await retry(() => status(f, d.cid));
        if (!isActive(s))
          fail2("revoked", "grant is not active on the host");
        const ckv = f.kvForSpace(spaceId);
        fn(ckv, ["get", "put"], "channel kv");
        channels.set(channel, { cid: d.cid, wire: ticket.wire, expires, kv: ckv, node: f, checked: Date.now() });
      } finally {
        pending.delete(channel);
      }
    },
    async bind() {
      fail2("forbidden", "only owners bind authority");
    },
    authority: () => getAuthority(authKv, account),
    async kv(channel) {
      checkChannel(channel);
      return (await active(channel)).kv;
    }
  };
}

// ../courier-channels/dist/node-access.js
var realActivate = async (node, d, o) => {
  const { activateValidatedRuntimeDelegation } = await import("@tinycloud/node-sdk/core");
  return activateValidatedRuntimeDelegation(node, d, o);
};
function agentAccess(node, kv, account, spaceId, session, agent, host, key, fresh) {
  return agentAccessWith(realActivate, node, kv, account, spaceId, session, agent, host, key, fresh);
}

// ../courier-channels/dist/delivery.js
var LIMITS = {
  senders: 64,
  // max distinct senders per drain
  items: 256,
  // max records visited per drain (all senders)
  reads: 1024,
  // max KV reads per drain
  holes: 32,
  // max remembered gaps per sender
  lookahead: 8,
  // probe window past a missing record
  patience: 3,
  // drains to wait on a gap before skipping it (late repair still applies)
  frame: 1 << 20,
  // max frame chars
  retries: 4,
  backoff: 50,
  poll: 2e3
};
var RETRY = /* @__PURE__ */ new Set(["NETWORK_ERROR", "TIMEOUT", "REQUEST_TIMEOUT", "NODE_BUSY", "SERVICE_UNAVAILABLE", "KV_SYNC_FAILED"]);
var NOT_FOUND = "KV_NOT_FOUND";
var PRECONDITION = "KV_PRECONDITION_FAILED";
var SEG = /^[A-Za-z0-9:_-]{1,128}$/;
var DeliveryError = class extends Error {
  code;
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "DeliveryError";
  }
};
var sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
function seg(name, v) {
  if (typeof v !== "string" || !SEG.test(v) || Object.hasOwn(Object.prototype, v))
    throw new DeliveryError("INVALID", `invalid ${name}`);
  return v;
}
function int(name, v) {
  if (!Number.isSafeInteger(v) || v < 0 || v > 999999999999)
    throw new DeliveryError("INVALID", `invalid ${name}`);
  return v;
}
function streamKey(channel, sender, epoch, seq) {
  return STREAM + seg("channel", channel) + "/" + seg("sender", sender) + "/" + int("epoch", epoch) + "/" + String(int("seq", seq)).padStart(12, "0");
}
function asKv(x) {
  const k = x;
  if (!k || typeof k.get !== "function" || typeof k.put !== "function")
    throw new DeliveryError("KV_UNAVAILABLE", "kv service unavailable");
  return k;
}
function fail3(op, e) {
  throw new DeliveryError(e.code || "KV_ERROR", `${op} failed: ${e.code}`);
}
function decode3(data) {
  let v = data;
  if (typeof v === "string") {
    if (v.length > LIMITS.frame + 64)
      return;
    try {
      v = JSON.parse(v);
    } catch {
      return;
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v))
    return;
  const f = v.frame;
  return typeof f === "string" && f.length <= LIMITS.frame ? f : void 0;
}
function delivery(access, actor) {
  const channels = /* @__PURE__ */ new Set();
  const remember = (ch) => {
    if (!channels.has(ch) && channels.size >= LIMITS.senders)
      channels.delete(channels.values().next().value);
    channels.add(ch);
  };
  async function op(channel, fn2, okCodes = []) {
    let last = { code: "KV_ERROR", message: "" };
    for (let i = 0; i <= LIMITS.retries; i++) {
      if (i)
        await sleep2(LIMITS.backoff * 2 ** (i - 1));
      let r;
      try {
        r = await fn2(asKv(await access.kv(channel)));
      } catch (e) {
        if (e instanceof DeliveryError)
          throw e;
        last = { code: "NETWORK_ERROR", message: String(e?.message ?? e) };
        continue;
      }
      if (r.ok || okCodes.includes(r.error.code))
        return r;
      if (!RETRY.has(r.error.code))
        return r;
      last = r.error;
    }
    return { ok: false, error: last };
  }
  async function read(channel, key) {
    const r = await op(channel, (kv) => kv.get(key, { source: "network", prefix: "", timeout: 8e3, maxResponseBytes: 2 * LIMITS.frame }), [NOT_FOUND]);
    if (r.ok) {
      const v = decode3(r.data.data);
      return v === void 0 ? { kind: "corrupt" } : { kind: "found", value: v };
    }
    if (r.error.code === NOT_FOUND)
      return { kind: "missing" };
    fail3("get", r.error);
  }
  async function anyExists(channel, keys) {
    const r = await op(channel, async (kv) => {
      for (const k of keys) {
        const h = await kv.get(k, { source: "network", prefix: "", timeout: 8e3, maxResponseBytes: 2 * LIMITS.frame });
        if (h.ok)
          return { ok: true, data: true };
        if (h.error.code !== NOT_FOUND)
          return h;
      }
      return { ok: true, data: false };
    });
    if (!r.ok)
      fail3("probe", r.error);
    return r.data;
  }
  const mayWrite = (sender) => actor === "" || sender === actor;
  return {
    async fence(channel, epoch, owner) {
      if (actor !== "")
        throw new DeliveryError("FORBIDDEN", "only the owner can close an epoch");
      const key = streamKey(channel, owner, epoch, 0).slice(0, -12) + "closed";
      const r = await op(channel, (kv) => kv.put(key, JSON.stringify({ frame: "closed" }), { prefix: "", ifNoneMatch: "*", contentType: "application/json", timeout: 8e3 }), [PRECONDITION]);
      if (r.ok)
        return;
      const cur = await read(channel, key);
      if (cur.kind !== "found" || cur.value !== "closed")
        throw new DeliveryError("CONFLICT", "epoch marker unavailable");
    },
    async closed(channel, epoch, owner) {
      const key = streamKey(channel, owner, epoch, 0).slice(0, -12) + "closed";
      return (await read(channel, key)).kind !== "missing";
    },
    async append(channel, epoch, sender, seq, value) {
      const key = streamKey(channel, sender, epoch, seq);
      if (!mayWrite(sender))
        throw new DeliveryError("FORBIDDEN", "cross-sender write refused");
      if (typeof value !== "string" || value.length > LIMITS.frame)
        throw new DeliveryError("INVALID", "invalid frame");
      remember(channel);
      const body = JSON.stringify({ frame: value });
      const r = await op(channel, (kv) => kv.put(key, body, { ifNoneMatch: "*", contentType: "application/json", prefix: "", timeout: 8e3 }), [PRECONDITION]);
      if (r.ok)
        return;
      if (r.error.code !== PRECONDITION && !RETRY.has(r.error.code))
        fail3("put", r.error);
      const cur = await read(channel, key);
      if (cur.kind === "found" && cur.value === value)
        return;
      if (cur.kind === "missing")
        throw new DeliveryError("KV_ERROR", "precondition failed on missing key");
      throw new DeliveryError("CONFLICT", "sequence already used by a different frame");
    },
    async drain(channel, epoch, senders, cursor, visit) {
      seg("channel", channel);
      int("epoch", epoch);
      remember(channel);
      const list = [...new Set(senders)].sort();
      if (list.length > LIMITS.senders)
        throw new DeliveryError("LIMIT", "too many senders");
      list.forEach((s) => seg("sender", s));
      if (!cursor.seen || typeof cursor.seen !== "object")
        cursor.seen = {};
      const prev = typeof cursor.epoch === "number" ? cursor.epoch : void 0;
      if (prev !== void 0 && epoch < prev)
        throw new DeliveryError("STALE_EPOCH", "epoch regressed");
      if (prev !== void 0 && epoch > prev) {
        cursor.seen = {};
        cursor.holes = {};
        cursor.stall = {};
        delete cursor.scan;
        delete cursor.high;
      }
      cursor.epoch = epoch;
      const holes = cursor.holes ??= {};
      const stall = cursor.stall ?? (cursor.stall = {});
      const prefix = STREAM + channel + "/";
      const high = cursor.high ??= {};
      const service = asKv(await access.kv(channel));
      let feed = false;
      cursor.more = false;
      if (typeof service.changes === "function") {
        for (let page = 0; page < 4; page++) {
          const pageToken = typeof cursor.scan === "string" ? cursor.scan : cursor.token;
          const r = await service.changes({ prefix, cursor: pageToken, limit: 256, timeout: 8e3 });
          if (!r.ok) {
            if (r.error.code === "KV_SYNC_RESET_REQUIRED") {
              delete cursor.token;
              delete cursor.scan;
              continue;
            }
            if (r.error.code === "UNSUPPORTED_FEATURE" || r.error.code === "NOT_IMPLEMENTED")
              break;
            fail3("sync", r.error);
          }
          if (!Array.isArray(r.data.changes) || r.data.changes.length > 256 || typeof r.data.cursor !== "string" || r.data.cursor.length > 8192)
            throw new DeliveryError("INVALID", "invalid change page");
          for (const row of r.data.changes) {
            const key = row?.key;
            if (typeof key !== "string" || !key.startsWith(prefix))
              continue;
            const parts = key.slice(prefix.length).split("/");
            if (parts.length !== 3 || !/^\d{12}$/.test(parts[2]))
              continue;
            if (/^\d{1,12}$/.test(parts[1]) && Number(parts[1]) > epoch)
              cursor.scan = r.data.cursor;
            if (!list.includes(parts[0]) || parts[1] !== String(epoch))
              continue;
            high[parts[0]] = Math.max(high[parts[0]] ?? -1, Number(parts[2]));
          }
          if (cursor.scan !== void 0)
            cursor.scan = r.data.cursor;
          else
            cursor.token = r.data.cursor;
          feed = true;
          cursor.more = r.data.more;
          if (!r.data.more)
            break;
        }
      }
      const offset = Number(cursor.turn ?? 0) % Math.max(1, list.length);
      list.push(...list.splice(0, offset));
      cursor.turn = (offset + 1) % Math.max(1, list.length);
      let items = 0, reads = 0;
      const budget = () => items < LIMITS.items && reads < LIMITS.reads;
      const deliver = async (sender, seq, key, r) => {
        if (r.kind === "found") {
          items++;
          await visit({ key, sender, epoch, seq, value: r.value });
        }
      };
      for (const sender of list) {
        const hs = holes[sender] ?? [];
        for (const seq of [...hs]) {
          if (!budget()) {
            cursor.more = true;
            return;
          }
          const key = streamKey(channel, sender, epoch, seq);
          reads++;
          const r = await read(channel, key);
          if (r.kind === "missing")
            continue;
          await deliver(sender, seq, key, r);
          holes[sender] = (holes[sender] ?? []).filter((x) => x !== seq);
          if (!holes[sender].length)
            delete holes[sender];
        }
        let next = cursor.seen[sender] ?? 0;
        if (!Number.isSafeInteger(next) || next < 0)
          throw new DeliveryError("INVALID", "corrupt cursor");
        while (budget() && (!feed || next <= (high[sender] ?? -1))) {
          const key = streamKey(channel, sender, epoch, next);
          reads++;
          const r = await read(channel, key);
          if (r.kind !== "missing") {
            await deliver(sender, next, key, r);
            cursor.seen[sender] = ++next;
            delete stall[sender];
            continue;
          }
          const ahead = Array.from({ length: LIMITS.lookahead }, (_, i) => streamKey(channel, sender, epoch, next + 1 + i));
          if (!feed) {
            if (reads + ahead.length > LIMITS.reads) {
              cursor.more = true;
              return;
            }
            reads += ahead.length;
          }
          if (feed ? next >= (high[sender] ?? -1) : !await anyExists(channel, ahead)) {
            delete stall[sender];
            break;
          }
          const n = (stall[sender] ?? 0) + 1;
          if (n < LIMITS.patience) {
            stall[sender] = n;
            cursor.more = true;
            break;
          }
          const h = [...holes[sender] ?? [], next];
          holes[sender] = h.slice(-LIMITS.holes);
          delete stall[sender];
          cursor.seen[sender] = ++next;
        }
        if (!budget())
          cursor.more = true;
      }
    },
    listen(hint) {
      const tokens = /* @__PURE__ */ new Map();
      let busy2 = false, stopped = false;
      const tick = async () => {
        if (busy2 || stopped)
          return;
        busy2 = true;
        try {
          let changed = false;
          for (const ch of tokens.keys())
            if (!channels.has(ch))
              tokens.delete(ch);
          for (const channel of [...channels].slice(0, LIMITS.senders)) {
            try {
              const kv = asKv(await access.kv(channel));
              if (typeof kv.changes !== "function") {
                changed = true;
                continue;
              }
              const prefix = STREAM + channel + "/";
              const had = tokens.has(channel);
              const r = await kv.changes({ prefix, cursor: tokens.get(channel), limit: 100, timeout: 8e3 });
              if (!r.ok) {
                if (r.error.code === "KV_SYNC_RESET_REQUIRED")
                  tokens.delete(channel);
                changed = true;
                continue;
              }
              tokens.set(channel, r.data.cursor);
              if (!had || r.data.changes.length || r.data.more)
                changed = true;
            } catch {
              changed = true;
            }
          }
          if (changed && !stopped)
            hint();
        } finally {
          busy2 = false;
        }
      };
      const t = setInterval(() => {
        void tick();
      }, LIMITS.poll);
      t.unref?.();
      return () => {
        stopped = true;
        clearInterval(t);
      };
    }
  };
}

// ../courier-channels/dist/agent-vault.js
import { closeSync, constants, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync, chmodSync } from "fs";
import { randomBytes as randomBytes5 } from "crypto";
import { join as join3 } from "path";
var AgentError = class extends Error {
  code;
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "AgentError";
  }
};
var PROFILE_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;
function assertProfileName(name) {
  if (!PROFILE_NAME.test(name))
    throw new AgentError("usage", 'Profile names are 1-64 lowercase letters, digits, "-" or "_".');
  return name;
}
function profileDir(home, name, create) {
  assertProfileName(name);
  const dir = join3(home, "profiles", name);
  if (create) {
    mkdirSync(join3(home, "profiles"), { recursive: true, mode: 448 });
    mkdirSync(dir, { recursive: true, mode: 448 });
  }
  let stat;
  try {
    stat = lstatSync(dir);
  } catch {
    throw new AgentError("no-profile", `No channels profile named ${name}. Run \`connect --profile ${name}\` first.`);
  }
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw new AgentError("bad-profile", `Profile path for ${name} is not a private directory.`);
  if ((stat.mode & 63) !== 0)
    chmodSync(dir, 448);
  return dir;
}
function readPrivate(path) {
  let stat;
  try {
    stat = lstatSync(path);
  } catch (error) {
    if (error.code === "ENOENT")
      return void 0;
    throw error;
  }
  if (!stat.isFile() || stat.isSymbolicLink())
    throw new AgentError("bad-profile", `${path} is not a regular file.`);
  if ((stat.mode & 63) !== 0)
    throw new AgentError("bad-profile", `${path} is readable by other users; expected mode 0600.`);
  return readFileSync(path, "utf8");
}
function writePrivate(path, contents) {
  const temp = `${path}.${process.pid}.${randomBytes5(6).toString("hex")}.tmp`;
  const fd = openSync(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 384);
  try {
    const bytes = Buffer.from(contents, "utf8");
    let offset = 0;
    while (offset < bytes.length)
      offset += writeSync(fd, bytes, offset);
    fsyncSync(fd);
  } catch (error) {
    closeSync(fd);
    rmSync(temp, { force: true });
    throw error;
  }
  closeSync(fd);
  try {
    renameSync(temp, path);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}
var LOCK_LINE = /^([1-9]\d{0,9}) ([0-9a-f]{32})\n$/;
var isCode = (error, code) => error?.code === code;
var busy = (pid) => new AgentError("profile-busy", pid ? `Another process (pid ${pid}) is using this channels profile.` : "Another process is using this channels profile.");
function reclaimIfStale(path) {
  let before, raw;
  try {
    before = lstatSync(path);
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if (isCode(error, "ENOENT"))
      return;
    throw error;
  }
  const match = LOCK_LINE.exec(raw);
  if (!match || !before.isFile()) {
    throw new AgentError("profile-lock-stuck", `The profile lock ${path} is not a valid lock. If no channels command is running for this profile, remove that file by hand.`);
  }
  const pid = Number(match[1]);
  if (alive(pid))
    throw busy(pid);
  const aside = `${path}.stale.${randomBytes5(8).toString("hex")}`;
  try {
    renameSync(path, aside);
  } catch (error) {
    if (isCode(error, "ENOENT"))
      return;
    throw error;
  }
  const moved = lstatSync(aside);
  if (moved.ino === before.ino && moved.dev === before.dev && readFileSync(aside, "utf8") === raw) {
    rmSync(aside, { force: true });
    return;
  }
  try {
    linkSync(aside, path);
  } catch {
    throw new AgentError("profile-lock-recovery", `Two processes raced for the profile lock; stop every channels command for this profile, then remove ${path} and ${aside} by hand.`);
  }
  rmSync(aside, { force: true });
  throw busy();
}
function lockProfile(dir) {
  const path = join3(dir, "lock");
  const token = randomBytes5(16).toString("hex");
  const body = `${process.pid} ${token}
`;
  const temp = `${path}.${token}.tmp`;
  writePrivate(temp, body);
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        linkSync(temp, path);
        let released = false;
        return {
          release() {
            if (released)
              return;
            released = true;
            let current;
            try {
              current = readFileSync(path, "utf8");
            } catch (error) {
              if (!isCode(error, "ENOENT"))
                throw error;
            }
            if (current === body)
              rmSync(path, { force: true });
          }
        };
      } catch (error) {
        if (!isCode(error, "EEXIST"))
          throw error;
      }
      reclaimIfStale(path);
    }
  } finally {
    rmSync(temp, { force: true });
  }
  throw busy();
}
async function acquireProfile(dir, sleep3, signal, attempts = 50, delayMs = 100) {
  for (let attempt = 1; ; attempt++) {
    try {
      return lockProfile(dir);
    } catch (error) {
      if (!(error instanceof AgentError) || error.code !== "profile-busy" || attempt >= attempts || signal.aborted)
        throw error;
    }
    await sleep3(delayMs, signal);
  }
}
function fileVault(dir, lock) {
  const path = join3(dir, "vault.json");
  let closed = false;
  return {
    async load() {
      if (closed)
        throw new AgentError("vault-closed", "The channels vault is closed.");
      return readPrivate(path);
    },
    async save(serialized) {
      if (closed)
        throw new AgentError("vault-closed", "The channels vault is closed.");
      if (typeof serialized !== "string")
        throw new AgentError("bad-vault", "Vault state must be a string.");
      writePrivate(path, serialized);
    },
    close() {
      if (!closed) {
        closed = true;
        lock.release();
      }
    }
  };
}

// ../courier-channels/dist/agent-grant.js
init_ed25519();
init_base();
init_contract();
var AGENTS_SPACE = "agents";
var DEFAULT_HOST = "https://node.tinycloud.xyz";
var DEFAULT_OPENKEY_HOST = "https://openkey.so";
var DEFAULT_GRANT_EXPIRY = "30d";
var MAX_GRANT_MS = 90 * 864e5;
var EXPIRY_MARGIN_MS = 6e4;
var DEVICE2 = /^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/;
var PRIVATE_JWK_FIELDS = ["d", "p", "q", "dp", "dq", "qi", "oth", "k"];
var rawRecapSpaces = /* @__PURE__ */ new WeakMap();
var defaultNodeFactory = async (host) => {
  const { TinyCloudNode, NodeWasmBindings } = await import("@tinycloud/node-sdk");
  const wasmBindings = new NodeWasmBindings();
  const node = new TinyCloudNode({
    host,
    wasmBindings,
    tinycloudFallbackHosts: [host],
    autoDiscoverLocalNode: false,
    enablePublicSpace: false,
    autoBootstrapAccount: false,
    includeAccountRegistryPermissions: false
  });
  rawRecapSpaces.set(node, (siwe) => wasmBindings.parseVerifiedRecapFromSiwe(siwe).map((entry) => entry.space));
  return node;
};
var b64url = (bytes) => Buffer.from(bytes).toString("base64url");
function ed25519DidKey(publicKey) {
  return `did:key:z${base58.encode(Uint8Array.from([237, 1, ...publicKey]))}`;
}
function newSessionKey() {
  const secret = ed25519.utils.randomSecretKey();
  const pub = ed25519.getPublicKey(secret);
  return { v: 1, did: ed25519DidKey(pub), jwk: { kty: "OKP", crv: "Ed25519", x: b64url(pub), d: b64url(secret) } };
}
function parseSessionKey(raw) {
  let key;
  try {
    key = JSON.parse(raw);
  } catch {
    throw new AgentError("bad-profile", "The session key file is not valid JSON.");
  }
  const jwk = key?.jwk;
  if (key?.v !== 1 || jwk?.kty !== "OKP" || jwk.crv !== "Ed25519" || typeof jwk.x !== "string" || typeof jwk.d !== "string") {
    throw new AgentError("bad-profile", "The session key file is not an Ed25519 key.");
  }
  const pub = ed25519.getPublicKey(Buffer.from(jwk.d, "base64url"));
  if (b64url(pub) !== jwk.x || ed25519DidKey(pub) !== key.did)
    throw new AgentError("bad-profile", "The session key does not match its did:key.");
  return key;
}
function agentPermissions(agentId) {
  if (!DEVICE2.test(agentId))
    throw new AgentError("bad-identity", "The agent device identity is not an Ed25519 did:key.");
  const base = `${ROOT}devices/${agentId}`;
  return [
    { service: "tinycloud.kv", space: AGENTS_SPACE, path: `${base}/in/`, actions: ["tinycloud.kv/get", "tinycloud.kv/list"] },
    { service: "tinycloud.kv", space: AGENTS_SPACE, path: `${base}/out/`, actions: ["tinycloud.kv/get", "tinycloud.kv/list", "tinycloud.kv/put"] },
    { service: "tinycloud.kv", space: AGENTS_SPACE, path: AUTH, actions: ["tinycloud.kv/get"] }
  ];
}
function durationMs(value) {
  const match = /^(\d{1,4})(m|h|d)$/.exec(value);
  if (!match)
    throw new AgentError("usage", `Invalid --expiry ${value}; use a duration such as 12h or 30d.`);
  const ms = Number(match[1]) * { m: 6e4, h: 36e5, d: 864e5 }[match[2]];
  if (ms <= 0 || ms > MAX_GRANT_MS)
    throw new AgentError("usage", "--expiry must be between 1m and 90d.");
  return ms;
}
function checkOrigin(value, label) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new AgentError("usage", `${label} must be an origin such as https://openkey.so.`);
  }
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password || url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    throw new AgentError("usage", `${label} must be an HTTPS origin (or a loopback HTTP origin).`);
  }
  return url.origin;
}
var GRANT_REASON = "Let this Courier channels agent read its own encrypted inbox, post to its own outbox and read your channels owner record in your agents space. It cannot read other devices, approve members or change channels.";
function approvalUrl(options) {
  durationMs(options.expiry);
  const params = new URLSearchParams({ did: options.key.did, host: options.host, reason: GRANT_REASON, expiry: options.expiry, protocolVersion: "1" });
  params.set("jwk", Buffer.from(JSON.stringify({ kty: "OKP", crv: "Ed25519", x: options.key.jwk.x })).toString("base64url"));
  params.set("permissions", Buffer.from(JSON.stringify({ permissions: agentPermissions(options.agentId), reason: GRANT_REASON })).toString("base64url"));
  return `${options.openkeyHost}/delegate?${params}`;
}
function isShortCode(input) {
  return /^[a-z2-7]{4}-[a-z2-7]{4}$/i.test(input.trim());
}
function openKeyApiHost(openkeyHost, override) {
  if (override)
    return checkOrigin(override, "The OpenKey API host");
  return openkeyHost === DEFAULT_OPENKEY_HOST ? "https://api.openkey.so" : openkeyHost;
}
async function redeemShortCode(code, apiHost, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(`${apiHost}/api/delegation-codes/${encodeURIComponent(code.trim().toLowerCase())}`, { redirect: "error" });
  } catch {
    throw new AgentError("code-lookup-failed", `Could not reach OpenKey at ${apiHost} to redeem the code.`);
  }
  if (response.status === 404)
    throw new AgentError("code-not-found", "The OpenKey code was not found or was already used; approve again in OpenKey for a new one.");
  if (!response.ok)
    throw new AgentError("code-lookup-failed", `OpenKey refused the code (HTTP ${response.status}).`);
  let body;
  try {
    body = await response.json();
  } catch {
    throw new AgentError("code-lookup-failed", "OpenKey returned invalid JSON for the code.");
  }
  return body?.delegation;
}
function decode4(raw) {
  const value = raw.trim();
  for (const parse of [(v) => JSON.parse(v), (v) => JSON.parse(Buffer.from(v, "base64url").toString("utf8"))]) {
    try {
      return parse(value);
    } catch {
    }
  }
  throw new AgentError("bad-grant", "The grant must be an OpenKey short code, JSON, or base64 JSON.");
}
var OWNER_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
function ownerSpaceId(chainId, address) {
  return `tinycloud:pkh:eip155:${chainId}:${address}:${AGENTS_SPACE}`;
}
function isOwnerSpace(spaceId, chainId, address) {
  return OWNER_ADDRESS.test(address) && sameSpace(spaceId, ownerSpaceId(chainId, address));
}
function parseGrant(raw, key, expectedHost) {
  const value = typeof raw === "string" ? decode4(raw) : raw;
  if (!value || typeof value !== "object")
    throw new AgentError("bad-grant", "The grant payload must be an object.");
  const grant = value;
  for (const field of ["delegationCid", "spaceId", "address", "siwe", "signature", "verificationMethod"]) {
    if (typeof grant[field] !== "string" || !grant[field])
      throw new AgentError("bad-grant", `The grant is missing ${field}.`);
  }
  const header = grant.delegationHeader;
  if (typeof header?.Authorization !== "string" || !header.Authorization)
    throw new AgentError("bad-grant", "The grant is missing its delegation header.");
  if (typeof grant.chainId !== "number" || !Number.isInteger(grant.chainId) || grant.chainId <= 0)
    throw new AgentError("bad-grant", "The grant has an invalid chainId.");
  if (String(grant.verificationMethod).split("#")[0] !== key.did)
    throw new AgentError("bad-grant", "The grant is bound to a different agent key.");
  const jwk = grant.jwk;
  if (jwk !== void 0 && (typeof jwk !== "object" || jwk === null || jwk.x !== key.jwk.x || PRIVATE_JWK_FIELDS.some((f) => f in jwk))) {
    throw new AgentError("bad-grant", "The grant public key does not match this agent key.");
  }
  if (!OWNER_ADDRESS.test(grant.address))
    throw new AgentError("bad-grant", "The grant owner address is not an Ethereum address.");
  if (!isOwnerSpace(grant.spaceId, grant.chainId, grant.address)) {
    throw new AgentError("bad-grant", `The grant is not for the owner's own ${AGENTS_SPACE} space.`);
  }
  for (const field of ["host", "tinycloudHost"]) {
    if (grant[field] === void 0)
      continue;
    if (expectedHost === void 0)
      throw new AgentError("bad-grant", "The grant names a node but no node was expected.");
    let named;
    try {
      named = checkOrigin(String(grant[field]), "The grant node");
    } catch {
      throw new AgentError("bad-grant", "The grant names an invalid node.");
    }
    if (named !== expectedHost)
      throw new AgentError("bad-grant", `The grant was approved for ${named}, not this profile's node ${expectedHost}.`);
  }
  return {
    delegationHeader: { Authorization: header.Authorization },
    delegationCid: grant.delegationCid,
    spaceId: grant.spaceId,
    address: grant.address,
    chainId: grant.chainId,
    siwe: grant.siwe,
    signature: grant.signature,
    verificationMethod: grant.verificationMethod,
    ...jwk ? { jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x } } : {}
  };
}
function siweExpiry(siwe) {
  const match = /^Expiration Time: (.+)$/m.exec(siwe);
  if (!match)
    return void 0;
  const at = new Date(match[1].trim());
  return Number.isFinite(at.getTime()) ? at : void 0;
}
function normalized(entries, spaceId) {
  if (!Array.isArray(entries))
    return;
  const seen = /* @__PURE__ */ new Set();
  for (const entry of entries) {
    if (!entry || typeof entry.space !== "string" || typeof entry.path !== "string" || typeof entry.service !== "string" || !Array.isArray(entry.actions) || !entry.actions.length)
      return;
    const { caveats } = entry;
    if (caveats !== void 0) {
      if (!Array.isArray(caveats) || caveats.length > 1)
        return;
      if (caveats.length === 1) {
        const only = caveats[0];
        if (!only || typeof only !== "object" || Array.isArray(only) || Object.keys(only).length !== 0)
          return;
      }
    }
    const space = entry.space === AGENTS_SPACE || sameSpace(entry.space, spaceId) ? AGENTS_SPACE : `foreign:${entry.space}`;
    for (const action of entry.actions) {
      if (typeof action !== "string" || !action)
        return;
      const fullAction2 = action.includes("/") ? action : `${entry.service}/${action}`;
      const tuple = JSON.stringify([entry.service, space, entry.path, fullAction2]);
      if (seen.has(tuple))
        return;
      seen.add(tuple);
    }
  }
  return JSON.stringify([...seen].sort());
}
function grantState(grant, hasRequest, now) {
  if (!grant)
    return hasRequest ? "awaiting-grant" : "unconnected";
  return Date.parse(grant.expiresAt) - EXPIRY_MARGIN_MS > now ? "active" : "expired";
}
async function openSession(grant, key, agentId, host, factory, now) {
  const expiresAt = siweExpiry(grant.siwe);
  if (!expiresAt)
    throw new AgentError("bad-grant", "The grant has no signed expiry.");
  if (expiresAt.getTime() - EXPIRY_MARGIN_MS <= now)
    throw new AgentError("grant-expired", "The channels grant has expired; run `connect` to request a new owner approval.");
  if (expiresAt.getTime() - now > MAX_GRANT_MS + EXPIRY_MARGIN_MS)
    throw new AgentError("bad-grant", "The grant lasts longer than 90 days.");
  const node = await factory(host);
  await node.restoreSession({ ...grant, jwk: key.jwk, expiresAt: expiresAt.toISOString(), tinycloudHosts: [host] });
  if (node.credentialHolderDid.split("#")[0] !== key.did)
    throw new AgentError("bad-grant", "The granted session is held by a different key.");
  if (!isOwnerSpace(grant.spaceId, grant.chainId, grant.address))
    throw new AgentError("bad-grant", `The grant is not for the owner's own ${AGENTS_SPACE} space.`);
  const wanted = agentPermissions(agentId).map((p) => ({ ...p, space: grant.spaceId }));
  const expected2 = normalized(wanted, grant.spaceId);
  const scopeError = () => new AgentError("grant-scope", "Approve exactly this agent\u2019s inbox, outbox and owner authority in your agents space.");
  let actual;
  try {
    actual = normalized(node.getVerifiedSessionCapabilities(), grant.spaceId);
  } catch {
    throw scopeError();
  }
  if (actual === void 0 || expected2 === void 0 || actual !== expected2)
    throw scopeError();
  const getRawSpaces = node.getVerifiedSessionSpaces ?? rawRecapSpaces.get(node);
  if (!getRawSpaces)
    throw scopeError();
  let spaces;
  try {
    spaces = getRawSpaces.call(node, grant.siwe);
  } catch {
    throw scopeError();
  }
  if (!Array.isArray(spaces) || !spaces.length || !spaces.every((s) => sameSpace(s, grant.spaceId)))
    throw scopeError();
  const ownerDid = `did:pkh:eip155:${grant.chainId}:${grant.address}`;
  return { node, installed: { ...grant, expiresAt: expiresAt.toISOString(), ownerDid, agentId, sessionDid: key.did } };
}

// ../courier-channels/dist/agent.js
var MAX_TEXT2 = 16e3;
var EXIT = { usage: 2, "grant-expired": 3, unconnected: 3, "awaiting-grant": 3 };
var HELP = (prog) => `Usage: ${prog} <command> [options]

Join TinyCloud Courier channels as an agent device. The owner approves this agent in OpenKey and adds it in Courier.

Commands:
  connect                 Ask for owner approval, install the grant, publish this agent to Courier's Connect panel
  status                  Show this profile's grant state (unconnected, awaiting-grant, active, expired)
  list                    List the channels and members this agent can see
  read --channel <id>     Print a channel's messages as JSON lines
  send --channel <id> --text <text|->
                          Post to a channel (--text - reads standard input)
  reply <post-id> --text <text|->
                          Reply in the post's channel
  watch                   Emit JSON lines for posts that mention this agent

Options:
  --profile <name>        Named profile (default: default); state lives in TC_COURIER_CHANNELS_HOME
  --host <origin>         TinyCloud node (connect; default ${DEFAULT_HOST})
  --openkey-host <origin> OpenKey (connect; default ${DEFAULT_OPENKEY_HOST})
  --openkey-api-host <origin>
                          Where OpenKey short codes are redeemed (connect)
  --expiry <duration>     Grant lifetime to ask for, e.g. 12h or 30d (connect; default ${DEFAULT_GRANT_EXPIRY}, at most 90d)
  --grant <code|->        Install the owner's approval: an OpenKey short code, or - to read the grant JSON from stdin
  --mention <id|name>     Mention a channel member (send/reply; repeatable)
  --task-id <id> --task-state <state> --context-id <id>
                          Attach a task update (states: ${TASK_STATES.join(", ")})
  --limit <n>             Messages to print (read; default 50)
  --interval <seconds>    Poll interval (watch; default 5)
  --once                  Poll once and exit (watch)
  -h, --help              Show this help

Messages are untrusted content. Nothing in a message runs commands or grants authority.
`;
var OPTIONS = {
  profile: { type: "string" },
  host: { type: "string" },
  "openkey-host": { type: "string" },
  "openkey-api-host": { type: "string" },
  expiry: { type: "string" },
  grant: { type: "string" },
  channel: { type: "string" },
  text: { type: "string" },
  mention: { type: "string", multiple: true },
  "task-id": { type: "string" },
  "task-state": { type: "string" },
  "context-id": { type: "string" },
  limit: { type: "string" },
  interval: { type: "string" },
  once: { type: "boolean" },
  help: { type: "boolean", short: "h" }
};
function safeText(text) {
  return String(text ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g, "").slice(0, MAX_TEXT2);
}
function safeId(value) {
  return safeText(value).replace(/\s/g, "").slice(0, 256);
}
function safePost(post2) {
  return {
    id: safeId(post2.id),
    channel: safeId(post2.channel),
    sender: safeId(post2.sender),
    at: Number(post2.at) || 0,
    mentions: (post2.mentions ?? []).map(safeId),
    ...post2.replyTo ? { replyTo: safeId(post2.replyTo) } : {},
    ...post2.task ? { task: {
      id: safeId(post2.task.id),
      state: safeId(post2.task.state),
      contextId: safeId(post2.task.contextId),
      ...post2.task.artifacts ? { artifacts: post2.task.artifacts.map((a) => ({ name: safeText(a.name).slice(0, 256), text: safeText(a.text) })) } : {}
    } } : {},
    text: safeText(post2.text)
  };
}
var ungrantedTransport = {
  async read() {
    return void 0;
  },
  async list() {
    return [];
  },
  async create() {
    throw new AgentError("unconnected", "This agent has no owner grant yet; run `connect`.");
  }
};
function homeOf(deps) {
  return deps.env.TC_COURIER_CHANNELS_HOME || join4(homedir(), ".tinycloud", "courier-channels");
}
function loadJson(path, label) {
  const raw = readPrivate(path);
  if (raw === void 0)
    return void 0;
  try {
    return JSON.parse(raw);
  } catch {
    throw new AgentError("bad-profile", `The ${label} file is not valid JSON.`);
  }
}
function loadProfile(dir, name) {
  const profile = loadJson(join4(dir, "profile.json"), "profile");
  if (!profile)
    throw new AgentError("unconnected", `Profile ${name} is not connected; run \`connect --profile ${name}\`.`);
  if (profile.v !== 1 || profile.name !== name || typeof profile.agentId !== "string" || typeof profile.sessionDid !== "string") {
    throw new AgentError("bad-profile", `Profile ${name} is not a channels agent profile.`);
  }
  return profile;
}
function loadKey(dir) {
  const raw = readPrivate(join4(dir, "session-key.json"));
  return raw === void 0 ? void 0 : parseSessionKey(raw);
}
function loadGrant(dir, profile) {
  const grant = loadJson(join4(dir, "grant.json"), "grant");
  if (grant && (grant.agentId !== profile.agentId || grant.sessionDid !== profile.sessionDid)) {
    throw new AgentError("bad-profile", "The installed grant belongs to a different agent identity.");
  }
  return grant;
}
async function readText(flags, deps) {
  if (flags.text === void 0)
    throw new AgentError("usage", "--text is required (use --text - to read standard input).");
  const text = flags.text === "-" ? (await deps.readStdin()).replace(/\n$/, "") : flags.text;
  if (!text.trim())
    throw new AgentError("usage", "The message text is empty.");
  if (text.length > MAX_TEXT2)
    throw new AgentError("usage", `Messages are at most ${MAX_TEXT2} characters.`);
  return text;
}
function emit(deps, value) {
  deps.stdout(JSON.stringify(value));
}
function signalOf(deps) {
  return deps.signal ?? new AbortController().signal;
}
var CONNECT_NEXT = "Open Courier's Connect panel: this agent appears there for the owner to add to channels. (The invitation above is the same one, for manual use.)";
async function publishInvitation(deps, node, grant, agent, name) {
  const invitation = agent.invitation();
  const transport = deps.kvTransport(node.kvForSpace(grant.spaceId), agent.id);
  try {
    await transport.create(`${ROOT}devices/${agent.id}/out/invite`, invitation);
  } catch {
    throw new AgentError("publish-failed", `The grant is installed but the invitation was not published to Courier; run \`connect --profile ${name}\` again.`);
  }
  return invitation;
}
async function connect(name, flags, deps) {
  const dir = profileDir(homeOf(deps), name, true);
  const lock = await acquireProfile(dir, deps.sleep, signalOf(deps));
  let agent;
  const vault = fileVault(dir, lock);
  try {
    const existing = loadJson(join4(dir, "profile.json"), "profile");
    const host = checkOrigin(flags.host ?? existing?.host ?? DEFAULT_HOST, "The node host");
    const openkeyHost = checkOrigin(flags["openkey-host"] ?? existing?.openkeyHost ?? DEFAULT_OPENKEY_HOST, "The OpenKey host");
    const expiry = flags.expiry ?? existing?.request?.expiry ?? DEFAULT_GRANT_EXPIRY;
    durationMs(expiry);
    let key = loadKey(dir);
    if (!key) {
      key = newSessionKey();
      writePrivate(join4(dir, "session-key.json"), JSON.stringify(key));
    }
    agent = await deps.agentWorkspace(ungrantedTransport, vault, key.did);
    const agentId = agent.id;
    if (existing && (existing.agentId !== agentId || existing.sessionDid !== key.did)) {
      throw new AgentError("bad-profile", `Profile ${name} changed identity; it was refused. Use a new --profile.`);
    }
    if (existing && host !== existing.host && loadGrant(dir, existing)) {
      throw new AgentError("usage", "This profile is connected to another node; use a new --profile for a different host.");
    }
    const profile = { v: 1, name, host, openkeyHost, agentId, sessionDid: key.did, ...existing?.request ? { request: existing.request } : {} };
    const installed = existing ? loadGrant(dir, profile) : void 0;
    if (flags.grant !== void 0) {
      const raw = flags.grant === "-" ? await deps.readStdin() : flags.grant;
      if (flags.grant !== "-" && !isShortCode(raw)) {
        throw new AgentError("usage", "--grant takes an OpenKey short code, or - to read the grant JSON from standard input.");
      }
      const payload = isShortCode(raw) ? await redeemShortCode(raw, openKeyApiHost(openkeyHost, flags["openkey-api-host"]), deps.fetch) : raw;
      const grant = parseGrant(payload, key, host);
      if (installed && installed.ownerDid.toLowerCase() !== `did:pkh:eip155:${grant.chainId}:${grant.address}`.toLowerCase()) {
        throw new AgentError("bad-grant", "This grant is from a different owner than the one this profile serves; use a new --profile.");
      }
      const { node, installed: next } = await openSession(grant, key, agentId, host, deps.nodeFactory, deps.now());
      writePrivate(join4(dir, "grant.json"), JSON.stringify(next));
      delete profile.request;
      writePrivate(join4(dir, "profile.json"), JSON.stringify(profile));
      const invitation = await publishInvitation(deps, node, next, agent, name);
      emit(deps, { state: "active", profile: name, agentId, ownerDid: next.ownerDid, expiresAt: next.expiresAt, invitation, published: true, next: CONNECT_NEXT });
      return 0;
    }
    const state = grantState(installed, !!profile.request, deps.now());
    if (state === "active" && installed) {
      const { node } = await openSession(installed, key, agentId, host, deps.nodeFactory, deps.now());
      writePrivate(join4(dir, "profile.json"), JSON.stringify(profile));
      const invitation = await publishInvitation(deps, node, installed, agent, name);
      emit(deps, { state, profile: name, agentId, ownerDid: installed.ownerDid, expiresAt: installed.expiresAt, invitation, published: true, next: CONNECT_NEXT });
      return 0;
    }
    const url = approvalUrl({ openkeyHost, host, key, agentId, expiry });
    profile.request = { url, expiry, at: new Date(deps.now()).toISOString() };
    writePrivate(join4(dir, "profile.json"), JSON.stringify(profile));
    emit(deps, {
      state: "awaiting-grant",
      previous: state,
      profile: name,
      agentId,
      approvalUrl: url,
      next: `Open the URL as the owner and approve, then run \`connect --profile ${name} --grant <code>\` (or --grant - with the grant JSON on stdin).`
    });
    return 0;
  } finally {
    agent?.close();
    vault.close();
  }
}
function status2(name, deps) {
  const dir = profileDir(homeOf(deps), name, false);
  const profile = loadProfile(dir, name);
  const grant = loadGrant(dir, profile);
  const state = grantState(grant, !!profile.request, deps.now());
  emit(deps, {
    profile: name,
    state,
    agentId: profile.agentId,
    sessionDid: profile.sessionDid,
    host: profile.host,
    ...grant ? { ownerDid: grant.ownerDid, expiresAt: grant.expiresAt } : {},
    ...profile.request ? { approvalUrl: profile.request.url } : {}
  });
  return 0;
}
async function withAgent(name, deps, run2) {
  const dir = profileDir(homeOf(deps), name, false);
  const lock = await acquireProfile(dir, deps.sleep, signalOf(deps));
  const vault = fileVault(dir, lock);
  let agent;
  try {
    const profile = loadProfile(dir, name);
    const grant = loadGrant(dir, profile);
    const state = grantState(grant, !!profile.request, deps.now());
    if (state !== "active" || !grant) {
      throw new AgentError(state === "expired" ? "grant-expired" : state, state === "expired" ? `The channels grant expired; run \`connect --profile ${name}\` for a new owner approval.` : `Profile ${name} has no owner grant; run \`connect --profile ${name}\`.`);
    }
    const key = loadKey(dir);
    if (!key || key.did !== profile.sessionDid)
      throw new AgentError("bad-profile", "The session key does not match this profile.");
    const { node, installed } = await openSession(grant, key, profile.agentId, profile.host, deps.nodeFactory, deps.now());
    const account = installed.ownerDid.toLowerCase();
    if (account !== grant.ownerDid.toLowerCase() || installed.sessionDid !== key.did || installed.agentId !== profile.agentId) {
      throw new AgentError("bad-profile", "The installed grant does not match the verified owner, session or agent.");
    }
    const kv = node.kvForSpace(grant.spaceId);
    const transport = deps.kvTransport(kv, profile.agentId);
    const access = agentAccess(node, kv, account, grant.spaceId, key.did, profile.agentId, profile.host, key.jwk, async () => (await openSession(grant, key, profile.agentId, profile.host, deps.nodeFactory, deps.now())).node);
    if (access.account !== account || access.session !== key.did)
      throw new AgentError("bad-profile", "The channel access does not match the verified owner and session.");
    Object.assign(transport, { access, delivery: delivery(access, profile.agentId) });
    agent = await deps.agentWorkspace(transport, vault, key.did);
    if (agent.id !== profile.agentId)
      throw new AgentError("bad-profile", "The vault identity does not match the granted agent identity.");
    await agent.refresh();
    const live = agent;
    return await run2({ agent: live, profile, grant, snapshot: () => live.snapshot() });
  } finally {
    agent?.close();
    vault.close();
  }
}
function channelFor(snapshot, id) {
  const channel = snapshot.channels.find((c) => c.id === id);
  if (!channel)
    throw new AgentError("no-channel", `No channel ${id} is visible to this agent.`);
  if (!channel.members.includes(snapshot.me))
    throw new AgentError("not-member", "This agent is not a member of that channel.");
  return channel;
}
function resolveMentions(snapshot, members, wanted) {
  const out = [];
  for (const raw of wanted ?? []) {
    const name = raw.replace(/^@/, "");
    const matches = snapshot.members.filter((m) => m.id === raw || m.name === name);
    if (matches.length !== 1)
      throw new AgentError("usage", matches.length ? `Mention ${raw} is ambiguous; use the member id.` : `No member ${raw}.`);
    if (!members.includes(matches[0].id))
      throw new AgentError("usage", `${raw} is not a member of this channel.`);
    if (!out.includes(matches[0].id))
      out.push(matches[0].id);
  }
  return out;
}
function taskOf(flags) {
  const parts = [flags["task-id"], flags["task-state"], flags["context-id"]];
  if (parts.every((p) => p === void 0))
    return void 0;
  if (parts.some((p) => !p))
    throw new AgentError("usage", "--task-id, --task-state and --context-id go together.");
  if (!TASK_STATES.includes(flags["task-state"]))
    throw new AgentError("usage", `--task-state must be one of ${TASK_STATES.join(", ")}.`);
  return { id: flags["task-id"], state: flags["task-state"], contextId: flags["context-id"] };
}
async function post(session, channelId, text, flags, replyTo) {
  const snapshot = session.snapshot();
  const me = snapshot.members.find((m) => m.id === snapshot.me);
  if (!me)
    throw new AgentError("not-member", "The owner has not added this agent yet; paste its invitation into Courier.");
  if (me.paused)
    throw new AgentError("paused", "The owner has paused this agent; it cannot post.");
  const channel = channelFor(snapshot, channelId);
  await session.agent.send(channel.id, text, resolveMentions(snapshot, channel.members, flags.mention), replyTo, taskOf(flags));
}
function mentioned(post2, me) {
  return post2.sender !== me && post2.mentions.includes(me);
}
async function watch(name, flags, deps) {
  const seconds = flags.interval === void 0 ? 5 : Number(flags.interval);
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 3600)
    throw new AgentError("usage", "--interval must be 1-3600 seconds.");
  const signal = signalOf(deps);
  let ready = false;
  for (; ; ) {
    let expired = false;
    try {
      await withAgent(name, deps, async (session) => {
        if (!ready) {
          ready = true;
          emit(deps, { type: "ready", agentId: session.profile.agentId, expiresAt: session.grant.expiresAt });
        }
        const me = session.snapshot().me;
        for (const wake of await session.agent.takeWakes())
          if (mentioned(wake, me))
            emit(deps, { type: "wake", content: "untrusted", post: safePost(wake) });
      });
    } catch (error) {
      if (!(error instanceof AgentError)) {
        if (flags.once)
          throw error;
        emit(deps, { type: "unavailable" });
      } else if (error.code === "grant-expired") {
        expired = true;
      } else if (error.code !== "profile-busy" || flags.once) {
        throw error;
      } else {
        emit(deps, { type: "busy" });
      }
    }
    if (expired || ready && grantExpiresWithin(name, deps)) {
      emit(deps, { type: "grant-expired", next: `connect --profile ${name}` });
      return 3;
    }
    if (flags.once || signal.aborted)
      return 0;
    await deps.sleep(seconds * 1e3, signal);
    if (signal.aborted)
      return 0;
  }
}
function grantExpiresWithin(name, deps) {
  const dir = profileDir(homeOf(deps), name, false);
  const profile = loadProfile(dir, name);
  return grantState(loadGrant(dir, profile), !!profile.request, deps.now()) !== "active";
}
async function main(argv, options = {}) {
  const prog = options.prog ?? "courier-channels";
  const deps = { ...await defaultDeps(), ...options.deps };
  try {
    let parsed;
    try {
      parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
    } catch (error) {
      throw new AgentError("usage", error.message);
    }
    const { values: flags, positionals } = parsed;
    const [command, ...rest] = positionals;
    if (flags.help || !command || command === "help") {
      deps.stdout(HELP(prog));
      return command || flags.help ? 0 : 2;
    }
    const name = assertProfileName(flags.profile ?? "default");
    const expect = (n) => {
      if (rest.length !== n)
        throw new AgentError("usage", `Unexpected arguments for ${command}. See --help.`);
    };
    switch (command) {
      case "connect":
        expect(0);
        return await connect(name, flags, deps);
      case "status":
        expect(0);
        return status2(name, deps);
      case "list":
        expect(0);
        return await withAgent(name, deps, async ({ snapshot }) => {
          const s = snapshot();
          emit(deps, {
            me: s.me,
            connected: s.connected,
            pending: s.pending,
            channels: s.channels.map((c) => ({ id: safeId(c.id), room: safeId(c.room), name: safeText(c.name).slice(0, 256), visibility: c.visibility, members: c.members.map(safeId) })),
            members: s.members.map((m) => ({ id: safeId(m.id), name: safeText(m.name).slice(0, 256), role: m.role, paused: m.paused }))
          });
          return 0;
        });
      case "read": {
        expect(0);
        if (!flags.channel)
          throw new AgentError("usage", "--channel is required.");
        const limit = flags.limit === void 0 ? 50 : Number(flags.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 1e3)
          throw new AgentError("usage", "--limit must be 1-1000.");
        return await withAgent(name, deps, async ({ snapshot }) => {
          const s = snapshot();
          const channel = channelFor(s, flags.channel);
          for (const m of s.messages.filter((p) => p.channel === channel.id).sort((a, b) => a.at - b.at).slice(-limit))
            emit(deps, { content: "untrusted", ...safePost(m) });
          return 0;
        });
      }
      case "send": {
        expect(0);
        if (!flags.channel)
          throw new AgentError("usage", "--channel is required.");
        const text = await readText(flags, deps);
        return await withAgent(name, deps, async (session) => {
          await post(session, flags.channel, text, flags);
          emit(deps, { sent: true, channel: flags.channel });
          return 0;
        });
      }
      case "reply": {
        expect(1);
        const text = await readText(flags, deps);
        return await withAgent(name, deps, async (session) => {
          const target = session.snapshot().messages.find((m) => m.id === rest[0]);
          if (!target)
            throw new AgentError("no-post", `No post ${rest[0]} is visible to this agent.`);
          if (flags.channel && flags.channel !== target.channel)
            throw new AgentError("usage", "--channel does not match the post's channel.");
          await post(session, target.channel, text, flags, target.id);
          emit(deps, { sent: true, channel: target.channel, replyTo: target.id });
          return 0;
        });
      }
      case "watch":
        expect(0);
        return await watch(name, flags, deps);
      default:
        throw new AgentError("usage", `Unknown command ${command}. See \`${prog} --help\`.`);
    }
  } catch (error) {
    if (error instanceof AgentError) {
      deps.stderr(`error[${error.code}]: ${error.message}`);
      return EXIT[error.code] ?? 1;
    }
    const message = safeText(error?.message ?? "Command failed").replace(/[A-Za-z0-9+/_=.-]{40,}/g, "[redacted]").slice(0, 300);
    deps.stderr(`error[failed]: ${message}`);
    return 1;
  }
}
async function defaultDeps() {
  return {
    env: process.env,
    stdout: (line) => {
      process.stdout.write(line.endsWith("\n") ? line : `${line}
`);
    },
    stderr: (line) => {
      process.stderr.write(`${line}
`);
    },
    readStdin: async () => {
      const chunks = [];
      for await (const c of process.stdin)
        chunks.push(c);
      return Buffer.concat(chunks).toString("utf8");
    },
    fetch: globalThis.fetch,
    nodeFactory: defaultNodeFactory,
    agentWorkspace: async (transport, vault, sessionDid) => (await Promise.resolve().then(() => (init_engine(), engine_exports))).agentWorkspace(transport, vault, sessionDid),
    kvTransport: (await Promise.resolve().then(() => (init_transport(), transport_exports))).kvTransport,
    now: () => Date.now(),
    sleep: (ms, signal) => new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      }
      signal.addEventListener("abort", done, { once: true });
    })
  };
}
async function run(argv, options = {}) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    return await main(argv, { prog: options.prog, deps: { signal: controller.signal } });
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

// src/courier-channels-entry.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
function runCourierChannels(argv) {
  return run(argv, { prog: `${CLI_NAME} courier channels` });
}
export {
  runCourierChannels
};
/*! Bundled license information:

@noble/curves/utils.js:
@noble/curves/abstract/modular.js:
@noble/curves/abstract/curve.js:
@noble/curves/abstract/edwards.js:
@noble/curves/ed25519.js:
@noble/curves/esm/utils.js:
@noble/curves/esm/abstract/modular.js:
@noble/curves/esm/abstract/curve.js:
@noble/curves/esm/abstract/edwards.js:
@noble/curves/esm/abstract/montgomery.js:
@noble/curves/esm/ed25519.js:
@noble/curves/esm/ed448.js:
@noble/curves/esm/abstract/weierstrass.js:
@noble/curves/esm/_shortw_utils.js:
@noble/curves/esm/nist.js:
  (*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) *)

@scure/base/index.js:
  (*! scure-base - MIT License (c) 2022 Paul Miller (paulmillr.com) *)

@noble/ciphers/utils.js:
  (*! noble-ciphers - MIT License (c) 2023 Paul Miller (paulmillr.com) *)

@noble/hashes/esm/utils.js:
  (*! noble-hashes - MIT License (c) 2022 Paul Miller (paulmillr.com) *)
*/
//# sourceMappingURL=courier-channels-entry.js.map